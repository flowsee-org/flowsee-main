import { api } from './api.js';

/* --------------------------------------------------------------------------
   Icons
   -------------------------------------------------------------------------- */

const ICONS = {
  dashboard: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  pages: '<path d="M6 2.5h8l4 4V21H6z"/><path d="M14 2.5V7h4M9 12h6M9 16h6"/>',
  blog: '<path d="M4 5.5h16v13H4z"/><path d="M8 9h8M8 12.5h8M8 16h5"/>',
  seo: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5M8 10.5h5M10.5 8v5"/>',
  ai: '<path d="M12 3l1.6 4.4L18 9l-4.4 1.6L12 15l-1.6-4.4L6 9l4.4-1.6z"/><path d="M18.5 14.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M8 3v4M16 3v4M3.5 10h17"/>',
  media: '<rect x="3" y="4.5" width="18" height="15" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m4 17 5-4.5 4 3.5 2.5-2L20 18"/>',
  users: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.2 2.7-5.5 6-5.5s6 2.3 6 5.5"/><path d="M16 5.2a3 3 0 0 1 0 5.8M17.5 14.8c2.1.7 3.5 2.4 3.5 4.7"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.8 2.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6v.2h-4V21a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1L4.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9A1.7 1.7 0 0 0 3 14H2.8v-4H3a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9L4.2 7 7 4.2l.1.1A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-1.6v-.2h4V3a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1L19.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.2v4H21a1.7 1.7 0 0 0-1.6 1z"/>',
  plug: '<path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4"/>',
  audit: '<path d="M6 3h9l3 3v15H6z"/><path d="M9 11h6M9 14.5h6M9 18h4"/>',
  logout: '<path d="M10 4H5v16h5M14 8l4 4-4 4M8 12h10"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9M10 6H5v13h13v-5"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13M10 11v5M14 11v5"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.6"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/>',
  upload: '<path d="M12 16V4M7.5 8.5 12 4l4.5 4.5M4 16v4h16v-4"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.5-4.2L4 8M4 4v4h4M4 13a8 8 0 0 0 14.5 4.2L20 16M20 20v-4h-4"/>',
  alert: '<path d="M12 3 2.8 19h18.4zM12 9v4.5M12 16.5v.3"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 10.5V17M12 7.2v.3"/>',
  image: '<rect x="3" y="4.5" width="18" height="15" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m4 17 5-4.5 4 3.5 2.5-2L20 18"/>',
  arrowLeft: '<path d="M19 12H5m6-6-6 6 6 6"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  shield: '<path d="M12 3 5 6v5c0 4.5 2.8 8 7 10 4.2-2 7-5.5 7-10V6z"/><path d="m9 12 2 2 4-4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l2.8-2.8a4 4 0 0 0-5.7-5.7L11.5 6.8"/><path d="M14 10a4 4 0 0 0-5.7 0l-2.8 2.8a4 4 0 0 0 5.7 5.7l1.3-1.3"/>',
  home: '<path d="M4 11 12 4l8 7v9h-5v-6H9v6H4z"/>',
  eyeOff: '<path d="M3 3l18 18M10.5 6c.5-.1 1-.1 1.5-.1 6 0 9.5 6.1 9.5 6.1a16 16 0 0 1-3.2 3.7M6.2 6.7A16 16 0 0 0 2.5 12S6 18.1 12 18.1c1.5 0 2.9-.4 4.1-.9M9.9 9.9a3 3 0 0 0 4.2 4.2"/>'
};

export function icon(name, extraClass = '') {
  const inner = ICONS[name] || ICONS.info;
  return `<svg class="${extraClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
}

/* --------------------------------------------------------------------------
   Formatting helpers
   -------------------------------------------------------------------------- */

export function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function dt(value, { time = true } = {}) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat('fa-IR', time ? { dateStyle: 'medium', timeStyle: 'short' } : { dateStyle: 'medium' }).format(date);
  } catch {
    return date.toISOString().slice(0, time ? 16 : 10).replace('T', ' ');
  }
}

export function toLocalInput(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function fromLocalInput(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString();
}

export function bytes(size) {
  const value = Number(size || 0);
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

export function initials(name) {
  return String(name || '?').trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('') || '?';
}

export function debounce(fn, delay = 300) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}

export const STATUS_LABELS = {
  draft: 'پیش‌نویس', published: 'منتشرشده', scheduled: 'زمان‌بندی‌شده'
};
export const STATUS_BADGES = {
  draft: 'muted', published: 'success', scheduled: 'orange'
};
export const TYPE_LABELS = { page: 'صفحه', post: 'مقاله' };
export const PRIORITY_LABELS = { high: 'اولویت بالا', medium: 'اولویت متوسط', low: 'اولویت کم' };
export const PRIORITY_BADGES = { high: 'danger', medium: 'warning', low: 'muted' };
export const SEVERITY_LABELS = { critical: 'بحرانی', warning: 'هشدار', info: 'اطلاع' };
export const SEVERITY_BADGES = { critical: 'danger', warning: 'warning', info: 'info' };
export const RESERVATION_STATUS_LABELS = {
  pending: 'در انتظار بررسی', approved: 'تأییدشده', rejected: 'ردشده', cancelled: 'لغوشده', completed: 'انجام‌شده'
};
export const RESERVATION_STATUS_BADGES = {
  pending: 'warning', approved: 'success', rejected: 'danger', cancelled: 'muted', completed: 'info'
};
export const RESERVATION_TYPE_LABELS = {
  hourly_desk: 'میز اشتراکی ساعتی', day_pass: 'میز اشتراکی روزانه', meeting_room: 'اتاق جلسه چهارنفره',
  monthly: 'عضویت ماهانه', private_office: 'دفتر اختصاصی / استودیو'
};
export const RESERVATION_SOURCE_LABELS = {
  admin: 'ثبت دستی', online: 'فرم آنلاین', instagram: 'اینستاگرام', phone: 'تلفن', walk_in: 'مراجعه حضوری'
};

export function badge(text, variant = 'muted') {
  return `<span class="badge badge--${esc(variant)}">${esc(text)}</span>`;
}

export function statusBadge(status) {
  return badge(STATUS_LABELS[status] || status, STATUS_BADGES[status] || 'muted');
}

/* --------------------------------------------------------------------------
   Toast & modal
   -------------------------------------------------------------------------- */

export function toast(message, type = 'info', timeout = 4500) {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const node = document.createElement('div');
  node.className = `toast toast--${type}`;
  node.textContent = message;
  root.appendChild(node);
  setTimeout(() => {
    node.classList.add('is-leaving');
    setTimeout(() => node.remove(), 300);
  }, timeout);
}

let modalCounter = 0;

export function openModal({ title = '', body = '', footer = '', wide = false, xl = false, onClose = null, closeOnBackdrop = true } = {}) {
  const id = `modal-${++modalCounter}`;
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.dataset.modalId = id;
  backdrop.innerHTML = `<div class="modal ${xl ? 'modal--xl' : wide ? 'modal--wide' : ''}" role="dialog" aria-modal="true" aria-labelledby="${id}-title">
    <div class="modal__head"><h2 id="${id}-title">${esc(title)}</h2><button type="button" class="modal-close" aria-label="بستن">${icon('x')}</button></div>
    <div class="modal__body"></div>
    ${footer ? '<div class="modal__foot"></div>' : ''}
  </div>`;
  const modal = backdrop.querySelector('.modal');
  const bodyEl = backdrop.querySelector('.modal__body');
  const footEl = backdrop.querySelector('.modal__foot');
  if (typeof body === 'string') bodyEl.innerHTML = body; else if (body) bodyEl.appendChild(body);
  if (footer) {
    if (typeof footer === 'string') footEl.innerHTML = footer; else footEl.appendChild(footer);
  }
  const previousFocus = document.activeElement;
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey);
    backdrop.remove();
    if (!document.querySelector('.modal-backdrop')) document.body.classList.remove('modal-open');
    if (previousFocus && typeof previousFocus.focus === 'function') previousFocus.focus();
    if (typeof onClose === 'function') onClose();
  };
  const onKey = (event) => {
    if (event.key === 'Escape') close();
  };
  backdrop.querySelector('.modal-close').addEventListener('click', close);
  if (closeOnBackdrop) {
    backdrop.addEventListener('mousedown', (event) => { if (event.target === backdrop) close(); });
  }
  document.addEventListener('keydown', onKey);
  document.getElementById('modal-root').appendChild(backdrop);
  document.body.classList.add('modal-open');
  const focusable = modal.querySelector('input, select, textarea, button:not(.modal-close)');
  if (focusable) setTimeout(() => focusable.focus(), 40);
  return { backdrop, modal, bodyEl, footEl, close };
}

export function confirmDialog({ title = 'تأیید عملیات', message = 'آیا مطمئن هستید؟', confirmText = 'تأیید', cancelText = 'انصراف', danger = false } = {}) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const modal = openModal({
      title,
      body: `<p style="margin:0;color:var(--muted);font-size:.82rem;line-height:1.95">${esc(message)}</p>`,
      footer: `<button type="button" class="btn btn--ghost" data-cancel>${esc(cancelText)}</button><button type="button" class="btn ${danger ? 'btn--danger' : 'btn--primary'}" data-confirm>${esc(confirmText)}</button>`,
      onClose: () => finish(false)
    });
    modal.footEl.querySelector('[data-cancel]').addEventListener('click', () => { finish(false); modal.close(); });
    modal.footEl.querySelector('[data-confirm]').addEventListener('click', () => { finish(true); modal.close(); });
  });
}

export function openPreview(html, title = 'پیش‌نمایش صفحه') {
  const modal = openModal({ title, xl: true, body: '' });
  const iframe = document.createElement('iframe');
  iframe.className = 'modal-preview-frame';
  iframe.title = 'پیش‌نمایش صفحه';
  iframe.setAttribute('sandbox', 'allow-same-origin allow-scripts allow-forms allow-popups');
  iframe.srcdoc = html;
  modal.bodyEl.replaceChildren(iframe);
  return modal;
}

export function setBusy(button, busy) {
  if (!button) return;
  button.classList.toggle('btn--busy', busy);
  button.disabled = Boolean(busy);
}

/* --------------------------------------------------------------------------
   Form field generators
   -------------------------------------------------------------------------- */

export function field({
  label, name, value = '', type = 'text', hint = '', placeholder = '', required = false,
  dir = '', rows = 0, options = null, span = false, min = undefined, max = undefined, step = undefined,
  readonly = false, id = '', attrs = ''
}) {
  const idAttr = id || `f-${name}`;
  const common = `id="${esc(idAttr)}" name="${esc(name)}" ${required ? 'required' : ''} ${readonly ? 'readonly' : ''} ${attrs}`;
  let control;
  if (type === 'textarea') {
    control = `<textarea class="textarea ${rows > 6 ? 'textarea--tall' : ''}" ${common} rows="${rows || 4}" placeholder="${esc(placeholder)}" ${dir ? `dir="${esc(dir)}"` : ''}>${esc(value)}</textarea>`;
  } else if (type === 'select') {
    control = `<select class="select" ${common}>${(options || []).map((opt) => `<option value="${esc(opt.value)}" ${String(opt.value) === String(value) ? 'selected' : ''}>${esc(opt.label)}</option>`).join('')}</select>`;
  } else {
    control = `<input class="input" type="${esc(type)}" ${common} value="${esc(value)}" placeholder="${esc(placeholder)}" ${dir ? `dir="${esc(dir)}"` : ''} ${min !== undefined ? `min="${esc(min)}"` : ''} ${max !== undefined ? `max="${esc(max)}"` : ''} ${step !== undefined ? `step="${esc(step)}"` : ''}>`;
  }
  return `<div class="field ${span ? 'span-2' : ''}"><label class="field__label" for="${esc(idAttr)}">${esc(label)}</label>${control}${hint ? `<span class="field__hint">${esc(hint)}</span>` : ''}</div>`;
}

export function checkboxRow({ label, name, checked = false, hint = '' }) {
  return `<label class="checkbox-row"><input type="checkbox" name="${esc(name)}" ${checked ? 'checked' : ''}><span>${esc(label)}</span></label>${hint ? `<span class="field__hint">${esc(hint)}</span>` : ''}`;
}

export function readForm(form) {
  const data = {};
  for (const el of Array.from(form.elements)) {
    if (!el.name || el.disabled) continue;
    if (el.type === 'checkbox') data[el.name] = el.checked;
    else if (el.type === 'number') data[el.name] = el.value === '' ? null : Number(el.value);
    else if (el.type === 'file') continue;
    else data[el.name] = el.value;
  }
  return data;
}

/* --------------------------------------------------------------------------
   Media picker
   -------------------------------------------------------------------------- */

export async function openMediaPicker(onSelect) {
  const modal = openModal({
    title: 'انتخاب از کتابخانه رسانه',
    wide: true,
    body: `<div class="stack">
      <div class="upload-zone">
        <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" data-upload-file>
        <input class="input grow" placeholder="متن جایگزین (ALT) اختیاری" data-upload-alt>
        <button type="button" class="btn btn--soft btn--sm" data-upload-btn>${icon('upload')} بارگذاری</button>
      </div>
      <div data-media-picker-list><div class="loading-block"><div class="skeleton"></div><div class="skeleton"></div></div></div>
    </div>`
  });
  const list = modal.bodyEl.querySelector('[data-media-picker-list]');
  const load = async (search = '') => {
    list.innerHTML = '<div class="loading-block"><div class="skeleton"></div><div class="skeleton"></div></div>';
    try {
      const data = await api.get(`/api/admin/media?limit=60${search ? `&search=${encodeURIComponent(search)}` : ''}`);
      if (!data.items.length) {
        list.innerHTML = `<div class="empty"><div class="empty__icon">${icon('image')}</div><h3>تصویری در کتابخانه نیست</h3><p>اولین تصویر را از همین پنجره بارگذاری کنید.</p></div>`;
        return;
      }
      list.innerHTML = `<div class="media-grid">${data.items.map((item) => `
        <button type="button" class="media-card" data-pick-url="${esc(item.url)}" data-pick-id="${item.id}" data-pick-alt="${esc(item.alt || '')}" data-pick-title="${esc(item.title || '')}">
          <span class="media-card__thumb"><img src="${esc(item.url)}" alt="${esc(item.alt || item.filename)}" loading="lazy"></span>
          <span class="media-card__body"><span class="media-card__name">${esc(item.filename)}</span><span class="media-card__meta">${bytes(item.size)}</span></span>
        </button>`).join('')}</div>`;
    } catch (error) {
      list.innerHTML = `<div class="adm-error">${esc(error.message)}</div>`;
    }
  };
  modal.bodyEl.querySelector('[data-upload-btn]').addEventListener('click', async (event) => {
    const fileInput = modal.bodyEl.querySelector('[data-upload-file]');
    const file = fileInput.files?.[0];
    if (!file) return toast('ابتدا یک تصویر انتخاب کنید.', 'error');
    const button = event.currentTarget;
    setBusy(button, true);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('alt', modal.bodyEl.querySelector('[data-upload-alt]').value || '');
      const data = await api.upload('/api/admin/media', form);
      toast('تصویر بارگذاری شد.', 'success');
      fileInput.value = '';
      modal.bodyEl.querySelector('[data-upload-alt]').value = '';
      await load();
      onSelect?.({ url: data.media.url, id: data.media.id, alt: data.media.alt || '', title: data.media.title || '' });
      modal.close();
    } catch (error) {
      toast(error.message, 'error');
    } finally {
      setBusy(button, false);
    }
  });
  list.addEventListener('click', (event) => {
    const card = event.target.closest('[data-pick-url]');
    if (!card) return;
    onSelect?.({ url: card.dataset.pickUrl, id: Number(card.dataset.pickId), alt: card.dataset.pickAlt, title: card.dataset.pickTitle });
    modal.close();
  });
  await load();
  return modal;
}

/* --------------------------------------------------------------------------
   Rich text editor
   -------------------------------------------------------------------------- */

export function mountRichEditor(host, initialHtml = '') {
  host.innerHTML = `<div class="editor">
    <div class="editor__toolbar" role="toolbar" aria-label="ابزار ویرایش متن">
      <button type="button" class="editor__tool" data-cmd="bold" title="پررنگ">B</button>
      <button type="button" class="editor__tool" data-cmd="italic" title="مورب">I</button>
      <button type="button" class="editor__tool" data-block="h2" title="تیتر H2">H2</button>
      <button type="button" class="editor__tool" data-block="h3" title="تیتر H3">H3</button>
      <button type="button" class="editor__tool" data-block="p" title="پاراگراف">¶</button>
      <button type="button" class="editor__tool" data-block="blockquote" title="نقل‌قول">❝</button>
      <button type="button" class="editor__tool" data-cmd="insertUnorderedList" title="فهرست نقطه‌ای">• فهرست</button>
      <button type="button" class="editor__tool" data-cmd="insertOrderedList" title="فهرست شماره‌دار">۱. فهرست</button>
      <button type="button" class="editor__tool" data-action="link" title="افزودن لینک">لینک</button>
      <button type="button" class="editor__tool" data-cmd="removeFormat" title="حذف قالب">پاک‌سازی</button>
      <button type="button" class="editor__tool" data-action="source" title="نمایش کد HTML">کد HTML</button>
    </div>
    <div class="editor__content" contenteditable="true" role="textbox" aria-multiline="true"></div>
    <textarea class="editor__source" hidden spellcheck="false" aria-label="کد HTML"></textarea>
  </div>`;
  const content = host.querySelector('.editor__content');
  const source = host.querySelector('.editor__source');
  content.innerHTML = initialHtml || '';
  let sourceMode = false;

  host.querySelectorAll('.editor__tool').forEach((button) => {
    button.addEventListener('mousedown', (event) => event.preventDefault());
    button.addEventListener('click', () => {
      if (sourceMode) return toast('برای استفاده از ابزارها حالت کد HTML را ببندید.', 'info');
      const action = button.dataset.action;
      if (action === 'source') {
        sourceMode = !sourceMode;
        if (sourceMode) {
          source.value = content.innerHTML;
          content.hidden = true;
          source.hidden = false;
          source.focus();
        } else {
          content.innerHTML = source.value;
          source.hidden = true;
          content.hidden = false;
          content.focus();
        }
        return;
      }
      if (action === 'link') {
        const url = window.prompt('آدرس لینک را وارد کنید (https://… یا /مسیر):', 'https://');
        if (url) document.execCommand('createLink', false, url);
        return;
      }
      content.focus();
      if (button.dataset.block) {
        document.execCommand('formatBlock', false, button.dataset.block);
      } else if (button.dataset.cmd) {
        document.execCommand(button.dataset.cmd, false, null);
      }
    });
  });

  return {
    getHtml() { return sourceMode ? source.value : content.innerHTML; },
    setHtml(html) { content.innerHTML = html || ''; source.value = html || ''; },
    focus() { if (sourceMode) source.focus(); else content.focus(); }
  };
}

/* --------------------------------------------------------------------------
   SEO audit rendering
   -------------------------------------------------------------------------- */

export function renderAudit(audit, { compact = false } = {}) {
  if (!audit) return '';
  const summary = audit.summary || {};
  const issues = compact ? (audit.issues || []).slice(0, 8) : (audit.issues || []);
  const summaryHtml = `<div class="audit-summary">
    <div class="audit-stat"><span>موارد بررسی‌شده</span><strong>${esc(summary.entitiesChecked ?? 0)}</strong></div>
    <div class="audit-stat"><span>پوشش بررسی‌ها</span><strong>${esc(summary.healthPercent ?? 0)}٪</strong></div>
    <div class="audit-stat"><span>ایراد بحرانی</span><strong style="color:#9d241a">${esc(summary.issues?.critical ?? 0)}</strong></div>
    <div class="audit-stat"><span>هشدار</span><strong style="color:#9a420b">${esc(summary.issues?.warning ?? 0)}</strong></div>
  </div>
  <p class="serp-note">${esc(summary.note || '')}</p>`;

  if (!issues.length) {
    return `${summaryHtml}<div class="empty"><div class="empty__icon">${icon('check')}</div><h3>موردی برای اصلاح پیدا نشد</h3><p>بررسی‌های فنی و ساختاری روی محتوای انتخاب‌شده بدون ایراد بود.</p></div>`;
  }

  const list = issues.map((issue) => {
    const kindLabel = issue.kind === 'content' ? 'کیفیت محتوا' : 'فنی';
    return `<details class="issue">
      <summary>
        ${badge(SEVERITY_LABELS[issue.severity] || issue.severity, SEVERITY_BADGES[issue.severity] || 'muted')}
        ${badge(PRIORITY_LABELS[issue.priority] || issue.priority, PRIORITY_BADGES[issue.priority] || 'muted')}
        ${badge(kindLabel, issue.kind === 'content' ? 'info' : 'muted')}
        <span class="issue__entity">${esc(issue.entityTitle || '')}</span>
        <span>${esc(issue.message || '')}</span>
      </summary>
      <div class="issue__body">
        <p><strong>چرا مهم است؟</strong> ${esc(issue.why || '')}</p>
        <p><strong>راهکار پیشنهادی:</strong> ${esc(issue.suggestedFix || '')}</p>
        ${issue.url ? `<p><strong>مسیر:</strong> <span class="mono">${esc(issue.url)}</span></p>` : ''}
        ${issue.links?.length ? `<p><strong>لینک‌های مشکل‌دار:</strong> <span class="mono">${esc(issue.links.join(', '))}</span></p>` : ''}
        ${issue.actual !== undefined ? `<p><strong>مقدار فعلی:</strong> ${esc(String(issue.actual))}${issue.recommended ? ` — <strong>پیشنهاد:</strong> ${esc(String(issue.recommended))}` : ''}</p>` : ''}
      </div>
    </details>`;
  }).join('');

  return `${summaryHtml}<div class="issue-list" style="margin-top:10px">${list}</div>`;
}

/* --------------------------------------------------------------------------
   Sparkline
   -------------------------------------------------------------------------- */

export function sparkline(values, { width = 320, height = 76 } = {}) {
  const nums = (Array.isArray(values) ? values : []).map(Number).filter((n) => Number.isFinite(n));
  if (nums.length < 2) return `<div class="empty small" style="padding:14px">داده کافی برای نمودار موجود نیست.</div>`;
  const max = Math.max(...nums, 1);
  const min = Math.min(...nums, 0);
  const span = max - min || 1;
  const points = nums.map((n, i) => {
    const x = (i / (nums.length - 1)) * (width - 12) + 6;
    const y = height - 8 - ((n - min) / span) * (height - 18);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const area = `6,${height - 4} ${points.join(' ')} ${width - 6},${height - 4}`;
  return `<svg class="spark" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" role="img" aria-label="نمودار روند">
    <polygon points="${area}" fill="rgba(255,90,0,.10)"></polygon>
    <polyline points="${points.join(' ')}" fill="none" stroke="#e75000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></polyline>
  </svg>`;
}
