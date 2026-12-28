import express from 'express';
import { dbAll, dbGet, dbRun, getSetting, nowIso, promoteScheduledContent, setSetting } from '../db.js';
import { AI_PROVIDERS } from '../config.js';
import {
  asyncHandler,
  audit,
  encryptSecret,
  hashPassword,
  HttpError,
  limitText,
  publicUser,
  requireAdmin,
  requireAuth,
  safeMediaUrl,
  safeUrl,
  validatePassword
} from '../security.js';
import { getAiRuntimeConfig, testAiConnection } from '../ai.js';
import { runSeoAudit } from '../seo.js';
import { getSiteSettings } from '../render.js';
import {
  createGoogleAuthUrl,
  disconnectGoogle,
  getGa4Performance,
  getGscPerformance,
  getGoogleClientConfig,
  getGoogleStatus,
  handleGoogleCallback,
  setGoogleResource
} from '../google.js';

const router = express.Router();
router.use(requireAuth);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/* --------------------------------------------------------------------------
   Dashboard (real data only)
   -------------------------------------------------------------------------- */

router.get('/dashboard', asyncHandler(async (req, res) => {
  await promoteScheduledContent();
  const now = nowIso();
  const since30 = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

  const [statusRows, recentChanges, recentReservations, pendingReservations, recRows, recSummary, aiUsage, auditResult, aiConfig, googleStatus] = await Promise.all([
    dbAll('SELECT type, status, COUNT(*) AS count FROM pages GROUP BY type, status'),
    dbAll(
      `SELECT p.id, p.type, p.template, p.title, p.status, p.updated_at, u.name AS updated_by
       FROM pages p LEFT JOIN users u ON u.id = COALESCE(p.updated_by, p.author_id)
       ORDER BY p.updated_at DESC LIMIT 8`
    ),
    dbAll('SELECT * FROM reservations ORDER BY created_at DESC LIMIT 6'),
    dbGet("SELECT COUNT(*) AS count FROM reservations WHERE status = 'pending'"),
    dbAll(
      `SELECT r.id, r.entity_type, r.entity_id, r.action, r.payload_json, r.created_at,
              COALESCE(p.title, CASE WHEN r.entity_type = 'special' THEN 'وبلاگ فلوسی' END) AS entity_title
       FROM ai_recommendations r
       LEFT JOIN pages p ON p.id = r.entity_id AND p.type = r.entity_type
       WHERE r.status = 'pending' ORDER BY r.created_at DESC LIMIT 5`
    ),
    dbAll('SELECT status, COUNT(*) AS count FROM ai_recommendations GROUP BY status'),
    dbGet(
      `SELECT COUNT(*) AS calls, COALESCE(SUM(total_tokens), 0) AS tokens,
              COALESCE(SUM(CASE WHEN success = 0 THEN 1 ELSE 0 END), 0) AS errors
       FROM ai_logs WHERE created_at >= ?`,
      [since30]
    ),
    runSeoAudit({ publishedOnly: true }),
    getAiRuntimeConfig(),
    getGoogleStatus(req)
  ]);

  const counts = {
    pagesPublished: 0, pagesDraft: 0, pagesScheduled: 0,
    postsPublished: 0, postsDraft: 0, postsScheduled: 0
  };
  const contentByStatus = {
    page: { draft: 0, published: 0, scheduled: 0 },
    post: { draft: 0, published: 0, scheduled: 0 }
  };
  for (const row of statusRows) {
    if (contentByStatus[row.type] && contentByStatus[row.type][row.status] !== undefined) {
      contentByStatus[row.type][row.status] = Number(row.count);
    }
    const key = `${row.type === 'page' ? 'pages' : 'posts'}${row.status === 'published' ? 'Published' : row.status === 'draft' ? 'Draft' : 'Scheduled'}`;
    if (key in counts) counts[key] = Number(row.count);
  }

  const [gsc, ga4] = await Promise.all([
    googleStatus.gsc.connected ? getGscPerformance({ days: 28 }) : Promise.resolve({ connected: false }),
    googleStatus.ga4.connected ? getGa4Performance() : Promise.resolve({ connected: false })
  ]);

  const recCounts = { pending: 0, approved: 0, dismissed: 0 };
  for (const row of recSummary) recCounts[row.status] = Number(row.count);

  const notifications = [];
  if (auditResult.summary.issues.critical > 0) {
    notifications.push({ type: 'critical', title: 'ایرادهای مهم سئو', text: `${auditResult.summary.issues.critical} مورد مهم در بررسی سئو پیدا شده است.`, link: '#/seo' });
  }
  if (Number(pendingReservations?.count || 0) > 0) {
    notifications.push({ type: 'warning', title: 'رزروهای در انتظار بررسی', text: `${pendingReservations.count} درخواست رزرو منتظر تصمیم شماست.`, link: '#/reservations' });
  }
  if (!aiConfig.hasApiKey) {
    notifications.push({ type: 'warning', title: 'اتصال هوش مصنوعی کامل نیست', text: 'برای فعال‌شدن ابزارهای هوش مصنوعی، کلید API را در تنظیمات ذخیره کنید.', link: '#/settings/ai' });
  }
  if (!googleStatus.gsc.connected || !googleStatus.ga4.connected) {
    notifications.push({ type: 'info', title: 'اتصال گوگل', text: 'برای نمایش داده‌های واقعی جستجو و ترافیک، Search Console و Analytics را متصل کنید.', link: '#/integrations' });
  }
  if (counts.pagesScheduled + counts.postsScheduled > 0) {
    notifications.push({ type: 'info', title: 'محتوای زمان‌بندی‌شده', text: `${counts.pagesScheduled + counts.postsScheduled} مورد برای انتشار در آینده زمان‌بندی شده است.`, link: '#/pages' });
  }

  res.json({
    counts,
    contentByStatus,
    seo: {
      summary: auditResult.summary,
      topIssues: auditResult.issues.slice(0, 6)
    },
    recentChanges: recentChanges.map((row) => ({
      id: Number(row.id), type: row.type, template: row.template, title: row.title,
      status: row.status, updatedAt: row.updated_at, updatedBy: row.updated_by || ''
    })),
    recentReservations,
    pendingReservations: Number(pendingReservations?.count || 0),
    recommendations: recRows.map((row) => {
      let payload = {};
      try { payload = JSON.parse(row.payload_json || '{}'); } catch { payload = {}; }
      return { id: Number(row.id), entityType: row.entity_type, entityId: Number(row.entity_id || 0), entityTitle: row.entity_title || '', action: row.action, payload, createdAt: row.created_at };
    }),
    recommendationCounts: recCounts,
    ai: {
      configured: aiConfig.hasApiKey,
      provider: aiConfig.provider,
      model: aiConfig.model,
      keySource: aiConfig.keySource,
      usage: { calls: Number(aiUsage?.calls || 0), tokens: Number(aiUsage?.tokens || 0), errors: Number(aiUsage?.errors || 0) }
    },
    integrations: {
      googleConfigured: googleStatus.configured,
      gsc: { connected: googleStatus.gsc.connected, accountEmail: googleStatus.gsc.accountEmail, resourceName: googleStatus.gsc.resourceName },
      ga4: { connected: googleStatus.ga4.connected, accountEmail: googleStatus.ga4.accountEmail, resourceName: googleStatus.ga4.resourceName }
    },
    performance: { gsc, ga4 },
    notifications
  });
}));

/* --------------------------------------------------------------------------
   Users (admin only)
   -------------------------------------------------------------------------- */

router.get('/users', requireAdmin, asyncHandler(async (_req, res) => {
  const rows = await dbAll('SELECT * FROM users ORDER BY created_at ASC');
  res.json({ items: rows.map(publicUser) });
}));

router.post('/users', requireAdmin, asyncHandler(async (req, res) => {
  const name = limitText(req.body?.name, 80);
  const email = limitText(req.body?.email, 160).toLowerCase();
  const role = req.body?.role === 'editor' ? 'editor' : 'admin';
  if (name.length < 2) throw new HttpError(400, 'نام کاربر را وارد کنید.');
  if (!EMAIL_RE.test(email)) throw new HttpError(400, 'ایمیل معتبر وارد کنید.');
  validatePassword(String(req.body?.password ?? ''));
  const exists = await dbGet('SELECT id FROM users WHERE email = ? COLLATE NOCASE', [email]);
  if (exists) throw new HttpError(409, 'کاربری با این ایمیل قبلاً ساخته شده است.');
  const passwordHash = await hashPassword(String(req.body.password));
  const now = nowIso();
  const result = await dbRun(
    'INSERT INTO users (name, email, password_hash, role, active, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)',
    [name, email, passwordHash, role, now, now]
  );
  await audit(req, 'user.created', 'user', result.lastId, { email, role });
  res.status(201).json({ user: publicUser(await dbGet('SELECT * FROM users WHERE id = ?', [result.lastId])) });
}));

router.patch('/users/:id', requireAdmin, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const existing = await dbGet('SELECT * FROM users WHERE id = ?', [id]);
  if (!existing) throw new HttpError(404, 'کاربر پیدا نشد.');
  const updates = [];
  const args = [];

  if (req.body?.name !== undefined) {
    const name = limitText(req.body.name, 80);
    if (name.length < 2) throw new HttpError(400, 'نام کاربر را وارد کنید.');
    updates.push('name = ?'); args.push(name);
  }
  if (req.body?.email !== undefined) {
    const email = limitText(req.body.email, 160).toLowerCase();
    if (!EMAIL_RE.test(email)) throw new HttpError(400, 'ایمیل معتبر وارد کنید.');
    const clash = await dbGet('SELECT id FROM users WHERE email = ? COLLATE NOCASE AND id != ?', [email, id]);
    if (clash) throw new HttpError(409, 'این ایمیل برای کاربر دیگری ثبت شده است.');
    updates.push('email = ?'); args.push(email);
  }
  let nextRole = existing.role;
  let nextActive = Number(existing.active);
  if (req.body?.role !== undefined) {
    nextRole = req.body.role === 'editor' ? 'editor' : 'admin';
    updates.push('role = ?'); args.push(nextRole);
  }
  if (req.body?.active !== undefined) {
    nextActive = req.body.active ? 1 : 0;
    updates.push('active = ?'); args.push(nextActive);
  }
  if (id === req.user.id && !nextActive) throw new HttpError(400, 'نمی‌توانید حساب خودتان را غیرفعال کنید.');
  if (id === req.user.id && nextRole !== 'admin') throw new HttpError(400, 'نمی‌توانید نقش مدیر کل را از حساب خودتان بردارید.');
  if (existing.role === 'admin' && Number(existing.active) && (nextRole !== 'admin' || !nextActive)) {
    const otherAdmins = await dbGet("SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND active = 1 AND id != ?", [id]);
    if (Number(otherAdmins.count) === 0) throw new HttpError(400, 'حداقل یک مدیر کل فعال باید باقی بماند.');
  }
  if (req.body?.password) {
    validatePassword(String(req.body.password));
    const hash = await hashPassword(String(req.body.password));
    updates.push('password_hash = ?'); args.push(hash);
    await dbRun('DELETE FROM sessions WHERE user_id = ? AND id != ?', [id, req.session.id]);
  }
  if (updates.length) {
    updates.push('updated_at = ?'); args.push(nowIso(), id);
    await dbRun(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, args);
  }
  if (!nextActive) await dbRun('DELETE FROM sessions WHERE user_id = ?', [id]);
  const saved = await dbGet('SELECT * FROM users WHERE id = ?', [id]);
  await audit(req, 'user.updated', 'user', id, {
    role: saved.role,
    active: Boolean(saved.active),
    passwordChanged: Boolean(req.body?.password)
  });
  res.json({ user: publicUser(saved) });
}));

router.delete('/users/:id', requireAdmin, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user.id) throw new HttpError(400, 'نمی‌توانید حساب خودتان را حذف کنید.');
  const existing = await dbGet('SELECT * FROM users WHERE id = ?', [id]);
  if (!existing) throw new HttpError(404, 'کاربر پیدا نشد.');
  if (existing.role === 'admin') {
    const otherAdmins = await dbGet("SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND active = 1 AND id != ?", [id]);
    if (Number(otherAdmins.count) === 0) throw new HttpError(400, 'حداقل یک مدیر کل فعال باید باقی بماند.');
  }
  await dbRun('UPDATE pages SET author_id = NULL WHERE author_id = ?', [id]);
  await dbRun('DELETE FROM sessions WHERE user_id = ?', [id]);
  await dbRun('DELETE FROM users WHERE id = ?', [id]);
  await audit(req, 'user.deleted', 'user', id, { email: existing.email });
  res.json({ ok: true });
}));

/* --------------------------------------------------------------------------
   Site settings, SEO defaults (admin only)
   -------------------------------------------------------------------------- */

router.get('/settings/site', requireAdmin, asyncHandler(async (_req, res) => {
  res.json({ settings: await getSiteSettings() });
}));

router.put('/settings/site', requireAdmin, asyncHandler(async (req, res) => {
  const body = req.body || {};
  const current = await getSiteSettings();
  const next = { ...current };
  const stringFields = ['brandFa', 'brandEn', 'description', 'address', 'hours', 'instagramHandle', 'defaultSeoTitle', 'defaultSeoDescription'];
  for (const field of stringFields) {
    if (body[field] !== undefined) next[field] = limitText(body[field], field === 'description' || field === 'defaultSeoDescription' ? 600 : 200);
  }
  for (const field of ['logoUrl', 'defaultOgImage']) {
    if (body[field] !== undefined) {
      const url = safeMediaUrl(body[field]);
      if (!url) throw new HttpError(400, 'آدرس تصویر معتبر نیست.');
      next[field] = url;
    }
  }
  for (const field of ['instagramUrl', 'aznoUrl']) {
    if (body[field] !== undefined) {
      const url = safeUrl(body[field], { allowHash: false, allowMailto: false });
      if (url && !/^https?:\/\//i.test(url)) throw new HttpError(400, 'آدرس شبکه اجتماعی یا رزرو باید با http(s) شروع شود.');
      next[field] = url;
    }
  }
  if (body.defaultLanguage !== undefined) next.defaultLanguage = body.defaultLanguage === 'en' ? 'en' : 'fa';
  if (!next.brandFa || !next.brandEn) throw new HttpError(400, 'نام برند فارسی و انگلیسی الزامی است.');
  await setSetting('site.settings', next, req.user.id);
  await audit(req, 'settings.site.updated', 'settings', 'site');
  res.json({ settings: next });
}));

router.get('/settings/seo', requireAdmin, asyncHandler(async (_req, res) => {
  const defaults = (await getSetting('seo.defaults', null)) || {
    titleTemplate: '%title% | فلوسی',
    defaultDescription: '',
    defaultOgImage: '/images/workspace-wide.jpg',
    defaultRobotsIndex: 1
  };
  res.json({ defaults, site: await getSiteSettings() });
}));

router.put('/settings/seo', requireAdmin, asyncHandler(async (req, res) => {
  const body = req.body || {};
  const current = (await getSetting('seo.defaults', null)) || {};
  const next = {
    ...current,
    titleTemplate: body.titleTemplate !== undefined ? limitText(body.titleTemplate, 160) : current.titleTemplate || '%title% | فلوسی',
    defaultDescription: body.defaultDescription !== undefined ? limitText(body.defaultDescription, 500) : current.defaultDescription || '',
    defaultOgImage: body.defaultOgImage !== undefined ? safeMediaUrl(body.defaultOgImage) : current.defaultOgImage || '',
    defaultRobotsIndex: body.defaultRobotsIndex !== undefined ? (body.defaultRobotsIndex ? 1 : 0) : current.defaultRobotsIndex ?? 1
  };
  if (!next.titleTemplate.includes('%title%')) throw new HttpError(400, 'الگوی عنوان باید شامل %title% باشد.');
  await setSetting('seo.defaults', next, req.user.id);
  await audit(req, 'settings.seo.updated', 'settings', 'seo');
  res.json({ defaults: next });
}));

/* --------------------------------------------------------------------------
   AI settings and logs (admin only)
   -------------------------------------------------------------------------- */

router.get('/settings/ai', requireAdmin, asyncHandler(async (_req, res) => {
  const config = await getAiRuntimeConfig();
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const [usage, logs] = await Promise.all([
    dbGet(
      `SELECT COUNT(*) AS calls, COALESCE(SUM(total_tokens), 0) AS tokens,
              COALESCE(SUM(prompt_tokens), 0) AS prompt_tokens, COALESCE(SUM(completion_tokens), 0) AS completion_tokens,
              COALESCE(SUM(CASE WHEN success = 0 THEN 1 ELSE 0 END), 0) AS errors
       FROM ai_logs WHERE created_at >= ?`, [since]
    ),
    dbAll(
      `SELECT l.id, l.provider, l.model, l.action, l.prompt_tokens, l.completion_tokens, l.total_tokens,
              l.duration_ms, l.success, l.error, l.created_at, u.name AS user_name
       FROM ai_logs l LEFT JOIN users u ON u.id = l.user_id
       ORDER BY l.created_at DESC LIMIT 25`
    )
  ]);
  res.json({
    config,
    providers: Object.entries(AI_PROVIDERS).map(([id, meta]) => ({
      id, label: meta.label, defaultModel: meta.defaultModel, envKey: meta.envKey
    })),
    usage: {
      calls: Number(usage?.calls || 0), tokens: Number(usage?.tokens || 0),
      promptTokens: Number(usage?.prompt_tokens || 0), completionTokens: Number(usage?.completion_tokens || 0),
      errors: Number(usage?.errors || 0)
    },
    logs
  });
}));

router.put('/settings/ai', requireAdmin, asyncHandler(async (req, res) => {
  const body = req.body || {};
  const provider = AI_PROVIDERS[body.provider] ? body.provider : null;
  if (!provider) throw new HttpError(400, 'ارائه‌دهنده هوش مصنوعی معتبر نیست.');
  const model = limitText(body.model || AI_PROVIDERS[provider].defaultModel, 120);
  if (!model) throw new HttpError(400, 'نام مدل را وارد کنید.');
  const defaultLanguage = body.defaultLanguage === 'en' ? 'en' : 'fa';

  if (body.apiKey) {
    const key = String(body.apiKey).trim();
    if (key.length > 500) throw new HttpError(400, 'کلید API بیش از حد طولانی است.');
    const encrypted = await encryptSecret(key);
    await setSetting('ai.apiKeyEnc', encrypted, req.user.id);
  } else if (body.removeKey) {
    await setSetting('ai.apiKeyEnc', '', req.user.id);
  }

  await setSetting('ai.config', { provider, model, defaultLanguage }, req.user.id);
  await audit(req, 'settings.ai.updated', 'settings', 'ai', {
    provider, model, defaultLanguage,
    keyChanged: Boolean(body.apiKey), keyRemoved: Boolean(body.removeKey)
  });
  const config = await getAiRuntimeConfig();
  res.json({ config });
}));

router.post('/settings/ai/test', requireAdmin, asyncHandler(async (req, res) => {
  const result = await testAiConnection(req.user.id);
  await audit(req, 'settings.ai.tested', 'settings', 'ai', { provider: result.provider, ok: result.ok });
  res.json({ result });
}));

router.get('/ai/logs', requireAdmin, asyncHandler(async (req, res) => {
  const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
  const logs = await dbAll(
    `SELECT l.id, l.provider, l.model, l.action, l.entity_type, l.entity_id, l.prompt_tokens, l.completion_tokens,
            l.total_tokens, l.duration_ms, l.success, l.error, l.created_at, u.name AS user_name
     FROM ai_logs l LEFT JOIN users u ON u.id = l.user_id
     ORDER BY l.created_at DESC LIMIT ?`, [limit]
  );
  res.json({ items: logs });
}));

/* --------------------------------------------------------------------------
   Google integrations (admin only)
   -------------------------------------------------------------------------- */

router.get('/integrations/status', requireAdmin, asyncHandler(async (req, res) => {
  const status = await getGoogleStatus(req);
  const config = (await getSetting('integrations.config', null)) || {};
  res.json({
    status,
    config: {
      googleClientId: config.googleClientId || '',
      hasClientSecret: Boolean(config.googleClientSecretEnc),
      gscSiteUrl: config.gscSiteUrl || '',
      ga4PropertyId: config.ga4PropertyId || ''
    }
  });
}));

router.put('/integrations/google-config', requireAdmin, asyncHandler(async (req, res) => {
  const body = req.body || {};
  const current = (await getSetting('integrations.config', null)) || {};
  const next = { ...current };
  if (body.clientId !== undefined) next.googleClientId = limitText(body.clientId, 300);
  if (body.clearSecret) {
    next.googleClientSecretEnc = '';
  } else if (body.clientSecret) {
    next.googleClientSecretEnc = await encryptSecret(String(body.clientSecret).trim());
  }
  if (body.gscSiteUrl !== undefined) next.gscSiteUrl = limitText(body.gscSiteUrl, 400);
  if (body.ga4PropertyId !== undefined) next.ga4PropertyId = limitText(body.ga4PropertyId, 120);
  await setSetting('integrations.config', next, req.user.id);
  await audit(req, 'integrations.google_config.updated', 'settings', 'integrations', { clientIdChanged: body.clientId !== undefined, secretChanged: Boolean(body.clientSecret) });
  const status = await getGoogleStatus(req);
  res.json({ status, config: { googleClientId: next.googleClientId || '', hasClientSecret: Boolean(next.googleClientSecretEnc), gscSiteUrl: next.gscSiteUrl || '', ga4PropertyId: next.ga4PropertyId || '' } });
}));

router.get('/integrations/google/connect', requireAdmin, asyncHandler(async (req, res) => {
  const service = req.query.service === 'ga4' ? 'ga4' : req.query.service === 'gsc' ? 'gsc' : null;
  if (!service) throw new HttpError(400, 'سرویس گوگل نامعتبر است.');
  const url = await createGoogleAuthUrl(req, service, req.user);
  res.redirect(url);
}));

router.post('/integrations/google/resource', requireAdmin, asyncHandler(async (req, res) => {
  const service = req.body?.service === 'ga4' ? 'ga4' : req.body?.service === 'gsc' ? 'gsc' : null;
  if (!service) throw new HttpError(400, 'سرویس گوگل نامعتبر است.');
  const resourceId = limitText(req.body?.resourceId, 400);
  const chosen = await setGoogleResource(service, resourceId);
  const current = (await getSetting('integrations.config', null)) || {};
  if (service === 'gsc') current.gscSiteUrl = chosen.id;
  if (service === 'ga4') current.ga4PropertyId = chosen.id;
  await setSetting('integrations.config', current, req.user.id);
  await audit(req, 'integrations.google.resource', 'integration', service, { resourceId: chosen.id });
  res.json({ status: await getGoogleStatus(req) });
}));

router.post('/integrations/google/disconnect', requireAdmin, asyncHandler(async (req, res) => {
  const service = req.body?.service === 'ga4' ? 'ga4' : req.body?.service === 'gsc' ? 'gsc' : null;
  if (!service) throw new HttpError(400, 'سرویس گوگل نامعتبر است.');
  await disconnectGoogle(service);
  await audit(req, 'integrations.google.disconnected', 'integration', service);
  res.json({ status: await getGoogleStatus(req) });
}));

router.get('/integrations/performance', requireAdmin, asyncHandler(async (_req, res) => {
  const status = await getGoogleStatus();
  const [gsc, ga4] = await Promise.all([
    status.gsc.connected ? getGscPerformance({ days: 28 }) : Promise.resolve({ connected: false }),
    status.ga4.connected ? getGa4Performance() : Promise.resolve({ connected: false })
  ]);
  res.json({ gsc, ga4 });
}));

/* --------------------------------------------------------------------------
   Audit logs (admin only)
   -------------------------------------------------------------------------- */

router.get('/audit-logs', requireAdmin, asyncHandler(async (req, res) => {
  const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 100));
  const rows = await dbAll(
    `SELECT a.id, a.user_id, a.action, a.entity_type, a.entity_id, a.details_json, a.ip, a.created_at, u.name AS user_name, u.email AS user_email
     FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
     ORDER BY a.created_at DESC LIMIT ?`, [limit]
  );
  res.json({
    items: rows.map((row) => {
      let details = {};
      try { details = JSON.parse(row.details_json || '{}'); } catch { details = {}; }
      return { ...row, details };
    })
  });
}));

/* --------------------------------------------------------------------------
   Google OAuth callback (mounted outside the auth middleware; state-bound)
   -------------------------------------------------------------------------- */

export const googleCallbackHandler = asyncHandler(async (req, res) => {
  const redirectBase = '/admin/#/integrations';
  try {
    const result = await handleGoogleCallback(req.query.code, req.query.state, req);
    if (!req.user) req.user = { id: result.userId, role: 'admin', email: '' };
    await audit(req, 'integrations.google.connected', 'integration', result.service, {
      resourceCount: result.resourceCount, resourceError: result.resourceError || null
    });
    res.redirect(`${redirectBase}?google=connected&service=${encodeURIComponent(result.service)}`);
  } catch (error) {
    const message = encodeURIComponent(error.message || 'اتصال گوگل ناموفق بود.');
    res.redirect(`${redirectBase}?google=error&message=${message}`);
  }
});

export default router;
