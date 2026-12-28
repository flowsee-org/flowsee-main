import { api } from '../api.js';
import {
  badge, confirmDialog, dt, esc, field, icon, openMediaPicker, openModal, readForm, setBusy, statusBadge, toast
} from '../ui.js';
import { renderGa4Performance, renderGscPerformance } from './dashboard.js';

/* --------------------------------------------------------------------------
   Users
   -------------------------------------------------------------------------- */

function openUserModal(user, onSaved) {
  const isEdit = Boolean(user);
  const modal = openModal({
    title: isEdit ? 'ویرایش کاربر' : 'افزودن کاربر جدید',
    body: `<form id="user-form" class="form-grid" novalidate>
      ${field({ label: 'نام و نام خانوادگی', name: 'name', value: user?.name || '', span: true, required: true })}
      ${field({ label: 'ایمیل', name: 'email', type: 'email', value: user?.email || '', dir: 'ltr', required: true })}
      ${field({ label: 'نقش', name: 'role', type: 'select', value: user?.role || 'editor', options: [{ value: 'admin', label: 'مدیر کل — دسترسی کامل' }, { value: 'editor', label: 'ویرایشگر محتوا — محتوا، سئو، رزروها، AI' }] })}
      ${field({ label: isEdit ? 'رمز عبور جدید (اختیاری)' : 'رمز عبور', name: 'password', type: 'password', dir: 'ltr', required: !isEdit, hint: isEdit ? 'برای تغییر رمز پر کنید؛ در غیر این صورت خالی بگذارید.' : 'حداقل ۸ کاراکتر شامل حرف و عدد.' })}
      ${isEdit ? `<div class="field span-2"><label class="checkbox-row"><input type="checkbox" name="active" ${user.active !== false ? 'checked' : ''} ${user.id === window.__currentUserId ? 'disabled' : ''}><span>حساب فعال باشد</span></label></div>` : ''}
      <div class="span-2" data-user-error></div>
    </form>`,
    footer: `<button type="button" class="btn btn--ghost" data-cancel>انصراف</button><button type="button" class="btn btn--primary" data-save>${icon('check')} ${isEdit ? 'ذخیره تغییرات' : 'ساخت کاربر'}</button>`
  });
  modal.footEl.querySelector('[data-cancel]').addEventListener('click', modal.close);
  modal.footEl.querySelector('[data-save]').addEventListener('click', async () => {
    const form = modal.bodyEl.querySelector('#user-form');
    const errorBox = form.querySelector('[data-user-error]');
    errorBox.innerHTML = '';
    const data = readForm(form);
    const payload = { name: data.name, email: data.email, role: data.role };
    if (!payload.name.trim() || !payload.email.trim()) { errorBox.innerHTML = '<div class="adm-error">نام و ایمیل را وارد کنید.</div>'; return; }
    if (data.password) payload.password = data.password;
    if (isEdit) payload.active = data.active;
    const button = modal.footEl.querySelector('[data-save]');
    setBusy(button, true);
    try {
      if (isEdit) await api.patch(`/api/admin/users/${user.id}`, payload);
      else await api.post('/api/admin/users', payload);
      toast(isEdit ? 'کاربر به‌روزرسانی شد.' : 'کاربر جدید ساخته شد.', 'success');
      modal.close();
      await onSaved();
    } catch (error) {
      errorBox.innerHTML = `<div class="adm-error">${esc(error.message)}</div>`;
    } finally { setBusy(button, false); }
  });
}

export async function renderUsers(ctx) {
  window.__currentUserId = ctx.state.user.id;
  const load = async () => {
    const data = await api.get('/api/admin/users');
    const items = data.items;
    ctx.root.innerHTML = `<div class="page-head">
        <div><h1 class="page-head__title">کاربران پنل</h1><p class="page-head__text">مدیر کل به همه بخش‌ها دسترسی دارد. ویرایشگر محتوا می‌تواند صفحات، مقالات، سئو، رسانه، رزروها و ابزارهای هوش مصنوعی را مدیریت کند، اما به تنظیمات، کاربران و اتصال‌های گوگل دسترسی ندارد.</p></div>
        <div class="page-actions"><button type="button" class="btn btn--primary btn--sm" data-add-user>${icon('plus')} کاربر جدید</button></div>
      </div>
      <section class="card"><div class="card__head"><div><h2>حساب‌های مدیریت</h2><p>${items.length.toLocaleString('fa-IR')} کاربر ثبت شده است</p></div></div>
        <div class="card__body card__body--flush"><div class="table-wrap"><table class="table">
          <thead><tr><th>کاربر</th><th>نقش</th><th>وضعیت</th><th>آخرین ورود</th><th>تاریخ ساخت</th><th></th></tr></thead>
          <tbody>${items.map((u) => `<tr>
            <td><span class="cell-title">${esc(u.name)}</span><span class="cell-sub" dir="ltr">${esc(u.email)}</span></td>
            <td>${badge(u.role === 'admin' ? 'مدیر کل' : 'ویرایشگر محتوا', u.role === 'admin' ? 'orange' : 'info')}</td>
            <td>${u.active ? '<span class="badge badge--success">فعال</span>' : '<span class="badge badge--muted">غیرفعال</span>'}</td>
            <td class="small muted nowrap">${u.lastLoginAt ? esc(dt(u.lastLoginAt)) : 'هنوز وارد نشده'}</td>
            <td class="small muted nowrap">${esc(dt(u.createdAt, { time: false }))}</td>
            <td><div class="table__actions">
              <button type="button" class="btn btn--ghost btn--icon" data-edit-user="${u.id}" title="ویرایش">${icon('edit')}</button>
              ${u.id !== ctx.state.user.id ? `<button type="button" class="btn btn--ghost btn--icon" data-delete-user="${u.id}" title="حذف">${icon('trash')}</button>` : ''}
            </div></td>
          </tr>`).join('')}</tbody>
        </table></div></div>
      </section>`;
    ctx.root.querySelector('[data-add-user]').addEventListener('click', () => openUserModal(null, load));
    ctx.root.onclick = async (event) => {
      const edit = event.target.closest('[data-edit-user]');
      if (edit) {
        const user = items.find((u) => u.id === Number(edit.dataset.editUser));
        if (user) openUserModal(user, load);
        return;
      }
      const del = event.target.closest('[data-delete-user]');
      if (del) {
        const user = items.find((u) => u.id === Number(del.dataset.deleteUser));
        if (!user) return;
        const ok = await confirmDialog({ title: 'حذف کاربر', message: `حساب «${user.name}» حذف شود؟ این کاربر دیگر نمی‌تواند وارد پنل شود.`, confirmText: 'حذف کاربر', danger: true });
        if (!ok) return;
        try { await api.del(`/api/admin/users/${user.id}`); toast('کاربر حذف شد.', 'success'); await load(); }
        catch (error) { toast(error.message, 'error'); }
      }
    };
  };
  await load();
}

/* --------------------------------------------------------------------------
   Settings: general, SEO defaults, AI settings
   -------------------------------------------------------------------------- */

export async function renderSettings(ctx, initialTab = 'general') {
  let activeTab = ['general', 'seo', 'ai'].includes(initialTab) ? initialTab : 'general';
  ctx.root.innerHTML = `<div class="page-head">
      <div><h1 class="page-head__title">تنظیمات</h1><p class="page-head__text">تنظیمات عمومی سایت، پیش‌فرض‌های سئو و اتصال هوش مصنوعی. مقادیر حساس (کلید API و Client Secret) رمزنگاری شده در دیتابیس ذخیره می‌شوند و هرگز به مرورگر برگردانده نمی‌شوند.</p></div>
    </div>
    <div class="tabs" role="tablist" aria-label="بخش‌های تنظیمات">
      <button type="button" class="tab ${activeTab === 'general' ? 'is-active' : ''}" data-settings-tab="general">${icon('home')} عمومی و تماس</button>
      <button type="button" class="tab ${activeTab === 'seo' ? 'is-active' : ''}" data-settings-tab="seo">${icon('seo')} پیش‌فرض‌های سئو</button>
      <button type="button" class="tab ${activeTab === 'ai' ? 'is-active' : ''}" data-settings-tab="ai">${icon('ai')} هوش مصنوعی</button>
    </div>
    <div data-settings-content><div class="card"><div class="loading-block"><div class="skeleton"></div><div class="skeleton"></div></div></div></div>`;
  const contentEl = ctx.root.querySelector('[data-settings-content]');

  const switchTab = (tab) => {
    activeTab = tab;
    ctx.root.querySelectorAll('[data-settings-tab]').forEach((btn) => btn.classList.toggle('is-active', btn.dataset.settingsTab === tab));
    renderTab();
  };
  async function renderTab() {
    if (activeTab === 'general') await renderGeneral();
    else if (activeTab === 'seo') await renderSeoDefaults();
    else await renderAiSettings();
  }

  async function renderGeneral() {
    contentEl.innerHTML = '<div class="card"><div class="loading-block"><div class="skeleton"></div><div class="skeleton"></div></div></div>';
    try {
      const { settings } = await api.get('/api/admin/settings/site');
      contentEl.innerHTML = `<section class="card"><div class="card__head"><div><h2>اطلاعات برند و تماس</h2><p>این مقادیر در هدر، فوتر و اطلاعات تماس سایت استفاده می‌شوند. تغییرات پس از ذخیره بلافاصله روی سایت اعمال می‌شود.</p></div></div>
        <div class="card__body"><form id="site-settings-form" class="form-grid">
          ${field({ label: 'نام برند (فارسی)', name: 'brandFa', value: settings.brandFa || '', required: true })}
          ${field({ label: 'نام برند (انگلیسی)', name: 'brandEn', value: settings.brandEn || '', dir: 'ltr', required: true })}
          <div class="field span-2"><label class="field__label" for="site-logo">آدرس لوگو</label><div class="media-input"><input class="input" id="site-logo" name="logoUrl" dir="ltr" value="${esc(settings.logoUrl || '')}"><button type="button" class="btn btn--soft btn--sm" data-pick-setting="logoUrl">${icon('image')} انتخاب از رسانه</button></div><span class="field__hint">لوگوی نمایش‌داده‌شده در هدر و فوتر صفحات.</span></div>
          ${field({ label: 'توضیح کوتاه برند', name: 'description', type: 'textarea', rows: 2, value: settings.description || '', span: true })}
          ${field({ label: 'نشانی کامل', name: 'address', type: 'textarea', rows: 2, value: settings.address || '', span: true })}
          ${field({ label: 'ساعات کاری', name: 'hours', value: settings.hours || '' })}
          ${field({ label: 'زبان پیش‌فرض', name: 'defaultLanguage', type: 'select', value: settings.defaultLanguage || 'fa', options: [{ value: 'fa', label: 'فارسی' }, { value: 'en', label: 'English' }] })}
          ${field({ label: 'لینک اینستاگرام', name: 'instagramUrl', value: settings.instagramUrl || '', dir: 'ltr' })}
          ${field({ label: 'شناسه اینستاگرام', name: 'instagramHandle', value: settings.instagramHandle || '', dir: 'ltr' })}
          ${field({ label: 'لینک رزرو آنلاین (ازنو)', name: 'aznoUrl', value: settings.aznoUrl || '', dir: 'ltr', span: true })}
          ${field({ label: 'عنوان سئوی پیش‌فرض', name: 'defaultSeoTitle', value: settings.defaultSeoTitle || '', span: true })}
          ${field({ label: 'توضیحات سئوی پیش‌فرض', name: 'defaultSeoDescription', type: 'textarea', rows: 2, value: settings.defaultSeoDescription || '', span: true })}
          ${field({ label: 'تصویر پیش‌فرض اشتراک‌گذاری (OG)', name: 'defaultOgImage', value: settings.defaultOgImage || '', dir: 'ltr', span: true })}
          <div class="span-2 row row--between"><span class="small faint">تماس تلفنی در اطلاعات عمومی فعلی ثبت نشده است؛ در صورت نیاز می‌توانید به بخش «توضیح کوتاه» یا نشانی اضافه کنید.</span><button type="submit" class="btn btn--primary">${icon('check')} ذخیره تنظیمات</button></div>
        </form></div></section>`;
      const form = contentEl.querySelector('#site-settings-form');
      contentEl.querySelectorAll('[data-pick-setting]').forEach((btn) => btn.addEventListener('click', () => {
        openMediaPicker((media) => { form.elements.namedItem(btn.dataset.pickSetting).value = media.url; });
      }));
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const button = form.querySelector('button[type="submit"]');
        setBusy(button, true);
        try {
          await api.put('/api/admin/settings/site', readForm(form));
          toast('تنظیمات عمومی ذخیره شد و روی سایت اعمال می‌شود.', 'success');
        } catch (error) { toast(error.message, 'error'); } finally { setBusy(button, false); }
      });
    } catch (error) { contentEl.innerHTML = `<div class="adm-error">${esc(error.message)}</div>`; }
  }

  async function renderSeoDefaults() {
    contentEl.innerHTML = '<div class="card"><div class="loading-block"><div class="skeleton"></div><div class="skeleton"></div></div></div>';
    try {
      const { defaults } = await api.get('/api/admin/settings/seo');
      contentEl.innerHTML = `<section class="card"><div class="card__head"><div><h2>پیش‌فرض‌های سئو</h2><p>این مقادیر فقط وقتی استفاده می‌شوند که برای صفحه یا مقاله‌ای مقدار اختصاصی ثبت نشده باشد.</p></div></div>
        <div class="card__body"><form id="seo-defaults-form" class="form-grid">
          ${field({ label: 'الگوی عنوان پیش‌فرض', name: 'titleTemplate', value: defaults.titleTemplate || '%title% | فلوسی', span: true, hint: 'باید شامل %title% باشد؛ عنوان صفحه جایگزین آن می‌شود.' })}
          ${field({ label: 'توضیحات پیش‌فرض', name: 'defaultDescription', type: 'textarea', rows: 3, value: defaults.defaultDescription || '', span: true })}
          <div class="field span-2"><label class="field__label">تصویر پیش‌فرض Open Graph</label><div class="media-input"><input class="input" name="defaultOgImage" dir="ltr" value="${esc(defaults.defaultOgImage || '')}"><button type="button" class="btn btn--soft btn--sm" data-pick-default-og>${icon('image')} انتخاب</button></div></div>
          <div class="field span-2"><label class="checkbox-row"><input type="checkbox" name="defaultRobotsIndex" ${Number(defaults.defaultRobotsIndex ?? 1) === 1 ? 'checked' : ''}><span>صفحات جدید به‌صورت پیش‌فرض قابل ایندکس باشند</span></label></div>
          <div class="span-2 row row--between"><span class="small faint">نقشه سایت و robots.txt به‌صورت خودکار از محتوای منتشرشده و همین تنظیمات ساخته می‌شوند.</span><button type="submit" class="btn btn--primary">${icon('check')} ذخیره پیش‌فرض‌ها</button></div>
        </form></div></section>`;
      const form = contentEl.querySelector('#seo-defaults-form');
      contentEl.querySelector('[data-pick-default-og]').addEventListener('click', () => openMediaPicker((media) => { form.elements.namedItem('defaultOgImage').value = media.url; }));
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const button = form.querySelector('button[type="submit"]');
        setBusy(button, true);
        try {
          await api.put('/api/admin/settings/seo', {
            titleTemplate: form.titleTemplate.value.trim(),
            defaultDescription: form.defaultDescription.value.trim(),
            defaultOgImage: form.defaultOgImage.value.trim(),
            defaultRobotsIndex: form.defaultRobotsIndex.checked ? 1 : 0
          });
          toast('پیش‌فرض‌های سئو ذخیره شد.', 'success');
        } catch (error) { toast(error.message, 'error'); } finally { setBusy(button, false); }
      });
    } catch (error) { contentEl.innerHTML = `<div class="adm-error">${esc(error.message)}</div>`; }
  }

  async function renderAiSettings() {
    contentEl.innerHTML = '<div class="card"><div class="loading-block"><div class="skeleton"></div><div class="skeleton"></div></div></div>';
    try {
      const data = await api.get('/api/admin/settings/ai');
      const cfg = data.config;
      const usage = data.usage;
      contentEl.innerHTML = `<div class="stack">
        <section class="card"><div class="card__head"><div><h2>اتصال ارائه‌دهنده هوش مصنوعی</h2><p>کلید API فقط در سرور استفاده می‌شود، به‌صورت رمزنگاری‌شده در دیتابیس ذخیره می‌شود و هرگز در پاسخ API یا کد مرورگر نمایش داده نمی‌شود.</p></div><span class="badge ${cfg.hasApiKey ? 'badge--success' : 'badge--warning'}">${cfg.hasApiKey ? 'کلید تنظیم شده' : 'کلید تنظیم نشده'}</span></div>
          <div class="card__body">
            <form id="ai-settings-form" class="form-grid">
              ${field({ label: 'ارائه‌دهنده', name: 'provider', type: 'select', value: cfg.provider, options: data.providers.map((p) => ({ value: p.id, label: `${p.label} (${p.envKey})` })), required: true })}
              ${field({ label: 'مدل', name: 'model', value: cfg.model, dir: 'ltr', required: true, hint: 'نام مدل دقیقاً مطابق مستندات ارائه‌دهنده؛ مثلاً gpt-4o-mini' })}
              ${field({ label: 'زبان پیش‌فرض تولید محتوا', name: 'defaultLanguage', type: 'select', value: cfg.defaultLanguage, options: [{ value: 'fa', label: 'فارسی' }, { value: 'en', label: 'English' }] })}
              ${field({ label: cfg.hasApiKey ? 'کلید API جدید (اختیاری)' : 'کلید API', name: 'apiKey', type: 'password', dir: 'ltr', placeholder: cfg.hasApiKey ? 'برای تغییر، کلید جدید را وارد کنید' : 'sk-…', hint: cfg.keySource === 'environment' ? 'در حال حاضر از متغیر محیطی سرور خوانده می‌شود؛ می‌توانید کلید را در دیتابیس هم ذخیره کنید.' : cfg.keySource === 'settings' ? 'کلید ذخیره‌شده در دیتابیس (رمزنگاری‌شده) فعال است.' : 'هنوز کلیدی ذخیره نشده است.' })}
              ${cfg.keySource === 'settings' ? `<div class="field span-2"><label class="checkbox-row"><input type="checkbox" name="removeKey"><span>حذف کلید ذخیره‌شده در دیتابیس</span></label></div>` : ''}
              <div class="span-2 row row--between"><div class="row"><button type="submit" class="btn btn--primary">${icon('check')} ذخیره تنظیمات</button><button type="button" class="btn btn--soft" data-test-ai ${cfg.hasApiKey ? '' : 'disabled'}>${icon('plug')} تست اتصال</button></div><span class="small faint">تست اتصال یک درخواست کوچک واقعی به ارائه‌دهنده می‌فرستد.</span></div>
            </form>
            <div data-ai-test-result style="margin-top:10px"></div>
          </div>
        </section>
        <section class="card"><div class="card__head"><div><h2>مصرف ۳۰ روز گذشته</h2><p>بر اساس لاگ واقعی درخواست‌های هوش مصنوعی</p></div></div><div class="card__body">
          <div class="performance-grid">
            <div class="perf-stat"><span>تعداد درخواست</span><strong>${Number(usage.calls).toLocaleString('fa-IR')}</strong></div>
            <div class="perf-stat"><span>مجموع توکن</span><strong>${Number(usage.tokens).toLocaleString('fa-IR')}</strong></div>
            <div class="perf-stat"><span>توکن ورودی</span><strong>${Number(usage.promptTokens).toLocaleString('fa-IR')}</strong></div>
            <div class="perf-stat"><span>خطاها</span><strong>${Number(usage.errors).toLocaleString('fa-IR')}</strong></div>
          </div>
          <p class="serp-note">مصرف توکن بر اساس پاسخ ارائه‌دهنده ثبت می‌شود؛ برخی مدل‌ها ممکن است اطلاعات مصرف را برنگردانند.</p>
        </div></section>
        <section class="card"><div class="card__head"><div><h2>آخرین درخواست‌های هوش مصنوعی</h2><p>${data.logs.length.toLocaleString('fa-IR')} رکورد اخیر</p></div></div>
          <div class="card__body card__body--flush">${data.logs.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>زمان</th><th>کاربر</th><th>عملیات</th><th>مدل</th><th>توکن</th><th>زمان پاسخ</th><th>نتیجه</th></tr></thead><tbody>${data.logs.map((log) => `<tr>
            <td class="small muted nowrap">${esc(dt(log.created_at))}</td><td class="small">${esc(log.user_name || '—')}</td><td class="small">${esc(log.action)}</td><td class="mono">${esc(log.provider)} / ${esc(log.model)}</td><td>${log.total_tokens ? Number(log.total_tokens).toLocaleString('fa-IR') : '—'}</td><td>${log.duration_ms ? `${(log.duration_ms / 1000).toFixed(1)} ثانیه` : '—'}</td><td>${log.success ? '<span class="badge badge--success">موفق</span>' : `<span class="badge badge--danger" title="${esc(log.error || '')}">خطا</span>`}</td>
          </tr>`).join('')}</tbody></table></div>` : `<div class="empty"><h3>هنوز درخواستی ثبت نشده است</h3><p>پس از استفاده از ابزارهای هوش مصنوعی، گزارش مصرف اینجا نمایش داده می‌شود.</p></div>`}</div>
        </section>
      </div>`;
      const form = contentEl.querySelector('#ai-settings-form');
      form.provider.addEventListener('change', () => {
        const selected = data.providers.find((p) => p.id === form.provider.value);
        if (selected && !form.model.value.trim()) form.model.value = selected.defaultModel;
      });
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const button = form.querySelector('button[type="submit"]');
        setBusy(button, true);
        try {
          const payload = { provider: form.provider.value, model: form.model.value.trim(), defaultLanguage: form.defaultLanguage.value };
          if (form.apiKey.value.trim()) payload.apiKey = form.apiKey.value.trim();
          if (form.removeKey?.checked) payload.removeKey = true;
          await api.put('/api/admin/settings/ai', payload);
          toast('تنظیمات هوش مصنوعی ذخیره شد.', 'success');
          await renderAiSettings();
        } catch (error) { toast(error.message, 'error'); } finally { setBusy(button, false); }
      });
      const testButton = contentEl.querySelector('[data-test-ai]');
      testButton?.addEventListener('click', async () => {
        const resultBox = contentEl.querySelector('[data-ai-test-result]');
        resultBox.innerHTML = '';
        setBusy(testButton, true);
        try {
          const result = await api.post('/api/admin/settings/ai/test', {});
          resultBox.innerHTML = `<div class="adm-success">اتصال موفق بود: ${esc(result.result.provider)} / ${esc(result.result.model)} در ${esc((result.result.durationMs / 1000).toFixed(1))} ثانیه پاسخ داد.</div>`;
        } catch (error) {
          resultBox.innerHTML = `<div class="adm-error">${esc(error.message)}</div>`;
        } finally { setBusy(testButton, false); }
      });
    } catch (error) { contentEl.innerHTML = `<div class="adm-error">${esc(error.message)}</div>`; }
  }

  ctx.root.querySelector('.tabs').addEventListener('click', (event) => {
    const tab = event.target.closest('[data-settings-tab]');
    if (tab) switchTab(tab.dataset.settingsTab);
  });

  await renderTab();
}

/* --------------------------------------------------------------------------
   Google integrations
   -------------------------------------------------------------------------- */

export async function renderIntegrations(ctx) {
  const googleResult = ctx.query.get('google');
  if (googleResult === 'connected') {
    toast('اتصال گوگل با موفقیت برقرار شد.', 'success');
    history.replaceState(null, '', '#/integrations');
  } else if (googleResult === 'error') {
    toast(ctx.query.get('message') || 'اتصال گوگل ناموفق بود.', 'error', 7000);
    history.replaceState(null, '', '#/integrations');
  }

  const load = async () => {
    const { status, config } = await api.get('/api/admin/integrations/status');
    let performance = null;
    if (status.gsc.connected || status.ga4.connected) {
      performance = await api.get('/api/admin/integrations/performance').catch(() => null);
    }
    const serviceCard = (service, title, description, iconName) => {
      const conn = status[service];
      const canConnect = status.configured;
      return `<section class="card">
        <div class="card__head"><div><h2>${esc(title)}</h2><p>${esc(description)}</p></div>${conn.connected ? '<span class="badge badge--success">متصل</span>' : '<span class="badge badge--muted">متصل نیست</span>'}</div>
        <div class="card__body stack">
          ${conn.connected ? `
            <div class="adm-success">حساب متصل: ${esc(conn.accountEmail || 'نامشخص')}${conn.connectedAt ? ` — ${esc(dt(conn.connectedAt, { time: false }))}` : ''}</div>
            ${conn.resources.length ? `<div class="field"><label class="field__label">${service === 'gsc' ? 'وب‌سایت / پراپرتی Search Console' : 'پراپرتی Google Analytics 4'}</label><div class="media-input"><select class="select" data-resource-select="${service}">${conn.resources.map((r) => `<option value="${esc(r.id)}" ${r.id === conn.resourceId ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select><button type="button" class="btn btn--soft btn--sm" data-save-resource="${service}">ذخیره انتخاب</button></div></div>` : `<div class="adm-notice">هیچ ${service === 'gsc' ? 'سایتی' : 'پراپرتی'} در این حساب پیدا نشد. دسترسی حساب را بررسی کنید یا اتصال را دوباره برقرار کنید.</div>`}
            <div class="row"><a class="btn btn--soft btn--sm" href="/api/admin/integrations/google/connect?service=${service}">${icon('refresh')} اتصال دوباره</a><button type="button" class="btn btn--danger btn--sm" data-disconnect="${service}">${icon('logout')} قطع اتصال</button></div>
          ` : `
            ${canConnect ? `<a class="btn btn--primary" href="/api/admin/integrations/google/connect?service=${service}">${icon(iconName)} اتصال به ${esc(title)}</a>` : '<div class="adm-notice">ابتدا Client ID و Client Secret را در بخش «تنظیمات OAuth گوگل» ذخیره کنید.</div>'}
            <p class="serp-note">اتصال از طریق OAuth 2.0 گوگل انجام می‌شود. دسترسی فقط خواندنی است و توکن‌ها به‌صورت رمزنگاری‌شده در دیتابیس ذخیره می‌شوند.</p>
          `}
        </div>
      </section>`;
    };

    ctx.root.innerHTML = `<div class="page-head">
        <div><h1 class="page-head__title">اتصال به گوگل</h1><p class="page-head__text">Search Console و Google Analytics 4 را با OAuth امن متصل کنید تا داده‌های واقعی جستجو و ترافیک در داشبورد و این صفحه نمایش داده شوند. اگر اعتبارنامه‌ها موجود نباشد، وضعیت «متصل نیست» و راهنمای راه‌اندازی نمایش داده می‌شود؛ هیچ داده‌ای شبیه‌سازی نمی‌شود.</p></div>
      </div>
      <section class="card"><div class="card__head"><div><h2>تنظیمات OAuth گوگل</h2><p>این مقادیر از Google Cloud Console گرفته می‌شوند. Client Secret رمزنگاری‌شده ذخیره می‌شود.</p></div>${status.configured ? '<span class="badge badge--success">آماده اتصال</span>' : '<span class="badge badge--warning">نیاز به تنظیم</span>'}</div>
        <div class="card__body"><form id="google-config-form" class="form-grid">
          ${field({ label: 'Google OAuth Client ID', name: 'clientId', value: config.googleClientId || '', dir: 'ltr', span: true, placeholder: '…apps.googleusercontent.com' })}
          ${field({ label: config.hasClientSecret ? 'Google OAuth Client Secret جدید (اختیاری)' : 'Google OAuth Client Secret', name: 'googleClientSecret', type: 'password', dir: 'ltr', placeholder: config.hasClientSecret ? 'ذخیره شده؛ برای تغییر مقدار جدید وارد کنید' : 'GOCSPX-…' })}
          ${field({ label: 'Redirect URI (این آدرس را در Google Cloud ثبت کنید)', name: 'redirectUri', value: status.redirectUri || '', dir: 'ltr', readonly: true, attrs: 'data-redirect-uri' })}
          ${config.hasClientSecret ? `<div class="field span-2"><label class="checkbox-row"><input type="checkbox" name="clearSecret"><span>حذف Client Secret ذخیره‌شده</span></label></div>` : ''}
          ${field({ label: 'آدرس ترجیحی Search Console (اختیاری)', name: 'gscSiteUrl', value: config.gscSiteUrl || '', dir: 'ltr', placeholder: 'https://example.com/' })}
          ${field({ label: 'شناسه ترجیحی GA4 (اختیاری)', name: 'ga4PropertyId', value: config.ga4PropertyId || '', dir: 'ltr', placeholder: 'properties/123456789' })}
          <div class="span-2 row row--between"><div class="row"><button type="submit" class="btn btn--primary">${icon('check')} ذخیره تنظیمات OAuth</button><button type="button" class="btn btn--soft btn--sm" data-copy-redirect>${icon('copy')} کپی Redirect URI</button></div><span class="small faint">در Google Cloud باید Search Console API، Google Analytics Data API و Analytics Admin API فعال باشند.</span></div>
        </form>
        <div class="adm-notice" style="margin-top:10px">راه‌اندازی: در Google Cloud Console یک OAuth Client از نوع Web Application بسازید، این Redirect URI را در Authorized redirect URIs اضافه کنید، سپس Client ID و Secret را اینجا ذخیره و روی «اتصال» بزنید. برای حساب آزمایشی، ایمیل خود را در OAuth consent screen به‌عنوان Test user اضافه کنید.</div>
        </div>
      </section>
      <div class="grid-2">
        ${serviceCard('gsc', 'Google Search Console', 'کلیک‌ها، نمایش‌ها، CTR، میانگین جایگاه، کوئری‌ها و صفحات برتر جستجو', 'search')}
        ${serviceCard('ga4', 'Google Analytics 4', 'بازدیدکنندگان، نشست‌ها، نرخ تعامل، منابع ترافیک و صفحات محبوب', 'spark')}
      </div>
      <div class="row row--between">
        <div><h2 class="page-head__title" style="font-size:1.05rem;margin:0">داده‌های عملکرد</h2><p class="page-head__text">داده‌ها فقط برای حساب‌های متصل نمایش داده می‌شوند.</p></div>
        ${performance ? `<button type="button" class="btn btn--soft btn--sm" data-refresh-performance>${icon('refresh')} به‌روزرسانی داده‌ها</button>` : ''}
      </div>
      <div class="stack" data-performance-host>
        ${status.gsc.connected ? `<section class="card"><div class="card__head"><h2>Search Console</h2></div><div class="card__body">${performance ? renderGscPerformance(performance.gsc) : '<div class="loading-block"><div class="skeleton"></div></div>'}</div></section>` : ''}
        ${status.ga4.connected ? `<section class="card"><div class="card__head"><h2>Google Analytics 4</h2></div><div class="card__body">${performance ? renderGa4Performance(performance.ga4) : '<div class="loading-block"><div class="skeleton"></div></div>'}</div></section>` : ''}
        ${!status.gsc.connected && !status.ga4.connected ? `<div class="card"><div class="empty"><div class="empty__icon">${icon('plug')}</div><h3>هنوز سرویس گوگلی متصل نیست</h3><p>پس از اتصال، داده‌های واقعی Search Console و Analytics در همین بخش نمایش داده می‌شوند.</p></div></div>` : ''}
      </div>`;

    const configForm = ctx.root.querySelector('#google-config-form');
    configForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const button = configForm.querySelector('button[type="submit"]');
      setBusy(button, true);
      try {
        const payload = {
          clientId: configForm.clientId.value.trim(),
          gscSiteUrl: configForm.gscSiteUrl.value.trim(),
          ga4PropertyId: configForm.ga4PropertyId.value.trim()
        };
        if (configForm.googleClientSecret.value.trim()) payload.clientSecret = configForm.googleClientSecret.value.trim();
        if (configForm.clearSecret?.checked) payload.clearSecret = true;
        await api.put('/api/admin/integrations/google-config', payload);
        toast('تنظیمات OAuth گوگل ذخیره شد.', 'success');
        await load();
      } catch (error) { toast(error.message, 'error'); } finally { setBusy(button, false); }
    });
    ctx.root.querySelector('[data-copy-redirect]')?.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(status.redirectUri); toast('Redirect URI کپی شد.', 'success'); } catch { window.prompt('Redirect URI را کپی کنید:', status.redirectUri); }
    });
    ctx.root.querySelector('[data-refresh-performance]')?.addEventListener('click', async (event) => {
      const button = event.currentTarget;
      const host = ctx.root.querySelector('[data-performance-host]');
      setBusy(button, true);
      host.innerHTML = '<div class="card"><div class="loading-block"><div class="skeleton"></div><div class="skeleton"></div></div></div>';
      try {
        const fresh = await api.get('/api/admin/integrations/performance');
        host.innerHTML = `${status.gsc.connected ? `<section class="card"><div class="card__head"><h2>Search Console</h2></div><div class="card__body">${renderGscPerformance(fresh.gsc)}</div></section>` : ''}${status.ga4.connected ? `<section class="card"><div class="card__head"><h2>Google Analytics 4</h2></div><div class="card__body">${renderGa4Performance(fresh.ga4)}</div></section>` : ''}`;
      } catch (error) { host.innerHTML = `<div class="adm-error">${esc(error.message)}</div>`; } finally { setBusy(button, false); }
    });

    ctx.root.onclick = async (event) => {
      const saveRes = event.target.closest('[data-save-resource]');
      if (saveRes) {
        const service = saveRes.dataset.saveResource;
        const select = ctx.root.querySelector(`[data-resource-select="${service}"]`);
        setBusy(saveRes, true);
        try {
          await api.post('/api/admin/integrations/google/resource', { service, resourceId: select.value });
          toast('منبع انتخاب‌شده ذخیره شد.', 'success');
          await load();
        } catch (error) { toast(error.message, 'error'); setBusy(saveRes, false); }
        return;
      }
      const disconnect = event.target.closest('[data-disconnect]');
      if (disconnect) {
        const service = disconnect.dataset.disconnect;
        const ok = await confirmDialog({ title: 'قطع اتصال گوگل', message: 'اتصال این سرویس قطع شود؟ توکن‌های ذخیره‌شده حذف می‌شوند و برای نمایش داده‌ها باید دوباره متصل شوید.', confirmText: 'قطع اتصال', danger: true });
        if (!ok) return;
        try { await api.post('/api/admin/integrations/google/disconnect', { service }); toast('اتصال قطع شد.', 'success'); await load(); }
        catch (error) { toast(error.message, 'error'); }
      }
    };
  };

  await load();
}

/* --------------------------------------------------------------------------
   Audit logs
   -------------------------------------------------------------------------- */

export async function renderAuditLogs(ctx) {
  const load = async () => {
    const data = await api.get('/api/admin/audit-logs?limit=150');
    ctx.root.innerHTML = `<div class="page-head">
        <div><h1 class="page-head__title">گزارش فعالیت</h1><p class="page-head__text">رویدادهای حساس پنل مانند ورود، تغییر محتوا، تنظیمات، کاربران، رزروها و درخواست‌های هوش مصنوعی ثبت می‌شوند تا قابل پیگیری باشند.</p></div>
        <div class="page-actions"><button type="button" class="btn btn--soft btn--sm" data-refresh-audit>${icon('refresh')} به‌روزرسانی</button></div>
      </div>
      <section class="card"><div class="card__head"><div><h2>رویدادهای اخیر</h2><p>${data.items.length.toLocaleString('fa-IR')} رکورد اخیر</p></div></div>
        <div class="card__body card__body--flush">${data.items.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>زمان</th><th>کاربر</th><th>عملیات</th><th>موجودیت</th><th>جزئیات</th><th>IP</th></tr></thead><tbody>${data.items.map((item) => `<tr>
          <td class="small muted nowrap">${esc(dt(item.created_at))}</td>
          <td class="small">${esc(item.user_name || 'سیستم')}<span class="cell-sub" dir="ltr">${esc(item.user_email || '')}</span></td>
          <td><span class="badge badge--muted mono">${esc(item.action)}</span></td>
          <td class="small muted">${esc(item.entity_type || '—')}${item.entity_id ? ` #${esc(item.entity_id)}` : ''}</td>
          <td class="small muted" style="max-width:280px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(JSON.stringify(item.details || {}))}">${esc(JSON.stringify(item.details || {}))}</td>
          <td class="small mono">${esc(item.ip || '—')}</td>
        </tr>`).join('')}</tbody></table></div>` : `<div class="empty"><div class="empty__icon">${icon('audit')}</div><h3>هنوز رویدادی ثبت نشده است</h3><p>فعالیت‌های مدیریتی پس از انجام اقدامات در این جدول نمایش داده می‌شوند.</p></div>`}</div>
      </section>`;
    ctx.root.querySelector('[data-refresh-audit]').addEventListener('click', load);
  };
  await load();
}
