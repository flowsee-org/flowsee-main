import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@libsql/client';
import { DATA_DIR, DB_URL, DB_AUTH_TOKEN } from './config.js';
import {
  DEFAULT_AI_CONFIG,
  DEFAULT_HOME_CONTENT,
  DEFAULT_SEO,
  DEFAULT_SITE_SETTINGS
} from './default-content.js';

if (DB_URL.startsWith('file:')) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

export const db = createClient({
  url: DB_URL,
  authToken: DB_AUTH_TOKEN || undefined
});

export const nowIso = () => new Date().toISOString();

export async function dbAll(sql, args = []) {
  const result = await db.execute({ sql, args });
  return result.rows;
}

export async function dbGet(sql, args = []) {
  const rows = await dbAll(sql, args);
  return rows[0] || null;
}

export async function dbRun(sql, args = []) {
  const result = await db.execute({ sql, args });
  return {
    lastId: Number(result.lastInsertRowid ?? 0),
    changes: Number(result.rowsAffected ?? 0)
  };
}

export async function withTransaction(fn) {
  const tx = await db.transaction('write');
  const helpers = {
    all: async (sql, args = []) => (await tx.execute({ sql, args })).rows,
    get: async (sql, args = []) => (await tx.execute({ sql, args })).rows[0] || null,
    run: async (sql, args = []) => {
      const result = await tx.execute({ sql, args });
      return {
        lastId: Number(result.lastInsertRowid ?? 0),
        changes: Number(result.rowsAffected ?? 0)
      };
    }
  };
  try {
    const value = await fn(helpers);
    await tx.commit();
    return value;
  } catch (error) {
    await tx.rollback();
    throw error;
  }
}

export async function getSetting(key, fallback = null) {
  const row = await dbGet('SELECT value FROM settings WHERE key = ?', [key]);
  if (!row) return fallback;
  try {
    return JSON.parse(row.value);
  } catch {
    return fallback;
  }
}

export async function setSetting(key, value, userId = null) {
  await dbRun(
    `INSERT INTO settings (key, value, updated_by, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
    [key, JSON.stringify(value), userId, nowIso()]
  );
}

export async function transactionSettings(helpers, defaults) {
  for (const [key, value] of Object.entries(defaults)) {
    await helpers.run(
      `INSERT OR IGNORE INTO settings (key, value, updated_by, updated_at) VALUES (?, ?, NULL, ?)`,
      [key, JSON.stringify(value), nowIso()]
    );
  }
}

const MIGRATIONS = [
  {
    version: 1,
    statements: [
      `CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE COLLATE NOCASE,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK(role IN ('admin','editor')),
        active INTEGER NOT NULL DEFAULT 1,
        last_login_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash TEXT NOT NULL UNIQUE,
        csrf_token TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        ip TEXT,
        user_agent TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS login_attempts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        email TEXT,
        ip TEXT,
        success INTEGER NOT NULL,
        created_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_by INTEGER,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS media (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        filename TEXT NOT NULL,
        mime TEXT NOT NULL,
        size INTEGER NOT NULL,
        data BLOB NOT NULL,
        alt TEXT NOT NULL DEFAULT '',
        title TEXT NOT NULL DEFAULT '',
        uploaded_by INTEGER,
        created_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS categories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        slug TEXT NOT NULL UNIQUE,
        description TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS tags (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        slug TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS pages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        type TEXT NOT NULL CHECK(type IN ('page','post')),
        template TEXT NOT NULL DEFAULT 'custom',
        title TEXT NOT NULL,
        slug TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','scheduled')),
        content_json TEXT NOT NULL DEFAULT '{}',
        excerpt TEXT NOT NULL DEFAULT '',
        featured_image_id INTEGER REFERENCES media(id) ON DELETE SET NULL,
        category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
        author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        published_at TEXT,
        scheduled_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(type, slug)
      )`,
      `CREATE INDEX IF NOT EXISTS idx_pages_status ON pages(status, published_at)`,
      `CREATE TABLE IF NOT EXISTS post_tags (
        post_id INTEGER NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
        tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
        PRIMARY KEY (post_id, tag_id)
      )`,
      `CREATE TABLE IF NOT EXISTS post_related (
        post_id INTEGER NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
        related_id INTEGER NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
        PRIMARY KEY (post_id, related_id)
      )`,
      `CREATE TABLE IF NOT EXISTS seo_meta (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        entity_type TEXT NOT NULL CHECK(entity_type IN ('page','post','special')),
        entity_id INTEGER NOT NULL,
        title TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT '',
        focus_keyword TEXT NOT NULL DEFAULT '',
        secondary_keywords TEXT NOT NULL DEFAULT '',
        canonical_url TEXT NOT NULL DEFAULT '',
        og_title TEXT NOT NULL DEFAULT '',
        og_description TEXT NOT NULL DEFAULT '',
        og_image TEXT NOT NULL DEFAULT '',
        robots_index INTEGER NOT NULL DEFAULT 1,
        robots_follow INTEGER NOT NULL DEFAULT 1,
        structured_data TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL,
        UNIQUE(entity_type, entity_id)
      )`,
      `CREATE TABLE IF NOT EXISTS redirects (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        from_path TEXT NOT NULL UNIQUE,
        to_path TEXT NOT NULL,
        status_code INTEGER NOT NULL DEFAULT 301 CHECK(status_code IN (301,302)),
        active INTEGER NOT NULL DEFAULT 1,
        created_by INTEGER,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS reservations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        customer_name TEXT NOT NULL,
        phone TEXT NOT NULL DEFAULT '',
        email TEXT NOT NULL DEFAULT '',
        type TEXT NOT NULL CHECK(type IN ('hourly_desk','day_pass','meeting_room','monthly','private_office')),
        start_at TEXT NOT NULL,
        end_at TEXT,
        guests INTEGER NOT NULL DEFAULT 1,
        status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','cancelled','completed')),
        source TEXT NOT NULL DEFAULT 'admin' CHECK(source IN ('admin','online','instagram','phone','walk_in')),
        notes_internal TEXT NOT NULL DEFAULT '',
        created_by INTEGER,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_reservations_start ON reservations(start_at)`,
      `CREATE TABLE IF NOT EXISTS ai_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER,
        provider TEXT NOT NULL,
        model TEXT NOT NULL,
        action TEXT NOT NULL,
        entity_type TEXT,
        entity_id INTEGER,
        prompt_tokens INTEGER,
        completion_tokens INTEGER,
        total_tokens INTEGER,
        duration_ms INTEGER,
        success INTEGER NOT NULL,
        error TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_ai_logs_created ON ai_logs(created_at)`,
      `CREATE TABLE IF NOT EXISTS ai_recommendations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        entity_type TEXT,
        entity_id INTEGER,
        action TEXT NOT NULL,
        field TEXT,
        value TEXT,
        payload_json TEXT NOT NULL DEFAULT '{}',
        status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','dismissed')),
        created_by INTEGER,
        created_at TEXT NOT NULL,
        reviewed_by INTEGER,
        reviewed_at TEXT
      )`,
      `CREATE TABLE IF NOT EXISTS google_connections (
        service TEXT PRIMARY KEY CHECK(service IN ('gsc','ga4')),
        access_token_enc TEXT,
        refresh_token_enc TEXT,
        token_expires_at TEXT,
        scope TEXT,
        account_email TEXT,
        resource_id TEXT,
        resource_name TEXT,
        resources_json TEXT NOT NULL DEFAULT '[]',
        connected_by INTEGER,
        connected_at TEXT,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS oauth_states (
        state TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL,
        service TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS audit_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER,
        action TEXT NOT NULL,
        entity_type TEXT,
        entity_id TEXT,
        details_json TEXT NOT NULL DEFAULT '{}',
        ip TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at)`
    ]
  },
  {
    version: 2,
    statements: [
      "ALTER TABLE pages ADD COLUMN updated_by INTEGER"
    ]
  }
];

async function runMigrations() {
  await db.execute(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    applied_at TEXT NOT NULL
  )`);

  const appliedRows = await dbAll('SELECT version FROM schema_migrations');
  const applied = new Set(appliedRows.map((row) => Number(row.version)));

  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) continue;
    await withTransaction(async (tx) => {
      for (const statement of migration.statements) {
        await tx.run(statement);
      }
      await tx.run('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)', [
        migration.version,
        nowIso()
      ]);
    });
  }
}

async function seedDefaults() {
  await withTransaction(async (tx) => {
    await transactionSettings(tx, {
      'site.settings': DEFAULT_SITE_SETTINGS,
      'seo.defaults': {
        titleTemplate: '%title% | فلوسی',
        defaultDescription: DEFAULT_SITE_SETTINGS.defaultSeoDescription,
        defaultOgImage: DEFAULT_SITE_SETTINGS.defaultOgImage,
        defaultRobotsIndex: 1
      },
      'ai.config': DEFAULT_AI_CONFIG,
      'integrations.config': {
        googleClientId: '',
        googleClientSecretEnc: '',
        gscSiteUrl: '',
        ga4PropertyId: ''
      }
    });

    await tx.run(
      `INSERT OR IGNORE INTO seo_meta
       (entity_type, entity_id, title, description, focus_keyword, secondary_keywords, canonical_url, og_title, og_description, og_image, robots_index, robots_follow, structured_data, updated_at)
       VALUES ('special', 0, ?, ?, ?, ?, '/blog', ?, ?, ?, 1, 1, '', ?)`,
      [
        'وبلاگ فلوسی | راهنماهای کار و فضای اشتراکی',
        'مقالات و راهنماهای فلوسی درباره کار کردن، بهره‌وری، جلسات کاری و فضای کار اشتراکی در قزوین.',
        'فضای کار اشتراکی قزوین',
        'وبلاگ فلوسی، کار اشتراکی، اتاق جلسه قزوین',
        'وبلاگ فلوسی',
        'راهنماها و مقالات فلوسی برای کار بهتر و فضای کار اشتراکی.',
        DEFAULT_SITE_SETTINGS.defaultOgImage,
        nowIso()
      ]
    );

    const home = await tx.get("SELECT id FROM pages WHERE type = 'page' AND template = 'home' LIMIT 1");
    if (!home) {
      const timestamp = nowIso();
      const inserted = await tx.run(
        `INSERT INTO pages (type, template, title, slug, status, content_json, excerpt, published_at, created_at, updated_at)
         VALUES ('page', 'home', ?, '', 'published', ?, '', ?, ?, ?)`,
        [
          'صفحه اصلی فلوسی',
          JSON.stringify(DEFAULT_HOME_CONTENT),
          timestamp,
          timestamp,
          timestamp
        ]
      );
      await tx.run(
        `INSERT OR IGNORE INTO seo_meta
         (entity_type, entity_id, title, description, focus_keyword, secondary_keywords, canonical_url, og_title, og_description, og_image, robots_index, robots_follow, structured_data, updated_at)
         VALUES ('page', ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, '', ?)`,
        [
          inserted.lastId,
          DEFAULT_SEO.home.title,
          DEFAULT_SEO.home.description,
          DEFAULT_SEO.home.focus_keyword,
          DEFAULT_SEO.home.secondary_keywords,
          DEFAULT_SEO.home.canonical_url,
          DEFAULT_SEO.home.og_title,
          DEFAULT_SEO.home.og_description,
          DEFAULT_SEO.home.og_image,
          timestamp
        ]
      );
    }
  });
}

let initialized = false;

export async function initDb() {
  if (initialized) return;
  try {
    await db.execute('PRAGMA foreign_keys = ON');
  } catch {
    // Remote libSQL HTTP connections do not support session PRAGMAs; foreign keys are enforced by the server.
  }
  await runMigrations();
  await seedDefaults();
  initialized = true;
}

export async function promoteScheduledContent() {
  const now = nowIso();
  await dbRun(
    `UPDATE pages
     SET status = 'published', published_at = COALESCE(published_at, scheduled_at), updated_at = ?
     WHERE status = 'scheduled' AND scheduled_at IS NOT NULL AND scheduled_at <= ?`,
    [now, now]
  );
}
