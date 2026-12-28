import { api, qs } from '../api.js';
import {
  confirmDialog, debounce, dt, esc, field, fromLocalInput, icon, mountRichEditor, openMediaPicker, openModal, openPreview, readForm, setBusy,
  statusBadge, toast, toLocalInput, badge, STATUS_LABELS
} from '../ui.js';

/* --------------------------------------------------------------------------
   Shared helpers
   -------------------------------------------------------------------------- */

function getPath(obj, path) {
  return path.split('.').reduce((acc, key) => (acc == null ? undefined : acc[key]), obj);
}

function setPath(obj, path, value) {
  const keys = path.split('.');
  let target = obj;
  for (let i = 0; i < keys.length - 1; i += 1) {
    const key = keys[i];
    if (target[key] === undefined || target[key] === null) target[key] = /^\d+$/.test(keys[i + 1]) ? [] : {};
    target = target[key];
  }
  target[keys[keys.length - 1]] = value;
}

function seoFieldsHtml(seo = {}, prefix = 'seo_') {
  const get = (key) => seo[key] ?? '';
  return `<div class="form-grid">
    ${field({ label: 'عنوان سئو', name: `${prefix}title`, value: get('title'), span: true, hint: 'حدود ۴۵ تا ۶۰ کاراکتر؛ شامل کلیدواژه اصلی و نام برند.' })}
    ${field({ label: 'توضیحات متا', name: `${prefix}description`, type: 'textarea', rows: 3, value: get('description'), span: true, hint: 'حدود ۱۲۰ تا ۱۶۰ کاراکتر؛ ارزش صفحه را برای کاربر توضیح بدهد.' })}
    ${field({ label: 'کلیدواژه اصلی', name: `${prefix}focus_keyword`, value: get('focus_keyword') })}
    ${field({ label: 'کلیدواژه‌های ثانویه', name: `${prefix}secondary_keywords`, value: get('secondary_keywords'), hint: 'با ویرگول جدا کنید.' })}
    ${field({ label: 'آدرس Canonical', name: `${prefix}canonical_url`, value: get('canonical_url'), dir: 'ltr', hint: 'مثلاً /p/درباره-ما یا آدرس کامل https://…' })}
    ${field({ label: 'عنوان Open Graph', name: `${prefix}og_title`, value: get('og_title') })}
    ${field({ label: 'توضیح Open Graph', name: `${prefix}og_description`, type: 'textarea', rows: 2, value: get('og_description'), span: true })}
    <div class="field span-2">
      <label class="field__label" for="${prefix}og_image">تصویر Open Graph</label>
      <div class="media-input"><input class="input" id="${prefix}og_image" name="${prefix}og_image" dir="ltr" value="${esc(get('og_image'))}" placeholder="/media/…"><button type="button" class="btn btn--soft btn--sm" data-pick-media data-target="${prefix}og_image">${icon('image')} انتخاب</button></div>
      <span class="field__hint">تصویر پیش‌فرض اشتراک‌گذاری در شبکه‌های اجتماعی. ALT تصاویر از کتابخانه رسانه و ویرایشگر محتوا مدیریت می‌شود.</span>
    </div>
    <div class="field span-2">
      <span class="field__label">وضعیت ایندکس برای موتورهای جستجو</span>
      <div class="row" style="gap:16px">
        <label class="checkbox-row"><input type="checkbox" name="${prefix}robots_index" ${Number(seo.robots_index ?? 1) === 1 ? 'checked' : ''}><span>اجازه ایندکس (index)</span></label>
        <label class="checkbox-row"><input type="checkbox" name="${prefix}robots_follow" ${Number(seo.robots_follow ?? 1) === 1 ? 'checked' : ''}><span>دنبال‌کردن لینک‌ها (follow)</span></label>
      </div>
    </div>
    ${field({ label: 'داده ساختاریافته (JSON-LD سفارشی)', name: `${prefix}structured_data`, type: 'textarea', rows: 3, value: get('structured_data'), dir: 'ltr', span: true, hint: 'اختیاری. اگر خالی باشد، داده پیش‌فرض مناسب صفحه (LocalBusiness / WebPage / BlogPosting) تولید می‌شود. باید JSON معتبر باشد.' })}
  </div>`;
}

function collectSeo(form, prefix = 'seo_') {
  const val = (name) => form.elements.namedItem(`${prefix}${name}`)?.value?.trim() || '';
  return {
    title: val('title'),
    description: val('description'),
    focus_keyword: val('focus_keyword'),
    secondary_keywords: val('secondary_keywords'),
    canonical_url: val('canonical_url'),
    og_title: val('og_title'),
    og_description: val('og_description'),
    og_image: val('og_image'),
    robots_index: form.elements.namedItem(`${prefix}robots_index`)?.checked ? 1 : 0,
    robots_follow: form.elements.namedItem(`${prefix}robots_follow`)?.checked ? 1 : 0,
    structured_data: val('structured_data')
  };
}

/* --------------------------------------------------------------------------
   Pages & posts list
   -------------------------------------------------------------------------- */

function openTaxonomyModal(kind, onChange) {
  const isCategory = kind === 'categories';
  const singular = isCategory ? 'دسته‌بندی' : 'برچسب';
  const modal = openModal({
    title: `مدیریت ${isCategory ? 'دسته‌بندی‌های وبلاگ' : 'برچسب‌های وبلاگ'}`,
    wide: true,
    body: `<div class="stack">
      <form class="form-grid" data-tax-form>
        <div class="field"><label class="field__label">نام ${singular}</label><input class="input" name="name" required></div>
        <div class="field"><label class="field__label">اسلاگ (اختیاری)</label><input class="input" name="slug" dir="ltr" placeholder="خودکار از نام"></div>
        ${isCategory ? '<div class="field span-2"><label class="field__label">توضیح کوتاه (اختیاری)</label><input class="input" name="description"></div>' : ''}
        <div class="field span-2"><button type="submit" class="btn btn--primary btn--sm">${icon('plus')} افزودن ${singular}</button></div>
      </form>
      <div data-tax-list><div class="loading-block"><div class="skeleton"></div></div></div>
    </div>`
  });
  const list = modal.bodyEl.querySelector('[data-tax-list]');
  const load = async () => {
    try {
      const data = await api.get(`/api/admin/${kind}`);
      if (!data.items.length) { list.innerHTML = `<div class="empty" style="padding:18px"><h3>موردی ثبت نشده</h3><p>اولین ${singular} را از فرم بالا اضافه کنید.</p></div>`; return; }
      list.innerHTML = `<div class="table-wrap"><table class="table"><thead><tr><th>نام</th><th>اسلاگ</th><th>تعداد مقاله</th><th></th></tr></thead><tbody>${data.items.map((item) => `<tr>
        <td><span class="cell-title">${esc(item.name)}</span>${item.description ? `<span class="cell-sub">${esc(item.description)}</span>` : ''}</td>
        <td class="mono">${esc(item.slug)}</td><td>${esc(item.post_count || 0)}</td>
        <td><div class="table__actions">
          ${isCategory ? `<button type="button" class="btn btn--ghost btn--icon" data-tax-edit="${item.id}" title="ویرایش نام">${icon('edit')}</button>` : ''}
          <button type="button" class="btn btn--ghost btn--icon" data-tax-delete="${item.id}" title="حذف">${icon('trash')}</button>
        </div></td></tr>`).join('')}</tbody></table></div>`;
    } catch (error) { list.innerHTML = `<div class="adm-error">${esc(error.message)}</div>`; }
  };
  modal.bodyEl.querySelector('[data-tax-form]').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const payload = { name: form.name.value.trim(), slug: form.slug.value.trim() };
    if (isCategory) payload.description = form.description.value.trim();
    if (!payload.name) return toast('نام را وارد کنید.', 'error');
    const button = form.querySelector('button[type="submit"]');
    setBusy(button, true);
    try {
      await api.post(`/api/admin/${kind}`, payload);
      toast(`${singular} اضافه شد.`, 'success');
      form.reset();
      await load();
      onChange?.();
    } catch (error) { toast(error.message, 'error'); } finally { setBusy(button, false); }
  });
  list.addEventListener('click', async (event) => {
    const del = event.target.closest('[data-tax-delete]');
    if (del) {
      const ok = await confirmDialog({ title: `حذف ${singular}`, message: isCategory ? 'با حذف دسته‌بندی، مقالات آن بدون دسته‌بندی می‌شوند. ادامه می‌دهید؟' : 'این برچسب از همه مقالات مرتبط حذف می‌شود. ادامه می‌دهید؟', confirmText: 'حذف', danger: true });
      if (!ok) return;
      try {
        const data = await api.get(`/api/admin/${kind}`);
        const item = data.items.find((x) => x.id === Number(del.dataset.taxDelete));
        if (isCategory && item) {
          const newName = window.prompt('نام جدید دسته‌بندی:', item.name);
          if (newName && newName.trim() && newName.trim() !== item.name) {
            await api.patch(`/api/admin/categories/${item.id}`, { name: newName.trim() });
            toast('نام دسته‌بندی ویرایش شد.', 'success');
            await load(); onChange?.();
            return;
          }
          if (newName === null) return;
        }
        await api.del(`/api/admin/${kind}/${del.dataset.taxDelete}`);
        toast(`${singular} حذف شد.`, 'success');
        await load(); onChange?.();
      } catch (error) { toast(error.message, 'error'); }
    }
  });
  list.addEventListener('click', async (event) => {
    const edit = event.target.closest('[data-tax-edit]');
    if (!edit || !isCategory) return;
    try {
      const data = await api.get('/api/admin/categories');
      const item = data.items.find((x) => x.id === Number(edit.dataset.taxEdit));
      if (!item) return;
      const newName = window.prompt('نام جدید دسته‌بندی:', item.name);
      if (newName && newName.trim() && newName.trim() !== item.name) {
        await api.patch(`/api/admin/categories/${item.id}`, { name: newName.trim() });
        toast('نام دسته‌بندی ویرایش شد.', 'success');
        await load(); onChange?.();
      }
    } catch (error) { toast(error.message, 'error'); }
  });
  load();
}

export async function renderPagesList(ctx, type) {
  const isPost = type === 'post';
  const state = { search: '', status: '', page: 1 };
  ctx.root.innerHTML = `<div class="page-head">
      <div><h1 class="page-head__title">${isPost ? 'مقالات وبلاگ' : 'صفحات سایت'}</h1><p class="page-head__text">${isPost ? 'مقالات را بنویسید، پیش‌نویس نگه دارید، زمان‌بندی یا منتشر کنید.' : 'صفحه اصلی و بخش‌های آن، و صفحات اختصاصی سایت را مدیریت کنید. تغییرات بعد از ذخیره بلافاصله در سایت اعمال می‌شوند.'}</p></div>
      <div class="page-actions">
        ${isPost ? `<button type="button" class="btn btn--soft btn--sm" data-tax="categories">${icon('blog')} دسته‌بندی‌ها</button><button type="button" class="btn btn--soft btn--sm" data-tax="tags">${icon('link')} برچسب‌ها</button>` : ''}
        <a class="btn btn--primary btn--sm" href="#/${isPost ? 'blog' : 'pages'}/new">${icon('plus')} ${isPost ? 'مقاله جدید' : 'صفحه جدید'}</a>
      </div>
    </div>
    <section class="card">
      <div class="card__body">
        <div class="row" style="gap:10px">
          <input class="input grow" style="max-width:320px" placeholder="جستجوی عنوان، اسلاگ یا خلاصه…" data-list-search aria-label="جستجو">
          <select class="select" style="width:170px" data-list-status aria-label="فیلتر وضعیت">
            <option value="">همه وضعیت‌ها</option><option value="draft">پیش‌نویس</option><option value="published">منتشرشده</option><option value="scheduled">زمان‌بندی‌شده</option>
          </select>
          <span class="small faint" data-list-count style="margin-inline-start:auto"></span>
        </div>
      </div>
    </section>
    <section class="card">
      <div class="card__body card__body--flush" data-list-host><div class="loading-block"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div></div>
    </section>`;

  const host = ctx.root.querySelector('[data-list-host]');
  const countEl = ctx.root.querySelector('[data-list-count]');
  let items = [];

  const load = async () => {
    host.innerHTML = '<div class="loading-block"><div class="skeleton"></div><div class="skeleton"></div></div>';
    try {
      const data = await api.get(`/api/admin/pages${qs({ type, search: state.search, status: state.status, page: state.page, limit: 20 })}`);
      items = data.items;
      countEl.textContent = `${Number(data.total).toLocaleString('fa-IR')} مورد`;
      if (!items.length) {
        host.innerHTML = `<div class="empty"><div class="empty__icon">${icon(isPost ? 'blog' : 'pages')}</div><h3>${isPost ? 'مقاله‌ای پیدا نشد' : 'صفحه‌ای پیدا نشد'}</h3><p>${state.search || state.status ? 'فیلترها را تغییر دهید یا مورد جدیدی بسازید.' : (isPost ? 'اولین مقاله وبلاگ را بنویسید.' : 'اولین صفحه اختصاصی را بسازید.')}</p><a class="btn btn--primary btn--sm" href="#/${isPost ? 'blog' : 'pages'}/new">${icon('plus')} مورد جدید</a></div>`;
        return;
      }
      host.innerHTML = `<div class="table-wrap"><table class="table">
        <thead><tr><th>عنوان</th><th>نوع</th><th>وضعیت</th><th>نویسنده</th><th>آخرین تغییر</th><th></th></tr></thead>
        <tbody>${items.map((item) => {
          const editHref = `#/${item.type === 'post' ? 'blog' : 'pages'}/edit/${item.id}`;
          const typeLabel = item.type === 'post' ? 'مقاله' : item.template === 'home' ? 'صفحه اصلی' : 'صفحه اختصاصی';
          return `<tr>
            <td><a class="cell-title" href="${editHref}">${esc(item.title)}</a><span class="cell-sub mono">${esc(item.publicPath)}</span></td>
            <td>${esc(typeLabel)}</td>
            <td>${statusBadge(item.status)}${item.status === 'scheduled' && item.scheduled_at ? `<span class="cell-sub">${esc(dt(item.scheduled_at))}</span>` : ''}</td>
            <td class="small muted">${esc(item.author_name || '—')}</td>
            <td class="small muted nowrap">${esc(dt(item.updated_at))}</td>
            <td><div class="table__actions">
              <a class="btn btn--ghost btn--icon" href="${editHref}" title="ویرایش">${icon('edit')}</a>
              ${item.status === 'published' ? `<a class="btn btn--ghost btn--icon" href="${esc(item.publicPath)}" target="_blank" rel="noopener" title="مشاهده در سایت">${icon('eye')}</a>` : ''}
              ${item.template !== 'home' ? `<button type="button" class="btn btn--ghost btn--icon" data-delete="${item.id}" title="حذف">${icon('trash')}</button>` : ''}
            </div></td>
          </tr>`;
        }).join('')}</tbody></table></div>`;
    } catch (error) {
      host.innerHTML = `<div class="card__body"><div class="adm-error">${esc(error.message)}</div></div>`;
    }
  };

  ctx.root.querySelector('[data-list-search]').addEventListener('input', debounce((event) => { state.search = event.target.value.trim(); state.page = 1; load(); }, 350));
  ctx.root.querySelector('[data-list-status]').addEventListener('change', (event) => { state.status = event.target.value; state.page = 1; load(); });
  ctx.root.querySelectorAll('[data-tax]').forEach((btn) => btn.addEventListener('click', () => openTaxonomyModal(btn.dataset.tax)));
  host.addEventListener('click', async (event) => {
    const del = event.target.closest('[data-delete]');
    if (!del) return;
    const item = items.find((x) => x.id === Number(del.dataset.delete));
    if (!item) return;
    const ok = await confirmDialog({ title: `حذف ${isPost ? 'مقاله' : 'صفحه'}`, message: `«${item.title}» حذف شود؟ این عملیات قابل بازگشت نیست.`, confirmText: 'حذف', danger: true });
    if (!ok) return;
    try { await api.del(`/api/admin/pages/${item.id}`); toast('با موفقیت حذف شد.', 'success'); await load(); }
    catch (error) { toast(error.message, 'error'); }
  });

  await load();
}

/* --------------------------------------------------------------------------
   Home page section editor
   -------------------------------------------------------------------------- */

function homeEditorHtml(draft, activeTab, page, seo) {
  const tabs = [
    ['hero', 'هیرو'], ['about', 'درباره و مزیت‌ها'], ['workspace', 'فضاها و امکانات'],
    ['gallery', 'گالری'], ['membership', 'عضویت و رزرو'], ['seo', 'سئو صفحه اصلی']
  ];
  const bind = (label, path, { type = 'text', rows = 0, dir = '', hint = '', placeholder = '', span = false } = {}) => `
    <div class="field ${span ? 'span-2' : ''}"><label class="field__label">${esc(label)}</label>
      ${type === 'textarea'
        ? `<textarea class="textarea" data-bind="${esc(path)}" rows="${rows || 3}" ${dir ? `dir="${esc(dir)}"` : ''} placeholder="${esc(placeholder)}">${esc(getPath(draft, path) ?? '')}</textarea>`
        : `<input class="input" data-bind="${esc(path)}" value="${esc(getPath(draft, path) ?? '')}" ${dir ? `dir="${esc(dir)}"` : ''} placeholder="${esc(placeholder)}">`}
      ${hint ? `<span class="field__hint">${esc(hint)}</span>` : ''}
    </div>`;
  const bindLines = (label, path, hint = '') => `<div class="field span-2"><label class="field__label">${esc(label)}</label><textarea class="textarea" data-bind-lines="${esc(path)}" rows="3">${esc((getPath(draft, path) || []).join('\n'))}</textarea>${hint ? `<span class="field__hint">${esc(hint)}</span>` : ''}</div>`;
  const imageBind = (label, pathUrl, pathAlt) => `<div class="grid-2 span-2" style="grid-column:1/-1">
      <div class="field"><label class="field__label">${esc(label)} — آدرس تصویر</label><div class="media-input"><input class="input" data-bind="${esc(pathUrl)}" dir="ltr" value="${esc(getPath(draft, pathUrl) ?? '')}"><button type="button" class="btn btn--soft btn--sm" data-pick-bind="${esc(pathUrl)}">${icon('image')} انتخاب</button></div></div>
      <div class="field"><label class="field__label">${esc(label)} — متن جایگزین (ALT)</label><input class="input" data-bind="${esc(pathAlt)}" value="${esc(getPath(draft, pathAlt) ?? '')}"></div>
    </div>`;

  let content = '';
  if (activeTab === 'hero') {
    content = `<div class="form-grid">
      ${bind('برچسب بالای عنوان (kicker)', 'home.kicker', { span: true })}
      <div class="grid-2" style="grid-column:1/-1;width:100%">${bind('عنوان اصلی', 'home.title')}${bind('بخش رنگی عنوان', 'home.titleAccent', { hint: 'این بخش با رنگ نارنجی نمایش داده می‌شود.' })}</div>
      ${bind('متن معرفی', 'home.lead', { type: 'textarea', rows: 3, span: true })}
      ${bind('برچسب تصویر هیرو', 'home.tag')}
      ${bind('ساعت کاری (نمایش کوتاه)', 'home.hours')}
      ${bind('نشانی (نمایش کوتاه)', 'home.location')}
      ${bind('برچسب دکمه اصلی', 'home.primaryCta.label')}
      ${bind('لینک دکمه اصلی', 'home.primaryCta.url', { dir: 'ltr' })}
      ${bind('برچسب دکمه دوم', 'home.secondaryCta.label')}
      ${bind('لینک دکمه دوم', 'home.secondaryCta.url', { dir: 'ltr', hint: 'برای پیمایش داخل صفحه مثل #workspace' })}
      ${imageBind('تصویر هیرو', 'home.imageUrl', 'home.imageAlt')}
    </div>`;
  } else if (activeTab === 'about') {
    const principles = draft.about?.principles || [];
    content = `<div class="form-grid">
      ${bind('عنوان بخش', 'about.title', { span: true })}
      ${bind('متن اصلی', 'about.lead', { type: 'textarea', rows: 2, span: true })}
      ${bind('متن دوم', 'about.body', { type: 'textarea', rows: 2, span: true })}
      ${bind('برچسب لینک', 'about.linkLabel')}
      ${bind('لینک', 'about.linkUrl', { dir: 'ltr' })}
    </div>
    <hr class="divider">
    <div class="row row--between" style="margin-bottom:8px"><h3 class="small" style="margin:0">مزیت‌های فلوسی (چرا فلوسی؟)</h3><button type="button" class="btn btn--soft btn--sm" data-add-item="principles">${icon('plus')} افزودن مزیت</button></div>
    <div class="stack-sm">${principles.map((p, i) => `<div class="item-card">
      <div class="item-card__head"><span>مزیت ${i + 1}</span><button type="button" class="btn btn--ghost btn--sm" data-remove-item="principles:${i}">${icon('trash')} حذف</button></div>
      <div class="form-grid">${bind('عنوان', `about.principles.${i}.title`)}${bind('توضیح', `about.principles.${i}.body`, { type: 'textarea', rows: 2 })}</div>
    </div>`).join('')}</div>`;
  } else if (activeTab === 'workspace') {
    const tile = (key, label, isMain) => {
      const base = `workspace.tiles.${key}`;
      return `<details class="fold" ${key === 'main' ? 'open' : ''}><summary>${label}</summary><div class="fold__body"><div class="form-grid">
        ${isMain ? bind('برچسب کوچک', `${base}.meta`) : ''}
        ${bind('عنوان کارت', `${base}.title`)}
        ${isMain ? bind('توضیح کارت', `${base}.desc`, { type: 'textarea', rows: 2, span: true }) : bind('زیرعنوان', `${base}.sub`)}
        ${bind('لینک کارت', `${base}.url`, { dir: 'ltr' })}
        ${imageBind('تصویر کارت', `${base}.imageUrl`, `${base}.imageAlt`)}
      </div></div></details>`;
    };
    const groups = draft.workspace?.facilities?.groups || [];
    content = `<div class="form-grid">
      ${bind('عنوان بخش', 'workspace.title', { span: true })}
      ${bind('توضیح بخش', 'workspace.lead', { type: 'textarea', rows: 2, span: true })}
    </div>
    <h3 class="small" style="margin:14px 0 8px">کارت‌های فضاها</h3>
    ${tile('main', 'کارت بزرگ — سالن اصلی / میز اشتراکی', true)}
    ${tile('meeting', 'کارت کوچک — اتاق جلسه', false)}
    ${tile('office', 'کارت کوچک — دفتر اختصاصی', false)}
    <hr class="divider">
    <div class="form-grid">${bind('عنوان امکانات', 'workspace.facilities.title')}${bind('توضیح منبع اطلاعات', 'workspace.facilities.sourceNote')}</div>
    <div class="row row--between" style="margin:10px 0 8px"><h3 class="small" style="margin:0">گروه‌های امکانات</h3><button type="button" class="btn btn--soft btn--sm" data-add-item="facilityGroups">${icon('plus')} افزودن گروه</button></div>
    <div class="stack-sm">${groups.map((g, i) => `<div class="item-card">
      <div class="item-card__head"><span>گروه ${i + 1}</span><button type="button" class="btn btn--ghost btn--sm" data-remove-item="facilityGroups:${i}">${icon('trash')} حذف</button></div>
      <div class="form-grid">${bind('عنوان گروه', `workspace.facilities.groups.${i}.title`)}${bind('متن امکانات', `workspace.facilities.groups.${i}.text`, { type: 'textarea', rows: 2 })}</div>
    </div>`).join('')}</div>`;
  } else if (activeTab === 'gallery') {
    const items = draft.gallery?.items || [];
    const slotOptions = [{ value: 'main', label: 'کادر بزرگ اصلی' }, { value: 'desk', label: 'کادر کوچک' }, { value: 'cover', label: 'کادر کوچک' }, { value: 'meeting', label: 'کادر کوچک' }];
    content = `<div class="form-grid">
      ${bind('عنوان بخش', 'gallery.title', { span: true })}
      ${bind('توضیح بخش', 'gallery.lead', { type: 'textarea', rows: 2, span: true })}
      ${bind('متن کاشی کنار گالری', 'gallery.note', { type: 'textarea', rows: 2, span: true })}
    </div>
    <div class="row row--between" style="margin:12px 0 8px"><h3 class="small" style="margin:0">تصاویر گالری (${items.length.toLocaleString('fa-IR')})</h3><button type="button" class="btn btn--soft btn--sm" data-add-item="galleryItems" ${items.length >= 8 ? 'disabled' : ''}>${icon('plus')} افزودن تصویر</button></div>
    <div class="stack-sm">${items.map((item, i) => `<div class="item-card">
      <div class="item-card__head"><span>تصویر ${i + 1}</span><button type="button" class="btn btn--ghost btn--sm" data-remove-item="galleryItems:${i}">${icon('trash')} حذف</button></div>
      <div class="form-grid">
        <div class="field"><label class="field__label">اندازه کادر</label><select class="select" data-bind="gallery.items.${i}.slot">${slotOptions.map((opt) => `<option value="${opt.value}" ${item.slot === opt.value ? 'selected' : ''}>${opt.label}</option>`).join('')}</select></div>
        ${bind('عنوان تصویر', `gallery.items.${i}.title`)}
        <div class="field span-2"><label class="field__label">آدرس تصویر</label><div class="media-input"><input class="input" data-bind="gallery.items.${i}.imageUrl" dir="ltr" value="${esc(item.imageUrl || '')}"><button type="button" class="btn btn--soft btn--sm" data-pick-bind="gallery.items.${i}.imageUrl">${icon('image')} انتخاب</button></div></div>
        ${bind('متن جایگزین (ALT)', `gallery.items.${i}.imageAlt`, { span: true })}
      </div>
    </div>`).join('')}</div>`;
  } else if (activeTab === 'membership') {
    const plans = draft.membership?.plans || {};
    const planBlock = (key, label) => {
      const base = `membership.plans.${key}`;
      return `<details class="fold"><summary>${label}</summary><div class="fold__body"><div class="form-grid">
        ${bind('نام پلن', `${base}.name`, { span: true })}
        ${bind('توضیح', `${base}.desc`, { type: 'textarea', rows: 2, span: true })}
        ${bindLines('ویژگی‌ها (هر خط یک مورد)', `${base}.features`)}
        ${bind('برچسب قیمت', `${base}.from`)}${bind('مقدار قیمت', `${base}.price`)}
        ${bind('واحد قیمت', `${base}.unit`)}${bind('متن توضیح قیمت', `${base}.note`, { type: 'textarea', rows: 2 })}
        ${bind('برچسب دکمه', `${base}.ctaLabel`)}${bind('لینک دکمه', `${base}.href`, { dir: 'ltr' })}
      </div></div></details>`;
    };
    const steps = draft.membership?.steps || [];
    content = `<div class="form-grid">
      ${bind('عنوان بخش', 'membership.title', { span: true })}
      ${bind('توضیح بخش', 'membership.lead', { type: 'textarea', rows: 2, span: true })}
      ${bind('توضیح منبع قیمت‌ها', 'membership.sourceNote', { type: 'textarea', rows: 2, span: true })}
    </div>
    <h3 class="small" style="margin:14px 0 8px">مراحل رزرو</h3>
    <div class="stack-sm">${steps.map((step, i) => `<div class="item-card"><div class="form-grid">${bind(`عنوان مرحله ${i + 1}`, `membership.steps.${i}.title`)}${bind('توضیح', `membership.steps.${i}.body`, { type: 'textarea', rows: 2 })}</div></div>`).join('')}</div>
    <h3 class="small" style="margin:14px 0 8px">طرح‌های عضویت و قیمت‌ها</h3>
    ${planBlock('seat', 'میز اشتراکی')}
    ${planBlock('meeting', 'اتاق جلسه')}
    ${planBlock('monthly', 'عضویت ماهانه و دفتر اختصاصی')}`;
  } else {
    content = `<div class="adm-notice" style="margin-bottom:12px">این تنظیمات همان مقادیری است که در بخش «مدیریت سئو» صفحه اصلی هم دیده می‌شود. برای مشاهده پیش‌نمایش گوگل و چک‌لیست کامل، از <a href="#/seo" style="font-weight:700;color:var(--orange-text)">بخش مدیریت سئو</a> استفاده کنید.</div>${seoFieldsHtml(seo, 'seo_')}`;
  }

  return `<div class="stack">
    <div class="tabs" role="tablist" aria-label="بخش‌های صفحه اصلی">
      ${tabs.map(([key, label]) => `<button type="button" class="tab ${activeTab === key ? 'is-active' : ''}" data-home-tab="${key}">${label}</button>`).join('')}
    </div>
    <div data-home-panel>${content}</div>
  </div>`;
}

/* --------------------------------------------------------------------------
   Page / post editor
   -------------------------------------------------------------------------- */

export async function renderContentEditor(ctx, { type, id }) {
  const isPost = type === 'post';
  const isNew = !id;
  let page = null;
  let draft = null;
  let activeHomeTab = 'hero';
  let editor = null;
  let categories = [];
  let tags = [];
  let posts = [];

  if (isNew) {
    page = {
      id: null, type, template: isPost ? 'post' : 'custom', title: '', slug: '', status: 'draft',
      excerpt: '', content: { html: '' }, seo: {}, tags: [], related_post_ids: [], featured_image_id: null,
      category_id: null, publicPath: ''
    };
  } else {
    const data = await api.get(`/api/admin/pages/${id}`);
    page = data.page;
  }
  const isHome = page.template === 'home';
  if (isHome) draft = JSON.parse(JSON.stringify(page.content || {}));

  if (isPost) {
    [categories, tags, posts] = await Promise.all([
      api.get('/api/admin/categories').then((d) => d.items).catch(() => []),
      api.get('/api/admin/tags').then((d) => d.items).catch(() => []),
      api.get('/api/admin/pages?type=post&limit=100').then((d) => d.items).catch(() => [])
    ]);
  }

  const pageTitle = isNew ? (isPost ? 'مقاله جدید' : 'صفحه جدید') : isHome ? 'ویرایش صفحه اصلی' : `${isPost ? 'ویرایش مقاله' : 'ویرایش صفحه'}: ${page.title}`;
  ctx.setTopbar(pageTitle, isHome ? 'مدیریت بخش‌های صفحه اصلی، تصاویر و سئو' : 'محتوا، انتشار و تنظیمات سئو');

  ctx.root.innerHTML = `<div class="page-head">
      <div><h1 class="page-head__title">${esc(pageTitle)}</h1><p class="page-head__text">${isHome ? 'متن، تصاویر، پلن‌ها و اطلاعات بخش‌های صفحه اصلی را ویرایش کنید. ذخیره تغییرات بلافاصله روی سایت اعمال می‌شود.' : 'عنوان، محتوا، تصویر شاخص، وضعیت انتشار و تنظیمات سئو را کامل کنید و قبل از انتشار پیش‌نمایش بگیرید.'}</p></div>
      <div class="page-actions">
        ${!isNew && page.status === 'published' ? `<a class="btn btn--ghost btn--sm" href="${esc(page.publicPath)}" target="_blank" rel="noopener">${icon('eye')} مشاهده در سایت</a>` : ''}
        <button type="button" class="btn btn--soft btn--sm" data-preview>${icon('eye')} پیش‌نمایش</button>
        <button type="button" class="btn btn--primary btn--sm" data-save>${icon('check')} ${isHome ? 'ذخیره تغییرات' : (isPost ? 'ذخیره مقاله' : 'ذخیره صفحه')}</button>
      </div>
    </div>
    <div data-editor-error></div>
    <div id="content-editor-host"></div>`;

  const host = ctx.root.querySelector('#content-editor-host');
  const errorBox = ctx.root.querySelector('[data-editor-error]');
  const saveButton = ctx.root.querySelector('[data-save]');
  const previewButton = ctx.root.querySelector('[data-preview]');

  if (isHome) {
    host.innerHTML = `<section class="card"><div class="card__body" data-home-editor>${homeEditorHtml(draft, activeHomeTab, page, page.seo || {})}</div></section>`;
    const editorHost = host.querySelector('[data-home-editor]');

    const currentSeo = () => {
      if (activeHomeTab === 'seo') {
        page.seo = collectSeo(editorHost, 'seo_');
      }
      return page.seo || {};
    };

    editorHost.addEventListener('click', async (event) => {
      const tab = event.target.closest('[data-home-tab]');
      if (tab) {
        if (activeHomeTab === 'seo') page.seo = collectSeo(editorHost, 'seo_');
        activeHomeTab = tab.dataset.homeTab;
        editorHost.innerHTML = homeEditorHtml(draft, activeHomeTab, page, page.seo || {});
        return;
      }
      const pick = event.target.closest('[data-pick-bind]');
      if (pick) {
        openMediaPicker((media) => {
          const input = editorHost.querySelector(`[data-bind="${pick.dataset.pickBind}"]`);
          if (input) { input.value = media.url; setPath(draft, pick.dataset.pickBind, media.url); }
        });
        return;
      }
      const pickMedia = event.target.closest('[data-pick-media]');
      if (pickMedia) {
        openMediaPicker((media) => {
          const input = editorHost.querySelector(`[name="${pickMedia.dataset.target}"]`);
          if (input) input.value = media.url;
        });
        return;
      }
      const add = event.target.closest('[data-add-item]');
      if (add) {
        const key = add.dataset.addItem;
        if (key === 'principles') draft.about.principles.push({ title: 'مزیت جدید', body: '' });
        if (key === 'facilityGroups') draft.workspace.facilities.groups.push({ title: 'گروه جدید', text: '' });
        if (key === 'galleryItems') {
          if ((draft.gallery.items || []).length >= 8) return;
          draft.gallery.items.push({ slot: 'desk', title: 'تصویر جدید', imageUrl: '', imageAlt: '' });
        }
        editorHost.innerHTML = homeEditorHtml(draft, activeHomeTab, page, page.seo || {});
        return;
      }
      const remove = event.target.closest('[data-remove-item]');
      if (remove) {
        const [key, idx] = remove.dataset.removeItem.split(':');
        const index = Number(idx);
        if (key === 'principles' && draft.about.principles.length > 1) draft.about.principles.splice(index, 1);
        if (key === 'facilityGroups' && draft.workspace.facilities.groups.length > 1) draft.workspace.facilities.groups.splice(index, 1);
        if (key === 'galleryItems' && draft.gallery.items.length > 1) draft.gallery.items.splice(index, 1);
        editorHost.innerHTML = homeEditorHtml(draft, activeHomeTab, page, page.seo || {});
      }
    });

    const onBind = (event) => {
      const target = event.target;
      if (target.matches('[data-bind]')) setPath(draft, target.dataset.bind, target.value);
      else if (target.matches('[data-bind-lines]')) setPath(draft, target.dataset.bindLines, target.value.split('\n').map((s) => s.trim()).filter(Boolean));
    };
    editorHost.addEventListener('input', onBind);
    editorHost.addEventListener('change', onBind);

    const collectPayload = () => ({
      content: draft,
      seo: currentSeo()
    });

    const saveHome = async () => {
      errorBox.innerHTML = '';
      setBusy(saveButton, true);
      try {
        const payload = collectPayload();
        const data = await api.patch(`/api/admin/pages/${page.id}`, payload);
        page = data.page;
        draft = JSON.parse(JSON.stringify(page.content || {}));
        editorHost.innerHTML = homeEditorHtml(draft, activeHomeTab, page, page.seo || {});
        toast('تغییرات صفحه اصلی ذخیره شد و در سایت اعمال شد.', 'success');
      } catch (error) { errorBox.innerHTML = `<div class="adm-error">${esc(error.message)}</div>`; window.scrollTo({ top: 0, behavior: 'smooth' }); }
      finally { setBusy(saveButton, false); }
    };
    saveButton.addEventListener('click', saveHome);
    previewButton.addEventListener('click', async () => {
      setBusy(previewButton, true);
      try {
        const data = await api.post('/api/admin/pages/preview', { template: 'home', type: 'page', ...collectPayload() });
        openPreview(data.html, 'پیش‌نمایش صفحه اصلی');
      } catch (error) { toast(error.message, 'error'); } finally { setBusy(previewButton, false); }
    });
    return;
  }

  /* Custom page / blog post editor */
  const initialHtml = page.content?.html || '';
  const tagNames = (page.tags || []).map((t) => t.name).join('، ');
  const relatedIds = new Set((page.related_post_ids || []).map(Number));
  host.innerHTML = `<div class="stack">
    <section class="card">
      <div class="card__head"><h2>اطلاعات اصلی</h2></div>
      <div class="card__body">
        <div class="form-grid">
          ${field({ label: 'عنوان', name: 'title', value: page.title || '', required: true, span: true })}
          ${field({ label: 'اسلاگ (آدرس)', name: 'slug', value: page.slug || '', dir: 'ltr', hint: isPost ? 'آدرس مقاله: /blog/اسلاگ' : 'آدرس صفحه: /p/اسلاگ' })}
          ${field({ label: 'وضعیت انتشار', name: 'status', type: 'select', value: page.status || 'draft', options: [{ value: 'draft', label: 'پیش‌نویس' }, { value: 'published', label: 'منتشرشده' }, { value: 'scheduled', label: 'زمان‌بندی‌شده' }] })}
          <div class="field" data-schedule-wrap ${page.status === 'scheduled' ? '' : 'hidden'}><label class="field__label">تاریخ و ساعت انتشار زمان‌بندی‌شده</label><input class="input" type="datetime-local" name="scheduled_at" value="${esc(toLocalInput(page.scheduled_at || ''))}"></div>
          ${field({ label: isPost ? 'خلاصه مقاله' : 'توضیح کوتاه صفحه', name: 'excerpt', type: 'textarea', rows: 2, value: page.excerpt || '', span: true, hint: 'در کارت‌های وبلاگ، توضیحات متا و پیش‌نمایش استفاده می‌شود.' })}
          <div class="field span-2">
            <label class="field__label">تصویر شاخص</label>
            <div class="media-input">
              <input class="input" data-featured-url dir="ltr" value="${page.featured_image_id ? `/media/${page.featured_image_id}` : ''}" placeholder="تصویری انتخاب نشده">
              <button type="button" class="btn btn--soft btn--sm" data-pick-featured>${icon('image')} انتخاب از رسانه</button>
              <button type="button" class="btn btn--ghost btn--sm" data-clear-featured>حذف</button>
            </div>
            <input type="hidden" data-featured-id value="${page.featured_image_id || ''}">
            <span class="field__hint">برای هر تصویر، متن جایگزین (ALT) را در کتابخانه رسانه تنظیم کنید.</span>
          </div>
          ${isPost ? `<div class="field"><label class="field__label">دسته‌بندی</label><select class="select" name="category_id"><option value="">بدون دسته‌بندی</option>${categories.map((c) => `<option value="${c.id}" ${Number(page.category_id) === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>` : ''}
          ${isPost ? `<div class="field"><label class="field__label">برچسب‌ها</label><input class="input" name="tags" list="tags-datalist" value="${esc(tagNames)}" placeholder="با ویرگول جدا کنید"><datalist id="tags-datalist">${tags.map((t) => `<option value="${esc(t.name)}"></option>`).join('')}</datalist><span class="field__hint">برچسب‌های جدید به‌صورت خودکار ساخته می‌شوند.</span></div>` : ''}
        </div>
        ${isPost && posts.length ? `<hr class="divider"><div class="field"><span class="field__label">مقالات مرتبط (اختیاری)</span><div class="row" style="max-height:150px;overflow:auto;align-items:flex-start;gap:8px 14px">${posts.filter((p) => p.id !== page.id).map((p) => `<label class="checkbox-row"><input type="checkbox" data-related value="${p.id}" ${relatedIds.has(p.id) ? 'checked' : ''}><span>${esc(p.title)}</span></label>`).join('')}</div><span class="field__hint">اگر انتخاب نشود، مقالات هم‌دسته یا دارای برچسب مشترک به‌صورت خودکار پیشنهاد می‌شوند.</span></div>` : ''}
      </div>
    </section>
    <section class="card">
      <div class="card__head"><div><h2>${isPost ? 'متن مقاله' : 'محتوای صفحه'}</h2><p>با ابزارهای ویرایشگر متن را بنویسید یا از حالت کد HTML استفاده کنید. تگ‌های مجاز: تیتر H2/H3، پاراگراف، فهرست، نقل‌قول، لینک و تصویر.</p></div></div>
      <div class="card__body"><div id="rich-editor-host"></div></div>
    </section>
    <section class="card">
      <div class="card__head"><div><h2>تنظیمات سئو</h2><p>عنوان، توضیحات، کلیدواژه‌ها و تنظیمات ایندکس این ${isPost ? 'مقاله' : 'صفحه'} را جدا از بقیه صفحات تنظیم کنید.</p></div></div>
      <div class="card__body" data-seo-fields>${seoFieldsHtml(page.seo || {}, 'seo_')}</div>
    </section>
  </div>`;

  editor = mountRichEditor(host.querySelector('#rich-editor-host'), initialHtml);
  const mainForm = host.querySelector('section.card');
  const statusSelect = mainForm.querySelector('[name="status"]');
  const scheduleWrap = mainForm.querySelector('[data-schedule-wrap]');
  statusSelect.addEventListener('change', () => { scheduleWrap.hidden = statusSelect.value !== 'scheduled'; });

  host.addEventListener('click', (event) => {
    if (event.target.closest('[data-pick-featured]')) {
      openMediaPicker((media) => {
        host.querySelector('[data-featured-id]').value = media.id;
        host.querySelector('[data-featured-url]').value = media.url;
      });
    }
    if (event.target.closest('[data-clear-featured]')) {
      host.querySelector('[data-featured-id]').value = '';
      host.querySelector('[data-featured-url]').value = '';
    }
    const pick = event.target.closest('[data-pick-media]');
    if (pick) {
      openMediaPicker((media) => {
        const input = host.querySelector(`[name="${pick.dataset.target}"]`);
        if (input) input.value = media.url;
      });
    }
  });

  const buildPayload = () => {
    const title = mainForm.querySelector('[name="title"]').value.trim();
    const slug = mainForm.querySelector('[name="slug"]').value.trim();
    const excerpt = mainForm.querySelector('[name="excerpt"]').value.trim();
    const status = statusSelect.value;
    const scheduledValue = mainForm.querySelector('[name="scheduled_at"]').value;
    const payload = {
      title,
      slug,
      excerpt,
      content_html: editor.getHtml(),
      status,
      scheduled_at: status === 'scheduled' ? fromLocalInput(scheduledValue) : null,
      featured_image_id: Number(host.querySelector('[data-featured-id]').value) || null,
      seo: collectSeo(host, 'seo_')
    };
    if (isPost) {
      const category = mainForm.querySelector('[name="category_id"]')?.value;
      payload.category_id = category ? Number(category) : null;
      payload.tags = (mainForm.querySelector('[name="tags"]')?.value || '').split(/[،,\n]/).map((s) => s.trim()).filter(Boolean);
      payload.related_post_ids = Array.from(host.querySelectorAll('[data-related]:checked')).map((el) => Number(el.value));
    }
    return payload;
  };

  const validatePayload = (payload) => {
    if (payload.title.length < 2) return 'عنوان را وارد کنید.';
    if (!payload.slug) return 'اسلاگ (آدرس) را وارد کنید.';
    if (payload.status === 'scheduled' && !payload.scheduled_at) return 'برای انتشار زمان‌بندی‌شده، تاریخ و ساعت را وارد کنید.';
    if (!payload.content_html || payload.content_html.replace(/<[^>]*>/g, '').trim().length < 5) return 'متن محتوا را وارد کنید.';
    return '';
  };

  const save = async () => {
    errorBox.innerHTML = '';
    const payload = buildPayload();
    const problem = validatePayload(payload);
    if (problem) { errorBox.innerHTML = `<div class="adm-error">${esc(problem)}</div>`; window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    setBusy(saveButton, true);
    try {
      let data;
      if (isNew) {
        data = await api.post('/api/admin/pages', { type, ...payload, template: isPost ? 'post' : 'custom' });
        toast(isPost ? 'مقاله به‌صورت پیش‌فرض ذخیره شد.' : 'صفحه ذخیره شد.', 'success');
        ctx.navigate(`/${isPost ? 'blog' : 'pages'}/edit/${data.page.id}`);
      } else {
        data = await api.patch(`/api/admin/pages/${page.id}`, payload);
        page = data.page;
        toast('تغییرات ذخیره شد.', 'success');
      }
    } catch (error) {
      errorBox.innerHTML = `<div class="adm-error">${esc(error.message)}</div>`;
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally { setBusy(saveButton, false); }
  };

  saveButton.addEventListener('click', save);
  previewButton.addEventListener('click', async () => {
    const payload = buildPayload();
    setBusy(previewButton, true);
    try {
      const data = await api.post('/api/admin/pages/preview', {
        type, template: isPost ? 'post' : 'custom', title: payload.title || 'بدون عنوان',
        excerpt: payload.excerpt, content_html: payload.content_html, seo: payload.seo
      });
      openPreview(data.html, 'پیش‌نمایش پیش از انتشار');
    } catch (error) { toast(error.message, 'error'); } finally { setBusy(previewButton, false); }
  });
}
