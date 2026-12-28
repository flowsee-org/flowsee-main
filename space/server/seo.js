import { dbAll, dbGet, dbRun, nowIso } from './db.js';
import {
  absoluteUrl,
  escapeHtml,
  HttpError,
  sanitizeRichHtml,
  siteUrl,
  slugify,
  safeUrl,
  safeMediaUrl,
  stripHtml
} from './security.js';

const SEO_FIELDS = [
  'title',
  'description',
  'focus_keyword',
  'secondary_keywords',
  'canonical_url',
  'og_title',
  'og_description',
  'og_image',
  'robots_index',
  'robots_follow',
  'structured_data'
];

const SEVERITY_ORDER = { critical: 0, warning: 1, info: 2 };
const PRIORITY_ORDER = { high: 0, medium: 1, low: 2 };

export function publicPathForEntity(entity) {
  if (entity.type === 'special') return '/blog';
  if (entity.type === 'post') return `/blog/${entity.slug}`;
  if (entity.template === 'home') return '/';
  return `/p/${entity.slug}`;
}

export function publicUrlForEntity(req, entity) {
  return absoluteUrl(req, publicPathForEntity(entity));
}

export function normalizeRobots(value, fallback = 1) {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'boolean') return value ? 1 : 0;
  return value === 1 || value === '1' || value === true || value === 'true' ? 1 : 0;
}

export async function getSeoMeta(entityType, entityId) {
  const row = await dbGet(
    'SELECT * FROM seo_meta WHERE entity_type = ? AND entity_id = ? LIMIT 1',
    [entityType, entityId]
  );
  return row || null;
}

export function defaultSeoForEntity(entity, siteSettings = {}, defaults = {}) {
  const isPost = entity.type === 'post';
  const titleBase = entity.title || '';
  return {
    entity_type: entity.type,
    entity_id: entity.id,
    title: isPost ? titleBase : `${titleBase} | ${siteSettings.brandFa || 'فلوسی'}`,
    description: entity.excerpt || defaults.defaultDescription || siteSettings.defaultSeoDescription || '',
    focus_keyword: '',
    secondary_keywords: '',
    canonical_url: publicPathForEntity(entity),
    og_title: isPost ? titleBase : `${titleBase} | ${siteSettings.brandFa || 'فلوسی'}`,
    og_description: entity.excerpt || defaults.defaultDescription || siteSettings.defaultSeoDescription || '',
    og_image: defaults.defaultOgImage || siteSettings.defaultOgImage || '',
    robots_index: 1,
    robots_follow: 1,
    structured_data: ''
  };
}

export async function upsertSeoMeta(entityType, entityId, input, helpers = null) {
  const run = helpers?.run || dbRun;
  const get = helpers?.get || dbGet;
  const existing = await get(
    'SELECT * FROM seo_meta WHERE entity_type = ? AND entity_id = ? LIMIT 1',
    [entityType, entityId]
  );
  const base = existing || {
    title: '',
    description: '',
    focus_keyword: '',
    secondary_keywords: '',
    canonical_url: '',
    og_title: '',
    og_description: '',
    og_image: '',
    robots_index: 1,
    robots_follow: 1,
    structured_data: ''
  };

  const next = { ...base };
  for (const field of SEO_FIELDS) {
    if (input[field] !== undefined) next[field] = input[field];
  }

  next.title = String(next.title ?? '').trim().slice(0, 200);
  next.description = String(next.description ?? '').trim().slice(0, 500);
  next.focus_keyword = String(next.focus_keyword ?? '').trim().slice(0, 120);
  next.secondary_keywords = String(next.secondary_keywords ?? '').trim().slice(0, 500);
  next.canonical_url = String(next.canonical_url ?? '').trim().slice(0, 500);
  next.og_title = String(next.og_title ?? '').trim().slice(0, 200);
  next.og_description = String(next.og_description ?? '').trim().slice(0, 500);
  next.og_image = String(next.og_image ?? '').trim().slice(0, 1000);
  next.robots_index = normalizeRobots(next.robots_index, 1);
  next.robots_follow = normalizeRobots(next.robots_follow, 1);
  next.structured_data = String(next.structured_data ?? '').trim().slice(0, 12000);

  if (next.structured_data) {
    try {
      JSON.parse(next.structured_data);
    } catch {
      throw new HttpError(400, 'ساختار داده (Structured Data) باید JSON معتبر باشد.');
    }
  }

  if (next.canonical_url) {
    const valid = next.canonical_url.startsWith('/') || /^https?:\/\//i.test(next.canonical_url);
    if (!valid) throw new HttpError(400, 'آدرس Canonical باید با / یا http(s):// شروع شود.');
  }

  if (existing) {
    await run(
      `UPDATE seo_meta SET title = ?, description = ?, focus_keyword = ?, secondary_keywords = ?,
        canonical_url = ?, og_title = ?, og_description = ?, og_image = ?, robots_index = ?,
        robots_follow = ?, structured_data = ?, updated_at = ?
       WHERE entity_type = ? AND entity_id = ?`,
      [
        next.title, next.description, next.focus_keyword, next.secondary_keywords,
        next.canonical_url, next.og_title, next.og_description, next.og_image,
        next.robots_index, next.robots_follow, next.structured_data, nowIso(),
        entityType, entityId
      ]
    );
  } else {
    await run(
      `INSERT INTO seo_meta
       (entity_type, entity_id, title, description, focus_keyword, secondary_keywords, canonical_url,
        og_title, og_description, og_image, robots_index, robots_follow, structured_data, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        entityType, entityId, next.title, next.description, next.focus_keyword, next.secondary_keywords,
        next.canonical_url, next.og_title, next.og_description, next.og_image,
        next.robots_index, next.robots_follow, next.structured_data, nowIso()
      ]
    );
  }

  return get('SELECT * FROM seo_meta WHERE entity_type = ? AND entity_id = ? LIMIT 1', [entityType, entityId]);
}

function parseContent(row) {
  try {
    return JSON.parse(row.content_json || '{}');
  } catch {
    return {};
  }
}

function getContentHtml(row) {
  const content = parseContent(row);
  return typeof content.html === 'string' ? content.html : '';
}

function findHeadings(html) {
  const headings = [];
  const regex = /<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi;
  let match;
  while ((match = regex.exec(html))) {
    headings.push({ level: Number(match[1]), text: stripHtml(match[2]).slice(0, 120) });
  }
  return headings;
}

function findImagesWithoutAlt(html) {
  const missing = [];
  const regex = /<img\b[^>]*>/gi;
  let match;
  while ((match = regex.exec(html))) {
    const tag = match[0];
    const altMatch = tag.match(/\balt\s*=\s*"([^"]*)"/i);
    if (!altMatch || !altMatch[1].trim()) missing.push(tag.slice(0, 160));
  }
  return missing;
}

function collectHomeImages(row, content, featuredAlt) {
  const missing = [];
  const home = content.home || {};
  if (home.imageUrl && !String(home.imageAlt || '').trim()) missing.push('تصویر هیرو');
  const galleryItems = content.gallery?.items || [];
  galleryItems.forEach((item, index) => {
    if (item.imageUrl && !String(item.imageAlt || '').trim()) missing.push(`تصویر گالری ${index + 1}`);
  });
  Object.entries(content.workspace?.tiles || {}).forEach(([key, tile]) => {
    if (tile.imageUrl && !String(tile.imageAlt || '').trim()) missing.push(`تصویر کارت ${key}`);
  });
  if (row.featured_image_id && !String(featuredAlt || '').trim()) missing.push('تصویر شاخص');
  return missing;
}

function collectInternalLinks(row, content, html) {
  const urls = [];
  const push = (value) => {
    const url = String(value || '').trim();
    if (url) urls.push(url);
  };

  if (row.template === 'home') {
    push(content.home?.primaryCta?.url);
    push(content.home?.secondaryCta?.url);
    push(content.about?.linkUrl);
    Object.values(content.workspace?.tiles || {}).forEach((tile) => push(tile.url));
    Object.values(content.membership?.plans || {}).forEach((plan) => push(plan.href));
  }

  const hrefRegex = /<a\b[^>]*\bhref\s*=\s*"([^"]*)"/gi;
  let match;
  while ((match = hrefRegex.exec(html || ''))) push(match[1]);

  return [...new Set(urls.filter((url) => !/^https?:\/\//i.test(url) && !url.startsWith('mailto:') && !url.startsWith('tel:')))];
}

async function checkInternalTarget(url, row, lookup) {
  if (!url) return true;
  if (url.startsWith('#')) {
    const allowedHome = new Set(['#home', '#about', '#workspace', '#facilities', '#gallery', '#membership', '#contact', '#main']);
    if (row.template === 'home') return allowedHome.has(url);
    return url === '#main';
  }
  if (url.startsWith('/images/') || url.startsWith('/fonts/') || url.startsWith('/api/media/')) return true;
  if (url.startsWith('/api/') || url.startsWith('/admin')) return true;

  const clean = url.split('#')[0].split('?')[0].replace(/\/+$/, '') || '/';
  if (clean === '/') return true;
  if (clean === '/blog') return true;

  let match = clean.match(/^\/p\/([^/]+)$/);
  if (match) {
    const slug = decodeURIComponent(match[1]);
    return lookup.pages.has(`page:p:${slug}`);
  }
  match = clean.match(/^\/blog\/([^/]+)$/);
  if (match) {
    const slug = decodeURIComponent(match[1]);
    return lookup.posts.has(slug);
  }
  const mediaMatch = clean.match(/^\/media\/(\d+)$/);
  if (mediaMatch) return lookup.media.has(Number(mediaMatch[1]));
  return lookup.staticPaths.has(clean);
}

async function buildInternalLookup() {
  const [publishedPages, publishedPosts, mediaRows] = await Promise.all([
    dbAll("SELECT slug FROM pages WHERE type = 'page' AND template = 'custom' AND status = 'published'"),
    dbAll("SELECT slug FROM pages WHERE type = 'post' AND status = 'published'"),
    dbAll('SELECT id FROM media')
  ]);
  return {
    pages: new Set([...publishedPages.map((p) => `page:p:${p.slug}`), 'page:p:home']),
    posts: new Set(publishedPosts.map((p) => p.slug)),
    media: new Set(mediaRows.map((m) => Number(m.id))),
    staticPaths: new Set(['/p', '/robots.txt', '/sitemap.xml', '/favicon.svg'])
  };
}

function pushIssue(issues, base, check, severity, priority, kind, message, why, fix, details = {}) {
  issues.push({
    check,
    severity,
    priority,
    kind,
    message,
    why,
    suggestedFix: fix,
    ...base,
    ...details
  });
}

export async function runSeoAudit(options = {}) {
  const { entityType = null, entityId = null, publishedOnly = true } = options;
  const clauses = [];
  const args = [];
  if (entityType) {
    clauses.push('p.type = ?');
    args.push(entityType);
  }
  if (entityId) {
    clauses.push('p.id = ?');
    args.push(entityId);
  }
  if (publishedOnly && !entityId) clauses.push("p.status = 'published'");

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = await dbAll(
    `SELECT p.*, m.alt AS featured_alt, m.filename AS featured_filename,
            s.title AS seo_title, s.description AS seo_description, s.focus_keyword AS seo_focus_keyword,
            s.secondary_keywords AS seo_secondary_keywords, s.canonical_url AS seo_canonical_url,
            s.og_title AS seo_og_title, s.og_description AS seo_og_description, s.og_image AS seo_og_image,
            s.robots_index AS seo_robots_index, s.robots_follow AS seo_robots_follow,
            s.structured_data AS seo_structured_data
     FROM pages p
     LEFT JOIN media m ON m.id = p.featured_image_id
     LEFT JOIN seo_meta s ON s.entity_type = p.type AND s.entity_id = p.id
     ${where}
     ORDER BY p.updated_at DESC`,
    args
  );

  const includeSpecial = !entityType || entityType === 'special' || (entityType === 'post');
  const publishedPostRow = includeSpecial ? await dbGet("SELECT COUNT(*) AS count FROM pages WHERE type = 'post' AND status = 'published'") : null;
  if (includeSpecial && (Number(publishedPostRow?.count || 0) > 0 || entityType === 'special')) {
    const special = await dbGet(
      `SELECT s.title AS seo_title, s.description AS seo_description, s.focus_keyword AS seo_focus_keyword,
              s.secondary_keywords AS seo_secondary_keywords, s.canonical_url AS seo_canonical_url,
              s.og_title AS seo_og_title, s.og_description AS seo_og_description, s.og_image AS seo_og_image,
              s.robots_index AS seo_robots_index, s.robots_follow AS seo_robots_follow,
              s.structured_data AS seo_structured_data, s.updated_at AS seo_updated_at
       FROM seo_meta s WHERE s.entity_type = 'special' AND s.entity_id = 0 LIMIT 1`
    );
    rows.push({
      id: 0,
      type: 'special',
      template: 'blog_index',
      title: 'وبلاگ فلوسی',
      slug: 'blog',
      status: 'published',
      content_json: '{}',
      excerpt: '',
      featured_image_id: null,
      featured_alt: '',
      updated_at: special?.seo_updated_at || nowIso(),
      seo_title: special?.seo_title || '',
      seo_description: special?.seo_description || '',
      seo_focus_keyword: special?.seo_focus_keyword || '',
      seo_secondary_keywords: special?.seo_secondary_keywords || '',
      seo_canonical_url: special?.seo_canonical_url || '',
      seo_og_title: special?.seo_og_title || '',
      seo_og_description: special?.seo_og_description || '',
      seo_og_image: special?.seo_og_image || '',
      seo_robots_index: special?.seo_robots_index ?? 1,
      seo_robots_follow: special?.seo_robots_follow ?? 1,
      seo_structured_data: special?.seo_structured_data || ''
    });
  }

  const lookup = await buildInternalLookup();
  const titleGroups = new Map();
  const descGroups = new Map();
  for (const row of rows) {
    const t = String(row.seo_title || '').trim().toLowerCase();
    const d = String(row.seo_description || '').trim().toLowerCase();
    if (t) titleGroups.set(t, [...(titleGroups.get(t) || []), row.id]);
    if (d) descGroups.set(d, [...(descGroups.get(d) || []), row.id]);
  }

  const allIssues = [];
  const entities = [];

  for (const row of rows) {
    const content = parseContent(row);
    const html = getContentHtml(row);
    const entityTypeValue = row.type;
    const path = publicPathForEntity(row);
    const base = {
      entityType: entityTypeValue,
      entityId: Number(row.id),
      entityTitle: row.title,
      url: path,
      status: row.status
    };
    const issues = [];
    let passed = 0;
    let total = 0;
    const test = async (check, ok, severity, priority, kind, message, why, fix, details = {}) => {
      total += 1;
      if (ok) {
        passed += 1;
      } else {
        pushIssue(issues, base, check, severity, priority, kind, message, why, fix, details);
      }
    };

    const seoTitle = String(row.seo_title || '').trim();
    const seoDescription = String(row.seo_description || '').trim();
    const isHome = row.template === 'home';
    const isPost = row.type === 'post';
    const isSpecial = row.type === 'special';
    const isHtmlEntity = !isHome && !isSpecial;

    await test(
      'seo_title',
      Boolean(seoTitle),
      'critical', 'high', 'technical',
      'عنوان سئو ثبت نشده است.',
      'عنوان سئو همان چیزی است که کاربر در نتایج گوگل و تب مرورگر می‌بیند و روی نرخ کلیک اثر مستقیم دارد.',
      'در بخش «سئو» یک عنوان جذاب و شامل کلیدواژه اصلی بنویسید؛ طول مناسب حدود ۴۵ تا ۶۰ کاراکتر است.',
      { actual: seoTitle.length }
    );
    if (seoTitle) {
      await test(
        'seo_title_length',
        seoTitle.length >= 25 && seoTitle.length <= 65,
        'warning', 'medium', 'content',
        'طول عنوان سئو خارج از محدوده پیشنهادی است.',
        'عنوان‌های خیلی کوتاه اطلاعات کافی ندارند و عنوان‌های بلندتر از حدود ۶۰ کاراکتر در نتایج گوگل بریده می‌شوند.',
        'عنوان را به حدود ۴۵ تا ۶۰ کاراکتر برسانید و پیام اصلی را در ابتدای آن نگه دارید.',
        { actual: seoTitle.length, recommended: '25–65 characters' }
      );
    }

    await test(
      'meta_description',
      Boolean(seoDescription),
      'critical', 'high', 'technical',
      'توضیحات متا ثبت نشده است.',
      'توضیحات متا خلاصه صفحه در نتایج جستجو است و به کاربر کمک می‌کند قبل از کلیک تصمیم بگیرد.',
      'توضیحی طبیعی در حدود ۱۲۰ تا ۱۶۰ کاراکتر بنویسید که ارزش صفحه را روشن کند و کلیدواژه اصلی را به‌صورت طبیعی داشته باشد.',
      { actual: seoDescription.length }
    );
    if (seoDescription) {
      await test(
        'meta_description_length',
        seoDescription.length >= 70 && seoDescription.length <= 165,
        'warning', 'medium', 'content',
        'طول توضیحات متا خارج از محدوده پیشنهادی است.',
        'توضیح کوتاه پیام را منتقل نمی‌کند و توضیح بسیار بلند ممکن است در نتایج جستجو کامل نمایش داده نشود.',
        'توضیحات را به حدود ۱۲۰ تا ۱۶۰ کاراکتر برسانید.',
        { actual: seoDescription.length, recommended: '70–165 characters' }
      );
    }

    if (seoTitle) {
      await test(
        'duplicate_title',
        (titleGroups.get(seoTitle.toLowerCase()) || []).length <= 1,
        'critical', 'high', 'technical',
        'عنوان سئو با صفحه دیگری تکراری است.',
        'عنوان‌های تکراری رقابت داخلی بین صفحات ایجاد می‌کنند و تشخیص صفحه مناسب را برای گوگل سخت‌تر می‌کنند.',
        'برای این صفحه یک عنوان متمایز بنویسید که تفاوت آن با سایر صفحات مشخص باشد.'
      );
    }

    if (seoDescription) {
      await test(
        'duplicate_description',
        (descGroups.get(seoDescription.toLowerCase()) || []).length <= 1,
        'warning', 'medium', 'technical',
        'توضیحات متا با صفحه دیگری تکراری است.',
        'توضیحات یکسان باعث می‌شود صفحات در نتایج جستجو قابل‌تشخیص نباشند.',
        'برای این صفحه توضیحی اختصاصی بنویسید.'
      );
    }

    await test(
      'h1',
      Boolean(String(row.title || '').trim()),
      'critical', 'high', 'technical',
      'عنوان اصلی (H1) مشخص نیست.',
      'H1 موضوع اصلی صفحه را به کاربر و موتور جستجو معرفی می‌کند.',
      'عنوان اصلی صفحه را در ویرایشگر محتوا وارد کنید.'
    );

    if (isHtmlEntity) {
      const headings = findHeadings(html);
      let hierarchyOk = true;
      let previousLevel = 1;
      for (const heading of headings) {
        if (heading.level > previousLevel + 1) {
          hierarchyOk = false;
          break;
        }
        previousLevel = heading.level;
      }
      await test(
        'heading_hierarchy',
        hierarchyOk,
        'warning', 'medium', 'technical',
        'ترتیب تیترهای محتوا یک پله رد شده است.',
        'پرش از H2 به H4 سلسله‌مراتب محتوا را برای کاربر و گوگل نامفهوم می‌کند.',
        'تیترها را به‌ترتیب H2، سپس H3 و در صورت نیاز H4 بنویسید.'
      );

      const imagesMissingAlt = findImagesWithoutAlt(html);
      await test(
        'image_alt',
        imagesMissingAlt.length === 0,
        'warning', 'medium', 'technical',
        'برخی تصاویر متن جایگزین (ALT) ندارند.',
        'متن جایگزین به کاربران کم‌بینا و موتورهای جستجو کمک می‌کند تصویر را بفهمند.',
        'برای همه تصاویر داخل محتوا متن ALT توصیفی بنویسید.',
        { count: imagesMissingAlt.length }
      );

      const words = stripHtml(html).split(/\s+/).filter(Boolean).length;
      const minimumWords = isPost ? 180 : 60;
      await test(
        'content_length',
        words >= minimumWords,
        'warning', 'medium', 'content',
        'محتوای این صفحه کوتاه است.',
        'محتوای کوتاه معمولاً پاسخ کامل‌تری به نیاز کاربر نمی‌دهد و شانس دیده‌شدن در جستجو را کم می‌کند.',
        isPost
          ? 'مقاله را با بخش‌های مفید و پاسخ‌محور کامل‌تر کنید؛ حداقل حدود ۱۸۰ کلمه برای یک مقاله کوتاه منطقی است.'
          : 'به صفحه توضیح بیشتری اضافه کنید یا از ابزار بازنویسی هوش مصنوعی برای کامل‌کردن آن استفاده کنید.',
        { actual: words, recommendedMin: minimumWords }
      );

      const h2Count = headings.filter((h) => h.level === 2).length;
      await test(
        'content_structure',
        !isPost || h2Count > 0,
        'warning', 'medium', 'content',
        'مقاله تیتر میانی (H2) ندارد.',
        'تیترهای میانی به خوانایی و درک ساختار مقاله کمک می‌کنند.',
        'مقاله را به چند بخش با تیتر H2 تقسیم کنید.'
      );
    }

    if (!isHome && !isSpecial && row.featured_image_id) {
      await test(
        'featured_image_alt',
        Boolean(String(row.featured_alt || '').trim()),
        'warning', 'medium', 'technical',
        'تصویر شاخص این صفحه متن جایگزین (ALT) ندارد.',
        'متن جایگزین تصویر شاخص در کارت‌های وبلاگ، اشتراک‌گذاری و دسترس‌پذیری استفاده می‌شود.',
        'در کتابخانه رسانه، برای تصویر شاخص یک متن ALT توصیفی وارد کنید.'
      );
    }

    const missingAlt = isHome ? collectHomeImages(row, content, row.featured_alt) : [];
    if (isHome) {
      await test(
        'image_alt',
        missingAlt.length === 0,
        'warning', 'medium', 'technical',
        'برخی تصاویر صفحه اصلی متن جایگزین ندارند.',
        'متن جایگزین برای دسترس‌پذیری و درک تصاویر توسط موتور جستجو ضروری است.',
        'برای تصویر هیرو، گالری و کارت‌های فضاها متن ALT توصیفی وارد کنید.',
        { count: missingAlt.length }
      );
      await test(
        'content_structure',
        Boolean(content.home?.title && content.home?.lead && content.about?.title),
        'warning', 'medium', 'content',
        'ساختار محتوای صفحه اصلی کامل نیست.',
        'بخش‌های اصلی صفحه اصلی باید عنوان و متن قابل‌خواندن داشته باشند.',
        'در ویرایشگر صفحه اصلی، بخش‌های هیرو و درباره فلوسی را کامل کنید.'
      );
    }

    const internalLinks = collectInternalLinks(row, content, html);
    let brokenLinks = [];
    for (const link of internalLinks) {
      if (!(await checkInternalTarget(link, row, lookup))) brokenLinks.push(link);
    }
    await test(
      'internal_links',
      brokenLinks.length === 0,
      'warning', 'medium', 'technical',
      'برخی لینک‌های داخلی به مقصد معتبری اشاره نمی‌کنند.',
      'لینک خراب تجربه کاربر را خراب می‌کند و ارزش لینک‌سازی داخلی را از بین می‌برد.',
      'آدرس لینک را اصلاح کنید یا صفحه مقصد را منتشر کنید.',
      { links: brokenLinks }
    );

    await test(
      'canonical',
      Boolean(String(row.seo_canonical_url || '').trim()),
      'warning', 'medium', 'technical',
      'آدرس Canonical ثبت نشده است.',
      'تگ Canonical مشخص می‌کند کدام نسخه از صفحه، نسخه اصلی برای ایندکس است.',
      `آدرس Canonical را معمولاً برابر با مسیر همین صفحه قرار دهید: ${path}`
    );

    const noindex = Number(row.seo_robots_index ?? 1) === 0;
    await test(
      'indexing',
      !(noindex && row.status === 'published'),
      'warning', 'medium', 'technical',
      'این صفحه منتشر شده اما روی noindex تنظیم شده است.',
      'با noindex بودن، صفحه در نتایج گوگل نمایش داده نمی‌شود.',
      'اگر می‌خواهید صفحه ایندکس شود، گزینه «اجازه ایندکس» را فعال کنید.'
    );

    let canonicalMismatch = false;
    const canonical = String(row.seo_canonical_url || '').trim();
    if (canonical && !noindex && row.status === 'published') {
      const canonicalPath = canonical.startsWith('http') ? (() => {
        try { return new URL(canonical).pathname; } catch { return canonical; }
      })() : canonical;
      const normalized = (value) => value.split('#')[0].split('?')[0].replace(/\/+$/, '') || '/';
      canonicalMismatch = normalized(canonicalPath) !== normalized(path);
    }
    await test(
      'canonical_target',
      !canonicalMismatch,
      'warning', 'medium', 'technical',
      'آدرس Canonical به مسیر دیگری اشاره می‌کند.',
      'اگر Canonical با آدرس واقعی صفحه یکی نباشد، ممکن است صفحه به‌درستی ایندکس نشود.',
      `مقدار Canonical را با مسیر ${path} هماهنگ کنید.`
    );

    let structuredValid = true;
    if (row.seo_structured_data) {
      try { JSON.parse(row.seo_structured_data); } catch { structuredValid = false; }
    }
    await test(
      'structured_data',
      structuredValid,
      'warning', 'low', 'technical',
      'ساختار داده (Structured Data) معتبر نیست.',
      'JSON نامعتبر باعث می‌شود موتور جستجو داده ساختاریافته صفحه را نادیده بگیرد.',
      'یک شیء JSON معتبر وارد کنید یا فیلد را خالی بگذارید تا داده پیش‌فرض تولید شود.'
    );

    entities.push({
      entityType: entityTypeValue,
      entityId: Number(row.id),
      title: row.title,
      url: path,
      status: row.status,
      updatedAt: row.updated_at,
      passedChecks: passed,
      totalChecks: total,
      issues
    });
    allIssues.push(...issues);
  }

  allIssues.sort((a, b) => {
    const s = SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
    if (s !== 0) return s;
    const p = PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority];
    if (p !== 0) return p;
    return a.entityTitle.localeCompare(b.entityTitle, 'fa');
  });

  const counts = {
    critical: allIssues.filter((i) => i.severity === 'critical').length,
    warning: allIssues.filter((i) => i.severity === 'warning').length,
    info: allIssues.filter((i) => i.severity === 'info').length
  };
  const totalChecks = entities.reduce((sum, e) => sum + e.totalChecks, 0);
  const passedChecks = entities.reduce((sum, e) => sum + e.passedChecks, 0);
  const technicalIssues = allIssues.filter((i) => i.kind === 'technical').length;
  const contentIssues = allIssues.filter((i) => i.kind === 'content').length;

  return {
    generatedAt: nowIso(),
    scope: entityId ? 'entity' : publishedOnly ? 'published' : 'all',
    summary: {
      entitiesChecked: entities.length,
      totalChecks,
      passedChecks,
      failedChecks: totalChecks - passedChecks,
      healthPercent: totalChecks ? Math.round((passedChecks / totalChecks) * 100) : 100,
      issues: counts,
      technicalIssues,
      contentIssues,
      note: 'درصد سلامت از نسبت بررسی‌های فنی و ساختاری انجام‌شده به کل بررسی‌ها محاسبه می‌شود و یک امتیاز سلیقه‌ای یا تخمین رتبه گوگل نیست.'
    },
    issues: allIssues,
    entities
  };
}

export async function getChecklistForEntity(entityType, entityId) {
  const audit = await runSeoAudit({ entityType, entityId, publishedOnly: false });
  const entity = audit.entities[0] || null;
  const allChecks = [
    ['seo_title', 'عنوان سئو'],
    ['meta_description', 'توضیحات متا'],
    ['duplicate_title', 'یکتایی عنوان'],
    ['duplicate_description', 'یکتایی توضیحات'],
    ['h1', 'عنوان اصلی H1'],
    ['heading_hierarchy', 'سلسله‌مراتب تیترها'],
    ['image_alt', 'متن جایگزین تصاویر'],
    ['featured_image_alt', 'متن جایگزین تصویر شاخص'],
    ['internal_links', 'لینک‌های داخلی'],
    ['canonical', 'آدرس Canonical'],
    ['indexing', 'وضعیت ایندکس'],
    ['content_structure', 'ساختار محتوا']
  ];
  const failing = new Set((entity?.issues || []).map((i) => i.check));
  return {
    entity,
    checklist: allChecks.map(([key, label]) => ({
      key,
      label,
      passed: !failing.has(key),
      issue: (entity?.issues || []).find((i) => i.check === key) || null
    })),
    summary: audit.summary,
    note: audit.summary.note
  };
}

/* --------------------------------------------------------------------------
   Public head generation
   -------------------------------------------------------------------------- */

function validStructuredJson(text) {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function jsonForScript(value) {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
}

function metaTag(name, content) {
  if (!content) return '';
  return `<meta name="${escapeHtml(name)}" content="${escapeHtml(content)}">`;
}

function propertyTag(property, content) {
  if (!content) return '';
  return `<meta property="${escapeHtml(property)}" content="${escapeHtml(content)}">`;
}

function resolveCanonical(req, seo, entity) {
  const canonical = String(seo?.canonical_url || '').trim();
  if (canonical) return absoluteUrl(req, canonical);
  return publicUrlForEntity(req, entity);
}

function buildLocalBusinessJson(req, settings) {
  return {
    '@context': 'https://schema.org',
    '@type': 'LocalBusiness',
    name: settings.brandFa || 'فلوسی',
    alternateName: settings.brandEn || 'FlowSee',
    description: settings.defaultSeoDescription || settings.description || '',
    image: absoluteUrl(req, settings.defaultOgImage || '/images/workspace-wide.jpg'),
    url: `${siteUrl(req)}/`,
    address: {
      '@type': 'PostalAddress',
      streetAddress: settings.address || '',
      addressLocality: 'قزوین',
      addressCountry: 'IR'
    },
    openingHoursSpecification: {
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
      opens: '08:00',
      closes: '22:00'
    },
    sameAs: settings.instagramUrl ? [settings.instagramUrl] : []
  };
}

export function buildHomeHead(req, settings, seo = null) {
  const title = String(seo?.title || settings.defaultSeoTitle || 'فلوسی | فضای کار اشتراکی در قزوین').trim();
  const description = String(seo?.description || settings.defaultSeoDescription || '').trim();
  const canonical = seo?.canonical_url ? absoluteUrl(req, seo.canonical_url) : `${siteUrl(req)}/`;
  const noindex = Number(seo?.robots_index ?? 1) === 0;
  const nofollow = Number(seo?.robots_follow ?? 1) === 0;
  const ogTitle = String(seo?.og_title || title).trim();
  const ogDescription = String(seo?.og_description || description).trim();
  const ogImage = absoluteUrl(req, seo?.og_image || settings.defaultOgImage || '/images/workspace-wide.jpg');
  const customStructured = validStructuredJson(seo?.structured_data);
  const structured = customStructured || buildLocalBusinessJson(req, settings);

  return [
    `<title>${escapeHtml(title)}</title>`,
    metaTag('description', description),
    metaTag('robots', `${noindex ? 'noindex' : 'index'}, ${nofollow ? 'nofollow' : 'follow'}`),
    `<link rel="canonical" href="${escapeHtml(canonical)}">`,
    propertyTag('og:type', 'website'),
    propertyTag('og:locale', 'fa_IR'),
    propertyTag('og:site_name', settings.brandFa || 'فلوسی'),
    propertyTag('og:title', ogTitle),
    propertyTag('og:description', ogDescription),
    propertyTag('og:image', ogImage),
    propertyTag('og:url', canonical),
    metaTag('twitter:card', 'summary_large_image'),
    `<script type="application/ld+json">${jsonForScript(structured)}</script>`
  ].filter(Boolean).join('\n  ');
}

export function buildEntityHead(req, entity, seo, settings, { isBlogIndex = false, posts = [] } = {}) {
  const title = String(seo?.title || (isBlogIndex ? `وبلاگ | ${settings.brandFa || 'فلوسی'}` : `${entity.title} | ${settings.brandFa || 'فلوسی'}`)).trim();
  const description = String(seo?.description || entity.excerpt || settings.defaultSeoDescription || '').trim();
  const canonicalPath = isBlogIndex ? '/blog' : seo?.canonical_url || publicPathForEntity(entity);
  const canonical = absoluteUrl(req, canonicalPath);
  const noindex = Number(seo?.robots_index ?? 1) === 0;
  const nofollow = Number(seo?.robots_follow ?? 1) === 0;
  const ogTitle = String(seo?.og_title || title).trim();
  const ogDescription = String(seo?.og_description || description).trim();
  const ogImage = absoluteUrl(req, seo?.og_image || settings.defaultOgImage || '/images/workspace-wide.jpg');

  let structured;
  const custom = validStructuredJson(seo?.structured_data);
  if (custom) {
    structured = custom;
  } else if (isBlogIndex) {
    structured = {
      '@context': 'https://schema.org',
      '@type': 'Blog',
      name: `وبلاگ ${settings.brandFa || 'فلوسی'}`,
      url: canonical,
      blogPost: posts.slice(0, 10).map((post) => ({
        '@type': 'BlogPosting',
        headline: post.title,
        url: absoluteUrl(req, `/blog/${post.slug}`),
        datePublished: post.published_at || undefined
      }))
    };
  } else if (entity.type === 'post') {
    structured = {
      '@context': 'https://schema.org',
      '@type': 'BlogPosting',
      headline: entity.title,
      description,
      image: ogImage ? [ogImage] : undefined,
      datePublished: entity.published_at || undefined,
      dateModified: entity.updated_at || undefined,
      author: entity.author_name ? { '@type': 'Person', name: entity.author_name } : { '@type': 'Organization', name: settings.brandFa || 'فلوسی' },
      publisher: { '@type': 'Organization', name: settings.brandFa || 'فلوسی' },
      mainEntityOfPage: canonical
    };
  } else {
    structured = {
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      name: title,
      description,
      url: canonical,
      isPartOf: { '@type': 'WebSite', name: settings.brandFa || 'فلوسی', url: `${siteUrl(req)}/` }
    };
  }

  return [
    `<title>${escapeHtml(title)}</title>`,
    metaTag('description', description),
    metaTag('robots', `${noindex ? 'noindex' : 'index'}, ${nofollow ? 'nofollow' : 'follow'}`),
    `<link rel="canonical" href="${escapeHtml(canonical)}">`,
    propertyTag('og:type', entity.type === 'post' ? 'article' : 'website'),
    propertyTag('og:locale', 'fa_IR'),
    propertyTag('og:site_name', settings.brandFa || 'فلوسی'),
    propertyTag('og:title', ogTitle),
    propertyTag('og:description', ogDescription),
    propertyTag('og:image', ogImage),
    propertyTag('og:url', canonical),
    metaTag('twitter:card', 'summary_large_image'),
    `<link rel="alternate" type="application/rss+xml" title="وبلاگ فلوسی" href="${escapeHtml(`${siteUrl(req)}/blog`)}">`,
    `<script type="application/ld+json">${jsonForScript(structured)}</script>`
  ].filter(Boolean).join('\n  ');
}

export async function renderSitemapXml(req) {
  const [pages, posts, homeSeo, defaults] = await Promise.all([
    dbAll("SELECT slug, updated_at FROM pages WHERE type = 'page' AND template = 'custom' AND status = 'published' ORDER BY updated_at DESC"),
    dbAll("SELECT slug, updated_at FROM pages WHERE type = 'post' AND status = 'published' ORDER BY updated_at DESC"),
    dbGet("SELECT s.robots_index FROM pages p LEFT JOIN seo_meta s ON s.entity_type = p.type AND s.entity_id = p.id WHERE p.type = 'page' AND p.template = 'home' LIMIT 1"),
    dbAll("SELECT p.type, p.id, s.robots_index FROM pages p LEFT JOIN seo_meta s ON s.entity_type = p.type AND s.entity_id = p.id WHERE p.status = 'published'")
  ]);
  const base = siteUrl(req);
  const urls = [];
  if (Number(homeSeo?.robots_index ?? 1) !== 0) {
    urls.push({ loc: `${base}/`, lastmod: null, priority: '1.0' });
  }
  const indexMap = new Map(defaults.map((r) => [`${r.type}:${r.id}`, Number(r.robots_index ?? 1)]));
  const allRows = await dbAll("SELECT id, type, template, slug, updated_at FROM pages WHERE status = 'published' ORDER BY updated_at DESC");
  for (const row of allRows) {
    if (indexMap.get(`${row.type}:${row.id}`) === 0) continue;
    if (row.type === 'page' && row.template === 'home') continue;
    if (row.type === 'page') urls.push({ loc: `${base}/p/${encodeURIComponent(row.slug)}`, lastmod: row.updated_at, priority: '0.7' });
    if (row.type === 'post') urls.push({ loc: `${base}/blog/${encodeURIComponent(row.slug)}`, lastmod: row.updated_at, priority: '0.6' });
  }
  if (posts.length) urls.push({ loc: `${base}/blog`, lastmod: posts[0]?.updated_at || null, priority: '0.5' });

  const body = urls.map((entry) => {
    const lastmod = entry.lastmod ? `<lastmod>${escapeHtml(new Date(entry.lastmod).toISOString())}</lastmod>` : '';
    return `  <url><loc>${escapeHtml(entry.loc)}</loc>${lastmod}<priority>${entry.priority}</priority></url>`;
  }).join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
}

export function renderRobotsTxt(req) {
  const base = siteUrl(req);
  return [
    'User-agent: *',
    'Allow: /',
    'Disallow: /admin',
    'Disallow: /admin/',
    'Disallow: /api/admin/',
    '',
    `Sitemap: ${base}/sitemap.xml`,
    ''
  ].join('\n');
}

export { SEO_FIELDS };
