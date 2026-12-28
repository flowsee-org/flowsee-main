import { api } from '../api.js';
import {
  confirmDialog, debounce, esc, field, icon, openMediaPicker, openModal, renderAudit, setBusy, statusBadge, toast
} from '../ui.js';

function collectSeo(form) {
  const val = (name) => form.elements.namedItem(name)?.value?.trim() || '';
  return {
    title: val('seo_title'),
    description: val('seo_description'),
    focus_keyword: val('seo_focus_keyword'),
    secondary_keywords: val('seo_secondary_keywords'),
    canonical_url: val('seo_canonical_url'),
    og_title: val('seo_og_title'),
    og_description: val('seo_og_description'),
    og_image: val('seo_og_image'),
    robots_index: form.elements.namedItem('seo_robots_index')?.checked ? 1 : 0,
    robots_follow: form.elements.namedItem('seo_robots_follow')?.checked ? 1 : 0,
    structured_data: val('seo_structured_data')
  };
}

function editHrefFor(entity) {
  if (entity.entityType === 'special') return null;
  if (entity.entityType === 'post') return `#/blog/edit/${entity.entityId}`;
  return `#/pages/edit/${entity.entityId}`;
}

function seoFormHtml(entity, seo) {
  const editableSlug = entity.entityType !== 'special' && entity.template !== 'home';
  return `<form id="seo-form" class="form-grid" novalidate>
    <div class="span-2 adm-notice">این تنظیمات فقط برای همین صفحه ذخیره می‌شود. عنوان و توضیحات را طبیعی بنویسید؛ از تکرار کلیدواژه پرهیز کنید. ALT تصاویر از <a href="#/media" style="font-weight:700;color:var(--orange-text)">کتابخانه رسانه</a> و ویرایشگر محتوا مدیریت می‌شود.</div>
    ${field({ label: 'عنوان سئو', name: 'seo_title', value: seo.title || '', span: true, required: true, hint: 'طول پیشنهادی ۴۵ تا ۶۰ کاراکتر. عنوان پیش‌فرض مرورگر و نتیجه گوگل از همین مقدار ساخته می‌شود.' })}
    ${field({ label: 'توضیحات متا', name: 'seo_description', type: 'textarea', rows: 3, value: seo.description || '', span: true, hint: 'طول پیشنهادی ۱۲۰ تا ۱۶۰ کاراکتر؛ ارزش صفحه و دعوت به کلیک.' })}
    ${field({ label: 'کلیدواژه اصلی', name: 'seo_focus_keyword', value: seo.focus_keyword || '', hint: 'موضوع اصلی صفحه در یک عبارت کوتاه.' })}
    ${field({ label: 'کلیدواژه‌های ثانویه', name: 'seo_secondary_keywords', value: seo.secondary_keywords || '', hint: 'با ویرگول جدا کنید.' })}
    ${editableSlug ? field({ label: 'اسلاگ صفحه (URL)', name: 'entity_slug', value: entity.slug || '', dir: 'ltr', hint: `${entity.entityType === 'post' ? '/blog/' : '/p/'}… — تغییر اسلاگ آدرس صفحه را عوض می‌کند؛ در صورت نیاز ریدایرکت ۳۰۱ بسازید.` }) : ''}
    ${field({ label: 'آدرس Canonical', name: 'seo_canonical_url', value: seo.canonical_url || '', dir: 'ltr', hint: 'معمولاً همان مسیر همین صفحه؛ در صورت خالی بودن، مسیر فعلی صفحه استفاده می‌شود.' })}
    ${field({ label: 'عنوان Open Graph', name: 'seo_og_title', value: seo.og_title || '', hint: 'اگر خالی باشد از عنوان سئو استفاده می‌شود.' })}
    ${field({ label: 'توضیح Open Graph', name: 'seo_og_description', type: 'textarea', rows: 2, value: seo.og_description || '', hint: 'اگر خالی باشد از توضیحات متا استفاده می‌شود.' })}
    <div class="field span-2">
      <label class="field__label" for="seo_og_image">تصویر Open Graph</label>
      <div class="media-input"><input class="input" id="seo_og_image" name="seo_og_image" dir="ltr" value="${esc(seo.og_image || '')}" placeholder="/media/…"><button type="button" class="btn btn--soft btn--sm" data-pick-og>${icon('image')} انتخاب از رسانه</button></div>
      <span class="field__hint">تصویر اشتراک‌گذاری در شبکه‌های اجتماعی و پیام‌رسان‌ها؛ بهتر است ابعاد افقی و حجم کم داشته باشد.</span>
    </div>
    <div class="field span-2">
      <span class="field__label">وضعیت ایندکس</span>
      <div class="row" style="gap:16px">
        <label class="checkbox-row"><input type="checkbox" name="seo_robots_index" ${Number(seo.robots_index ?? 1) === 1 ? 'checked' : ''}><span>اجازه ایندکس (index)</span></label>
        <label class="checkbox-row"><input type="checkbox" name="seo_robots_follow" ${Number(seo.robots_follow ?? 1) === 1 ? 'checked' : ''}><span>دنبال‌کردن لینک‌ها (follow)</span></label>
      </div>
      <span class="field__hint">اگر «اجازه ایندکس» خاموش باشد، صفحه در نتایج گوگل نمایش داده نمی‌شود و از نقشه سایت حذف می‌شود.</span>
    </div>
    ${field({ label: 'داده ساختاریافته سفارشی (JSON-LD)', name: 'seo_structured_data', type: 'textarea', rows: 3, value: seo.structured_data || '', dir: 'ltr', span: true, hint: 'اختیاری. باید JSON معتبر باشد. در صورت خالی بودن، داده ساختاریافته پیش‌فرض (LocalBusiness، WebPage یا BlogPosting) به‌صورت خودکار تولید می‌شود.' })}
    <div class="span-2 row row--between">
      <span class="small faint">آخرین ذخیره: ${seo.updated_at ? esc(new Date(seo.updated_at).toLocaleString('fa-IR')) : 'هنوز ذخیره نشده'}</span>
      <button type="submit" class="btn btn--primary">${icon('check')} ذخیره تنظیمات سئو</button>
    </div>
  </form>`;
}

export async function renderSeoManager(ctx) {
  let activeTab = ['editor', 'audit', 'redirects'].includes(ctx.query.get('tab')) ? ctx.query.get('tab') : 'editor';
  let entities = [];
  let selected = null;
  let selectedEntity = null;
  let selectedSeo = null;
  let selectedChecklist = null;
  let auditResult = null;
  let redirects = [];

  ctx.root.innerHTML = `<div class="page-head">
      <div><h1 class="page-head__title">مدیریت سئو</h1><p class="page-head__text">برای هر صفحه و مقاله تنظیمات مستقل سئو داشته باشید، نتیجه را همان‌طور که در گوگل دیده می‌شود ببینید و مشکلات واقعی سایت را بررسی کنید. درصد پوشش بررسی‌ها از چک‌های واقعی محاسبه می‌شود، نه یک نمره سلیقه‌ای.</p></div>
      <div class="page-actions"><a class="btn btn--soft btn--sm" href="/sitemap.xml" target="_blank" rel="noopener">${icon('external')} نقشه سایت</a><a class="btn btn--soft btn--sm" href="/robots.txt" target="_blank" rel="noopener">${icon('external')} robots.txt</a></div>
    </div>
    <div class="row row--between">
      <div class="tabs" role="tablist" aria-label="بخش‌های مدیریت سئو">
        <button type="button" class="tab ${activeTab === 'editor' ? 'is-active' : ''}" data-seo-tab="editor">تنظیمات صفحات</button>
        <button type="button" class="tab ${activeTab === 'audit' ? 'is-active' : ''}" data-seo-tab="audit">ممیزی سایت</button>
        <button type="button" class="tab ${activeTab === 'redirects' ? 'is-active' : ''}" data-seo-tab="redirects">ریدایرکت‌ها</button>
      </div>
    </div>
    <div data-seo-content><div class="card"><div class="loading-block"><div class="skeleton"></div><div class="skeleton"></div></div></div></div>`;

  const contentEl = ctx.root.querySelector('[data-seo-content]');

  const switchTab = (tab) => {
    activeTab = tab;
    ctx.root.querySelectorAll('[data-seo-tab]').forEach((btn) => btn.classList.toggle('is-active', btn.dataset.seoTab === tab));
    renderTab();
  };

  const renderTab = async () => {
    if (activeTab === 'editor') await renderEditorTab();
    else if (activeTab === 'audit') await renderAuditTab();
    else await renderRedirectsTab();
  };

  /* ---------------------------- Editor tab ---------------------------- */

  const loadEntities = async () => {
    entities = (await api.get('/api/admin/seo/entities')).items;
    if (!selected) selected = 'page:home';
    const keyFor = (e) => e.entityType === 'special' ? 'special:0' : `${e.entityType}:${e.entityId}`;
    if (!entities.some((e) => keyFor(e) === selected)) selected = keyFor(entities[0]);
    return keyFor;
  };

  const keyFor = (e) => e.entityType === 'special' ? 'special:0' : `${e.entityType}:${e.entityId}`;

  const renderEditorTab = async () => {
    contentEl.innerHTML = `<div class="seo-layout">
      <div class="stack">
        <section class="card">
          <div class="card__head"><div><h2>صفحه یا مقاله</h2><p>یک مورد را برای ویرایش سئو انتخاب کنید.</p></div><input class="input" style="width:190px" placeholder="جستجو…" data-seo-search aria-label="جستجوی صفحه"></div>
          <div class="card__body"><div class="seo-editor-entity" data-seo-entities><div class="loading-block"><div class="skeleton"></div><div class="skeleton"></div></div></div></div>
        </section>
        <section class="card" data-seo-edit-card><div class="loading-block"><div class="skeleton"></div><div class="skeleton"></div></div></section>
      </div>
      <div class="stack" data-seo-side>
        <section class="card"><div class="card__head"><div><h2>پیش‌نمایش نتیجه گوگل</h2><p>همان‌طور که ممکن است در نتایج جستجو دیده شود</p></div></div><div class="card__body" data-serp-preview></div></section>
        <section class="card"><div class="card__head"><div><h2>چک‌لیست سئو</h2><p>بررسی‌های واقعی فنی و ساختاری این صفحه</p></div></div><div class="card__body" data-seo-checklist><div class="loading-block"><div class="skeleton"></div><div class="skeleton"></div></div></div></section>
      </div>
    </div>`;

    try {
      await loadEntities();
    } catch (error) {
      contentEl.innerHTML = `<div class="card"><div class="card__body"><div class="adm-error">${esc(error.message)}</div></div></div>`;
      return;
    }
    renderEntityList(contentEl.querySelector('[data-seo-entities]'), contentEl.querySelector('[data-seo-search]')?.value || '');
    await selectEntity(selected);
  };

  const renderEntityList = (host, search = '') => {
    const term = search.trim().toLowerCase();
    const filtered = entities.filter((e) => !term || `${e.title} ${e.path} ${e.typeLabel}`.toLowerCase().includes(term));
    if (!filtered.length) { host.innerHTML = `<div class="empty" style="padding:16px"><p>موردی پیدا نشد.</p></div>`; return; }
    host.innerHTML = filtered.map((e) => `<button type="button" class="entity-option ${keyFor(e) === selected ? 'is-active' : ''}" data-entity-key="${esc(keyFor(e))}">
      <span><strong>${esc(e.title)}</strong><small>${esc(e.typeLabel)} · <span class="mono">${esc(e.path)}</span></small></span>
      ${statusBadge(e.status)}
    </button>`).join('');
  };

  const refreshChecklist = async () => {
    const host = contentEl.querySelector('[data-seo-checklist]');
    if (!host || !selected) return;
    host.innerHTML = '<div class="loading-block"><div class="skeleton"></div><div class="skeleton"></div></div>';
    try {
      const [type, id] = selected.split(':');
      const data = await api.get(`/api/admin/seo/checklist/${type}/${id}`);
      selectedChecklist = data;
      const passed = data.checklist.filter((c) => c.passed).length;
      host.innerHTML = `<div class="row row--between" style="margin-bottom:8px"><span class="small muted">${passed.toLocaleString('fa-IR')} از ${data.checklist.length.toLocaleString('fa-IR')} بررسی موفق</span>${passed === data.checklist.length ? '<span class="badge badge--success">بدون ایراد</span>' : '<span class="badge badge--warning">نیاز به بهبود</span>'}</div>
        <div class="check-list">${data.checklist.map((c) => `<div class="check-item ${c.passed ? 'check-item--pass' : 'check-item--fail'}">${icon(c.passed ? 'check' : 'x')}<div><strong>${esc(c.label)}</strong>${!c.passed && c.issue ? `<div class="small muted">${esc(c.issue.message)}</div>` : ''}</div></div>`).join('')}</div>
        <p class="serp-note">${esc(data.note || '')}</p>`;
    } catch (error) {
      host.innerHTML = `<div class="adm-error">${esc(error.message)}</div>`;
    }
  };

  const renderSerp = () => {
    const host = contentEl.querySelector('[data-serp-preview]');
    if (!host || !selectedEntity) return;
    const form = contentEl.querySelector('#seo-form');
    if (!form) return;
    const title = form.elements.namedItem('seo_title')?.value.trim() || selectedEntity.title || 'عنوان صفحه';
    const desc = form.elements.namedItem('seo_description')?.value.trim() || 'توضیحات متا هنوز نوشته نشده است. توضیحی بنویسید که به کاربر بگوید در این صفحه چه چیزی پیدا می‌کند.';
    const canonical = form.elements.namedItem('seo_canonical_url')?.value.trim() || selectedEntity.publicPath || '/';
    const url = /^https?:\/\//i.test(canonical) ? canonical : `${window.location.origin}${canonical.startsWith('/') ? '' : '/'}${canonical}`;
    const index = form.elements.namedItem('seo_robots_index')?.checked;
    host.innerHTML = `<div class="serp-preview">
        <div class="serp-preview__url">${esc(url)}</div>
        <div class="serp-preview__title">${esc(title)}</div>
        <div class="serp-preview__desc">${esc(desc)}</div>
      </div>
      ${index ? '' : '<p class="serp-note" style="color:var(--orange-text)">توجه: گزینه «اجازه ایندکس» خاموش است؛ این صفحه در نتایج گوگل نمایش داده نمی‌شود.</p>'}
      <p class="serp-note">این پیش‌نمایش تقریبی است؛ چیدمان نهایی نتیجه گوگل به دستگاه، زبان و تصمیم الگوریتم گوگل بستگی دارد.</p>`;
  };

  const selectEntity = async (key) => {
    selected = key;
    const entityListHost = contentEl.querySelector('[data-seo-entities]');
    if (entityListHost) renderEntityList(entityListHost, contentEl.querySelector('[data-seo-search]')?.value || '');
    const editCard = contentEl.querySelector('[data-seo-edit-card]');
    editCard.innerHTML = '<div class="loading-block"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div>';
    const [type, id] = key.split(':');
    try {
      const data = await api.get(`/api/admin/seo/${type}/${id}`);
      selectedEntity = data.entity;
      selectedSeo = data.seo;
      const editLink = editHrefFor(selectedEntity);
      editCard.innerHTML = `<div class="card__head">
          <div><h2>${esc(selectedEntity.title)}</h2><p>${esc(selectedEntity.typeLabel)} · <span class="mono">${esc(selectedEntity.publicPath)}</span></p></div>
          <div class="row">${editLink ? `<a class="btn btn--ghost btn--sm" href="${editLink}">${icon('edit')} ویرایش محتوا</a>` : ''}${selectedEntity.entityType !== 'special' ? `<a class="btn btn--ghost btn--sm" href="${esc(selectedEntity.publicPath)}" target="_blank" rel="noopener">${icon('eye')} مشاهده</a>` : `<a class="btn btn--ghost btn--sm" href="/blog" target="_blank" rel="noopener">${icon('eye')} مشاهده وبلاگ</a>`}</div>
        </div>
        <div class="card__body">${seoFormHtml(selectedEntity, selectedSeo)}</div>`;
      const form = editCard.querySelector('#seo-form');
      form.addEventListener('input', renderSerp);
      form.addEventListener('change', renderSerp);
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        await saveSeo(form);
      });
      editCard.querySelector('[data-pick-og]')?.addEventListener('click', () => {
        openMediaPicker((media) => {
          form.elements.namedItem('seo_og_image').value = media.url;
          renderSerp();
        });
      });
      renderSerp();
      await refreshChecklist();
    } catch (error) {
      editCard.innerHTML = `<div class="card__body"><div class="adm-error">${esc(error.message)}</div></div>`;
    }
  };

  const saveSeo = async (form) => {
    if (!selected) return;
    const [type, id] = selected.split(':');
    const button = form.querySelector('button[type="submit"]');
    setBusy(button, true);
    try {
      const payload = collectSeo(form);
      const slugInput = form.elements.namedItem('entity_slug');
      const newSlug = slugInput ? slugInput.value.trim() : null;
      if (type !== 'special' && newSlug !== null && newSlug !== (selectedEntity.slug || '')) {
        await api.patch(`/api/admin/pages/${selectedEntity.entityId}`, { slug: newSlug });
      }
      await api.put(`/api/admin/seo/${type}/${id}`, payload);
      toast('تنظیمات سئو ذخیره شد.', 'success');
      await loadEntities();
      await selectEntity(selected);
    } catch (error) {
      toast(error.message, 'error');
    } finally {
      setBusy(button, false);
    }
  };

  /* ---------------------------- Audit tab ---------------------------- */

  const renderAuditTab = async () => {
    contentEl.innerHTML = `<section class="card">
      <div class="card__head"><div><h2>ممیزی فنی و ساختاری سایت</h2><p>تمام صفحات و مقالات منتشرشده بررسی می‌شوند: عنوان و توضیحات، تکراری‌بودن، H1 و سلسله‌مراتب تیترها، ALT تصاویر، لینک‌های داخلی، Canonical، وضعیت ایندکس و ساختار محتوا.</p></div><button type="button" class="btn btn--primary btn--sm" data-run-audit>${icon('refresh')} اجرای بررسی کامل</button></div>
      <div class="card__body" data-audit-host>${auditResult ? renderAudit(auditResult) : '<div class="empty"><div class="empty__icon">' + icon('audit') + '</div><h3>آماده بررسی</h3><p>روی «اجرای بررسی کامل» بزنید تا وضعیت واقعی صفحات منتشرشده بررسی شود.</p></div>'}</div>
    </section>`;
    const run = async () => {
      const host = contentEl.querySelector('[data-audit-host]');
      const button = contentEl.querySelector('[data-run-audit]');
      setBusy(button, true);
      host.innerHTML = '<div class="loading-block"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div>';
      try {
        const data = await api.get('/api/admin/seo/audit');
        auditResult = data.audit;
        host.innerHTML = `${renderAudit(auditResult)}<div class="row" style="margin-top:12px"><button type="button" class="btn btn--soft btn--sm" data-run-ai-audit>${icon('ai')} تحلیل هوشمند و اولویت‌بندی با AI</button><span class="small faint">برای اجرای تحلیل AI، کلید API باید در تنظیمات هوش مصنوعی ثبت شده باشد.</span></div><div data-ai-audit-result></div>`;
      } catch (error) {
        host.innerHTML = `<div class="adm-error">${esc(error.message)}</div>`;
      } finally { setBusy(button, false); }
    };
    contentEl.querySelector('[data-run-audit]').addEventListener('click', run);
    contentEl.querySelector('[data-audit-host]').addEventListener('click', async (event) => {
      const aiBtn = event.target.closest('[data-run-ai-audit]');
      if (!aiBtn) return;
      const host = contentEl.querySelector('[data-ai-audit-result]');
      setBusy(aiBtn, true);
      host.innerHTML = '<div class="loading-block"><div class="skeleton"></div><div class="skeleton"></div></div>';
      try {
        const data = await api.post('/api/admin/ai/audit', {});
        if (data.aiSummary) {
          host.innerHTML = `<div class="rec-suggestion" style="margin-top:10px"><div class="rec-suggestion__head">${'<span class="badge badge--orange">تحلیل هوش مصنوعی</span>'}</div><p><strong>خلاصه:</strong> ${esc(data.aiSummary.summary)}</p>${(data.aiSummary.topPriorities || []).map((p) => `<div class="rec-card"><p class="rec-card__title">${esc(p.title)}</p><p><strong>چرا مهم است:</strong> ${esc(p.why)}</p><p><strong>اقدام بعدی:</strong> ${esc(p.action)}</p></div>`).join('')}</div>`;
        } else if (!data.aiConfigured) {
          host.innerHTML = `<div class="adm-notice" style="margin-top:10px">${esc(data.aiConfigured === false ? 'کلید API هوش مصنوعی تنظیم نشده است؛ نتایج بالا همان بررسی کامل فنی و ساختاری است. برای خلاصه و اولویت‌بندی هوشمند، کلید را در تنظیمات هوش مصنوعی ذخیره کنید.' : 'تحلیل هوش مصنوعی در دسترس نبود.')}</div>`;
        } else {
          host.innerHTML = `<div class="adm-error" style="margin-top:10px">${esc(data.aiError || 'تحلیل هوش مصنوعی انجام نشد.')}</div>`;
        }
      } catch (error) {
        host.innerHTML = `<div class="adm-error" style="margin-top:10px">${esc(error.message)}</div>`;
      } finally { setBusy(aiBtn, false); }
    });
    if (auditResult) run();
  };

  /* ---------------------------- Redirects tab ---------------------------- */

  const renderRedirectsTab = async () => {
    contentEl.innerHTML = `<div class="stack">
      <section class="card">
        <div class="card__head"><div><h2>ریدایرکت ۳۰۱ / ۳۰۲</h2><p>آدرس‌های قدیمی را به مقصد جدید هدایت کنید. آدرس مبدأ باید با / شروع شود و بدون دامنه باشد.</p></div></div>
        <div class="card__body">
          <form id="redirect-form" class="form-grid form-grid--3">
            ${field({ label: 'از آدرس', name: 'from_path', dir: 'ltr', placeholder: '/old-page', required: true })}
            ${field({ label: 'به آدرس', name: 'to_path', dir: 'ltr', placeholder: '/new-page یا https://…', required: true })}
            <div class="field"><label class="field__label">نوع ریدایرکت</label><select class="select" name="status_code"><option value="301">دائمی — 301</option><option value="302">موقت — 302</option></select></div>
            <div class="form-grid span-2" style="grid-column:1/-1;grid-template-columns:auto"><label class="checkbox-row"><input type="checkbox" name="active" checked><span>فعال باشد</span></label></div>
            <div class="row span-2" style="grid-column:1/-1"><button type="submit" class="btn btn--primary btn--sm">${icon('plus')} افزودن ریدایرکت</button></div>
          </form>
        </div>
      </section>
      <section class="card">
        <div class="card__head"><div><h2>ریدایرکت‌های ثبت‌شده</h2><p data-redirect-count></p></div></div>
        <div class="card__body card__body--flush" data-redirects-host><div class="loading-block"><div class="skeleton"></div></div></div>
      </section>
    </div>`;
    const form = contentEl.querySelector('#redirect-form');
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const button = form.querySelector('button[type="submit"]');
      setBusy(button, true);
      try {
        await api.post('/api/admin/seo/redirects', {
          from_path: form.from_path.value.trim(),
          to_path: form.to_path.value.trim(),
          status_code: Number(form.status_code.value),
          active: form.active.checked
        });
        toast('ریدایرکت اضافه شد.', 'success');
        form.reset();
        form.active.checked = true;
        await loadRedirects();
      } catch (error) { toast(error.message, 'error'); } finally { setBusy(button, false); }
    });
    await loadRedirects();
  };

  const loadRedirects = async () => {
    const host = contentEl.querySelector('[data-redirects-host]');
    const countEl = contentEl.querySelector('[data-redirect-count]');
    try {
      redirects = (await api.get('/api/admin/seo/redirects')).items;
      countEl.textContent = `${redirects.length.toLocaleString('fa-IR')} ریدایرکت ثبت شده`;
      if (!redirects.length) {
        host.innerHTML = `<div class="empty"><div class="empty__icon">${icon('link')}</div><h3>ریدایرکتی ثبت نشده است</h3><p>اگر آدرس صفحه‌ای را عوض کرده‌اید، ریدایرکت ۳۰۱ آن را از فرم بالا اضافه کنید.</p></div>`;
        return;
      }
      host.innerHTML = `<div class="table-wrap"><table class="table"><thead><tr><th>از</th><th>به</th><th>کد</th><th>وضعیت</th><th></th></tr></thead><tbody>${redirects.map((r) => `<tr>
        <td class="mono">${esc(r.from_path)}</td><td class="mono">${esc(r.to_path)}</td><td>${esc(r.status_code)}</td>
        <td>${r.active ? '<span class="badge badge--success">فعال</span>' : '<span class="badge badge--muted">غیرفعال</span>'}</td>
        <td><div class="table__actions"><button type="button" class="btn btn--ghost btn--sm" data-redirect-toggle="${r.id}">${r.active ? 'غیرفعال‌کردن' : 'فعال‌کردن'}</button><button type="button" class="btn btn--ghost btn--icon" data-redirect-delete="${r.id}">${icon('trash')}</button></div></td>
      </tr>`).join('')}</tbody></table></div>`;
    } catch (error) { host.innerHTML = `<div class="card__body"><div class="adm-error">${esc(error.message)}</div></div>`; }
  };

  ctx.root.addEventListener('click', async (event) => {
    const tab = event.target.closest('[data-seo-tab]');
    if (tab) { switchTab(tab.dataset.seoTab); return; }
    if (activeTab === 'editor') {
      const entityBtn = event.target.closest('[data-entity-key]');
      if (entityBtn) { await selectEntity(entityBtn.dataset.entityKey); return; }
    }
    if (activeTab === 'redirects') {
      const toggle = event.target.closest('[data-redirect-toggle]');
      if (toggle) {
        const item = redirects.find((r) => r.id === Number(toggle.dataset.redirectToggle));
        if (!item) return;
        try { await api.patch(`/api/admin/seo/redirects/${item.id}`, { active: !item.active }); toast('وضعیت ریدایرکت تغییر کرد.', 'success'); await loadRedirects(); }
        catch (error) { toast(error.message, 'error'); }
        return;
      }
      const del = event.target.closest('[data-redirect-delete]');
      if (del) {
        const item = redirects.find((r) => r.id === Number(del.dataset.redirectDelete));
        if (!item) return;
        const ok = await confirmDialog({ title: 'حذف ریدایرکت', message: `ریدایرکت ${item.from_path} به ${item.to_path} حذف شود؟`, confirmText: 'حذف', danger: true });
        if (!ok) return;
        try { await api.del(`/api/admin/seo/redirects/${item.id}`); toast('ریدایرکت حذف شد.', 'success'); await loadRedirects(); }
        catch (error) { toast(error.message, 'error'); }
      }
    }
  });

  contentEl.addEventListener('input', (event) => {
    if (event.target.matches('[data-seo-search]')) {
      renderEntityList(contentEl.querySelector('[data-seo-entities]'), event.target.value);
    }
  });

  await renderTab();
}
