import crypto from 'node:crypto';
import { promisify } from 'node:util';
import sanitizeHtml from 'sanitize-html';
import { dbGet, dbRun, getSetting, nowIso } from './db.js';
import { IS_PRODUCTION, SESSION_COOKIE, SESSION_HOURS } from './config.js';

const scryptAsync = promisify(crypto.scrypt);
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;

export class HttpError extends Error {
  constructor(status, message, details = null) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const asyncHandler = (fn) => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch(next);
};

export function assert(condition, status, message, details = null) {
  if (!condition) throw new HttpError(status, message, details);
}

export function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

/* --------------------------------------------------------------------------
   Passwords
   -------------------------------------------------------------------------- */

export function validatePassword(password) {
  assert(typeof password === 'string' && password.length >= 8, 400, 'رمز عبور باید حداقل ۸ کاراکتر باشد.');
  assert(password.length <= 200, 400, 'رمز عبور بیش از حد طولانی است.');
  assert(/[A-Za-z\u0600-\u06FF]/.test(password) && /[0-9\u06F0-\u06F9]/.test(password), 400, 'رمز عبور باید شامل حرف و عدد باشد.');
}

export async function hashPassword(password) {
  validatePassword(password);
  const salt = crypto.randomBytes(16);
  const derived = await scryptAsync(password, salt, SCRYPT_KEYLEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: 64 * 1024 * 1024
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('hex')}$${Buffer.from(derived).toString('hex')}`;
}

export async function verifyPassword(password, stored) {
  if (typeof password !== 'string' || typeof stored !== 'string') return false;
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, n, r, p, saltHex, hashHex] = parts;
  try {
    const salt = Buffer.from(saltHex, 'hex');
    const expected = Buffer.from(hashHex, 'hex');
    const derived = await scryptAsync(password, salt, expected.length, {
      N: Number(n),
      r: Number(r),
      p: Number(p),
      maxmem: 64 * 1024 * 1024
    });
    const actual = Buffer.from(derived);
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

/* --------------------------------------------------------------------------
   Secret encryption (AI keys, OAuth secrets, tokens)
   -------------------------------------------------------------------------- */

let cachedKey = null;

async function getEncryptionKey() {
  if (cachedKey) return cachedKey;

  if (process.env.APP_SECRET) {
    cachedKey = crypto.createHash('sha256').update(process.env.APP_SECRET).digest();
    return cachedKey;
  }

  let secret = await getSetting('system.secret', null);
  if (!secret) {
    const generated = randomToken(48);
    await dbRun(
      `INSERT OR IGNORE INTO settings (key, value, updated_by, updated_at) VALUES ('system.secret', ?, NULL, ?)`,
      [JSON.stringify(generated), nowIso()]
    );
    secret = await getSetting('system.secret', generated);
  }
  cachedKey = crypto.createHash('sha256').update(String(secret)).digest();
  return cachedKey;
}

export async function encryptSecret(plainText) {
  if (plainText === null || plainText === undefined || plainText === '') return '';
  const key = await getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(String(plainText), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export async function decryptSecret(payload) {
  if (!payload) return '';
  if (!String(payload).startsWith('v1.')) return '';
  try {
    const [, ivB64, tagB64, dataB64] = String(payload).split('.');
    const key = await getEncryptionKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64url'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64url')), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

export function maskSecret(value) {
  if (!value) return '';
  const text = String(value);
  if (text.length <= 6) return '••••••';
  return `${text.slice(0, 3)}••••••${text.slice(-3)}`;
}

/* --------------------------------------------------------------------------
   Sessions and auth middleware
   -------------------------------------------------------------------------- */

function isSecureRequest(req) {
  return Boolean(req.secure || req.headers['x-forwarded-proto'] === 'https');
}

export async function createSession(userId, req) {
  const token = randomToken(32);
  const csrfToken = randomToken(24);
  const now = nowIso();
  const expiresAt = new Date(Date.now() + SESSION_HOURS * 60 * 60 * 1000).toISOString();

  await dbRun('DELETE FROM sessions WHERE expires_at <= ?', [now]);
  await dbRun(
    `INSERT INTO sessions (user_id, token_hash, csrf_token, expires_at, ip, user_agent, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      userId,
      sha256(token),
      csrfToken,
      expiresAt,
      limitText(clientIp(req), 64),
      limitText(req.get('user-agent') || '', 240),
      now
    ]
  );

  return { token, csrfToken, expiresAt };
}

export function setSessionCookie(req, res, token, expiresAt) {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureRequest(req),
    path: '/',
    expires: new Date(expiresAt)
  });
}

export function clearSessionCookie(req, res) {
  res.clearCookie(SESSION_COOKIE, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureRequest(req),
    path: '/'
  });
}

export async function loadSession(req, _res, next) {
  req.user = null;
  req.session = null;
  const token = req.cookies?.[SESSION_COOKIE];
  if (!token) return next();

  try {
    const row = await dbGet(
      `SELECT s.id AS session_id, s.csrf_token, s.expires_at, s.user_id,
              u.name, u.email, u.role, u.active
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1
       LIMIT 1`,
      [sha256(token), nowIso()]
    );

    if (row) {
      req.user = {
        id: Number(row.user_id),
        name: row.name,
        email: row.email,
        role: row.role
      };
      req.session = {
        id: Number(row.session_id),
        csrfToken: row.csrf_token,
        expiresAt: row.expires_at
      };
    }
  } catch (error) {
    console.error('Session lookup failed:', error.message);
  }

  next();
}

export function requireAuth(req, _res, next) {
  if (!req.user) return next(new HttpError(401, 'برای دسترسی به پنل مدیریت ابتدا وارد شوید.'));
  next();
}

export function requireAdmin(req, _res, next) {
  if (!req.user) return next(new HttpError(401, 'برای دسترسی به پنل مدیریت ابتدا وارد شوید.'));
  if (req.user.role !== 'admin') return next(new HttpError(403, 'این بخش فقط برای مدیر کل در دسترس است.'));
  next();
}

export function requireCsrf(req, _res, next) {
  if (!req.session) return next(new HttpError(401, 'نشست معتبر نیست.'));
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();

  const provided = req.get('x-csrf-token') || '';
  const expected = req.session.csrfToken || '';
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  const valid = a.length === b.length && a.length > 0 && crypto.timingSafeEqual(a, b);
  if (!valid) return next(new HttpError(403, 'توکن امنیتی درخواست معتبر نیست؛ صفحه را دوباره بارگذاری کنید.'));
  next();
}

export function clientIp(req) {
  return String(req.ip || req.socket?.remoteAddress || '').replace(/^::ffff:/, '');
}

export function limitText(value, max = 500) {
  return String(value ?? '').trim().slice(0, max);
}

/* --------------------------------------------------------------------------
   Validation and rich text
   -------------------------------------------------------------------------- */

export function slugify(value, maxLength = 100) {
  const slug = String(value ?? '')
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/[\u200c\u200f\u200e]/g, '-')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');
  return slug.slice(0, maxLength).replace(/-+$/g, '');
}

export function isValidSlug(slug) {
  return typeof slug === 'string' && /^[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*$/u.test(slug) && slug.length <= 100;
}

export function safeUrl(value, { allowRelative = true, allowHash = true, allowMailto = true } = {}) {
  const url = String(value ?? '').trim();
  if (!url) return '';
  if (url.length > 2000) return '';
  if (allowHash && url.startsWith('#')) return url.replace(/[\s<>"']/g, '');
  if (allowRelative && url.startsWith('/') && !url.startsWith('//')) return url.replace(/[\s<>"']/g, '');
  if (allowMailto && /^mailto:[^\s<>"']+$/i.test(url)) return url;
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return parsed.toString();
  } catch {
    return '';
  }
  return '';
}

export function safeMediaUrl(value) {
  const url = safeUrl(value, { allowHash: false, allowMailto: false });
  if (!url) return '';
  if (url.startsWith('/')) return url;
  return url.startsWith('http://') || url.startsWith('https://') ? url : '';
}

export function formatDateTime(value) {
  return value ? new Date(value).toISOString() : null;
}

export function isIsoDate(value) {
  if (!value) return false;
  const date = new Date(value);
  return !Number.isNaN(date.getTime());
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeRichHtml(html) {
  return sanitizeHtml(String(html ?? ''), {
    allowedTags: [
      'h2', 'h3', 'h4', 'p', 'ul', 'ol', 'li', 'blockquote', 'strong', 'b', 'em', 'i',
      'a', 'br', 'hr', 'figure', 'figcaption', 'img', 'table', 'thead', 'tbody', 'tr', 'th', 'td',
      'code', 'pre', 'span'
    ],
    allowedAttributes: {
      a: ['href', 'target', 'rel', 'title'],
      img: ['src', 'alt', 'title', 'loading', 'width', 'height'],
      span: ['dir'],
      th: ['scope', 'colspan', 'rowspan'],
      td: ['colspan', 'rowspan']
    },
    allowedSchemes: ['http', 'https', 'mailto', 'tel'],
    allowedSchemesAppliedToAttributes: ['href', 'src'],
    allowProtocolRelative: false,
    transformTags: {
      h1: 'h2',
      a: (tagName, attribs) => {
        const href = safeUrl(attribs.href || '', { allowRelative: true, allowHash: true, allowMailto: true });
        const out = { ...attribs, href };
        if (attribs.target === '_blank') out.rel = 'noopener noreferrer';
        return { tagName, attribs: out };
      },
      img: (tagName, attribs) => {
        const src = safeMediaUrl(attribs.src || '');
        return {
          tagName,
          attribs: {
            ...attribs,
            src,
            alt: String(attribs.alt || '').slice(0, 300),
            loading: 'lazy'
          }
        };
      }
    },
    exclusiveFilter: (frame) => frame.tag === 'img' && !frame.attribs.src
  });
}

export function stripHtml(html) {
  return sanitizeHtml(String(html ?? ''), { allowedTags: [], allowedAttributes: {} })
    .replace(/\s+/g, ' ')
    .trim();
}

export function countWords(html) {
  const text = stripHtml(html);
  if (!text) return 0;
  return text.split(/\s+/).filter(Boolean).length;
}

export function siteUrl(req) {
  if (process.env.SITE_URL) return process.env.SITE_URL.replace(/\/+$/, '');
  return `${req.protocol}://${req.get('host')}`;
}

export function absoluteUrl(req, value) {
  if (!value) return '';
  if (/^https?:\/\//i.test(value)) return value;
  const base = siteUrl(req);
  return `${base}${value.startsWith('/') ? '' : '/'}${value}`.replace(/^\/space/, '');
}

export async function audit(req, action, entityType = null, entityId = null, details = {}) {
  try {
    await dbRun(
      `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, details_json, ip, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        req.user?.id || null,
        action,
        entityType,
        entityId === null || entityId === undefined ? null : String(entityId),
        JSON.stringify(details || {}),
        clientIp(req),
        nowIso()
      ]
    );
  } catch (error) {
    console.error('Audit log failed:', error.message);
  }
}

export function publicUser(user) {
  return {
    id: Number(user.id),
    name: user.name,
    email: user.email,
    role: user.role,
    active: user.active === undefined ? true : Boolean(user.active),
    lastLoginAt: user.last_login_at || null,
    createdAt: user.created_at || null
  };
}

export const IS_PROD = IS_PRODUCTION;
