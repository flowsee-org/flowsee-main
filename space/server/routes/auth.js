import express from 'express';
import { dbGet, dbRun, nowIso, withTransaction } from '../db.js';
import {
  asyncHandler,
  audit,
  clearSessionCookie,
  clientIp,
  createSession,
  hashPassword,
  HttpError,
  limitText,
  publicUser,
  requireAuth,
  requireCsrf,
  setSessionCookie,
  verifyPassword
} from '../security.js';

const router = express.Router();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_FAILED_ATTEMPTS = 8;
const LOCK_WINDOW_MS = 15 * 60 * 1000;

async function countUsers() {
  const row = await dbGet('SELECT COUNT(*) AS count FROM users');
  return Number(row?.count || 0);
}

router.get('/me', asyncHandler(async (req, res) => {
  if (req.user) {
    return res.json({
      authenticated: true,
      setupRequired: false,
      user: req.user,
      csrfToken: req.session.csrfToken
    });
  }
  const users = await countUsers();
  res.json({ authenticated: false, setupRequired: users === 0, user: null, csrfToken: null });
}));

router.post('/setup', asyncHandler(async (req, res) => {
  const existing = await countUsers();
  if (existing > 0) throw new HttpError(409, 'مدیر اولیه قبلاً ساخته شده است. وارد شوید.');

  const name = limitText(req.body?.name, 80);
  const email = limitText(req.body?.email, 160).toLowerCase();
  const password = String(req.body?.password ?? '');
  if (name.length < 2) throw new HttpError(400, 'نام مدیر را وارد کنید.');
  if (!EMAIL_RE.test(email)) throw new HttpError(400, 'ایمیل معتبر وارد کنید.');

  const passwordHash = await hashPassword(password);
  const now = nowIso();
  const userId = await withTransaction(async (tx) => {
    const count = await tx.get('SELECT COUNT(*) AS count FROM users');
    if (Number(count.count) > 0) throw new HttpError(409, 'مدیر اولیه قبلاً ساخته شده است. وارد شوید.');
    const result = await tx.run(
      `INSERT INTO users (name, email, password_hash, role, active, created_at, updated_at)
       VALUES (?, ?, ?, 'admin', 1, ?, ?)`,
      [name, email, passwordHash, now, now]
    );
    return result.lastId;
  });

  const user = await dbGet('SELECT * FROM users WHERE id = ?', [userId]);
  const session = await createSession(userId, req);
  setSessionCookie(req, res, session.token, session.expiresAt);
  req.user = { id: userId, name: user.name, email: user.email, role: user.role };
  await audit(req, 'auth.setup', 'user', userId, { email });

  res.status(201).json({
    authenticated: true,
    user: publicUser({ ...user, active: 1 }),
    csrfToken: session.csrfToken
  });
}));

router.post('/login', asyncHandler(async (req, res) => {
  const email = limitText(req.body?.email, 160).toLowerCase();
  const password = String(req.body?.password ?? '');
  if (!email || !password) throw new HttpError(400, 'ایمیل و رمز عبور را وارد کنید.');

  const ip = clientIp(req);
  const since = new Date(Date.now() - LOCK_WINDOW_MS).toISOString();
  const failed = await dbGet(
    `SELECT COUNT(*) AS count FROM login_attempts
     WHERE success = 0 AND created_at >= ? AND (email = ? OR ip = ?)`,
    [since, email, ip]
  );
  if (Number(failed?.count || 0) >= MAX_FAILED_ATTEMPTS) {
    throw new HttpError(429, 'تلاش‌های ناموفق زیاد بوده است؛ چند دقیقه دیگر دوباره امتحان کنید.');
  }

  const user = await dbGet('SELECT * FROM users WHERE email = ? COLLATE NOCASE LIMIT 1', [email]);
  const valid = user ? await verifyPassword(password, user.password_hash) : false;
  const now = nowIso();

  if (!user || !valid) {
    await dbRun('INSERT INTO login_attempts (email, ip, success, created_at) VALUES (?, ?, 0, ?)', [email, ip, now]);
    throw new HttpError(401, 'ایمیل یا رمز عبور درست نیست.');
  }
  if (!Number(user.active)) {
    await dbRun('INSERT INTO login_attempts (email, ip, success, created_at) VALUES (?, ?, 0, ?)', [email, ip, now]);
    throw new HttpError(403, 'حساب کاربری شما غیرفعال است. با مدیر کل تماس بگیرید.');
  }

  await dbRun('INSERT INTO login_attempts (email, ip, success, created_at) VALUES (?, ?, 1, ?)', [email, ip, now]);
  await dbRun('DELETE FROM login_attempts WHERE created_at < ?', [new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()]);
  await dbRun('UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?', [now, now, user.id]);

  const session = await createSession(user.id, req);
  setSessionCookie(req, res, session.token, session.expiresAt);
  req.user = { id: user.id, name: user.name, email: user.email, role: user.role };
  await audit(req, 'auth.login', 'user', user.id, { email: user.email });

  res.json({
    authenticated: true,
    user: publicUser({ ...user, last_login_at: now, active: 1 }),
    csrfToken: session.csrfToken
  });
}));

router.post('/logout', requireAuth, requireCsrf, asyncHandler(async (req, res) => {
  await dbRun('DELETE FROM sessions WHERE id = ?', [req.session.id]);
  clearSessionCookie(req, res);
  await audit(req, 'auth.logout', 'user', req.user.id);
  res.json({ ok: true });
}));

export default router;
