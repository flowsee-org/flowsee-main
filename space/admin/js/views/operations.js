import { api, qs } from '../api.js';
import {
  badge, bytes, confirmDialog, debounce, dt, esc, field, fromLocalInput, icon, openModal, readForm, setBusy, statusBadge, toast, toLocalInput,
  RESERVATION_STATUS_LABELS, RESERVATION_STATUS_BADGES, RESERVATION_TYPE_LABELS, RESERVATION_SOURCE_LABELS
} from '../ui.js';

/* --------------------------------------------------------------------------
   Reservations
   -------------------------------------------------------------------------- */

export async function renderReservations(ctx) {
  const filters = { search: '', status: '', type: '', from: '', to: '', page: 1 };
  let meta = {
    types: RESERVATION_TYPE_LABELS,
    statuses: RESERVATION_STATUS_LABELS,
    sources: RESERVATION_SOURCE_LABELS
  };

  ctx.root.innerHTML = `<div class="page-head">
      <div><h1 class="page-head__title">رزروها</h1><p class="page-head__text">درخواست‌های رزرو فلوسی را ثبت، فیلتر و مدیریت کنید. فقط انواع رزرو واقعی فلوسی (میز اشتراکی، اتاق جلسه، عضویت ماهانه و دفتر اختصاصی) پشتیبانی می‌شوند.</p></div>
      <div class="page-actions"><button type="button" class="btn btn--soft btn--sm" data-export>${icon('upload')} خروجی CSV</button><button type="button" class="btn btn--primary btn--sm" data-new>${icon('plus')} رزرو جدید</button></div>
    </div>
    <section class="card">
      <div class="card__body">
        <div class="form-grid form-grid--3">
          <div class="field"><label class="field__label" for="res-search">جستجوی مشتری</label><input class="input" id="res-search" placeholder="نام، تلفن یا ایمیل" data-filter="search"></div>
          <div class="field"><label class="field__label" for="res-status">وضعیت</label><select class="select" id="res-status" data-filter="status"><option value="">همه وضعیت‌ها</option></select></div>
          <div class="field"><label class="field__label" for="res-type">نوع رزرو</label><select class="select" id="res-type" data-filter="type"><option value="">همه انواع</option></select></div>
          <div class="field"><label class="field__label" for="res-from">از تاریخ</label><input class="input" type="date" id="res-from" data-filter="from"></div>
          <div class="field"><label class="field__label" for="res-to">تا تاریخ</label><input class="input" type="date" id="res-to" data-filter="to"></div>
          <div class="field" style="justify-content:flex-end"><button type="button" class="btn btn--ghost btn--sm" data-clear-filters>${icon('refresh')} پاک‌کردن فیلترها</button></div>
        </div>
      </div>
    </section>
    <section class="card">
      <div class="card__head"><div><h2>فهرست رزروها</h2><p data-res-count></p></div></div>
      <div class="card__body card__body--flush" data-res-table><div class="loading-block"><div class="skeleton"></div><div class="skeleton"></div></div></div>
    </section>`;

  const statusSelect = ctx.root.querySelector('#res-status');
  const typeSelect = ctx.root.querySelector('#res-type');
  const tableHost = ctx.root.querySelector('[data-res-table]');
  const countEl = ctx.root.querySelector('[data-res-count]');

  const fillSelect = (select, map, placeholder) => {
    select.innerHTML = `<option value="">${placeholder}</option>${Object.entries(map).map(([value, label]) => `<option value="${esc(value)}">${esc(label)}</option>`).join('')}`;
  };

  let currentItems = [];

  const load = async () => {
    tableHost.innerHTML = '<div class="loading-block"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div>';
    try {
      const data = await api.get(`/api/admin/reservations${qs({ ...filters, limit: 20 })}`);
      meta = data.meta || meta;
      fillSelect(statusSelect, meta.statuses, 'همه وضعیت‌ها');
      fillSelect(typeSelect, meta.types, 'همه انواع');
      statusSelect.value = filters.status;
      typeSelect.value = filters.type;
      currentItems = data.items;
      countEl.textContent = `${Number(data.total).toLocaleString('fa-IR')} رزرو ثبت شده است.`;
      if (!data.items.length) {
        tableHost.innerHTML = `<div class="empty"><div class="empty__icon">${icon('calendar')}</div><h3>رزروی با این فیلترها پیدا نشد</h3><p>می‌توانید فیلترها را پاک کنید یا اولین رزرو را ثبت کنید.</p><button type="button" class="btn btn--primary btn--sm" data-new>${icon('plus')} ثبت رزرو جدید</button></div>`;
        tableHost.querySelector('[data-new]')?.addEventListener('click', () => openReservationModal(null));
        return;
      }
      tableHost.innerHTML = `<div class="table-wrap"><table class="table">
        <thead><tr><th>مشتری</th><th>نوع رزرو</th><th>زمان شروع</th><th>پایان</th><th>نفرات</th><th>وضعیت</th><th>منبع</th><th>یادداشت</th><th></th></tr></thead>
        <tbody>${data.items.map((item) => `<tr>
          <td><span class="cell-title">${esc(item.customer_name)}</span><span class="cell-sub" dir="ltr">${esc(item.phone || item.email || '')}</span></td>
          <td>${esc(meta.types[item.type] || item.type)}</td>
          <td class="small nowrap">${esc(dt(item.start_at))}</td>
          <td class="small nowrap">${item.end_at ? esc(dt(item.end_at)) : '—'}</td>
          <td>${esc(item.guests)}</td>
          <td>${badge(meta.statuses[item.status] || item.status, RESERVATION_STATUS_BADGES[item.status] || 'muted')}</td>
          <td class="small muted">${esc(meta.sources[item.source] || item.source)}</td>
          <td class="small muted" style="max-width:160px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(item.notes_internal || '')}">${esc(item.notes_internal || '—')}</td>
          <td><div class="table__actions">
            <button type="button" class="btn btn--ghost btn--icon" data-edit="${item.id}" title="ویرایش">${icon('edit')}</button>
            ${ctx.state.user.role === 'admin' ? `<button type="button" class="btn btn--ghost btn--icon" data-delete="${item.id}" title="حذف">${icon('trash')}</button>` : ''}
          </div></td>
        </tr>`).join('')}</tbody></table></div>
        <div class="row row--between" style="padding:10px 14px">
          <span class="small faint">صفحه ${filters.page.toLocaleString('fa-IR')} — ${Number(data.total).toLocaleString('fa-IR')} مورد</span>
          <div class="row">
            <button type="button" class="btn btn--soft btn--sm" data-page="prev" ${filters.page <= 1 ? 'disabled' : ''}>${icon('arrowLeft')} قبلی</button>
            <button type="button" class="btn btn--soft btn--sm" data-page="next" ${filters.page * data.limit >= data.total ? 'disabled' : ''}>بعدی</button>
          </div>
        </div>`;
    } catch (error) {
      tableHost.innerHTML = `<div class="card__body"><div class="adm-error">${esc(error.message)}</div></div>`;
    }
  };

  const openReservationModal = (existing) => {
    const isEdit = Boolean(existing);
    const modal = openModal({
      title: isEdit ? 'ویرایش رزرو' : 'ثبت رزرو جدید',
      wide: true,
      body: `<form id="reservation-form" class="form-grid" novalidate>
        ${field({ label: 'نام مشتری', name: 'customer_name', value: existing?.customer_name || '', required: true, span: false })}
        ${field({ label: 'شماره تماس', name: 'phone', value: existing?.phone || '', dir: 'ltr', placeholder: '09…' })}
        ${field({ label: 'ایمیل', name: 'email', type: 'email', value: existing?.email || '', dir: 'ltr' })}
        ${field({ label: 'نوع رزرو', name: 'type', type: 'select', value: existing?.type || 'meeting_room', options: Object.entries(meta.types).map(([value, label]) => ({ value, label })) })}
        ${field({ label: 'زمان شروع', name: 'start_at', type: 'datetime-local', value: toLocalInput(existing?.start_at || new Date(Date.now() + 60 * 60 * 1000).toISOString()), required: true })}
        ${field({ label: 'زمان پایان (اختیاری)', name: 'end_at', type: 'datetime-local', value: toLocalInput(existing?.end_at || '') })}
        ${field({ label: 'تعداد نفرات', name: 'guests', type: 'number', value: existing?.guests ?? 1, min: 1, max: 50 })}
        ${field({ label: 'وضعیت', name: 'status', type: 'select', value: existing?.status || 'pending', options: Object.entries(meta.statuses).map(([value, label]) => ({ value, label })) })}
        ${field({ label: 'منبع درخواست', name: 'source', type: 'select', value: existing?.source || 'admin', options: Object.entries(meta.sources).map(([value, label]) => ({ value, label })) })}
        ${field({ label: 'یادداشت داخلی', name: 'notes_internal', type: 'textarea', value: existing?.notes_internal || '', rows: 3, span: true, placeholder: 'فقط برای تیم مدیریت نمایش داده می‌شود' })}
        <div class="span-2" data-res-error></div>
      </form>`,
      footer: `<button type="button" class="btn btn--ghost" data-cancel>انصراف</button><button type="button" class="btn btn--primary" data-save>${icon('check')} ${isEdit ? 'ذخیره تغییرات' : 'ثبت رزرو'}</button>`
    });
    modal.footEl.querySelector('[data-cancel]').addEventListener('click', modal.close);
    const save = async () => {
      const form = modal.bodyEl.querySelector('#reservation-form');
      const errorBox = form.querySelector('[data-res-error]');
      errorBox.innerHTML = '';
      const data = readForm(form);
      if (!data.customer_name?.trim()) { errorBox.innerHTML = '<div class="adm-error">نام مشتری را وارد کنید.</div>'; return; }
      if (!data.start_at) { errorBox.innerHTML = '<div class="adm-error">زمان شروع را وارد کنید.</div>'; return; }
      const payload = {
        customer_name: data.customer_name.trim(),
        phone: data.phone.trim(),
        email: data.email.trim(),
        type: data.type,
        start_at: fromLocalInput(data.start_at),
        end_at: data.end_at ? fromLocalInput(data.end_at) : null,
        guests: Number(data.guests) || 1,
        status: data.status,
        source: data.source,
        notes_internal: data.notes_internal
      };
      if (payload.end_at && payload.end_at <= payload.start_at) { errorBox.innerHTML = '<div class="adm-error">زمان پایان باید بعد از زمان شروع باشد.</div>'; return; }
      const button = modal.footEl.querySelector('[data-save]');
      setBusy(button, true);
      try {
        if (isEdit) await api.patch(`/api/admin/reservations/${existing.id}`, payload);
        else await api.post('/api/admin/reservations', payload);
        toast(isEdit ? 'رزرو به‌روزرسانی شد.' : 'رزرو جدید ثبت شد.', 'success');
        modal.close();
        await load();
      } catch (error) {
        errorBox.innerHTML = `<div class="adm-error">${esc(error.message)}</div>`;
      } finally {
        setBusy(button, false);
      }
    };
    modal.footEl.querySelector('[data-save]').addEventListener('click', save);
    modal.bodyEl.querySelector('#reservation-form').addEventListener('submit', (event) => { event.preventDefault(); save(); });
  };

  ctx.root.querySelector('[data-new]').addEventListener('click', () => openReservationModal(null));
  ctx.root.querySelector('[data-clear-filters]').addEventListener('click', () => {
    Object.assign(filters, { search: '', status: '', type: '', from: '', to: '', page: 1 });
    ctx.root.querySelectorAll('[data-filter]').forEach((input) => { input.value = ''; });
    load();
  });
  const applyFilters = () => { filters.page = 1; load(); };
  ctx.root.querySelector('[data-filter="search"]').addEventListener('input', debounce((event) => { filters.search = event.target.value.trim(); applyFilters(); }, 350));
  ctx.root.querySelector('[data-filter="status"]').addEventListener('change', (event) => { filters.status = event.target.value; applyFilters(); });
  ctx.root.querySelector('[data-filter="type"]').addEventListener('change', (event) => { filters.type = event.target.value; applyFilters(); });
  ctx.root.querySelector('[data-filter="from"]').addEventListener('change', (event) => { filters.from = event.target.value; applyFilters(); });
  ctx.root.querySelector('[data-filter="to"]').addEventListener('change', (event) => { filters.to = event.target.value; applyFilters(); });
  ctx.root.querySelector('[data-export]').addEventListener('click', () => {
    const url = `/api/admin/reservations/export.csv${qs({ status: filters.status, type: filters.type, from: filters.from, to: filters.to, search: filters.search })}`;
    const link = document.createElement('a');
    link.href = url;
    link.download = '';
    document.body.appendChild(link);
    link.click();
    link.remove();
    toast('خروجی CSV در حال دانلود است.', 'info');
  });

  tableHost.addEventListener('click', async (event) => {
    const editButton = event.target.closest('[data-edit]');
    if (editButton) {
      const item = currentItems.find((r) => r.id === Number(editButton.dataset.edit));
      if (item) openReservationModal(item);
      return;
    }
    const deleteButton = event.target.closest('[data-delete]');
    if (deleteButton) {
      const item = currentItems.find((r) => r.id === Number(deleteButton.dataset.delete));
      if (!item) return;
      const ok = await confirmDialog({ title: 'حذف رزرو', message: `رزرو «${item.customer_name}» برای همیشه حذف شود؟`, confirmText: 'حذف رزرو', danger: true });
      if (!ok) return;
      try { await api.del(`/api/admin/reservations/${item.id}`); toast('رزرو حذف شد.', 'success'); await load(); } catch (error) { toast(error.message, 'error'); }
      return;
    }
    const pageButton = event.target.closest('[data-page]');
    if (pageButton) {
      if (pageButton.dataset.page === 'prev' && filters.page > 1) filters.page -= 1;
      if (pageButton.dataset.page === 'next') filters.page += 1;
      load();
    }
  });

  await load();
}

/* --------------------------------------------------------------------------
   Media library
   -------------------------------------------------------------------------- */

export async function renderMediaLibrary(ctx) {
  const state = { page: 1, search: '', items: [], total: 0, maxBytes: 8 * 1024 * 1024 };

  ctx.root.innerHTML = `<div class="page-head">
      <div><h1 class="page-head__title">کتابخانه رسانه</h1><p class="page-head__text">تصاویر سایت در دیتابیس نگهداری می‌شوند تا در استقرار ابری هم بدون وابستگی به فایل‌های محلی در دسترس باشند. فرمت‌های مجاز: JPG، PNG، WebP و GIF.</p></div>
    </div>
    <section class="card">
      <div class="card__head"><div><h2>بارگذاری تصویر جدید</h2><p data-max-size></p></div></div>
      <div class="card__body">
        <form id="media-upload-form" class="form-grid">
          <div class="field"><label class="field__label" for="media-file">فایل تصویر</label><input class="input" type="file" id="media-file" name="file" accept="image/jpeg,image/png,image/webp,image/gif" required></div>
          <div class="field"><label class="field__label" for="media-alt">متن جایگزین (ALT)</label><input class="input" id="media-alt" name="alt" placeholder="توضیح کوتاه و دقیق تصویر برای دسترس‌پذیری و سئو"></div>
          <div class="field"><label class="field__label" for="media-title">عنوان تصویر (اختیاری)</label><input class="input" id="media-title" name="title"></div>
          <div class="field" style="justify-content:flex-end"><button type="submit" class="btn btn--primary">${icon('upload')} بارگذاری تصویر</button></div>
        </form>
      </div>
    </section>
    <section class="card">
      <div class="card__head">
        <div><h2>تصاویر کتابخانه</h2><p data-media-count></p></div>
        <div class="row"><input class="input" style="width:220px" placeholder="جستجوی نام یا ALT…" data-media-search aria-label="جستجوی تصاویر"></div>
      </div>
      <div class="card__body" data-media-list><div class="loading-block"><div class="skeleton"></div><div class="skeleton"></div></div></div>
    </section>`;

  const listHost = ctx.root.querySelector('[data-media-list]');
  const countEl = ctx.root.querySelector('[data-media-count]');
  const maxEl = ctx.root.querySelector('[data-max-size]');
  const uploadForm = ctx.root.querySelector('#media-upload-form');

  const renderList = () => {
    countEl.textContent = `${state.total.toLocaleString('fa-IR')} تصویر در کتابخانه`;
    if (!state.items.length) {
      listHost.innerHTML = `<div class="empty"><div class="empty__icon">${icon('image')}</div><h3>تصویری پیدا نشد</h3><p>اولین تصویر را از فرم بالا بارگذاری کنید.</p></div>`;
      return;
    }
    listHost.innerHTML = `<div class="media-grid">${state.items.map((item) => `
      <div class="media-card">
        <div class="media-card__thumb"><img src="${esc(item.url)}" alt="${esc(item.alt || item.filename)}" loading="lazy"></div>
        <div class="media-card__body">
          <p class="media-card__name">${esc(item.filename)}</p>
          <p class="media-card__meta">${bytes(item.size)} · ${esc(dt(item.created_at, { time: false }))}</p>
          ${item.alt ? `<p class="media-card__meta">ALT: ${esc(item.alt)}</p>` : '<p class="media-card__meta" style="color:var(--orange-text)">بدون متن ALT</p>'}
          <div class="media-card__actions">
            <button type="button" class="btn btn--soft btn--sm" data-media-edit="${item.id}">${icon('edit')} ویرایش</button>
            <button type="button" class="btn btn--ghost btn--sm" data-media-copy="${esc(item.url)}">${icon('copy')} کپی آدرس</button>
            <button type="button" class="btn btn--ghost btn--sm" data-media-delete="${item.id}">${icon('trash')}</button>
          </div>
        </div>
      </div>`).join('')}</div>
      ${state.total > state.items.length ? `<div class="row row--between" style="margin-top:10px"><span class="small faint">صفحه ${state.page.toLocaleString('fa-IR')}</span><div class="row"><button type="button" class="btn btn--soft btn--sm" data-media-page="prev" ${state.page <= 1 ? 'disabled' : ''}>قبلی</button><button type="button" class="btn btn--soft btn--sm" data-media-page="next" ${state.page * 30 >= state.total ? 'disabled' : ''}>بعدی</button></div></div>` : ''}`;
  };

  const load = async () => {
    listHost.innerHTML = '<div class="loading-block"><div class="skeleton"></div><div class="skeleton"></div></div>';
    try {
      const data = await api.get(`/api/admin/media${qs({ page: state.page, search: state.search, limit: 30 })}`);
      state.items = data.items;
      state.total = data.total;
      state.maxBytes = data.maxBytes;
      maxEl.textContent = `حداکثر حجم هر تصویر: ${bytes(data.maxBytes)}`;
      renderList();
    } catch (error) {
      listHost.innerHTML = `<div class="adm-error">${esc(error.message)}</div>`;
    }
  };

  uploadForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const file = uploadForm.file.files?.[0];
    if (!file) return toast('یک تصویر انتخاب کنید.', 'error');
    if (file.size > state.maxBytes) return toast(`حجم فایل بیش از ${bytes(state.maxBytes)} است.`, 'error');
    const button = uploadForm.querySelector('button[type="submit"]');
    const form = new FormData();
    form.append('file', file);
    form.append('alt', uploadForm.alt.value.trim());
    form.append('title', uploadForm.title.value.trim());
    setBusy(button, true);
    try {
      await api.upload('/api/admin/media', form);
      toast('تصویر بارگذاری شد.', 'success');
      uploadForm.reset();
      state.page = 1;
      await load();
    } catch (error) {
      toast(error.message, 'error');
    } finally {
      setBusy(button, false);
    }
  });

  ctx.root.querySelector('[data-media-search]').addEventListener('input', debounce((event) => { state.search = event.target.value.trim(); state.page = 1; load(); }, 350));

  listHost.addEventListener('click', async (event) => {
    const editButton = event.target.closest('[data-media-edit]');
    if (editButton) {
      const item = state.items.find((m) => m.id === Number(editButton.dataset.mediaEdit));
      if (!item) return;
      const modal = openModal({
        title: 'ویرایش اطلاعات تصویر',
        body: `<div class="stack"><img src="${esc(item.url)}" alt="" style="max-height:220px;width:auto;margin-inline:auto;border-radius:14px"><div class="field"><label class="field__label">متن جایگزین (ALT)</label><input class="input" data-edit-alt value="${esc(item.alt || '')}"></div><div class="field"><label class="field__label">عنوان</label><input class="input" data-edit-title value="${esc(item.title || '')}"></div></div>`,
        footer: `<button type="button" class="btn btn--ghost" data-cancel>انصراف</button><button type="button" class="btn btn--primary" data-save>ذخیره</button>`
      });
      modal.footEl.querySelector('[data-cancel]').addEventListener('click', modal.close);
      modal.footEl.querySelector('[data-save]').addEventListener('click', async (e) => {
        setBusy(e.currentTarget, true);
        try {
          await api.patch(`/api/admin/media/${item.id}`, { alt: modal.bodyEl.querySelector('[data-edit-alt]').value, title: modal.bodyEl.querySelector('[data-edit-title]').value });
          toast('اطلاعات تصویر ذخیره شد.', 'success');
          modal.close();
          await load();
        } catch (error) { toast(error.message, 'error'); setBusy(e.currentTarget, false); }
      });
      return;
    }
    const copyButton = event.target.closest('[data-media-copy]');
    if (copyButton) {
      const url = copyButton.dataset.mediaCopy;
      try { await navigator.clipboard.writeText(url); toast('آدرس تصویر کپی شد.', 'success'); }
      catch { window.prompt('آدرس تصویر را کپی کنید:', url); }
      return;
    }
    const deleteButton = event.target.closest('[data-media-delete]');
    if (deleteButton) {
      const item = state.items.find((m) => m.id === Number(deleteButton.dataset.mediaDelete));
      if (!item) return;
      const ok = await confirmDialog({ title: 'حذف تصویر', message: `تصویر «${item.filename}» حذف شود؟ اگر در صفحات استفاده شده باشد، حذف انجام نمی‌شود.`, confirmText: 'حذف تصویر', danger: true });
      if (!ok) return;
      try { await api.del(`/api/admin/media/${item.id}`); toast('تصویر حذف شد.', 'success'); await load(); }
      catch (error) { toast(error.message, 'error'); }
      return;
    }
    const pageButton = event.target.closest('[data-media-page]');
    if (pageButton) {
      if (pageButton.dataset.mediaPage === 'prev' && state.page > 1) state.page -= 1;
      if (pageButton.dataset.mediaPage === 'next') state.page += 1;
      load();
    }
  });

  await load();
}
