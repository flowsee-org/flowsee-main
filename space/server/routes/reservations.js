import express from 'express';
import { dbAll, dbGet, dbRun, nowIso } from '../db.js';
import {
  asyncHandler,
  audit,
  HttpError,
  isIsoDate,
  limitText,
  requireAdmin,
  requireAuth
} from '../security.js';

const router = express.Router();

export const RESERVATION_TYPES = {
  hourly_desk: 'میز اشتراکی ساعتی',
  day_pass: 'میز اشتراکی روزانه',
  meeting_room: 'اتاق جلسه چهارنفره',
  monthly: 'عضویت ماهانه',
  private_office: 'دفتر اختصاصی / استودیو'
};

export const RESERVATION_STATUSES = {
  pending: 'در انتظار بررسی',
  approved: 'تأییدشده',
  rejected: 'ردشده',
  cancelled: 'لغوشده',
  completed: 'انجام‌شده'
};

export const RESERVATION_SOURCES = {
  admin: 'ثبت دستی توسط مدیر',
  online: 'فرم آنلاین',
  instagram: 'اینستاگرام',
  phone: 'تلفن',
  walk_in: 'مراجعه حضوری'
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validateReservationInput(input, { partial = false } = {}) {
  const out = {};
  const has = (key) => input[key] !== undefined;

  if (!partial || has('customer_name')) {
    const name = limitText(input.customer_name, 120);
    if (name.length < 2) throw new HttpError(400, 'نام مشتری را وارد کنید.');
    out.customer_name = name;
  }
  if (!partial || has('phone')) out.phone = limitText(input.phone, 40);
  if (!partial || has('email')) {
    const email = limitText(input.email, 160);
    if (email && !EMAIL_RE.test(email)) throw new HttpError(400, 'ایمیل مشتری معتبر نیست.');
    out.email = email;
  }
  if (!partial || has('type')) {
    if (!RESERVATION_TYPES[input.type]) throw new HttpError(400, 'نوع رزرو نامعتبر است.');
    out.type = input.type;
  }
  if (!partial || has('start_at')) {
    if (!isIsoDate(input.start_at)) throw new HttpError(400, 'تاریخ و ساعت شروع رزرو را وارد کنید.');
    out.start_at = new Date(input.start_at).toISOString();
  }
  if (!partial || has('end_at')) {
    if (input.end_at) {
      if (!isIsoDate(input.end_at)) throw new HttpError(400, 'تاریخ پایان معتبر نیست.');
      out.end_at = new Date(input.end_at).toISOString();
    } else {
      out.end_at = null;
    }
  }
  if (!partial || has('guests')) {
    const guests = Number(input.guests ?? 1);
    if (!Number.isInteger(guests) || guests < 1 || guests > 50) throw new HttpError(400, 'تعداد نفرات باید بین ۱ تا ۵۰ باشد.');
    out.guests = guests;
  }
  if (!partial || has('status')) {
    const status = input.status || 'pending';
    if (!RESERVATION_STATUSES[status]) throw new HttpError(400, 'وضعیت رزرو نامعتبر است.');
    out.status = status;
  }
  if (!partial || has('source')) {
    const source = input.source || 'admin';
    if (!RESERVATION_SOURCES[source]) throw new HttpError(400, 'منبع رزرو نامعتبر است.');
    out.source = source;
  }
  if (!partial || has('notes_internal')) out.notes_internal = limitText(input.notes_internal, 2000);

  return out;
}

function buildFilters(query, { includeStatus = true } = {}) {
  const clauses = [];
  const args = [];
  if (includeStatus && query.status && RESERVATION_STATUSES[query.status]) {
    clauses.push('status = ?');
    args.push(query.status);
  }
  if (query.type && RESERVATION_TYPES[query.type]) {
    clauses.push('type = ?');
    args.push(query.type);
  }
  if (query.from && isIsoDate(query.from)) {
    clauses.push('start_at >= ?');
    args.push(new Date(query.from).toISOString());
  }
  if (query.to && isIsoDate(query.to)) {
    const to = new Date(query.to);
    to.setUTCHours(23, 59, 59, 999);
    clauses.push('start_at <= ?');
    args.push(to.toISOString());
  }
  if (query.search) {
    const term = `%${limitText(query.search, 80)}%`;
    clauses.push('(customer_name LIKE ? OR phone LIKE ? OR email LIKE ?)');
    args.push(term, term, term);
  }
  return { where: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '', args };
}

export function publicReservation(payload) {
  const clean = validateReservationInput(payload);
  if (clean.end_at && clean.end_at <= clean.start_at) throw new HttpError(400, 'زمان پایان باید بعد از زمان شروع باشد.');
  return clean;
}

export async function createReservation(req, payload, { status = 'pending', source = 'admin', userId = null } = {}) {
  const clean = validateReservationInput(payload);
  if (clean.end_at && clean.end_at <= clean.start_at) throw new HttpError(400, 'زمان پایان باید بعد از زمان شروع باشد.');
  const now = nowIso();
  const result = await dbRun(
    `INSERT INTO reservations (customer_name, phone, email, type, start_at, end_at, guests, status, source, notes_internal, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      clean.customer_name, clean.phone, clean.email, clean.type, clean.start_at, clean.end_at,
      clean.guests, status, source, clean.notes_internal, userId, now, now
    ]
  );
  return dbGet('SELECT * FROM reservations WHERE id = ?', [result.lastId]);
}

/* ---------------------------- Admin API ---------------------------- */

const adminRouter = express.Router();
adminRouter.use(requireAuth);

adminRouter.get('/', asyncHandler(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 25));
  const { where, args } = buildFilters(req.query);
  const totalRow = await dbGet(`SELECT COUNT(*) AS count FROM reservations ${where}`, args);
  const rows = await dbAll(
    `SELECT * FROM reservations ${where} ORDER BY start_at DESC, id DESC LIMIT ? OFFSET ?`,
    [...args, limit, (page - 1) * limit]
  );
  res.json({
    items: rows,
    total: Number(totalRow?.count || 0),
    page,
    limit,
    meta: {
      types: RESERVATION_TYPES,
      statuses: RESERVATION_STATUSES,
      sources: RESERVATION_SOURCES
    }
  });
}));

adminRouter.post('/', asyncHandler(async (req, res) => {
  const reservation = await createReservation(req, req.body || {}, {
    status: 'pending',
    source: req.body?.source && RESERVATION_SOURCES[req.body.source] ? req.body.source : 'admin',
    userId: req.user.id
  });
  await dbRun('UPDATE reservations SET status = ? WHERE id = ?', [req.body?.status && RESERVATION_STATUSES[req.body.status] ? req.body.status : 'pending', reservation.id]);
  const saved = await dbGet('SELECT * FROM reservations WHERE id = ?', [reservation.id]);
  await audit(req, 'reservation.created', 'reservation', saved.id, { type: saved.type, start_at: saved.start_at });
  res.status(201).json({ reservation: saved });
}));

adminRouter.patch('/:id', asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const existing = await dbGet('SELECT * FROM reservations WHERE id = ?', [id]);
  if (!existing) throw new HttpError(404, 'رزرو پیدا نشد.');
  const updates = [];
  const args = [];
  const allowed = ['customer_name', 'phone', 'email', 'guests', 'notes_internal'];
  for (const field of allowed) {
    if (req.body[field] !== undefined) {
      updates.push(`${field} = ?`);
      args.push(field === 'guests' ? Number(req.body[field]) : limitText(req.body[field], field === 'notes_internal' ? 2000 : 200));
    }
  }
  if (req.body.type !== undefined) {
    if (!RESERVATION_TYPES[req.body.type]) throw new HttpError(400, 'نوع رزرو نامعتبر است.');
    updates.push('type = ?');
    args.push(req.body.type);
  }
  if (req.body.status !== undefined) {
    if (!RESERVATION_STATUSES[req.body.status]) throw new HttpError(400, 'وضعیت رزرو نامعتبر است.');
    updates.push('status = ?');
    args.push(req.body.status);
  }
  if (req.body.source !== undefined) {
    if (!RESERVATION_SOURCES[req.body.source]) throw new HttpError(400, 'منبع رزرو نامعتبر است.');
    updates.push('source = ?');
    args.push(req.body.source);
  }
  for (const field of ['start_at', 'end_at']) {
    if (req.body[field] !== undefined) {
      if (req.body[field] === null) {
        updates.push(`${field} = NULL`);
      } else if (!isIsoDate(req.body[field])) {
        throw new HttpError(400, 'تاریخ رزرو معتبر نیست.');
      } else {
        updates.push(`${field} = ?`);
        args.push(new Date(req.body[field]).toISOString());
      }
    }
  }
  if (!updates.length) return res.json({ reservation: existing });
  updates.push('updated_at = ?');
  args.push(nowIso(), id);
  await dbRun(`UPDATE reservations SET ${updates.join(', ')} WHERE id = ?`, args);
  const saved = await dbGet('SELECT * FROM reservations WHERE id = ?', [id]);
  if (saved.end_at && saved.end_at <= saved.start_at) throw new HttpError(400, 'زمان پایان باید بعد از زمان شروع باشد.');
  await audit(req, 'reservation.updated', 'reservation', id, {
    statusChanged: req.body.status && req.body.status !== existing.status ? { from: existing.status, to: req.body.status } : null
  });
  res.json({ reservation: saved });
}));

adminRouter.delete('/:id', requireAdmin, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const existing = await dbGet('SELECT * FROM reservations WHERE id = ?', [id]);
  if (!existing) throw new HttpError(404, 'رزرو پیدا نشد.');
  await dbRun('DELETE FROM reservations WHERE id = ?', [id]);
  await audit(req, 'reservation.deleted', 'reservation', id, { customer_name: existing.customer_name });
  res.json({ ok: true });
}));

adminRouter.get('/export.csv', asyncHandler(async (req, res) => {
  const { where, args } = buildFilters(req.query);
  const rows = await dbAll(`SELECT * FROM reservations ${where} ORDER BY start_at DESC`, args);
  const header = ['ID', 'نام مشتری', 'تلفن', 'ایمیل', 'نوع رزرو', 'شروع', 'پایان', 'نفرات', 'وضعیت', 'منبع', 'یادداشت داخلی', 'تاریخ ثبت'];
  const csvCell = (value) => `"${String(value ?? '').replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`;
  const lines = [header.map(csvCell).join(',')];
  for (const row of rows) {
    lines.push([
      row.id, row.customer_name, row.phone, row.email,
      RESERVATION_TYPES[row.type] || row.type, row.start_at, row.end_at || '',
      row.guests, RESERVATION_STATUSES[row.status] || row.status,
      RESERVATION_SOURCES[row.source] || row.source, row.notes_internal, row.created_at
    ].map(csvCell).join(','));
  }
  await audit(req, 'reservation.exported', 'reservation', null, { count: rows.length });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="flowsee-reservations-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send(`\uFEFF${lines.join('\r\n')}`);
}));

export { adminRouter as reservationsAdminRouter, validateReservationInput, buildFilters };
export default router;
