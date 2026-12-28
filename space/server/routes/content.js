import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import multer from 'multer';
import { dbAll, dbGet, dbRun, getSetting, nowIso, promoteScheduledContent, withTransaction } from '../db.js';
import { ROOT_DIR, UPLOAD_MAX_BYTES } from '../config.js';
import {
  asyncHandler,
  audit,
  HttpError,
  isIsoDate,
  limitText,
  requireAdmin,
  requireAuth,
  safeMediaUrl,
  sanitizeRichHtml,
  slugify,
  isValidSlug,
  stripHtml
} from '../security.js';
import {
  defaultSeoForEntity,
  getSeoMeta,
  publicPathForEntity,
  upsertSeoMeta
} from '../seo.js';
import { renderPreviewPage, getSiteSettings } from '../render.js';
import { buildHomeHead } from '../seo.js';

const router = express.Router();
router.use(requireAuth);

const PAGE_TYPES = new Set(['page', 'post']);
const PAGE_STATUSES = new Set(['draft', 'published', 'scheduled']);

/* --------------------------------------------------------------------------
   Helpers
   -------------------------------------------------------------------------- */

function parseJson(value, fallback = {}) {
  try {
    const parsed = JSON.parse(value || '{}');
    return parsed && typeof parsed === 'object' ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function assertId(value, name = 'شناسه') {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, `${name} نامعتبر است.`);
  return id;
}

async function ensureUniqueSlug(type, slug, excludeId = null) {
  const row = await dbGet(
    `SELECT id FROM pages WHERE type = ? AND slug = ? ${excludeId ? 'AND id != ?' : ''} LIMIT 1`,
    excludeId ? [type, slug, excludeId] : [type, slug]
  );
  if (row) throw new HttpError(409, 'این اسلاگ قبلاً برای محتوای دیگری استفاده شده است.');
}

function validateHomeContent(content) {
  if (!content || typeof content !== 'object' || Array.isArray(content)) {
    throw new HttpError(400, 'ساختار محتوای صفحه اصلی نامعتبر است.');
  }
  const required = [
    ['home', 'title'], ['home', 'lead'], ['about', 'title'], ['about', 'lead'],
    ['workspace', 'title'], ['workspace', 'lead'], ['gallery', 'title'], ['gallery', 'lead'],
    ['membership', 'title'], ['membership', 'lead']
  ];
  for (const [section, key] of required) {
    if (!content[section] || typeof content[section][key] !== 'string' || !content[section][key].trim()) {
      throw new HttpError(400, `فیلد ${section}.${key} در محتوای صفحه اصلی الزامی است.`);
    }
  }
  if (!Array.isArray(content.about.principles) || content.about.principles.length < 1) {
    throw new HttpError(400, 'حداقل یک مزیت در بخش «چرا فلوسی» لازم است.');
  }
  if (!Array.isArray(content.gallery.items) || content.gallery.items.length < 1) {
    throw new HttpError(400, 'حداقل یک تصویر برای گالری لازم است.');
  }
  if (!content.workspace.tiles || !content.workspace.tiles.main || !content.workspace.tiles.meeting || !content.workspace.tiles.office) {
    throw new HttpError(400, 'سه کارت فضاها (سالن اصلی، اتاق جلسه، دفتر اختصاصی) باید کامل باشند.');
  }
  if (!Array.isArray(content.workspace.facilities?.groups)) {
    throw new HttpError(400, 'گروه‌های امکانات نامعتبر است.');
  }
  if (!content.membership.plans?.seat || !content.membership.plans?.meeting || !content.membership.plans?.monthly) {
    throw new HttpError(400, 'هر سه طرح عضویت باید در محتوا وجود داشته باشند.');
  }
  if (JSON.stringify(content).length > 250000) throw new HttpError(413, 'حجم محتوای صفحه اصلی بیش از حد مجاز است.');
  return content;
}

function normalizeStatusInput(input, existing = null) {
  const status = input.status ?? existing?.status ?? 'draft';
  if (!PAGE_STATUSES.has(status)) throw new HttpError(400, 'وضعیت انتشار نامعتبر است.');
  let scheduledAt = input.scheduled_at !== undefined ? input.scheduled_at : existing?.scheduled_at || null;
  if (status === 'scheduled') {
    if (!scheduledAt || !isIsoDate(scheduledAt)) throw new HttpError(400, 'برای انتشار زمان‌بندی‌شده، تاریخ و ساعت معتبر وارد کنید.');
    scheduledAt = new Date(scheduledAt).toISOString();
  } else if (scheduledAt && !isIsoDate(scheduledAt)) {
    throw new HttpError(400, 'تاریخ انتشار زمان‌بندی‌شده معتبر نیست.');
  }
  let publishedAt = input.published_at !== undefined ? input.published_at : existing?.published_at || null;
  if (publishedAt && !isIsoDate(publishedAt)) throw new HttpError(400, 'تاریخ انتشار معتبر نیست.');
  if (status === 'published' && !publishedAt) publishedAt = nowIso();
  if (status === 'scheduled') publishedAt = input.published_at ? new Date(input.published_at).toISOString() : null;
  return { status, scheduledAt: scheduledAt ? new Date(scheduledAt).toISOString() : null, publishedAt: publishedAt ? new Date(publishedAt).toISOString() : null };
}

async function getFullPage(id) {
  const row = await dbGet(
    `SELECT p.*, u.name AS author_name, c.name AS category_name, c.slug AS category_slug,
            m.alt AS featured_alt, m.filename AS featured_filename, m.mime AS featured_mime
     FROM pages p
     LEFT JOIN users u ON u.id = p.author_id
     LEFT JOIN categories c ON c.id = p.category_id
     LEFT JOIN media m ON m.id = p.featured_image_id
     WHERE p.id = ? LIMIT 1`,
    [id]
  );
  if (!row) return null;
  const [seo, tags, relatedRow] = await Promise.all([
    getSeoMeta(row.type, row.id),
    row.type === 'post' ? dbAll('SELECT t.id, t.name, t.slug FROM post_tags pt JOIN tags t ON t.id = pt.tag_id WHERE pt.post_id = ?', [row.id]) : [],
    row.type === 'post' ? dbAll('SELECT related_id FROM post_related WHERE post_id = ?', [row.id]) : []
  ]);
  const siteSettings = await getSiteSettings();
  const seoDefaults = await getSetting('seo.defaults', {});
  return {
    ...row,
    publicPath: publicPathForEntity(row),
    content: parseJson(row.content_json, {}),
    content_json: undefined,
    seo: seo || defaultSeoForEntity(row, siteSettings, seoDefaults),
    tags,
    related_post_ids: relatedRow.map((item) => Number(item.related_id))
  };
}

async function savePostRelations(helpers, postId, tagIds = [], tagNames = [], relatedIds = []) {
  await helpers.run('DELETE FROM post_tags WHERE post_id = ?', [postId]);
  const finalTagIds = new Set();

  for (const rawId of Array.isArray(tagIds) ? tagIds : []) {
    const id = Number(rawId);
    if (Number.isInteger(id) && id > 0) {
      const tag = await helpers.get('SELECT id FROM tags WHERE id = ?', [id]);
      if (tag) finalTagIds.add(Number(tag.id));
    }
  }
  for (const rawName of Array.isArray(tagNames) ? tagNames : []) {
    const name = limitText(rawName, 60);
    if (!name) continue;
    const slug = slugify(name, 80);
    if (!slug) continue;
    await helpers.run('INSERT OR IGNORE INTO tags (name, slug, created_at) VALUES (?, ?, ?)', [name, slug, nowIso()]);
    const tag = await helpers.get('SELECT id FROM tags WHERE slug = ?', [slug]);
    if (tag) finalTagIds.add(Number(tag.id));
  }
  for (const tagId of finalTagIds) {
    await helpers.run('INSERT OR IGNORE INTO post_tags (post_id, tag_id) VALUES (?, ?)', [postId, tagId]);
  }

  await helpers.run('DELETE FROM post_related WHERE post_id = ?', [postId]);
  for (const rawId of Array.isArray(relatedIds) ? relatedIds : []) {
    const id = Number(rawId);
    if (!Number.isInteger(id) || id <= 0 || id === Number(postId)) continue;
    const exists = await helpers.get("SELECT id FROM pages WHERE id = ? AND type = 'post'", [id]);
    if (exists) await helpers.run('INSERT OR IGNORE INTO post_related (post_id, related_id) VALUES (?, ?)', [postId, id]);
  }
}

function sanitizeSeoInput(input = {}) {
  const out = {};
  const fields = ['title', 'description', 'focus_keyword', 'secondary_keywords', 'canonical_url', 'og_title', 'og_description', 'og_image', 'robots_index', 'robots_follow', 'structured_data'];
  for (const field of fields) {
    if (input[field] !== undefined) out[field] = input[field];
  }
  return out;
}

/* --------------------------------------------------------------------------
   List & detail
   -------------------------------------------------------------------------- */

router.get('/pages', asyncHandler(async (req, res) => {
  await promoteScheduledContent();
  const type = PAGE_TYPES.has(req.query.type) ? req.query.type : null;
  const status = PAGE_STATUSES.has(req.query.status) ? req.query.status : null;
  const search = limitText(req.query.search || '', 100);
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
  const clauses = [];
  const args = [];
  if (type) { clauses.push('p.type = ?'); args.push(type); }
  if (status) { clauses.push('p.status = ?'); args.push(status); }
  if (search) {
    clauses.push('(p.title LIKE ? OR p.slug LIKE ? OR p.excerpt LIKE ?)');
    const term = `%${search}%`;
    args.push(term, term, term);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const total = await dbGet(`SELECT COUNT(*) AS count FROM pages p ${where}`, args);
  const rows = await dbAll(
    `SELECT p.id, p.type, p.template, p.title, p.slug, p.status, p.excerpt, p.featured_image_id,
            p.category_id, p.author_id, p.published_at, p.scheduled_at, p.created_at, p.updated_at,
            u.name AS author_name, c.name AS category_name, m.alt AS featured_alt,
            s.title AS seo_title, s.description AS seo_description, s.robots_index AS seo_robots_index
     FROM pages p
     LEFT JOIN users u ON u.id = p.author_id
     LEFT JOIN categories c ON c.id = p.category_id
     LEFT JOIN media m ON m.id = p.featured_image_id
     LEFT JOIN seo_meta s ON s.entity_type = p.type AND s.entity_id = p.id
     ${where}
     ORDER BY CASE WHEN p.template = 'home' THEN 0 ELSE 1 END, p.updated_at DESC
     LIMIT ? OFFSET ?`,
    [...args, limit, (page - 1) * limit]
  );
  const items = rows.map((row) => ({ ...row, publicPath: publicPathForEntity(row) }));
  const counts = await dbAll(`SELECT type, status, COUNT(*) AS count FROM pages GROUP BY type, status`);
  const summary = { pagesPublished: 0, pagesDraft: 0, pagesScheduled: 0, postsPublished: 0, postsDraft: 0, postsScheduled: 0 };
  for (const row of counts) {
    const key = `${row.type === 'page' ? 'pages' : 'posts'}${row.status === 'published' ? 'Published' : row.status === 'draft' ? 'Draft' : 'Scheduled'}`;
    if (key in summary) summary[key] = Number(row.count);
  }
  res.json({ items, total: Number(total.count), page, limit, summary });
}));

router.get('/pages/:id', asyncHandler(async (req, res) => {
  const id = assertId(req.params.id);
  const page = await getFullPage(id);
  if (!page) throw new HttpError(404, 'صفحه یا مقاله پیدا نشد.');
  const siteSettings = await getSiteSettings();
  res.json({ page, siteSettings });
}));

/* --------------------------------------------------------------------------
   Preview (unsaved content)
   -------------------------------------------------------------------------- */

function replaceMarkers(template, head, payload) {
  const bootstrap = `<script>window.__FLOWSEE_SITE__ = ${JSON.stringify(payload.site).replace(/</g, '\\u003c')}; window.__FLOWSEE_CONTENT__ = ${JSON.stringify(payload.content).replace(/</g, '\\u003c')}; window.__FLOWSEE_PLANS__ = ${JSON.stringify(payload.plans).replace(/</g, '\\u003c')};</script>`;
  let html = template;
  if (/<!--\s*SEO_START\s*-->[\s\S]*?<!--\s*SEO_END\s*-->/i.test(html)) {
    html = html.replace(/<!--\s*SEO_START\s*-->[\s\S]*?<!--\s*SEO_END\s*-->/i, `<!-- SEO_START -->\n  ${head}\n  <!-- SEO_END -->`);
  } else {
    html = html.replace('</head>', `  ${head}\n</head>`);
  }
  if (/<!--\s*CMS_BOOTSTRAP\s*-->/i.test(html)) {
    html = html.replace(/<!--\s*CMS_BOOTSTRAP\s*-->/i, bootstrap);
  } else {
    html = html.replace('</body>', `${bootstrap}\n</body>`);
  }
  return html;
}

function renderHomeDocument(req, settings, content, seo) {
  const template = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
  const head = buildHomeHead(req, settings, seo);
  const withBase = template.replace('<head>', '<head>\n  <base href="/space/">');
  return replaceMarkers(withBase, head, { site: settings, content, plans: content.membership?.plans || {} });
}

router.post('/pages/preview', asyncHandler(async (req, res) => {
  const body = req.body || {};
  const template = body.template === 'home' ? 'home' : body.type === 'post' ? 'post' : 'custom';
  const settings = await getSiteSettings();
  if (template === 'home') {
    const existing = await dbGet("SELECT content_json FROM pages WHERE type = 'page' AND template = 'home' LIMIT 1");
    const content = body.content && typeof body.content === 'object' ? body.content : parseJson(existing?.content_json, {});
    const seo = { ...(await getSetting('seo.defaults', {})), ...(body.seo || {}) };
    return res.json({ html: renderHomeDocument(req, settings, content, seo) });
  }
  const title = limitText(body.title || 'بدون عنوان', 200);
  const excerpt = limitText(body.excerpt || '', 500);
  const html = sanitizeRichHtml(body.content_html || '');
  const seo = {
    title: limitText(body.seo?.title || `${title} | ${settings.brandFa}`, 200),
    description: limitText(body.seo?.description || excerpt || settings.defaultSeoDescription, 500),
    canonical_url: body.seo?.canonical_url || '',
    og_title: body.seo?.og_title || '',
    og_description: body.seo?.og_description || '',
    og_image: body.seo?.og_image || '',
    robots_index: 1,
    robots_follow: 1
  };
  const document = await renderPreviewPage(req, {
    entityType: body.type === 'post' ? 'post' : 'page',
    template,
    title,
    excerpt,
    html,
    seo,
    settings
  });
  res.json({ html: document });
}));

/* --------------------------------------------------------------------------
   Create / update / publish / delete
   -------------------------------------------------------------------------- */

router.post('/pages', asyncHandler(async (req, res) => {
  const body = req.body || {};
  const type = body.type === 'post' ? 'post' : 'page';
  const template = type === 'post' ? 'post' : body.template === 'home' ? 'home' : 'custom';
  if (template === 'home') throw new HttpError(400, 'صفحه اصلی از قبل وجود دارد و قابل ایجاد دوباره نیست.');

  const title = limitText(body.title, 200);
  if (title.length < 2) throw new HttpError(400, 'عنوان را وارد کنید.');

  let slug = limitText(body.slug || '', 100);
  slug = slug ? slugify(slug) : slugify(title);
  if (!slug || !isValidSlug(slug)) throw new HttpError(400, 'اسلاگ معتبر وارد کنید (حروف، اعداد و خط تیره).');
  await ensureUniqueSlug(type, slug);

  const excerpt = limitText(body.excerpt || '', 500);
  let html = '';
  if (type !== 'post' && template !== 'custom') html = '';
  else html = sanitizeRichHtml(body.content_html || '');
  const contentJson = JSON.stringify({ html });
  const statusInfo = normalizeStatusInput(body, null);
  const featuredImageId = body.featured_image_id ? assertId(body.featured_image_id, 'تصویر شاخص') : null;
  if (featuredImageId) {
    const media = await dbGet('SELECT id FROM media WHERE id = ?', [featuredImageId]);
    if (!media) throw new HttpError(400, 'تصویر شاخص انتخاب‌شده پیدا نشد.');
  }
  let categoryId = type === 'post' && body.category_id ? assertId(body.category_id, 'دسته‌بندی') : null;
  if (categoryId) {
    const category = await dbGet('SELECT id FROM categories WHERE id = ?', [categoryId]);
    if (!category) throw new HttpError(400, 'دسته‌بندی انتخاب‌شده پیدا نشد.');
  }
  const now = nowIso();

  const id = await withTransaction(async (tx) => {
    const result = await tx.run(
      `INSERT INTO pages (type, template, title, slug, status, content_json, excerpt, featured_image_id, category_id, author_id, updated_by, published_at, scheduled_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [type, template, title, slug, statusInfo.status, contentJson, excerpt, featuredImageId, categoryId, req.user.id, req.user.id, statusInfo.publishedAt, statusInfo.scheduledAt, now, now]
    );
    const pageId = result.lastId;
    const siteSettings = await getSiteSettings();
    const defaults = await getSetting('seo.defaults', {});
    const baseSeo = defaultSeoForEntity({ id: pageId, type, template, title, slug, excerpt }, siteSettings, defaults);
    const seoInput = { ...baseSeo, ...sanitizeSeoInput(body.seo || {}) };
    await upsertSeoMeta(type, pageId, seoInput, tx);
    if (type === 'post') await savePostRelations(tx, pageId, body.tag_ids, body.tags, body.related_post_ids);
    return pageId;
  });

  const page = await getFullPage(id);
  await audit(req, type === 'post' ? 'post.created' : 'page.created', type, id, { title, status: statusInfo.status });
  res.status(201).json({ page });
}));

router.patch('/pages/:id', asyncHandler(async (req, res) => {
  const id = assertId(req.params.id);
  const existing = await dbGet('SELECT * FROM pages WHERE id = ?', [id]);
  if (!existing) throw new HttpError(404, 'صفحه یا مقاله پیدا نشد.');
  const body = req.body || {};
  const isHome = existing.template === 'home';
  const isPost = existing.type === 'post';

  const nextTitle = body.title !== undefined ? limitText(body.title, 200) : existing.title;
  if (nextTitle.length < 2) throw new HttpError(400, 'عنوان را وارد کنید.');

  let nextSlug = existing.slug;
  if (!isHome) {
    const requested = body.slug !== undefined ? limitText(body.slug, 100) : existing.slug;
    nextSlug = slugify(requested || nextTitle);
    if (!nextSlug || !isValidSlug(nextSlug)) throw new HttpError(400, 'اسلاگ معتبر وارد کنید.');
    if (nextSlug !== existing.slug) await ensureUniqueSlug(existing.type, nextSlug, id);
  }

  let nextContentJson = existing.content_json;
  if (isHome) {
    if (body.content !== undefined) {
      validateHomeContent(body.content);
      nextContentJson = JSON.stringify(body.content);
    }
  } else if (body.content_html !== undefined || body.content !== undefined) {
    const html = sanitizeRichHtml(body.content_html ?? body.content?.html ?? '');
    nextContentJson = JSON.stringify({ html });
  }

  const nextExcerpt = body.excerpt !== undefined ? limitText(body.excerpt, 500) : existing.excerpt;
  const statusInfo = normalizeStatusInput(body, existing);

  const updates = [
    'title = ?', 'slug = ?', 'status = ?', 'content_json = ?', 'excerpt = ?',
    'published_at = ?', 'scheduled_at = ?', 'updated_by = ?', 'updated_at = ?'
  ];
  const args = [nextTitle, nextSlug, statusInfo.status, nextContentJson, nextExcerpt, statusInfo.publishedAt, statusInfo.scheduledAt, req.user.id, nowIso()];

  if (body.featured_image_id !== undefined) {
    const mediaId = body.featured_image_id ? assertId(body.featured_image_id, 'تصویر شاخص') : null;
    if (mediaId) {
      const media = await dbGet('SELECT id FROM media WHERE id = ?', [mediaId]);
      if (!media) throw new HttpError(400, 'تصویر شاخص پیدا نشد.');
    }
    updates.push('featured_image_id = ?');
    args.push(mediaId);
  }
  if (isPost && body.category_id !== undefined) {
    const categoryId = body.category_id ? assertId(body.category_id, 'دسته‌بندی') : null;
    if (categoryId) {
      const category = await dbGet('SELECT id FROM categories WHERE id = ?', [categoryId]);
      if (!category) throw new HttpError(400, 'دسته‌بندی پیدا نشد.');
    }
    updates.push('category_id = ?');
    args.push(categoryId);
  }

  args.push(id);
  await withTransaction(async (tx) => {
    await tx.run(`UPDATE pages SET ${updates.join(', ')} WHERE id = ?`, args);
    if (body.seo && typeof body.seo === 'object') {
      await upsertSeoMeta(existing.type, id, sanitizeSeoInput(body.seo), tx);
    }
    if (isPost && (body.tag_ids !== undefined || body.tags !== undefined)) {
      const [currentTags, currentRelated] = await Promise.all([
        tx.all('SELECT tag_id FROM post_tags WHERE post_id = ?', [id]),
        tx.all('SELECT related_id FROM post_related WHERE post_id = ?', [id])
      ]);
      const tagIds = body.tag_ids !== undefined ? body.tag_ids : currentTags.map((t) => t.tag_id);
      const related = body.related_post_ids !== undefined ? body.related_post_ids : currentRelated.map((r) => r.related_id);
      await savePostRelations(tx, id, tagIds, body.tags || [], related);
    } else if (isPost && body.related_post_ids !== undefined) {
      const currentTags = await tx.all('SELECT tag_id FROM post_tags WHERE post_id = ?', [id]);
      await savePostRelations(tx, id, currentTags.map((t) => t.tag_id), [], body.related_post_ids);
    }
  });

  const page = await getFullPage(id);
  const statusEvent = statusInfo.status !== existing.status ? { from: existing.status, to: statusInfo.status } : null;
  await audit(req, isPost ? 'post.updated' : 'page.updated', existing.type, id, {
    title: nextTitle,
    statusChanged: statusEvent
  });
  res.json({ page });
}));

router.delete('/pages/:id', asyncHandler(async (req, res) => {
  const id = assertId(req.params.id);
  const existing = await dbGet('SELECT * FROM pages WHERE id = ?', [id]);
  if (!existing) throw new HttpError(404, 'صفحه یا مقاله پیدا نشد.');
  if (existing.template === 'home') throw new HttpError(400, 'صفحه اصلی قابل حذف نیست.');
  if (existing.type === 'post' && req.user.role !== 'admin') {
    // Editors can delete drafts only; published posts need an admin.
    if (existing.status === 'published') throw new HttpError(403, 'حذف مقاله منتشرشده فقط توسط مدیر کل امکان‌پذیر است.');
  }
  await withTransaction(async (tx) => {
    await tx.run('DELETE FROM post_tags WHERE post_id = ?', [id]);
    await tx.run('DELETE FROM post_related WHERE post_id = ? OR related_id = ?', [id, id]);
    await tx.run('DELETE FROM seo_meta WHERE entity_type = ? AND entity_id = ?', [existing.type, id]);
    await tx.run('DELETE FROM pages WHERE id = ?', [id]);
  });
  await audit(req, existing.type === 'post' ? 'post.deleted' : 'page.deleted', existing.type, id, { title: existing.title });
  res.json({ ok: true });
}));

/* --------------------------------------------------------------------------
   Categories and tags
   -------------------------------------------------------------------------- */

router.get('/categories', asyncHandler(async (_req, res) => {
  const rows = await dbAll(
    `SELECT c.*, (SELECT COUNT(*) FROM pages p WHERE p.category_id = c.id) AS post_count
     FROM categories c ORDER BY c.name COLLATE NOCASE`
  );
  res.json({ items: rows });
}));

router.post('/categories', asyncHandler(async (req, res) => {
  const name = limitText(req.body?.name, 80);
  if (name.length < 2) throw new HttpError(400, 'نام دسته‌بندی را وارد کنید.');
  const slug = slugify(req.body?.slug || name, 80);
  if (!slug) throw new HttpError(400, 'اسلاگ دسته‌بندی معتبر نیست.');
  const exists = await dbGet('SELECT id FROM categories WHERE slug = ?', [slug]);
  if (exists) throw new HttpError(409, 'دسته‌بندی با این اسلاگ قبلاً وجود دارد.');
  const result = await dbRun(
    'INSERT INTO categories (name, slug, description, created_at) VALUES (?, ?, ?, ?)',
    [name, slug, limitText(req.body?.description || '', 300), nowIso()]
  );
  await audit(req, 'category.created', 'category', result.lastId, { name });
  res.status(201).json({ category: await dbGet('SELECT * FROM categories WHERE id = ?', [result.lastId]) });
}));

router.patch('/categories/:id', asyncHandler(async (req, res) => {
  const id = assertId(req.params.id);
  const existing = await dbGet('SELECT * FROM categories WHERE id = ?', [id]);
  if (!existing) throw new HttpError(404, 'دسته‌بندی پیدا نشد.');
  const name = req.body?.name !== undefined ? limitText(req.body.name, 80) : existing.name;
  if (name.length < 2) throw new HttpError(400, 'نام دسته‌بندی را وارد کنید.');
  const slug = req.body?.slug !== undefined ? slugify(req.body.slug, 80) : existing.slug;
  if (!slug) throw new HttpError(400, 'اسلاگ معتبر نیست.');
  const clash = await dbGet('SELECT id FROM categories WHERE slug = ? AND id != ?', [slug, id]);
  if (clash) throw new HttpError(409, 'این اسلاگ قبلاً استفاده شده است.');
  const description = req.body?.description !== undefined ? limitText(req.body.description, 300) : existing.description;
  await dbRun('UPDATE categories SET name = ?, slug = ?, description = ? WHERE id = ?', [name, slug, description, id]);
  await audit(req, 'category.updated', 'category', id, { name });
  res.json({ category: await dbGet('SELECT * FROM categories WHERE id = ?', [id]) });
}));

router.delete('/categories/:id', asyncHandler(async (req, res) => {
  const id = assertId(req.params.id);
  const existing = await dbGet('SELECT * FROM categories WHERE id = ?', [id]);
  if (!existing) throw new HttpError(404, 'دسته‌بندی پیدا نشد.');
  await withTransaction(async (tx) => {
    await tx.run('UPDATE pages SET category_id = NULL WHERE category_id = ?', [id]);
    await tx.run('DELETE FROM categories WHERE id = ?', [id]);
  });
  await audit(req, 'category.deleted', 'category', id, { name: existing.name });
  res.json({ ok: true });
}));

router.get('/tags', asyncHandler(async (_req, res) => {
  const rows = await dbAll(
    `SELECT t.*, (SELECT COUNT(*) FROM post_tags pt WHERE pt.tag_id = t.id) AS post_count
     FROM tags t ORDER BY t.name COLLATE NOCASE`
  );
  res.json({ items: rows });
}));

router.post('/tags', asyncHandler(async (req, res) => {
  const name = limitText(req.body?.name, 60);
  if (name.length < 2) throw new HttpError(400, 'نام برچسب را وارد کنید.');
  const slug = slugify(req.body?.slug || name, 80);
  if (!slug) throw new HttpError(400, 'اسلاگ برچسب معتبر نیست.');
  const existing = await dbGet('SELECT * FROM tags WHERE slug = ?', [slug]);
  if (existing) return res.json({ tag: existing });
  const result = await dbRun('INSERT INTO tags (name, slug, created_at) VALUES (?, ?, ?)', [name, slug, nowIso()]);
  await audit(req, 'tag.created', 'tag', result.lastId, { name });
  res.status(201).json({ tag: await dbGet('SELECT * FROM tags WHERE id = ?', [result.lastId]) });
}));

router.delete('/tags/:id', asyncHandler(async (req, res) => {
  const id = assertId(req.params.id);
  const existing = await dbGet('SELECT * FROM tags WHERE id = ?', [id]);
  if (!existing) throw new HttpError(404, 'برچسب پیدا نشد.');
  await withTransaction(async (tx) => {
    await tx.run('DELETE FROM post_tags WHERE tag_id = ?', [id]);
    await tx.run('DELETE FROM tags WHERE id = ?', [id]);
  });
  await audit(req, 'tag.deleted', 'tag', id, { name: existing.name });
  res.json({ ok: true });
}));

/* --------------------------------------------------------------------------
   Media library (stored in the database for durable deployments)
   -------------------------------------------------------------------------- */

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: UPLOAD_MAX_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    if (!allowed.includes(file.mimetype)) return cb(new HttpError(400, 'فقط تصاویر JPG، PNG، WebP و GIF مجاز هستند.'));
    cb(null, true);
  }
});

function detectImageMime(buffer) {
  if (!buffer || buffer.length < 12) return '';
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buffer.subarray(0, 4).toString('ascii') === 'GIF8') return 'image/gif';
  if (buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  return '';
}

router.get('/media', asyncHandler(async (req, res) => {
  const search = limitText(req.query.search || '', 100);
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(60, Math.max(1, Number(req.query.limit) || 30));
  const where = search ? 'WHERE filename LIKE ? OR title LIKE ? OR alt LIKE ?' : '';
  const args = search ? [`%${search}%`, `%${search}%`, `%${search}%`] : [];
  const total = await dbGet(`SELECT COUNT(*) AS count FROM media ${where}`, args);
  const rows = await dbAll(
    `SELECT id, filename, mime, size, alt, title, uploaded_by, created_at FROM media ${where} ORDER BY id DESC LIMIT ? OFFSET ?`,
    [...args, limit, (page - 1) * limit]
  );
  res.json({
    items: rows.map((row) => ({ ...row, url: `/media/${row.id}` })),
    total: Number(total.count), page, limit, maxBytes: UPLOAD_MAX_BYTES
  });
}));

router.post('/media', upload.single('file'), asyncHandler(async (req, res) => {
  if (!req.file) throw new HttpError(400, 'فایل تصویر را انتخاب کنید.');
  const realMime = detectImageMime(req.file.buffer);
  if (!realMime) throw new HttpError(400, 'فایل انتخاب‌شده یک تصویر معتبر JPG، PNG، WebP یا GIF نیست.');
  const inserted = await dbRun(
    'INSERT INTO media (filename, mime, size, data, alt, title, uploaded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [
      limitText(req.file.originalname || 'image', 180) || 'image',
      realMime,
      req.file.size,
      req.file.buffer,
      limitText(req.body?.alt || '', 300),
      limitText(req.body?.title || '', 200),
      req.user.id,
      nowIso()
    ]
  );
  const row = await dbGet('SELECT id, filename, mime, size, alt, title, uploaded_by, created_at FROM media WHERE id = ?', [inserted.lastId]);
  await audit(req, 'media.uploaded', 'media', row.id, { filename: row.filename, size: row.size });
  res.status(201).json({ media: { ...row, url: `/media/${row.id}` } });
}));

router.patch('/media/:id', asyncHandler(async (req, res) => {
  const id = assertId(req.params.id);
  const existing = await dbGet('SELECT id FROM media WHERE id = ?', [id]);
  if (!existing) throw new HttpError(404, 'فایل رسانه پیدا نشد.');
  const alt = req.body?.alt !== undefined ? limitText(req.body.alt, 300) : undefined;
  const title = req.body?.title !== undefined ? limitText(req.body.title, 200) : undefined;
  const updates = [];
  const args = [];
  if (alt !== undefined) { updates.push('alt = ?'); args.push(alt); }
  if (title !== undefined) { updates.push('title = ?'); args.push(title); }
  if (updates.length) await dbRun(`UPDATE media SET ${updates.join(', ')} WHERE id = ?`, [...args, id]);
  const row = await dbGet('SELECT id, filename, mime, size, alt, title, uploaded_by, created_at FROM media WHERE id = ?', [id]);
  res.json({ media: { ...row, url: `/media/${row.id}` } });
}));

router.delete('/media/:id', asyncHandler(async (req, res) => {
  const id = assertId(req.params.id);
  const existing = await dbGet('SELECT * FROM media WHERE id = ?', [id]);
  if (!existing) throw new HttpError(404, 'فایل رسانه پیدا نشد.');
  const usedFeatured = await dbGet('SELECT COUNT(*) AS count FROM pages WHERE featured_image_id = ?', [id]);
  const usedHtml = await dbGet("SELECT COUNT(*) AS count FROM pages WHERE content_json LIKE ?", [`%/media/${id}%`]);
  if (Number(usedFeatured?.count || 0) + Number(usedHtml?.count || 0) > 0) {
    throw new HttpError(409, 'این تصویر در محتوای صفحات استفاده شده است؛ ابتدا ارجاع‌ها را حذف یا تصویر را جایگزین کنید.');
  }
  await dbRun('DELETE FROM media WHERE id = ?', [id]);
  await audit(req, 'media.deleted', 'media', id, { filename: existing.filename });
  res.json({ ok: true });
}));

export { normalizeStatusInput, sanitizeSeoInput, parseJson, replaceMarkers, renderHomeDocument };
export default router;
