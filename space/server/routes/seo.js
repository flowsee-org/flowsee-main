import express from 'express';
import { dbAll, dbGet, dbRun, getSetting, nowIso } from '../db.js';
import { asyncHandler, audit, HttpError, limitText } from '../security.js';
import {
  defaultSeoForEntity,
  getChecklistForEntity,
  getSeoMeta,
  publicPathForEntity,
  runSeoAudit,
  upsertSeoMeta
} from '../seo.js';
import { getSiteSettings } from '../render.js';

const router = express.Router();

const TYPES = new Set(['page', 'post', 'special']);
const SEO_FIELDS = ['title', 'description', 'focus_keyword', 'secondary_keywords', 'canonical_url', 'og_title', 'og_description', 'og_image', 'robots_index', 'robots_follow', 'structured_data'];

function parseEntity(type, rawId) {
  if (!TYPES.has(type)) throw new HttpError(400, 'نوع محتوا نامعتبر است.');
  const id = type === 'special' ? 0 : Number(rawId);
  if (type !== 'special' && (!Number.isInteger(id) || id <= 0)) throw new HttpError(400, 'شناسه محتوا نامعتبر است.');
  return { type, id };
}

async function loadEntityForSeo(type, id) {
  if (type === 'special') {
    return {
      entityType: 'special',
      entityId: 0,
      type: 'special',
      template: 'blog_index',
      title: 'صفحه وبلاگ',
      typeLabel: 'صفحه ویژه',
      slug: 'blog',
      status: 'published',
      excerpt: '',
      publicPath: '/blog'
    };
  }
  const row = await dbGet('SELECT * FROM pages WHERE id = ? AND type = ? LIMIT 1', [id, type]);
  if (!row) throw new HttpError(404, 'صفحه یا مقاله پیدا نشد.');
  return {
    ...row,
    entityType: row.type,
    entityId: row.id,
    typeLabel: row.type === 'post' ? 'مقاله وبلاگ' : row.template === 'home' ? 'صفحه اصلی' : 'صفحه',
    publicPath: publicPathForEntity(row)
  };
}

function sanitizeInput(body) {
  const out = {};
  for (const field of SEO_FIELDS) {
    if (body[field] !== undefined) out[field] = body[field];
  }
  return out;
}

/* ----------------------------- Entities ----------------------------- */

router.get('/entities', asyncHandler(async (_req, res) => {
  const rows = await dbAll(
    `SELECT p.id, p.type, p.template, p.title, p.slug, p.status, p.updated_at,
            s.title AS seo_title, s.description AS seo_description, s.robots_index AS seo_robots_index
     FROM pages p
     LEFT JOIN seo_meta s ON s.entity_type = p.type AND s.entity_id = p.id
     ORDER BY CASE WHEN p.template = 'home' THEN 0 WHEN p.type = 'page' THEN 1 ELSE 2 END, p.updated_at DESC`
  );
  const special = await dbGet("SELECT title AS seo_title, description AS seo_description, robots_index AS seo_robots_index, updated_at FROM seo_meta WHERE entity_type = 'special' AND entity_id = 0 LIMIT 1");
  const items = rows.map((row) => ({
    entityType: row.type,
    entityId: Number(row.id),
    title: row.title,
    typeLabel: row.type === 'post' ? 'مقاله وبلاگ' : row.template === 'home' ? 'صفحه اصلی' : 'صفحه',
    path: publicPathForEntity(row),
    status: row.status,
    seoTitle: row.seo_title || '',
    seoDescription: row.seo_description || '',
    robotsIndex: Number(row.seo_robots_index ?? 1),
    updatedAt: row.updated_at
  }));
  items.push({
    entityType: 'special',
    entityId: 0,
    title: 'صفحه وبلاگ',
    typeLabel: 'صفحه ویژه',
    path: '/blog',
    status: 'published',
    seoTitle: special?.seo_title || '',
    seoDescription: special?.seo_description || '',
    robotsIndex: Number(special?.seo_robots_index ?? 1),
    updatedAt: special?.updated_at || null
  });
  res.json({ items });
}));

router.get('/audit', asyncHandler(async (req, res) => {
  const auditResult = await runSeoAudit({ publishedOnly: req.query.scope !== 'all' });
  res.json({ audit: auditResult });
}));

router.get('/checklist/:entityType/:entityId', asyncHandler(async (req, res) => {
  const { type, id } = parseEntity(req.params.entityType, req.params.entityId);
  await loadEntityForSeo(type, id);
  const checklist = await getChecklistForEntity(type, id);
  res.json(checklist);
}));

router.get('/:entityType/:entityId', asyncHandler(async (req, res) => {
  const { type, id } = parseEntity(req.params.entityType, req.params.entityId);
  const entity = await loadEntityForSeo(type, id);
  let seo = await getSeoMeta(type, id);
  if (!seo) {
    const settings = await getSiteSettings();
    const defaults = await getSetting('seo.defaults', {});
    seo = defaultSeoForEntity(entity, settings, defaults);
  }
  const settings = await getSiteSettings();
  const checklist = await getChecklistForEntity(type, id);
  res.json({ entity, seo, checklist, settings });
}));

router.put('/:entityType/:entityId', asyncHandler(async (req, res) => {
  const { type, id } = parseEntity(req.params.entityType, req.params.entityId);
  const entity = await loadEntityForSeo(type, id);
  const input = sanitizeInput(req.body || {});
  const saved = await upsertSeoMeta(type, id, input);
  await audit(req, 'seo.updated', type, id, { title: entity.title, fields: Object.keys(input) });
  const checklist = await getChecklistForEntity(type, id);
  res.json({ seo: saved, checklist });
}));

/* ----------------------------- Redirects ----------------------------- */

router.get('/redirects', asyncHandler(async (_req, res) => {
  const items = await dbAll('SELECT * FROM redirects ORDER BY created_at DESC');
  res.json({ items });
}));

function normalizePath(value, { allowExternal = false } = {}) {
  const raw = limitText(value, 500);
  if (!raw) throw new HttpError(400, 'آدرس را وارد کنید.');
  if (allowExternal && /^https?:\/\//i.test(raw)) return raw;
  if (!raw.startsWith('/')) throw new HttpError(400, 'آدرس باید با / شروع شود.');
  return raw.replace(/\s+/g, '');
}

router.post('/redirects', asyncHandler(async (req, res) => {
  const fromPath = normalizePath(req.body?.from_path);
  const toPath = normalizePath(req.body?.to_path, { allowExternal: true });
  if (fromPath === toPath) throw new HttpError(400, 'آدرس مبدأ و مقصد نباید یکی باشند.');
  const statusCode = Number(req.body?.status_code) === 302 ? 302 : 301;
  const exists = await dbGet('SELECT id FROM redirects WHERE from_path = ?', [fromPath]);
  if (exists) throw new HttpError(409, 'برای این آدرس مبدأ قبلاً ریدایرکت ثبت شده است.');
  const now = nowIso();
  const result = await dbRun(
    'INSERT INTO redirects (from_path, to_path, status_code, active, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [fromPath, toPath, statusCode, req.body?.active === false ? 0 : 1, req.user.id, now, now]
  );
  await audit(req, 'redirect.created', 'redirect', result.lastId, { fromPath, toPath, statusCode });
  res.status(201).json({ redirect: await dbGet('SELECT * FROM redirects WHERE id = ?', [result.lastId]) });
}));

router.patch('/redirects/:id', asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const existing = await dbGet('SELECT * FROM redirects WHERE id = ?', [id]);
  if (!existing) throw new HttpError(404, 'ریدایرکت پیدا نشد.');
  const fromPath = req.body?.from_path !== undefined ? normalizePath(req.body.from_path) : existing.from_path;
  const toPath = req.body?.to_path !== undefined ? normalizePath(req.body.to_path, { allowExternal: true }) : existing.to_path;
  if (fromPath === toPath) throw new HttpError(400, 'آدرس مبدأ و مقصد نباید یکی باشند.');
  const clash = await dbGet('SELECT id FROM redirects WHERE from_path = ? AND id != ?', [fromPath, id]);
  if (clash) throw new HttpError(409, 'برای این آدرس مبدأ قبلاً ریدایرکت ثبت شده است.');
  const statusCode = req.body?.status_code !== undefined ? (Number(req.body.status_code) === 302 ? 302 : 301) : existing.status_code;
  const active = req.body?.active !== undefined ? (req.body.active ? 1 : 0) : existing.active;
  await dbRun(
    'UPDATE redirects SET from_path = ?, to_path = ?, status_code = ?, active = ?, updated_at = ? WHERE id = ?',
    [fromPath, toPath, statusCode, active, nowIso(), id]
  );
  await audit(req, 'redirect.updated', 'redirect', id, { fromPath, toPath, statusCode, active: Boolean(active) });
  res.json({ redirect: await dbGet('SELECT * FROM redirects WHERE id = ?', [id]) });
}));

router.delete('/redirects/:id', asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const existing = await dbGet('SELECT * FROM redirects WHERE id = ?', [id]);
  if (!existing) throw new HttpError(404, 'ریدایرکت پیدا نشد.');
  await dbRun('DELETE FROM redirects WHERE id = ?', [id]);
  await audit(req, 'redirect.deleted', 'redirect', id, { fromPath: existing.from_path });
  res.json({ ok: true });
}));

export default router;
