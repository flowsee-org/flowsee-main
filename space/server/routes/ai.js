import express from 'express';
import { dbAll, dbGet, dbRun, nowIso, withTransaction } from '../db.js';
import {
  asyncHandler,
  audit,
  HttpError,
  limitText,
  sanitizeRichHtml,
  stripHtml
} from '../security.js';
import {
  aiAnalyzeEntity,
  aiGenerateArticle,
  aiGenerateMeta,
  aiGenerateOutline,
  aiKeywordResearch,
  aiOptimizeContent,
  aiSummarizeAudit,
  getAiRuntimeConfig
} from '../ai.js';
import { defaultSeoForEntity, getChecklistForEntity, getSeoMeta, publicPathForEntity, runSeoAudit, upsertSeoMeta } from '../seo.js';
import { getSiteSettings } from '../render.js';

const router = express.Router();

function parseEntity(type, rawId) {
  if (!['page', 'post', 'special'].includes(type)) throw new HttpError(400, 'نوع محتوا نامعتبر است.');
  const id = type === 'special' ? 0 : Number(rawId);
  if (type !== 'special' && (!Number.isInteger(id) || id <= 0)) throw new HttpError(400, 'شناسه محتوا نامعتبر است.');
  return { type, id };
}

function parseContent(row) {
  try {
    const parsed = JSON.parse(row.content_json || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function collectText(value, bucket = [], depth = 0) {
  if (depth > 6 || bucket.length > 220) return bucket;
  if (typeof value === 'string') {
    const text = value.trim();
    if (text && !/^https?:\/\//i.test(text) && !text.startsWith('/') && text.length <= 900) bucket.push(text);
    return bucket;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectText(item, bucket, depth + 1);
    return bucket;
  }
  if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      if (['url', 'href', 'imageUrl', 'imageAlt', 'slug'].includes(key)) continue;
      collectText(item, bucket, depth + 1);
    }
  }
  return bucket;
}

async function loadEntityForAi(type, id) {
  if (type === 'special') {
    const posts = await dbAll("SELECT title, excerpt FROM pages WHERE type = 'post' AND status = 'published' ORDER BY published_at DESC LIMIT 25");
    const seo = (await getSeoMeta('special', 0)) || { title: '', description: '' };
    return {
      entity: {
        id: 0,
        type: 'special',
        template: 'blog_index',
        title: 'وبلاگ فلوسی',
        slug: 'blog',
        status: 'published',
        excerpt: '',
        publicPath: '/blog',
        contentText: `فهرست مقالات وبلاگ فلوسی:\n${posts.map((p) => `- ${p.title}: ${p.excerpt || ''}`).join('\n')}`,
        headings: [{ level: 1, text: 'وبلاگ فلوسی' }],
        html: '',
        content: {}
      },
      seo,
      technicalIssues: []
    };
  }

  const row = await dbGet(
    `SELECT p.*, u.name AS author_name, c.name AS category_name, m.alt AS featured_alt
     FROM pages p
     LEFT JOIN users u ON u.id = p.author_id
     LEFT JOIN categories c ON c.id = p.category_id
     LEFT JOIN media m ON m.id = p.featured_image_id
     WHERE p.id = ? AND p.type = ? LIMIT 1`,
    [id, type]
  );
  if (!row) throw new HttpError(404, 'صفحه یا مقاله پیدا نشد.');

  const content = parseContent(row);
  const html = type === 'post' || row.template === 'custom' ? String(content.html || '') : '';
  const siteSettings = await getSiteSettings();
  const defaults = {};
  let seo = await getSeoMeta(type, id);
  if (!seo) seo = defaultSeoForEntity(row, siteSettings, defaults);

  let contentText = '';
  let headings = [];
  if (row.template === 'home') {
    contentText = collectText(content).join('\n').slice(0, 12000);
    headings = [
      { level: 1, text: content.home?.title ? `${content.home.title} ${content.home.titleAccent || ''}`.trim() : row.title },
      { level: 2, text: content.about?.title || '' },
      { level: 2, text: content.workspace?.title || '' },
      { level: 2, text: content.gallery?.title || '' },
      { level: 2, text: content.membership?.title || '' }
    ].filter((h) => h.text);
  } else {
    contentText = stripHtml(html).slice(0, 12000);
    const regex = /<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi;
    let match;
    while ((match = regex.exec(html))) {
      headings.push({ level: Number(match[1]), text: stripHtml(match[2]).slice(0, 140) });
    }
  }

  const technical = await getChecklistForEntity(type, id);

  return {
    entity: {
      id: Number(row.id),
      type: row.type,
      template: row.template,
      title: row.title,
      slug: row.slug,
      status: row.status,
      excerpt: row.excerpt || '',
      publicPath: publicPathForEntity(row),
      contentText,
      headings,
      html,
      content
    },
    seo,
    technicalIssues: technical.entity?.issues || []
  };
}

function languageOf(value) {
  return value === 'en' ? 'en' : 'fa';
}

/* ----------------------------- Status ----------------------------- */

router.get('/status', asyncHandler(async (_req, res) => {
  const config = await getAiRuntimeConfig();
  res.json({ ai: config });
}));

/* ----------------------------- A. Analysis ----------------------------- */

router.post('/analyze', asyncHandler(async (req, res) => {
  const { type, id } = parseEntity(req.body?.entityType, req.body?.entityId);
  const bundle = await loadEntityForAi(type, id);
  const analysis = await aiAnalyzeEntity({
    entity: bundle.entity,
    seo: bundle.seo,
    technicalIssues: bundle.technicalIssues,
    language: languageOf(req.body?.language),
    userId: req.user.id
  });

  const now = nowIso();
  let savedCount = 0;
  await withTransaction(async (tx) => {
    for (const rec of analysis.recommendations) {
      await tx.run(
        `INSERT INTO ai_recommendations (entity_type, entity_id, action, field, value, payload_json, status, created_by, created_at)
         VALUES (?, ?, 'seo_analysis', NULL, NULL, ?, 'pending', ?, ?)`,
        [type, id, JSON.stringify(rec), req.user.id, now]
      );
      savedCount += 1;
    }
  });

  await audit(req, 'ai.analyze', type, id, { savedCount, provider: analysis.provider, model: analysis.model });
  res.json({ analysis, entity: { type, id, title: bundle.entity.title, publicPath: bundle.entity.publicPath }, savedCount });
}));

/* ----------------------------- B. Meta generator ----------------------------- */

router.post('/meta', asyncHandler(async (req, res) => {
  const { type, id } = parseEntity(req.body?.entityType, req.body?.entityId);
  const bundle = await loadEntityForAi(type, id);
  const result = await aiGenerateMeta({
    entity: bundle.entity,
    seo: bundle.seo,
    language: languageOf(req.body?.language),
    userId: req.user.id
  });
  await audit(req, 'ai.meta.generate', type, id, { provider: result.provider, model: result.model });
  res.json({ suggestions: result, entity: { type, id, title: bundle.entity.title } });
}));

/* ----------------------------- C. Keyword research ----------------------------- */

router.post('/keywords', asyncHandler(async (req, res) => {
  const topic = limitText(req.body?.topic, 200);
  if (topic.length < 2) throw new HttpError(400, 'موضوع یا کلیدواژه را وارد کنید.');
  const result = await aiKeywordResearch({ topic, language: languageOf(req.body?.language), userId: req.user.id });
  await audit(req, 'ai.keywords', 'keyword', null, { topic });
  res.json({ result });
}));

/* ----------------------------- D. Blog writer ----------------------------- */

router.post('/blog/outline', asyncHandler(async (req, res) => {
  const topic = limitText(req.body?.topic, 240);
  const primaryKeyword = limitText(req.body?.primaryKeyword, 140);
  if (topic.length < 2) throw new HttpError(400, 'موضوع مقاله را وارد کنید.');
  if (primaryKeyword.length < 2) throw new HttpError(400, 'کلیدواژه اصلی مقاله را وارد کنید.');
  const secondaryKeywords = (Array.isArray(req.body?.secondaryKeywords) ? req.body.secondaryKeywords : String(req.body?.secondaryKeywords || '').split(/[،,\n]/))
    .map((s) => limitText(s, 100)).filter(Boolean).slice(0, 12);
  const result = await aiGenerateOutline({
    topic,
    primaryKeyword,
    secondaryKeywords,
    language: languageOf(req.body?.language),
    audience: limitText(req.body?.audience || '', 200),
    userId: req.user.id
  });
  await audit(req, 'ai.blog.outline', 'post', null, { topic, primaryKeyword });
  res.json({ outline: result });
}));

router.post('/blog/article', asyncHandler(async (req, res) => {
  const topic = limitText(req.body?.topic, 240);
  const primaryKeyword = limitText(req.body?.primaryKeyword, 140);
  const outline = Array.isArray(req.body?.outline) ? req.body.outline.filter((item) => item && item.heading) : [];
  if (topic.length < 2 || primaryKeyword.length < 2) throw new HttpError(400, 'موضوع و کلیدواژه اصلی لازم است.');
  if (!outline.length) throw new HttpError(400, 'ابتدا ساختار مقاله را تولید یا وارد کنید.');
  const secondaryKeywords = (Array.isArray(req.body?.secondaryKeywords) ? req.body.secondaryKeywords : String(req.body?.secondaryKeywords || '').split(/[،,\n]/))
    .map((s) => limitText(s, 100)).filter(Boolean).slice(0, 12);
  const result = await aiGenerateArticle({
    topic,
    primaryKeyword,
    secondaryKeywords,
    language: languageOf(req.body?.language),
    outline: outline.slice(0, 20),
    audience: limitText(req.body?.audience || '', 200),
    internalNotes: limitText(req.body?.internalNotes || '', 800),
    userId: req.user.id
  });
  await audit(req, 'ai.blog.article', 'post', null, { topic, primaryKeyword });
  res.json({ article: result });
}));

/* ----------------------------- E. Content optimization ----------------------------- */

router.post('/optimize', asyncHandler(async (req, res) => {
  const { type, id } = parseEntity(req.body?.entityType, req.body?.entityId);
  const bundle = await loadEntityForAi(type, id);
  if (type === 'special' || bundle.entity.template === 'home') {
    throw new HttpError(400, 'بهینه‌سازی متنی برای صفحات اختصاصی و مقالات وبلاگ فعال است؛ برای صفحه اصلی از تحلیل SEO و ویرایشگر بخش‌ها استفاده کنید.');
  }
  const action = ['rewrite', 'readability', 'headings', 'shorten', 'keywords', 'internal_links', 'faqs'].includes(req.body?.action) ? req.body.action : 'readability';
  const result = await aiOptimizeContent({
    entity: bundle.entity,
    seo: bundle.seo,
    action,
    focus: limitText(req.body?.focus || '', 1500),
    language: languageOf(req.body?.language),
    userId: req.user.id
  });
  await audit(req, 'ai.optimize.generate', type, id, { action });
  res.json({ result, entity: { type, id, title: bundle.entity.title, html: bundle.entity.html } });
}));

router.post('/optimize/apply', asyncHandler(async (req, res) => {
  const { type, id } = parseEntity(req.body?.entityType, req.body?.entityId);
  if (type === 'special') throw new HttpError(400, 'این محتوا قابل ویرایش متنی نیست.');
  const row = await dbGet('SELECT * FROM pages WHERE id = ? AND type = ? LIMIT 1', [id, type]);
  if (!row) throw new HttpError(404, 'صفحه یا مقاله پیدا نشد.');
  if (row.template === 'home') throw new HttpError(400, 'برای صفحه اصلی از ویرایشگر بخش‌ها استفاده کنید.');
  const improvedHtml = sanitizeRichHtml(req.body?.improvedHtml || '');
  if (!improvedHtml.trim()) throw new HttpError(400, 'محتوای بهبودیافته خالی است.');
  const content = parseContent(row);
  const nextContent = { ...content, html: improvedHtml };
  const now = nowIso();
  const action = limitText(req.body?.action || 'readability', 60);
  const summary = limitText(req.body?.summary || '', 1000);
  await withTransaction(async (tx) => {
    await tx.run('UPDATE pages SET content_json = ?, updated_at = ? WHERE id = ?', [JSON.stringify(nextContent), now, id]);
    await tx.run(
      `INSERT INTO ai_recommendations (entity_type, entity_id, action, field, value, payload_json, status, created_by, created_at, reviewed_by, reviewed_at)
       VALUES (?, ?, ?, NULL, NULL, ?, 'approved', ?, ?, ?, ?)`,
      [type, id, `optimize:${action}`, JSON.stringify({ summary, action }), req.user.id, now, req.user.id, now]
    );
  });
  await audit(req, 'ai.optimize.apply', type, id, { action });
  res.json({ ok: true, html: improvedHtml, updatedAt: now });
}));

/* ----------------------------- F. Site SEO audit ----------------------------- */

router.post('/audit', asyncHandler(async (req, res) => {
  const auditResult = await runSeoAudit({ publishedOnly: true });
  const config = await getAiRuntimeConfig();
  if (!config.hasApiKey) {
    return res.json({ audit: auditResult, aiSummary: null, aiConfigured: false });
  }
  try {
    const aiSummary = await aiSummarizeAudit({ audit: auditResult, userId: req.user.id });
    await audit(req, 'ai.site_audit', 'site', null, { issues: auditResult.summary.issues });
    res.json({ audit: auditResult, aiSummary, aiConfigured: true });
  } catch (error) {
    res.json({ audit: auditResult, aiSummary: null, aiConfigured: true, aiError: error.message });
  }
}));

/* ----------------------------- Recommendations ----------------------------- */

router.get('/recommendations', asyncHandler(async (req, res) => {
  const status = ['pending', 'approved', 'dismissed'].includes(req.query.status) ? req.query.status : 'pending';
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
  const rows = await dbAll(
    `SELECT r.*, COALESCE(p.title, CASE WHEN r.entity_type = 'special' THEN 'وبلاگ فلوسی' ELSE NULL END) AS entity_title
     FROM ai_recommendations r
     LEFT JOIN pages p ON p.id = r.entity_id AND p.type = r.entity_type
     WHERE r.status = ?
     ORDER BY r.created_at DESC
     LIMIT ?`,
    [status, limit]
  );
  const counts = await dbAll('SELECT status, COUNT(*) AS count FROM ai_recommendations GROUP BY status');
  const summary = { pending: 0, approved: 0, dismissed: 0 };
  for (const row of counts) summary[row.status] = Number(row.count);
  res.json({
    items: rows.map((row) => {
      let payload = {};
      try { payload = JSON.parse(row.payload_json || '{}'); } catch { payload = {}; }
      return {
        id: Number(row.id),
        entityType: row.entity_type,
        entityId: Number(row.entity_id || 0),
        entityTitle: row.entity_title || '',
        action: row.action,
        field: row.field,
        value: row.value,
        payload,
        status: row.status,
        createdAt: row.created_at,
        reviewedAt: row.reviewed_at
      };
    }),
    summary
  });
}));

router.post('/recommendations/:id/review', asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const rec = await dbGet('SELECT * FROM ai_recommendations WHERE id = ?', [id]);
  if (!rec) throw new HttpError(404, 'پیشنهاد پیدا نشد.');
  const status = req.body?.status === 'approved' ? 'approved' : req.body?.status === 'dismissed' ? 'dismissed' : null;
  if (!status) throw new HttpError(400, 'وضعیت بررسی نامعتبر است.');
  if (rec.status !== 'pending') throw new HttpError(409, 'این پیشنهاد قبلاً بررسی شده است.');

  if (status === 'approved' && rec.action === 'meta' && rec.field && rec.entity_type !== 'special') {
    const allowed = ['title', 'description', 'og_title', 'og_description', 'og_image', 'focus_keyword', 'canonical_url'];
    if (!allowed.includes(rec.field)) throw new HttpError(400, 'فیلد متادیتای پیشنهاد معتبر نیست.');
    await upsertSeoMeta(rec.entity_type, rec.entity_id, { [rec.field]: rec.value || '' });
  }

  await dbRun(
    'UPDATE ai_recommendations SET status = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?',
    [status, req.user.id, nowIso(), id]
  );
  await audit(req, `ai.recommendation.${status}`, rec.entity_type, rec.entity_id, { recommendationId: id, action: rec.action });
  res.json({ ok: true, status });
}));

export default router;
