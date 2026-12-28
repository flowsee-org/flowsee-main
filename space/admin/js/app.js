import { api, authApi, setCsrfToken } from './api.js';
import { esc, icon, toast, setBusy, initials } from './ui.js';
import { renderDashboard } from './views/dashboard.js';
import { renderPagesList, renderContentEditor } from './views/content.js';
import { renderSeoManager } from './views/seo.js';
import { renderAiAssistant } from './views/ai.js';
import { renderReservations } from './views/operations.js';
import { renderMediaLibrary } from './views/operations.js';
import { renderUsers, renderSettings, renderIntegrations, renderAuditLogs } from './views/settings.js';

const root = document.getElementById('admin-root');
const state = { user: null, csrfToken: '', sidebarOpen: false };

const ROUTE_META = [
  { pattern: /^\/dashboard$/, title: 'داشبورد', sub: 'نمای کلی سایت، محتوا و وضعیت سئو', view: renderDashboard },
  { pattern: /^\/pages$/, title: 'صفحات سایت', sub: 'مدیریت صفحات عمومی، بخش‌های صفحه اصلی و صفحات اختصاصی', view: (ctx) => renderPagesList(ctx, 'page') },
  { pattern: /^\/pages\/new$/, title: 'صفحه جدید', sub: 'ساخت صفحه اختصاصی جدید', view: (ctx) => renderContentEditor(ctx, { type: 'page', id: null }) },
  { pattern: /^\/pages\/edit\/(\d+)$/, title: 'ویرایش صفحه', sub: 'ویرایش محتوا، تصویر و تنظیمات انتشار', view: (ctx) => renderContentEditor(ctx, { type: 'page', id: Number(ctx.params[1]) }) },
  { pattern: /^\/blog$/, title: 'مقالات وبلاگ', sub: 'نویسندگی، دسته‌بندی و انتشار مقالات', view: (ctx) => renderPagesList(ctx, 'post') },
  { pattern: /^\/blog\/new$/, title: 'مقاله جدید', sub: 'نوشتن و انتشار مقاله جدید', view: (ctx) => renderContentEditor(ctx, { type: 'post', id: null }) },
  { pattern: /^\/blog\/edit\/(\d+)$/, title: 'ویرایش مقاله', sub: 'ویرایش مقاله، سئو و تنظیمات انتشار', view: (ctx) => renderContentEditor(ctx, { type: 'post', id: Number(ctx.params[1]) }) },
  { pattern: /^\/seo$/, title: 'مدیریت سئو', sub: 'تنظیمات سئوی صفحات، بررسی فنی، ریدایرکت‌ها و نقشه سایت', view: renderSeoManager },
  { pattern: /^\/ai$/, title: 'دستیار هوش مصنوعی', sub: 'تحلیل، تولید متادیتا، کلیدواژه، مقاله‌نویس و بهینه‌سازی', view: renderAiAssistant },
  { pattern: /^\/reservations$/, title: 'مدیریت رزروها', sub: 'درخواست‌های رزرو، تأیید، رد و خروجی گرفتن', view: renderReservations },
  { pattern: /^\/media$/, title: 'کتابخانه رسانه', sub: 'بارگذاری و مدیریت تصاویر سایت', view: renderMediaLibrary },
  { pattern: /^\/users$/, title: 'کاربران پنل', sub: 'مدیریت دسترسی مدیران و ویرایشگران', admin: true, view: renderUsers },
  { pattern: /^\/settings(?:\/([a-z-]+))?$/, title: 'تنظیمات', sub: 'تنظیمات سایت، سئوی پیش‌فرض و هوش مصنوعی', admin: true, view: (ctx) => renderSettings(ctx, ctx.params[1] || 'general') },
  { pattern: /^\/integrations$/, title: 'اتصال به گوگل', sub: 'Search Console و Google Analytics 4 با OAuth امن', admin: true, view: renderIntegrations },
  { pattern: /^\/audit$/, title: 'گزارش فعالیت', sub: 'ثبت رویدادهای حساس پنل مدیریت', admin: true, view: renderAuditLogs }
];

const ROLE_LABELS = { admin: 'مدیر کل', editor: 'ویرایشگر محتوا' };

function parseHash() {
  const raw = (window.location.hash || '#/dashboard').replace(/^#/, '') || '/dashboard';
  const [pathPart, queryPart = ''] = raw.split('?');
  const path = pathPart.startsWith('/') ? pathPart : `/${pathPart}`;
  return { path, query: new URLSearchParams(queryPart) };
}

function navigate(path) {
  window.location.hash = path.startsWith('#') ? path : `#${path}`;
}

function setTopbar(title, sub = '') {
  const titleEl = document.querySelector('[data-topbar-title]');
  const subEl = document.querySelector('[data-topbar-sub]');
  if (titleEl) titleEl.textContent = title;
  if (subEl) subEl.textContent = sub;
  document.title = `${title} | پنل مدیریت فلوسی`;
}

function applyRoleVisibility() {
  document.querySelectorAll('[data-admin-only]').forEach((el) => {
    el.hidden = state.user?.role !== 'admin';
  });
}

function closeSidebar() {
  state.sidebarOpen = false;
  document.querySelector('.sidebar')?.classList.remove('is-open');
  document.querySelector('.sidebar-overlay')?.classList.remove('is-open');
}

function openSidebar() {
  state.sidebarOpen = true;
  document.querySelector('.sidebar')?.classList.add('is-open');
  document.querySelector('.sidebar-overlay')?.classList.add('is-open');
}

async function handleUnauthorized(message = 'نشست شما منقضی شده است؛ دوباره وارد شوید.') {
  state.user = null;
  state.csrfToken = '';
  setCsrfToken('');
  renderAuth(false, message);
}

/* --------------------------------------------------------------------------
   Auth screen
   -------------------------------------------------------------------------- */

function renderAuth(setupRequired = false, notice = '') {
  const isSetup = Boolean(setupRequired);
  root.innerHTML = `<div class="login-screen">
    <div class="login-card">
      <div class="login-brand">
        <img src="/images/flowsee-mark.png" width="36" height="35" alt="">
        <div><strong>فلوسی</strong><span lang="en" dir="ltr">FlowSee Admin</span></div>
      </div>
      <h1 class="login-title">${isSetup ? 'ساخت مدیر اولیه' : 'ورود به پنل مدیریت'}</h1>
      <p class="login-sub">${isSetup ? 'اولین حساب مدیر کل را بسازید. بعد از این، ورود فقط با ایمیل و رمز عبور انجام می‌شود.' : 'برای مدیریت محتوا، سئو و رزروهای فلوسی وارد شوید.'}</p>
      ${notice ? `<div class="adm-error" style="margin-bottom:12px">${esc(notice)}</div>` : ''}
      <form id="auth-form" class="stack" novalidate>
        ${isSetup ? `
        <div class="field"><label class="field__label" for="auth-name">نام و نام خانوادگی</label><input class="input" id="auth-name" name="name" autocomplete="name" required></div>` : ''}
        <div class="field"><label class="field__label" for="auth-email">ایمیل</label><input class="input" id="auth-email" name="email" type="email" dir="ltr" autocomplete="username" required></div>
        <div class="field">
          <label class="field__label" for="auth-password">رمز عبور</label>
          <div class="media-input">
            <input class="input" id="auth-password" name="password" type="password" autocomplete="${isSetup ? 'new-password' : 'current-password'}" required>
            <button type="button" class="btn btn--soft btn--icon" data-toggle-password aria-label="نمایش رمز عبور">${icon('eye')}</button>
          </div>
          ${isSetup ? '<span class="field__hint">حداقل ۸ کاراکتر، شامل حرف و عدد.</span>' : ''}
        </div>
        ${isSetup ? `
        <div class="field"><label class="field__label" for="auth-confirm">تکرار رمز عبور</label><input class="input" id="auth-confirm" name="confirm" type="password" autocomplete="new-password" required></div>` : ''}
        <div data-auth-error></div>
        <button type="submit" class="btn btn--primary btn--wide">${isSetup ? 'ساخت حساب و ورود' : 'ورود به پنل'}</button>
      </form>
      <p class="login-foot">${isSetup ? 'این حساب نقش «مدیر کل» دارد و می‌تواند کاربران و تنظیمات را مدیریت کند.' : 'دسترسی‌ها بر اساس نقش کاربر (مدیر کل یا ویرایشگر) کنترل می‌شود.'}</p>
    </div>
  </div>`;

  const form = document.getElementById('auth-form');
  const password = form.querySelector('#auth-password');
  form.querySelector('[data-toggle-password]').addEventListener('click', (event) => {
    const show = password.type === 'password';
    password.type = show ? 'text' : 'password';
    event.currentTarget.innerHTML = icon(show ? 'eyeOff' : 'eye');
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const errorBox = form.querySelector('[data-auth-error]');
    errorBox.innerHTML = '';
    const submit = form.querySelector('button[type="submit"]');
    const data = {
      email: form.email.value.trim(),
      password: form.password.value
    };
    if (isSetup) {
      data.name = form.name.value.trim();
      if (data.password !== form.confirm.value) {
        errorBox.innerHTML = '<div class="adm-error">تکرار رمز عبور با رمز واردشده یکسان نیست.</div>';
        return;
      }
    }
    setBusy(submit, true);
    try {
      const result = isSetup ? await authApi.setup({ name: data.name, email: data.email, password: data.password }) : await authApi.login({ email: data.email, password: data.password });
      state.user = result.user;
      state.csrfToken = result.csrfToken;
      setCsrfToken(result.csrfToken);
      renderShell();
      navigate('/dashboard');
      toast(isSetup ? 'حساب مدیر ساخته شد. خوش آمدید!' : 'خوش آمدید!', 'success');
    } catch (error) {
      errorBox.innerHTML = `<div class="adm-error">${esc(error.message)}</div>`;
    } finally {
      setBusy(submit, false);
    }
  });
}

/* --------------------------------------------------------------------------
   Shell
   -------------------------------------------------------------------------- */

function sideLink({ href, label, iconName, adminOnly = false, key = '' }) {
  return `<a class="side-link" href="#${href}" data-route="${key || href.split('/')[1]}" ${adminOnly ? 'data-admin-only' : ''}>${icon(iconName)}<span>${esc(label)}</span></a>`;
}

function renderShell() {
  const user = state.user;
  root.innerHTML = `<div class="admin-shell">
    <aside class="sidebar" id="admin-sidebar" aria-label="ناوبری پنل مدیریت">
      <a class="sidebar__brand" href="#/dashboard">
        <img src="/images/flowsee-mark.png" width="30" height="29" alt="">
        <div><strong>فلوسی</strong><span lang="en" dir="ltr">ADMIN CONSOLE</span></div>
      </a>
      <nav class="side-group">
        <div class="side-label">مدیریت محتوا</div>
        ${sideLink({ href: '/dashboard', label: 'داشبورد', iconName: 'dashboard', key: 'dashboard' })}
        ${sideLink({ href: '/pages', label: 'صفحات سایت', iconName: 'pages', key: 'pages' })}
        ${sideLink({ href: '/blog', label: 'مقالات وبلاگ', iconName: 'blog', key: 'blog' })}
        ${sideLink({ href: '/seo', label: 'مدیریت سئو', iconName: 'seo', key: 'seo' })}
        ${sideLink({ href: '/ai', label: 'دستیار هوش مصنوعی', iconName: 'ai', key: 'ai' })}
        ${sideLink({ href: '/reservations', label: 'رزروها', iconName: 'calendar', key: 'reservations' })}
        ${sideLink({ href: '/media', label: 'کتابخانه رسانه', iconName: 'media', key: 'media' })}
      </nav>
      <nav class="side-group" data-admin-only>
        <div class="side-label">مدیریت سیستم</div>
        ${sideLink({ href: '/users', label: 'کاربران پنل', iconName: 'users', adminOnly: true, key: 'users' })}
        ${sideLink({ href: '/settings', label: 'تنظیمات', iconName: 'settings', adminOnly: true, key: 'settings' })}
        ${sideLink({ href: '/integrations', label: 'اتصال به گوگل', iconName: 'plug', adminOnly: true, key: 'integrations' })}
        ${sideLink({ href: '/audit', label: 'گزارش فعالیت', iconName: 'audit', adminOnly: true, key: 'audit' })}
      </nav>
      <div class="sidebar__foot">
        <div class="sidebar-user">
          <span class="avatar">${esc(initials(user.name))}</span>
          <div class="grow"><strong>${esc(user.name)}</strong><span>${esc(ROLE_LABELS[user.role] || user.role)}</span></div>
        </div>
        <div class="sidebar-foot-actions">
          <a class="side-btn" href="/" target="_blank" rel="noopener">${icon('external')} مشاهده سایت</a>
          <button type="button" class="side-btn" data-logout>${icon('logout')} خروج</button>
        </div>
      </div>
    </aside>
    <div class="sidebar-overlay" data-sidebar-overlay></div>
    <div class="main">
      <header class="topbar">
        <button type="button" class="menu-btn" data-menu-btn aria-label="باز کردن منو">${icon('menu')}</button>
        <div class="topbar__title"><h1 data-topbar-title>داشبورد</h1><p data-topbar-sub></p></div>
        <div class="topbar__actions">
          <span class="badge badge--orange">${esc(ROLE_LABELS[user.role] || user.role)}</span>
          <a class="btn btn--ghost btn--sm" href="#/ai">${icon('spark')} دستیار AI</a>
        </div>
      </header>
      <div class="content" id="view-root"></div>
    </div>
  </div>`;

  applyRoleVisibility();
  document.querySelector('[data-logout]').addEventListener('click', async () => {
    try { await authApi.logout(); } catch { /* session may already be gone */ }
    state.user = null;
    state.csrfToken = '';
    setCsrfToken('');
    renderAuth(false);
    toast('از پنل خارج شدید.', 'info');
  });
  document.querySelector('[data-menu-btn]').addEventListener('click', () => state.sidebarOpen ? closeSidebar() : openSidebar());
  document.querySelector('[data-sidebar-overlay]').addEventListener('click', closeSidebar);
  document.querySelectorAll('.sidebar .side-link').forEach((link) => link.addEventListener('click', closeSidebar));
}

function setActiveNav(key) {
  document.querySelectorAll('.sidebar .side-link').forEach((link) => {
    link.classList.toggle('is-active', link.dataset.route === key);
  });
}

/* --------------------------------------------------------------------------
   Router
   -------------------------------------------------------------------------- */

async function handleRoute() {
  if (!state.user) return;
  closeSidebar();
  const { path, query } = parseHash();
  const meta = ROUTE_META.find((entry) => entry.pattern.test(path));
  const viewRoot = document.getElementById('view-root');
  if (!meta) {
    setTopbar('صفحه پیدا نشد', '');
    viewRoot.innerHTML = `<div class="card"><div class="empty"><div class="empty__icon">${icon('alert')}</div><h3>این بخش پیدا نشد</h3><p>از منوی کناری یکی از بخش‌ها را انتخاب کنید.</p><a class="btn btn--primary" href="#/dashboard">بازگشت به داشبورد</a></div></div>`;
    return;
  }
  const params = path.match(meta.pattern);
  if (meta.admin && state.user.role !== 'admin') {
    toast('این بخش فقط برای مدیر کل در دسترس است.', 'info');
    navigate('/dashboard');
    return;
  }

  const key = path.split('/')[1] || 'dashboard';
  setActiveNav(key === 'settings' ? 'settings' : key);
  setTopbar(meta.title, meta.sub);
  viewRoot.innerHTML = '<div class="card"><div class="loading-block"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div></div>';

  const ctx = {
    root: viewRoot,
    state,
    params,
    query,
    navigate,
    setTopbar,
    refreshChrome: () => { applyRoleVisibility(); }
  };

  try {
    await meta.view(ctx);
  } catch (error) {
    if (error?.status === 401) return handleUnauthorized();
    viewRoot.innerHTML = `<div class="card"><div class="card__body"><div class="adm-error" style="margin-bottom:10px">${esc(error?.message || 'خطا در بارگذاری این بخش')}</div><button type="button" class="btn btn--soft" data-retry>${icon('refresh')} تلاش دوباره</button></div></div>`;
    viewRoot.querySelector('[data-retry]')?.addEventListener('click', handleRoute);
  }
}

window.addEventListener('hashchange', handleRoute);
window.addEventListener('admin:unauthorized', () => { if (state.user) handleUnauthorized(); });

async function boot() {
  try {
    const me = await authApi.me();
    if (me.authenticated) {
      state.user = me.user;
      state.csrfToken = me.csrfToken;
      setCsrfToken(me.csrfToken);
      renderShell();
      if (!window.location.hash) window.location.hash = '#/dashboard';
      else handleRoute();
    } else {
      renderAuth(me.setupRequired);
    }
  } catch (error) {
    root.innerHTML = `<div class="login-screen"><div class="login-card"><div class="adm-error">${esc(error.message || 'ارتباط با سرور برقرار نشد.')}</div><button type="button" class="btn btn--soft" style="margin-top:12px" onclick="location.reload()">تلاش دوباره</button></div></div>`;
  }
}

boot();
