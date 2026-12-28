import express from 'express';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import {
  ADMIN_DIR, IS_PRODUCTION, PORT, ROOT_DIR
} from './config.js';
import { dbGet, initDb, nowIso, promoteScheduledContent } from './db.js';
import {
  asyncHandler,
  loadSession,
  HttpError,
  requireAuth,
  requireCsrf,
  siteUrl
} from './security.js';
import { buildHomeHead, getSeoMeta, renderRobotsTxt, renderSitemapXml } from './seo.js';
import {
  getCustomPageBySlug,
  getHomePage,
  getPublishedPostBySlug,
  getSiteSettings,
  renderBlogIndex,
  renderCustomPage,
  renderNotFound,
  renderPostPage
} from './render.js';
import authRouter from './routes/auth.js';
import contentRouter, { renderHomeDocument } from './routes/content.js';
import seoRouter from './routes/seo.js';
import aiRouter from './routes/ai.js';
import { reservationsAdminRouter, createReservation, publicReservation } from './routes/reservations.js';
import adminRouter, { googleCallbackHandler } from './routes/admin.js';

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');

/* --------------------------------------------------------------------------
   Baseline middleware and security headers
   -------------------------------------------------------------------------- */

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' data: blob: https:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; frame-src 'self' blob:; connect-src 'self'; font-src 'self' data:; base-uri 'self'; form-action 'self'; frame-ancestors 'self'"
  );
  next();
});

app.use(express.json({ limit: '1.5mb' }));
app.use(express.urlencoded({ extended: false, limit: '200kb' }));
app.use(cookieParser());
app.use(loadSession);

/* --------------------------------------------------------------------------
   Auth API
   -------------------------------------------------------------------------- */

app.use('/api/auth', authRouter);

/* --------------------------------------------------------------------------
   Public API and generated files
   -------------------------------------------------------------------------- */

app.get('/api/public/content', asyncHandler(async (req, res) => {
  await promoteScheduledContent();
  const [home, site] = await Promise.all([getHomePage(), getSiteSettings()]);
  if (!home) throw new HttpError(404, 'محتوای صفحه اصلی پیدا نشد.');
  let content = {};
  try { content = JSON.parse(home.content_json || '{}'); } catch { content = {}; }
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    site,
    content,
    plans: content.membership?.plans || {},
    updatedAt: home.updated_at,
    canonicalBase: siteUrl(req)
  });
}));

app.post('/api/public/reservations', asyncHandler(async (req, res) => {
  const payload = publicReservation(req.body || {});
  const reservation = await createReservation(req, payload, { status: 'pending', source: 'online', userId: null });
  res.status(201).json({ ok: true, id: reservation.id, status: reservation.status });
}));

app.get('/media/:id', asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(404, 'تصویر پیدا نشد.');
  const row = await dbGet('SELECT mime, data, filename, size FROM media WHERE id = ? LIMIT 1', [id]);
  if (!row) throw new HttpError(404, 'تصویر پیدا نشد.');
  let buffer;
  if (Buffer.isBuffer(row.data)) buffer = row.data;
  else if (row.data instanceof ArrayBuffer) buffer = Buffer.from(row.data);
  else if (ArrayBuffer.isView(row.data)) buffer = Buffer.from(row.data.buffer, row.data.byteOffset, row.data.byteLength);
  else buffer = Buffer.from(row.data || '');
  res.setHeader('Content-Type', row.mime || 'application/octet-stream');
  res.setHeader('Content-Length', String(buffer.length));
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(row.filename || `image-${id}`)}`);
  res.end(buffer);
}));

app.get('/sitemap.xml', asyncHandler(async (req, res) => {
  await promoteScheduledContent();
  const xml = await renderSitemapXml(req);
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.send(xml);
}));

app.get('/robots.txt', (req, res) => {
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.send(renderRobotsTxt(req));
});

/* --------------------------------------------------------------------------
   Admin API (all protected, CSRF enforced for mutations)
   -------------------------------------------------------------------------- */

app.get('/api/admin/integrations/google/callback', googleCallbackHandler);

app.use('/api/admin', requireAuth, requireCsrf);
app.use('/api/admin/ai', aiRouter);
app.use('/api/admin/seo', seoRouter);
app.use('/api/admin/reservations', reservationsAdminRouter);
app.use('/api/admin', contentRouter);
app.use('/api/admin', adminRouter);

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'مسیر API پیدا نشد.' });
});

/* --------------------------------------------------------------------------
   Redirects stored in the database (301/302)
   -------------------------------------------------------------------------- */

app.use(asyncHandler(async (req, res, next) => {
  if (!['GET', 'HEAD'].includes(req.method)) return next();
  if (req.path.startsWith('/api') || req.path.startsWith('/admin') || req.path.startsWith('/media')) return next();
  if (/\.(css|js|svg|png|jpe?g|webp|gif|ico|woff2?|txt|xml)$/i.test(req.path)) return next();
  const redirect = await dbGet('SELECT to_path, status_code FROM redirects WHERE from_path = ? AND active = 1 LIMIT 1', [req.path]);
  if (!redirect) return next();
  res.redirect(Number(redirect.status_code) === 302 ? 302 : 301, redirect.to_path);
}));

/* --------------------------------------------------------------------------
   Static assets (allow-list; server code and database are not exposed)
   -------------------------------------------------------------------------- */

for (const [route, dir, maxAge] of [
  ['/images', path.join(ROOT_DIR, 'images'), '7d'],
  ['/fonts', path.join(ROOT_DIR, 'fonts'), '30d'],
  ['/assets', path.join(ROOT_DIR, 'assets'), '7d']
]) {
  app.use(route, express.static(dir, { maxAge, fallthrough: true, index: false, dotfiles: 'ignore' }));
}

for (const file of ['styles.css', 'pages.css', 'script.js', 'public-cms.js', 'favicon.svg']) {
  app.get(`/${file}`, (_req, res) => {
    res.sendFile(path.join(ROOT_DIR, file), { maxAge: IS_PRODUCTION ? '1h' : 0 });
  });
}

app.use('/admin', express.static(ADMIN_DIR, {
  index: 'index.html',
  dotfiles: 'ignore',
  etag: true,
  maxAge: 0
}));

/* --------------------------------------------------------------------------
   Public website
   -------------------------------------------------------------------------- */

app.get('/', asyncHandler(async (req, res, next) => {
  await promoteScheduledContent();
  const home = await getHomePage();
  if (!home) return next();
  const site = await getSiteSettings();
  const seo = (await getSeoMeta('page', home.id)) || {
    title: site.defaultSeoTitle,
    description: site.defaultSeoDescription,
    canonical_url: '/',
    og_title: site.defaultSeoTitle,
    og_description: site.defaultSeoDescription,
    og_image: site.defaultOgImage,
    robots_index: 1,
    robots_follow: 1
  };
  let content = {};
  try { content = JSON.parse(home.content_json || '{}'); } catch { content = {}; }
  const html = renderHomeDocument(req, site, content, seo);
  res.setHeader('Cache-Control', 'no-store');
  res.type('html').send(html);
}));

app.get('/p/:slug', asyncHandler(async (req, res, next) => {
  await promoteScheduledContent();
  const page = await getCustomPageBySlug(req.params.slug);
  if (!page) return next();
  const html = await renderCustomPage(req, page);
  res.setHeader('Cache-Control', 'no-store');
  res.type('html').send(html);
}));

app.get('/blog', asyncHandler(async (req, res) => {
  await promoteScheduledContent();
  const html = await renderBlogIndex(req);
  res.setHeader('Cache-Control', 'no-store');
  res.type('html').send(html);
}));

app.get('/blog/category/:slug', asyncHandler(async (req, res, next) => {
  const category = await dbGet('SELECT id FROM categories WHERE slug = ? LIMIT 1', [req.params.slug]);
  if (!category) return next();
  const html = await renderBlogIndex(req, { categorySlug: req.params.slug });
  res.setHeader('Cache-Control', 'no-store');
  res.type('html').send(html);
}));

app.get('/blog/tag/:slug', asyncHandler(async (req, res, next) => {
  const tag = await dbGet('SELECT id FROM tags WHERE slug = ? LIMIT 1', [req.params.slug]);
  if (!tag) return next();
  const html = await renderBlogIndex(req, { tagSlug: req.params.slug });
  res.setHeader('Cache-Control', 'no-store');
  res.type('html').send(html);
}));

app.get('/blog/:slug', asyncHandler(async (req, res, next) => {
  await promoteScheduledContent();
  const post = await getPublishedPostBySlug(req.params.slug);
  if (!post) return next();
  const html = await renderPostPage(req, post);
  res.setHeader('Cache-Control', 'no-store');
  res.type('html').send(html);
}));

/* --------------------------------------------------------------------------
   404 and error handling
   -------------------------------------------------------------------------- */

app.use(asyncHandler(async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.status(404).json({ error: 'مسیر پیدا نشد.' });
  try {
    const html = await renderNotFound(req);
    res.status(404).type('html').send(html);
  } catch {
    res.status(404).type('text').send('صفحه پیدا نشد.');
  }
}));

app.use((error, req, res, _next) => {
  if (res.headersSent) return;
  let status = Number(error.status) || 500;
  let message = error.message || 'خطای غیرمنتظره‌ای در سرور رخ داد.';
  if (error.code === 'LIMIT_FILE_SIZE') {
    status = 413;
    message = 'حجم تصویر بیش از حد مجاز (۸ مگابایت) است.';
  } else if (error.type === 'entity.parse.failed') {
    status = 400;
    message = 'بدنه درخواست JSON معتبر نیست.';
  } else if (error.code === 'SQLITE_CONSTRAINT' || error.code === 'SQLITE_CONSTRAINT_UNIQUE') {
    status = 409;
    message = 'این مقدار قبلاً ثبت شده است.';
  }

  if (status >= 500) console.error(`[${nowIso()}] ${req.method} ${req.originalUrl}:`, error);
  const wantsJson = req.path.startsWith('/api/') || req.xhr || (req.get('accept') || '').includes('application/json');
  if (wantsJson) {
    res.status(status).json({ error: message, ...(error.details ? { details: error.details } : {}) });
  } else {
    res.status(status).type('text/plain; charset=utf-8').send(message);
  }
});

/* --------------------------------------------------------------------------
   Start
   -------------------------------------------------------------------------- */

async function start() {
  await initDb();
  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`FlowSee Workspace running on http://localhost:${PORT}`);
    console.log(`Admin dashboard: http://localhost:${PORT}/admin`);
  });

  const shutdown = (signal) => {
    console.log(`${signal} received, shutting down...`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 8000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

start().catch((error) => {
  console.error('Server failed to start:', error);
  process.exit(1);
});
