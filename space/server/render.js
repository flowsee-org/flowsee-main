import { dbAll, dbGet, getSetting } from './db.js';
import { absoluteUrl, escapeHtml, sanitizeRichHtml } from './security.js';
import { DEFAULT_SITE_SETTINGS } from './default-content.js';
import { buildEntityHead, getSeoMeta, publicPathForEntity } from './seo.js';

export async function getSiteSettings() {
  const stored = (await getSetting('site.settings', null)) || {};
  return { ...DEFAULT_SITE_SETTINGS, ...stored };
}

export async function getHomePage() {
  return dbGet("SELECT * FROM pages WHERE type = 'page' AND template = 'home' LIMIT 1");
}

export async function getCustomPageBySlug(slug) {
  return dbGet(
    `SELECT p.*, u.name AS author_name, m.alt AS featured_alt
     FROM pages p
     LEFT JOIN users u ON u.id = p.author_id
     LEFT JOIN media m ON m.id = p.featured_image_id
     WHERE p.type = 'page' AND p.template = 'custom' AND p.slug = ? AND p.status = 'published'
     LIMIT 1`,
    [slug]
  );
}

export async function getPublishedPostBySlug(slug) {
  return dbGet(
    `SELECT p.*, u.name AS author_name, m.alt AS featured_alt,
            c.name AS category_name, c.slug AS category_slug
     FROM pages p
     LEFT JOIN users u ON u.id = p.author_id
     LEFT JOIN media m ON m.id = p.featured_image_id
     LEFT JOIN categories c ON c.id = p.category_id
     WHERE p.type = 'post' AND p.slug = ? AND p.status = 'published'
     LIMIT 1`,
    [slug]
  );
}

export async function listPublishedPosts({ limit = 30, categorySlug = null, tagSlug = null } = {}) {
  const clauses = ["p.type = 'post'", "p.status = 'published'"];
  const args = [];
  if (categorySlug) {
    clauses.push('c.slug = ?');
    args.push(categorySlug);
  }
  if (tagSlug) {
    clauses.push('EXISTS (SELECT 1 FROM post_tags pt JOIN tags t ON t.id = pt.tag_id WHERE pt.post_id = p.id AND t.slug = ?)');
    args.push(tagSlug);
  }
  args.push(limit);
  return dbAll(
    `SELECT p.*, u.name AS author_name, m.alt AS featured_alt,
            c.name AS category_name, c.slug AS category_slug
     FROM pages p
     LEFT JOIN users u ON u.id = p.author_id
     LEFT JOIN media m ON m.id = p.featured_image_id
     LEFT JOIN categories c ON c.id = p.category_id
     WHERE ${clauses.join(' AND ')}
     ORDER BY COALESCE(p.published_at, p.created_at) DESC
     LIMIT ?`,
    args
  );
}

export async function getPostTags(postId) {
  return dbAll(
    `SELECT t.id, t.name, t.slug FROM post_tags pt JOIN tags t ON t.id = pt.tag_id WHERE pt.post_id = ? ORDER BY t.name`,
    [postId]
  );
}

export async function getRelatedPosts(postId, categoryId = null, limit = 3) {
  return dbAll(
    `SELECT p.id, p.title, p.slug, p.excerpt, p.published_at, p.updated_at,
            m.id AS featured_image_id, m.alt AS featured_alt, c.name AS category_name
     FROM pages p
     LEFT JOIN media m ON m.id = p.featured_image_id
     LEFT JOIN categories c ON c.id = p.category_id
     WHERE p.type = 'post' AND p.status = 'published' AND p.id != ?
       AND (
         EXISTS (SELECT 1 FROM post_related pr WHERE pr.post_id = ? AND pr.related_id = p.id)
         OR (? IS NOT NULL AND p.category_id = ?)
         OR EXISTS (
           SELECT 1 FROM post_tags a JOIN post_tags b ON a.tag_id = b.tag_id
           WHERE a.post_id = ? AND b.post_id = p.id
         )
       )
     ORDER BY CASE WHEN EXISTS (SELECT 1 FROM post_related pr WHERE pr.post_id = ? AND pr.related_id = p.id) THEN 0 ELSE 1 END,
              COALESCE(p.published_at, p.created_at) DESC
     LIMIT ?`,
    [postId, postId, categoryId, categoryId, postId, postId, limit]
  );
}

export function mediaPublicUrl(id) {
  return id ? `/media/${Number(id)}` : '';
}

export function formatPersianDate(value) {
  if (!value) return '';
  try {
    return new Intl.DateTimeFormat('fa-IR', { dateStyle: 'long' }).format(new Date(value));
  } catch {
    return String(value).slice(0, 10);
  }
}

function renderHeader(settings, { active = '' } = {}) {
  const brandFa = escapeHtml(settings.brandFa || 'فلوسی');
  const brandEn = escapeHtml(settings.brandEn || 'FlowSee');
  const logo = escapeHtml(settings.logoUrl || '/images/flowsee-mark.png');
  return `
  <header class="site-header page-header">
    <div class="container header-shell">
      <a class="brand" href="/" aria-label="${brandFa}، صفحه اصلی">
        <img class="brand-mark" src="${logo}" width="32" height="31" alt="">
        <span class="brand-type">
          <span class="brand-fa">${brandFa}</span>
          <span class="brand-en" lang="en" dir="ltr">${brandEn}</span>
        </span>
      </a>
      <nav class="page-nav" aria-label="ناوبری صفحات">
        <a href="/"${active === 'home' ? ' class="is-active"' : ''}>خانه</a>
        <a href="/#workspace">فضاها و امکانات</a>
        <a href="/#gallery">گالری</a>
        <a href="/blog"${active === 'blog' ? ' class="is-active"' : ''}>وبلاگ</a>
        <a href="/#membership">عضویت و رزرو</a>
      </nav>
      <a class="btn btn-primary btn-header" href="${escapeHtml(settings.aznoUrl || 'https://azno.space/space/105821')}" target="_blank" rel="noopener noreferrer">رزرو فضای کار</a>
    </div>
  </header>`;
}

function renderFooter(settings) {
  const brandFa = escapeHtml(settings.brandFa || 'فلوسی');
  const brandEn = escapeHtml(settings.brandEn || 'FlowSee');
  return `
  <footer class="site-footer page-footer" id="contact">
    <div class="container">
      <div class="footer-grid">
        <div class="footer-brand">
          <a class="brand" href="/" aria-label="${brandFa}">
            <img class="brand-mark" src="${escapeHtml(settings.logoUrl || '/images/flowsee-mark.png')}" width="34" height="33" alt="">
            <span class="brand-type">
              <span class="brand-fa">${brandFa}</span>
              <span class="brand-en" lang="en" dir="ltr">${brandEn}</span>
            </span>
          </a>
          <p>${escapeHtml(settings.description || '')}</p>
        </div>
        <nav class="footer-col" aria-label="دسترسی سریع">
          <h2>دسترسی</h2>
          <a href="/#about">درباره فلوسی</a>
          <a href="/#workspace">فضاها و امکانات</a>
          <a href="/#gallery">گالری</a>
          <a href="/blog">وبلاگ</a>
        </nav>
        <div class="footer-col footer-address">
          <h2>نشانی</h2>
          <address>${escapeHtml(settings.address || '')}</address>
          <p>${escapeHtml(settings.hours || '')}</p>
        </div>
        <div class="footer-col">
          <h2>ارتباط</h2>
          ${settings.instagramUrl ? `<a href="${escapeHtml(settings.instagramUrl)}" target="_blank" rel="noopener noreferrer">اینستاگرام فلوسی</a>` : ''}
          ${settings.aznoUrl ? `<a href="${escapeHtml(settings.aznoUrl)}" target="_blank" rel="noopener noreferrer">رزرو آنلاین در ازنو</a>` : ''}
          <p class="footer-handle" lang="en" dir="ltr">${escapeHtml(settings.instagramHandle || '')}</p>
        </div>
      </div>
      <div class="footer-bottom">
        <p>© ۱۴۰۵ ${brandFa}. همه حقوق محفوظ است.</p>
        <a href="/">بازگشت به صفحه اصلی</a>
      </div>
    </div>
  </footer>`;
}

function shell({ head, settings, active = '', body, bodyClass = '' }) {
  return `<!DOCTYPE html>
<html lang="${escapeHtml(settings.defaultLanguage || 'fa')}" dir="rtl">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#f4eee7">
  ${head}
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="preload" href="/fonts/iransans-regular.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="preload" href="/fonts/iransans-bold.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="/styles.css">
  <link rel="stylesheet" href="/pages.css">
</head>
<body class="page-body ${bodyClass}">
  <a class="skip-link" href="#main">رفتن به محتوای اصلی</a>
  ${renderHeader(settings, { active })}
  ${body}
  ${renderFooter(settings)}
</body>
</html>`;
}

function renderPostCard(post) {
  const href = `/blog/${encodeURIComponent(post.slug)}`;
  const image = post.featured_image_id
    ? `<a class="post-card-media" href="${href}" aria-hidden="true" tabindex="-1"><img src="${mediaPublicUrl(post.featured_image_id)}" width="640" height="360" loading="lazy" alt="${escapeHtml(post.featured_alt || post.title)}"></a>`
    : '';
  return `
  <article class="post-card glass-panel">
    ${image}
    <div class="post-card-body">
      <div class="post-card-meta">
        ${post.category_name ? `<span>${escapeHtml(post.category_name)}</span>` : ''}
        ${post.published_at ? `<time datetime="${escapeHtml(new Date(post.published_at).toISOString())}">${escapeHtml(formatPersianDate(post.published_at))}</time>` : ''}
      </div>
      <h2><a href="${href}">${escapeHtml(post.title)}</a></h2>
      <p>${escapeHtml(post.excerpt || '')}</p>
      <a class="text-link" href="${href}"><span>خواندن مقاله</span><svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M19 12H5m6-6-6 6 6 6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></a>
    </div>
  </article>`;
}

export async function renderBlogIndex(req, { categorySlug = null, tagSlug = null } = {}) {
  const settings = await getSiteSettings();
  const posts = await listPublishedPosts({ limit: 50, categorySlug, tagSlug });
  const seoRow = await getSeoMeta('special', 0);
  const head = buildEntityHead(req, { type: 'special', title: 'وبلاگ فلوسی', excerpt: '' }, seoRow, settings, { isBlogIndex: true, posts });
  let title = 'وبلاگ فلوسی';
  let subtitle = 'راهنماها و یادداشت‌هایی درباره کار کردن، فضای اشتراکی و ساختن یک روز کاری بهتر.';
  if (categorySlug) {
    const category = await dbGet('SELECT name FROM categories WHERE slug = ? LIMIT 1', [categorySlug]);
    if (category) {
      title = `دسته‌بندی: ${category.name}`;
      subtitle = 'مقاله‌های این دسته‌بندی را بخوانید.';
    }
  }
  if (tagSlug) {
    const tag = await dbGet('SELECT name FROM tags WHERE slug = ? LIMIT 1', [tagSlug]);
    if (tag) {
      title = `برچسب: ${tag.name}`;
      subtitle = 'مقاله‌های مرتبط با این برچسب.';
    }
  }
  const body = `
  <main id="main" class="page-main container">
    <section class="page-heading" data-reveal>
      <p class="eyebrow">وبلاگ فلوسی</p>
      <h1>${escapeHtml(title)}</h1>
      <p>${escapeHtml(subtitle)}</p>
    </section>
    ${posts.length ? `<section class="blog-grid" aria-label="مقاله‌ها">${posts.map(renderPostCard).join('')}</section>` : `
    <section class="empty-state glass-panel">
      <img src="/images/flowsee-mark.png" width="46" height="45" alt="">
      <h2>هنوز مقاله‌ای منتشر نشده است.</h2>
      <p>اولین مقاله وبلاگ فلوسی به‌زودی از طرف تیم محتوا منتشر می‌شود.</p>
      <a class="btn btn-glass" href="/">بازگشت به صفحه اصلی</a>
    </section>`}
  </main>`;
  return shell({ head, settings, active: 'blog', body, bodyClass: 'page-blog' });
}

export async function renderPostPage(req, post) {
  const settings = await getSiteSettings();
  const seo = await getSeoMeta('post', post.id);
  const head = buildEntityHead(req, post, seo, settings);
  const content = JSON.parse(post.content_json || '{}');
  const html = sanitizeRichHtml(content.html || '');
  const tags = await getPostTags(post.id);
  const related = await getRelatedPosts(post.id, post.category_id, 3);
  const featured = post.featured_image_id
    ? `<figure class="article-featured"><img src="${mediaPublicUrl(post.featured_image_id)}" width="1200" height="675" alt="${escapeHtml(post.featured_alt || post.title)}"></figure>`
    : '';

  const body = `
  <main id="main" class="page-main container">
    <article class="article-shell glass-panel">
      <nav class="breadcrumbs" aria-label="مسیر صفحه">
        <a href="/">خانه</a><span>/</span><a href="/blog">وبلاگ</a><span>/</span><span aria-current="page">${escapeHtml(post.title)}</span>
      </nav>
      <header class="article-head">
        ${post.category_name ? `<a class="article-category" href="/blog/category/${encodeURIComponent(post.category_slug)}">${escapeHtml(post.category_name)}</a>` : ''}
        <h1>${escapeHtml(post.title)}</h1>
        ${post.excerpt ? `<p class="article-excerpt">${escapeHtml(post.excerpt)}</p>` : ''}
        <div class="article-meta">
          ${post.author_name ? `<span>نویسنده: ${escapeHtml(post.author_name)}</span>` : ''}
          ${post.published_at ? `<time datetime="${escapeHtml(new Date(post.published_at).toISOString())}">${escapeHtml(formatPersianDate(post.published_at))}</time>` : ''}
        </div>
      </header>
      ${featured}
      <div class="article-content">${html}</div>
      ${tags.length ? `<div class="article-tags" aria-label="برچسب‌ها">${tags.map((tag) => `<a href="/blog/tag/${encodeURIComponent(tag.slug)}">${escapeHtml(tag.name)}</a>`).join('')}</div>` : ''}
    </article>
    ${related.length ? `<section class="related-posts" aria-labelledby="related-title">
      <div class="section-head section-head--plain"><div><p class="eyebrow">ادامه بخوانید</p><h2 class="section-title" id="related-title">مقاله‌های مرتبط</h2></div></div>
      <div class="blog-grid">${related.map(renderPostCard).join('')}</div>
    </section>` : ''}
    <section class="page-cta glass-panel">
      <div><h2>فضای مناسب کارت رو پیدا کن.</h2><p>فلوسی آماده است تا تجربه متفاوتی از کار کردن را برایت بسازد.</p></div>
      <a class="btn btn-primary" href="${escapeHtml(settings.aznoUrl || 'https://azno.space/space/105821')}" target="_blank" rel="noopener noreferrer">شروع تجربه فلوسی</a>
    </section>
  </main>`;
  return shell({ head, settings, active: 'blog', body, bodyClass: 'page-post' });
}

export async function renderCustomPage(req, page) {
  const settings = await getSiteSettings();
  const seo = await getSeoMeta('page', page.id);
  const head = buildEntityHead(req, page, seo, settings);
  const content = JSON.parse(page.content_json || '{}');
  const html = sanitizeRichHtml(content.html || '');
  const body = `
  <main id="main" class="page-main container">
    <article class="article-shell glass-panel">
      <nav class="breadcrumbs" aria-label="مسیر صفحه">
        <a href="/">خانه</a><span>/</span><span aria-current="page">${escapeHtml(page.title)}</span>
      </nav>
      <header class="article-head">
        <h1>${escapeHtml(page.title)}</h1>
        ${page.excerpt ? `<p class="article-excerpt">${escapeHtml(page.excerpt)}</p>` : ''}
      </header>
      <div class="article-content">${html}</div>
    </article>
    <section class="page-cta glass-panel">
      <div><h2>فضای مناسب کارت رو پیدا کن.</h2><p>فلوسی آماده است تا تجربه متفاوتی از کار کردن را برایت بسازد.</p></div>
      <a class="btn btn-primary" href="${escapeHtml(settings.aznoUrl || 'https://azno.space/space/105821')}" target="_blank" rel="noopener noreferrer">شروع تجربه فلوسی</a>
    </section>
  </main>`;
  return shell({ head, settings, active: '', body, bodyClass: 'page-custom' });
}

export async function renderNotFound(req) {
  const settings = await getSiteSettings();
  const head = `<title>صفحه پیدا نشد | ${escapeHtml(settings.brandFa || 'فلوسی')}</title><meta name="robots" content="noindex, follow"><link rel="canonical" href="${escapeHtml(absoluteUrl(req, '/'))}">`;
  const body = `
  <main id="main" class="page-main container">
    <section class="empty-state glass-panel">
      <p class="eyebrow">خطای ۴۰۴</p>
      <h1>این صفحه پیدا نشد.</h1>
      <p>ممکن است آدرس تغییر کرده باشد یا صفحه حذف شده باشد. به صفحه اصلی برگرد یا از وبلاگ دیدن کن.</p>
      <div class="empty-actions">
        <a class="btn btn-primary" href="/">بازگشت به صفحه اصلی</a>
        <a class="btn btn-glass" href="/blog">خواندن وبلاگ</a>
      </div>
    </section>
  </main>`;
  return shell({ head, settings, body });
}

export async function renderPreviewPage(req, { entityType = 'page', template = 'custom', title = '', excerpt = '', html = '', seo = null, settings = null }) {
  const siteSettings = settings || await getSiteSettings();
  const fakeEntity = {
    id: 0,
    type: entityType,
    template,
    title: title || 'پیش‌نمایش',
    slug: 'preview',
    excerpt: excerpt || '',
    status: 'draft',
    published_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    author_name: ''
  };
  const head = buildEntityHead(req, fakeEntity, seo, siteSettings).replace(/<link rel="canonical"[^>]*>/, '');
  const body = `
  <main id="main" class="page-main container">
    <div class="preview-banner glass-panel">پیش‌نمایش — این صفحه هنوز منتشر نشده است.</div>
    <article class="article-shell glass-panel">
      <header class="article-head">
        <h1>${escapeHtml(title || 'بدون عنوان')}</h1>
        ${excerpt ? `<p class="article-excerpt">${escapeHtml(excerpt)}</p>` : ''}
      </header>
      <div class="article-content">${sanitizeRichHtml(html)}</div>
    </article>
  </main>`;
  return shell({ head, settings: siteSettings, body, bodyClass: 'page-preview' });
}
