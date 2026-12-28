import { api } from '../api.js';
import {
  badge, esc, field, icon, mountRichEditor, readForm, renderAudit, setBusy, toast,
  PRIORITY_LABELS, PRIORITY_BADGES, SEVERITY_LABELS, SEVERITY_BADGES
} from '../ui.js';

const TOOLS = [
  ['analyze', 'تحلیل سئو', 'seo'],
  ['meta', 'تولید متادیتا', 'spark'],
  ['keywords', 'تحقیق کلیدواژه', 'search'],
  ['writer', 'مقاله‌نویس', 'edit'],
  ['optimize', 'بهینه‌سازی محتوا', 'refresh'],
  ['audit', 'ممیزی سایت', 'audit'],
  ['recommendations', 'پیشنهادها', 'check']
];

const ACTION_LABELS = {
  rewrite: 'بازنویسی روان‌تر', readability: 'بهبود خوانایی', headings: 'اصلاح تیترها',
  shorten: 'فشرده‌سازی', keywords: 'تقویت ارتباط با کلیدواژه', internal_links: 'لینک‌سازی داخلی', faqs: 'افزودن پرسش‌های متداول'
};

function entityOptions(entities, { htmlOnly = false, includeSpecial = true } = {}) {
  return entities
    .filter((e) => (includeSpecial || e.entityType !== 'special') && (!htmlOnly || (e.entityType === 'post' || (e.entityType === 'page' && e.path !== '/'))))
    .map((e) => `<option value="${e.entityType}:${e.entityId}">${esc(e.title)} — ${esc(e.typeLabel)}</option>`).join('');
}

function splitKey(key) {
  const [entityType, id] = String(key || '').split(':');
  return { entityType, entityId: entityType === 'special' ? 0 : Number(id) };
}

function loadingHtml(text = 'در حال ارتباط با مدل هوش مصنوعی… این ممکن است چند لحظه طول بکشد.') {
  return `<div class="loading-block"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div><p class="small faint" style="margin:4px 0 0">${esc(text)}</p></div>`;
}

function errorHtml(error) {
  return `<div class="adm-error">${esc(error?.message || 'درخواست هوش مصنوعی انجام نشد.')}</div>`;
}

function languageField(name = 'language', value = 'fa', label = 'زبان خروجی') {
  return field({ label, name, type: 'select', value, options: [{ value: 'fa', label: 'فارسی' }, { value: 'en', label: 'English' }] });
}

export async function renderAiAssistant(ctx) {
  const [entities, status] = await Promise.all([
    api.get('/api/admin/seo/entities').then((d) => d.items),
    api.get('/api/admin/ai/status')
  ]);
  let activeTool = TOOLS.some(([key]) => key === ctx.query.get('tool')) ? ctx.query.get('tool') : 'analyze';
  const ai = status.ai;

  ctx.root.innerHTML = `<div class="page-head">
      <div><h1 class="page-head__title">دستیار هوش مصنوعی سئو</h1><p class="page-head__text">ابزارهای هوش مصنوعی از طریق سرور به ارائه‌دهنده واقعی متصل می‌شوند. خروجی‌ها پیشنهاد هستند؛ هیچ محتوایی بدون تأیید شما بازنویسی یا منتشر نمی‌شود. آمار یا ادعای تأییدنشده به‌عنوان داده قطعی ارائه نمی‌شود.</p></div>
      <div class="page-actions"><span class="badge ${ai.hasApiKey ? 'badge--success' : 'badge--warning'}">${ai.hasApiKey ? `متصل: ${esc(ai.provider)} / ${esc(ai.model)}` : 'کلید AI تنظیم نشده'}</span>${ctx.state.user.role === 'admin' ? `<a class="btn btn--soft btn--sm" href="#/settings/ai">${icon('settings')} تنظیمات هوش مصنوعی</a>` : ''}</div>
    </div>
    ${!ai.hasApiKey ? `<div class="adm-notice">کلید API هوش مصنوعی هنوز تنظیم نشده است. ${ctx.state.user.role === 'admin' ? '<a href="#/settings/ai" style="font-weight:700;color:var(--orange-text)">در تنظیمات هوش مصنوعی</a> ارائه‌دهنده و کلید را ذخیره کنید.' : 'از مدیر کل بخواهید کلید را در تنظیمات هوش مصنوعی ذخیره کند.'} ابزار «ممیزی سایت» حتی بدون کلید هم نتایج واقعی فنی را نشان می‌دهد.</div>` : ''}
    <div class="tabs" role="tablist" aria-label="ابزارهای هوش مصنوعی">
      ${TOOLS.map(([key, label, iconName]) => `<button type="button" class="tab ${activeTool === key ? 'is-active' : ''}" data-ai-tool="${key}">${icon(iconName)} ${label}</button>`).join('')}
    </div>
    <div data-ai-content></div>`;

  const contentEl = ctx.root.querySelector('[data-ai-content]');

  const renderActive = () => {
    ctx.root.querySelectorAll('[data-ai-tool]').forEach((tab) => tab.classList.toggle('is-active', tab.dataset.aiTool === activeTool));
    if (activeTool === 'analyze') renderAnalyze();
    else if (activeTool === 'meta') renderMeta();
    else if (activeTool === 'keywords') renderKeywords();
    else if (activeTool === 'writer') renderWriter();
    else if (activeTool === 'optimize') renderOptimize();
    else if (activeTool === 'audit') renderAuditTool();
    else renderRecommendations();
  };

  ctx.root.addEventListener('click', (event) => {
    const tab = event.target.closest('[data-ai-tool]');
    if (tab) { activeTool = tab.dataset.aiTool; renderActive(); }
  });

  /* ------------------------------- A. Analyze ------------------------------- */

  function renderAnalyze() {
    contentEl.innerHTML = `<div class="stack">
      <section class="card"><div class="card__head"><div><h2>تحلیل سئوی صفحه یا مقاله</h2><p>مدل، عنوان، توضیحات، ساختار تیترها، محتوا، کلیدواژه‌ها، نیت جستجو و فرصت‌های لینک‌سازی داخلی را بررسی می‌کند و برای هر مشکل، دلیل و راهکار عملی می‌دهد.</p></div></div>
        <div class="card__body"><form id="ai-analyze-form" class="form-grid">
          ${field({ label: 'صفحه یا مقاله', name: 'entity', type: 'select', options: [{ value: '', label: 'انتخاب کنید…' }, ...entities.map((e) => ({ value: `${e.entityType}:${e.entityId}`, label: `${e.title} — ${e.typeLabel}` }))], span: true, required: true })}
          ${languageField('language', 'fa')}
          <div class="field" style="justify-content:flex-end"><button type="submit" class="btn btn--primary">${icon('spark')} شروع تحلیل</button></div>
        </form></div>
      </section>
      <div data-ai-output></div>
    </div>`;
    const form = contentEl.querySelector('#ai-analyze-form');
    const out = contentEl.querySelector('[data-ai-output]');
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!form.entity.value) return toast('یک صفحه یا مقاله انتخاب کنید.', 'error');
      const button = form.querySelector('button[type="submit"]');
      setBusy(button, true);
      out.innerHTML = `<section class="card"><div class="card__body">${loadingHtml()}</div></section>`;
      try {
        const data = await api.post('/api/admin/ai/analyze', { ...splitKey(form.entity.value), language: form.language.value });
        const a = data.analysis;
        out.innerHTML = `<section class="card"><div class="card__head"><div><h2>نتیجه تحلیل: ${esc(data.entity.title)}</h2><p>${esc(a.provider)} / ${esc(a.model)} · ${esc((a.durationMs / 1000).toFixed(1))} ثانیه</p></div></div><div class="card__body ai-result">
          <div class="rec-suggestion"><div class="rec-suggestion__head">${badge('خلاصه وضعیت', 'orange')}</div><p>${esc(a.summary || 'خلاصه‌ای بازگردانده نشد.')}</p></div>
          ${a.recommendations.map((rec, index) => `<div class="rec-suggestion">
            <div class="rec-suggestion__head"><h4>${esc(index + 1)}. ${esc(rec.problem)}</h4>${badge(PRIORITY_LABELS[rec.priority] || rec.priority, PRIORITY_BADGES[rec.priority] || 'muted')}</div>
            <p><strong>چرا مهم است؟</strong> ${esc(rec.why)}</p>
            <p><strong>پیشنهاد بهبود:</strong> ${esc(rec.suggestion)}</p>
            <p><strong>نحوه اجرا:</strong> ${esc(rec.implementation)}</p>
          </div>`).join('')}
          <div class="row row--between"><span class="small faint">${esc(data.savedCount)} پیشنهاد برای بازبینی در بخش «پیشنهادها» ذخیره شد.</span><a class="btn btn--soft btn--sm" href="#/ai?tool=recommendations">${icon('check')} بازبینی پیشنهادها</a></div>
        </div></section>`;
      } catch (error) { out.innerHTML = `<div class="adm-error">${esc(error.message)}</div>`; }
      finally { setBusy(button, false); }
    });
  }

  /* ------------------------------- B. Meta generator ------------------------------- */

  function renderMeta() {
    contentEl.innerHTML = `<div class="stack">
      <section class="card"><div class="card__head"><div><h2>تولید متادیتا با هوش مصنوعی</h2><p>چند پیشنهاد برای عنوان سئو، توضیحات متا، توضیح Open Graph، متن ALT تصویر شاخص و اسلاگ تولید می‌شود. پیشنهادها را ویرایش و سپس با تأیید خودتان اعمال کنید.</p></div></div>
        <div class="card__body"><form id="ai-meta-form" class="form-grid">
          ${field({ label: 'صفحه یا مقاله', name: 'entity', type: 'select', options: [{ value: '', label: 'انتخاب کنید…' }, ...entities.map((e) => ({ value: `${e.entityType}:${e.entityId}`, label: `${e.title} — ${e.typeLabel}` }))], span: true, required: true })}
          ${languageField('language', 'fa')}
          <div class="field" style="justify-content:flex-end"><button type="submit" class="btn btn--primary">${icon('spark')} تولید پیشنهادها</button></div>
        </form></div>
      </section>
      <div data-ai-output></div>
    </div>`;
    const form = contentEl.querySelector('#ai-meta-form');
    const out = contentEl.querySelector('[data-ai-output]');
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!form.entity.value) return toast('یک صفحه یا مقاله انتخاب کنید.', 'error');
      const key = form.entity.value;
      const button = form.querySelector('button[type="submit"]');
      setBusy(button, true);
      out.innerHTML = `<section class="card"><div class="card__body">${loadingHtml()}</div></section>`;
      try {
        const [{ suggestions }, { entity, seo }] = await Promise.all([
          api.post('/api/admin/ai/meta', { ...splitKey(key), language: form.language.value }),
          api.get(`/api/admin/seo/${key.replace(':', '/')}`)
        ]);
        renderMetaReview(out, suggestions, entity, seo, key, form.language.value);
      } catch (error) { out.innerHTML = `<div class="adm-error">${esc(error.message)}</div>`; }
      finally { setBusy(button, false); }
    });
  }

  function renderMetaReview(out, suggestions, entity, seo, key, language) {
    const editableSlug = entity.entityType !== 'special' && entity.template !== 'home';
    const group = (label, fieldName, items, targetId) => `<div class="rec-suggestion">
      <div class="rec-suggestion__head"><h4>${esc(label)}</h4></div>
      <div class="stack-sm">${(items || []).map((value) => `<div class="row row--between" style="align-items:flex-start"><p style="margin:0;flex:1;line-height:1.9">${esc(value)}</p><button type="button" class="btn btn--soft btn--sm" data-use-target="${esc(targetId)}" data-use-value="${esc(value)}">استفاده</button></div>`).join('')}</div>
    </div>`;
    out.innerHTML = `<div class="stack">
      <section class="card"><div class="card__head"><div><h2>پیشنهادهای تولیدشده</h2><p>یکی از هر گروه را انتخاب کنید یا مقدار دلخواه را در فرم بازبینی ویرایش کنید.</p></div></div><div class="card__body ai-result">
        ${group('عنوان‌های سئو', 'seo_title', suggestions.titles, 'meta-title')}
        ${group('توضیحات متا', 'seo_description', suggestions.descriptions, 'meta-description')}
        ${group('توضیحات Open Graph', 'seo_og_description', suggestions.ogDescriptions, 'meta-og')}
        ${group('متن جایگزین تصویر (ALT)', 'seo_image_alt', suggestions.imageAlts, 'meta-alt')}
        ${editableSlug ? group('پیشنهاد اسلاگ', 'seo_slug', suggestions.slugs, 'meta-slug') : ''}
      </div></section>
      <section class="card"><div class="card__head"><div><h2>بازبینی و تأیید</h2><p>مقادیر را بررسی و در صورت نیاز ویرایش کنید. پس از کلیک روی «تأیید و اعمال» تغییرات ذخیره می‌شوند.</p></div></div>
        <div class="card__body"><form id="meta-review-form" class="form-grid">
          ${field({ label: 'عنوان سئو', name: 'seo_title', id: 'meta-title', value: '', span: true })}
          ${field({ label: 'توضیحات متا', name: 'seo_description', id: 'meta-description', type: 'textarea', rows: 3, value: '', span: true })}
          ${field({ label: 'توضیح Open Graph', name: 'seo_og_description', id: 'meta-og', type: 'textarea', rows: 2, value: '', span: true })}
          ${field({ label: 'متن جایگزین تصویر شاخص (ALT)', name: 'seo_image_alt', id: 'meta-alt', value: '', hint: entity.featured_image_id ? 'با تأیید شما روی تصویر شاخص همین صفحه ذخیره می‌شود.' : 'برای این صفحه تصویر شاخصی انتخاب نشده؛ ALT فقط وقتی ذخیره می‌شود که تصویر شاخص داشته باشد.' })}
          ${editableSlug ? field({ label: 'اسلاگ صفحه', name: 'seo_slug', id: 'meta-slug', dir: 'ltr', value: entity.slug || '', hint: 'با تأیید شما آدرس صفحه تغییر می‌کند؛ در صورت نیاز ریدایرکت ۳۰۱ بسازید.' }) : ''}
          <div class="span-2 row row--between"><span class="small faint">هیچ تغییری تا کلیک روی دکمه اعمال نمی‌شود.</span><button type="submit" class="btn btn--primary">${icon('check')} تأیید و اعمال</button></div>
        </form><div data-meta-result></div></div>
      </section>
    </div>`;
    out.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-use-target]');
      if (!btn) return;
      const input = out.querySelector(`#${CSS.escape(btn.dataset.useTarget)}`);
      if (input) { input.value = btn.dataset.useValue; input.focus(); }
    });
    const form = out.querySelector('#meta-review-form');
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const button = form.querySelector('button[type="submit"]');
      const resultBox = out.querySelector('[data-meta-result]');
      setBusy(button, true);
      try {
        const title = form.seo_title.value.trim();
        const description = form.seo_description.value.trim();
        const ogDescription = form.seo_og_description.value.trim();
        const imageAlt = form.seo_image_alt.value.trim();
        const newSlug = editableSlug ? form.seo_slug.value.trim() : '';
        await api.put(`/api/admin/seo/${entity.entityType}/${entity.entityId}`, { title, description, og_description: ogDescription });
        if (editableSlug && newSlug && newSlug !== entity.slug) await api.patch(`/api/admin/pages/${entity.entityId}`, { slug: newSlug });
        if (imageAlt && entity.featured_image_id) await api.patch(`/api/admin/media/${entity.featured_image_id}`, { alt: imageAlt });
        resultBox.innerHTML = '<div class="adm-success" style="margin-top:10px">متادیتای تأییدشده ذخیره شد. می‌توانید نتیجه را در بخش مدیریت سئو ببینید.</div>';
        toast('پیشنهادها پس از تأیید شما اعمال شد.', 'success');
      } catch (error) { resultBox.innerHTML = `<div class="adm-error" style="margin-top:10px">${esc(error.message)}</div>`; }
      finally { setBusy(button, false); }
    });
  }

  /* ------------------------------- C. Keywords ------------------------------- */

  function renderKeywords() {
    contentEl.innerHTML = `<div class="stack">
      <section class="card"><div class="card__head"><div><h2>تحقیق کلیدواژه</h2><p>موضوع یا کسب‌وکار را وارد کنید تا ایده‌های کلیدواژه، پرسش‌ها و ایده‌های محتوا پیشنهاد شود. این‌ها تخمین‌های کیفی مدل هستند؛ هیچ عددی برای حجم جستجو یا سختی کلیدواژه ساخته نمی‌شود.</p></div></div>
        <div class="card__body"><form id="ai-keywords-form" class="form-grid">
          ${field({ label: 'موضوع یا کسب‌وکار', name: 'topic', value: 'فضای کار اشتراکی در قزوین', span: true, required: true, hint: 'مثلاً «فضای کار اشتراکی قزوین» یا «اجاره اتاق جلسه»' })}
          ${languageField('language', 'fa')}
          <div class="field" style="justify-content:flex-end"><button type="submit" class="btn btn--primary">${icon('search')} پیشنهاد کلیدواژه‌ها</button></div>
        </form></div>
      </section>
      <div data-ai-output></div>
    </div>`;
    const form = contentEl.querySelector('#ai-keywords-form');
    const out = contentEl.querySelector('[data-ai-output]');
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (form.topic.value.trim().length < 2) return toast('موضوع را وارد کنید.', 'error');
      const button = form.querySelector('button[type="submit"]');
      setBusy(button, true);
      out.innerHTML = `<section class="card"><div class="card__body">${loadingHtml()}</div></section>`;
      try {
        const { result } = await api.post('/api/admin/ai/keywords', { topic: form.topic.value.trim(), language: form.language.value });
        const listBox = (title, items) => `<div class="keyword-box"><h4>${esc(title)}</h4>${items.length ? `<ul>${items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>` : '<p class="small faint">موردی پیشنهاد نشد.</p>'}</div>`;
        out.innerHTML = `<section class="card"><div class="card__head"><div><h2>نتیجه تحقیق کلیدواژه</h2><p>${esc(result.provider)} / ${esc(result.model)}</p></div></div><div class="card__body stack">
          <div class="adm-notice">${esc(result.disclaimer)}</div>
          ${result.intentSummary ? `<div class="rec-suggestion"><div class="rec-suggestion__head"><h4>خلاصه نیت جستجو</h4></div><p>${esc(result.intentSummary)}</p></div>` : ''}
          <div class="keyword-columns">${listBox('کلیدواژه‌های اصلی', result.primary)}${listBox('کلیدواژه‌های ثانویه', result.secondary)}${listBox('کلیدواژه‌های دنباله‌بلند', result.longTail)}</div>
          <div class="keyword-columns">${listBox('پرسش‌های کاربران', result.questions)}<div class="keyword-box" style="grid-column:span 2"><h4>ایده‌های محتوا</h4>${result.contentIdeas.length ? `<div class="stack-sm">${result.contentIdeas.map((idea) => `<div class="rec-card"><div class="rec-card__meta">${badge(intentLabel(idea.intent), 'info')}</div><p class="rec-card__title">${esc(idea.title)}</p><p>${esc(idea.note)}</p></div>`).join('')}</div>` : '<p class="small faint">ایده‌ای پیشنهاد نشد.</p>'}</div></div>
        </div></section>`;
      } catch (error) { out.innerHTML = `<div class="adm-error">${esc(error.message)}</div>`; }
      finally { setBusy(button, false); }
    });
  }

  function intentLabel(intent) {
    return { informational: 'اطلاعاتی', commercial: 'تجاری / مقایسه‌ای', transactional: 'تراکنشی', navigational: 'ناوبری' }[intent] || intent || 'نامشخص';
  }

  /* ------------------------------- D. Blog writer ------------------------------- */

  function renderWriter() {
    contentEl.innerHTML = `<div class="stack">
      <section class="card"><div class="card__head"><div><h2>مقاله‌نویس هوش مصنوعی</h2><p>مرحله ۱: موضوع و کلیدواژه‌ها را وارد کنید و ساختار مقاله را بگیرید. مرحله ۲: ساختار را ویرایش و تأیید کنید. مرحله ۳: متن کامل را تولید، بازبینی و به‌صورت پیش‌نویس ذخیره کنید. انتشار فقط از ویرایشگر وبلاگ و با تأیید شما انجام می‌شود.</p></div></div>
        <div class="card__body"><form id="ai-writer-form" class="form-grid">
          ${field({ label: 'موضوع مقاله', name: 'topic', span: true, required: true, placeholder: 'مثلاً راهنمای انتخاب فضای کار اشتراکی برای فریلنسرها' })}
          ${field({ label: 'کلیدواژه اصلی', name: 'primaryKeyword', required: true, hint: 'موضوع اصلی که مقاله باید برای آن نوشته شود.' })}
          ${field({ label: 'کلیدواژه‌های ثانویه', name: 'secondaryKeywords', hint: 'با ویرگول جدا کنید.' })}
          ${languageField('language', 'fa')}
          ${field({ label: 'مخاطب هدف (اختیاری)', name: 'audience', placeholder: 'فریلنسرها، تیم‌های کوچک، مدیران…' })}
          ${field({ label: 'نکات یا محدودیت‌های مدیر (اختیاری)', name: 'internalNotes', type: 'textarea', rows: 2, span: true, hint: 'مثلاً «لحن دوستانه باشد» یا «به قیمت‌ها اشاره نشود»' })}
          <div class="span-2 row row--between"><span class="small faint">خروجی مقاله بر اساس ساختار تأییدشده تولید می‌شود و بدون تأیید شما منتشر نمی‌شود.</span><button type="submit" class="btn btn--primary">${icon('spark')} تولید ساختار مقاله</button></div>
        </form></div>
      </section>
      <div data-outline-host></div>
      <div data-article-host></div>
    </div>`;

    const form = contentEl.querySelector('#ai-writer-form');
    const outlineHost = contentEl.querySelector('[data-outline-host]');
    const articleHost = contentEl.querySelector('[data-article-host]');
    let outlineData = null;
    let articleData = null;
    let articleEditor = null;
    let writerParams = null;

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      writerParams = {
        topic: form.topic.value.trim(),
        primaryKeyword: form.primaryKeyword.value.trim(),
        secondaryKeywords: form.secondaryKeywords.value.split(/[،,\n]/).map((s) => s.trim()).filter(Boolean),
        language: form.language.value,
        audience: form.audience.value.trim(),
        internalNotes: form.internalNotes.value.trim()
      };
      if (writerParams.topic.length < 2 || writerParams.primaryKeyword.length < 2) return toast('موضوع و کلیدواژه اصلی را وارد کنید.', 'error');
      const button = form.querySelector('button[type="submit"]');
      setBusy(button, true);
      articleHost.innerHTML = '';
      outlineHost.innerHTML = `<section class="card"><div class="card__body">${loadingHtml('در حال طراحی ساختار مقاله…')}</div></section>`;
      try {
        const { outline } = await api.post('/api/admin/ai/blog/outline', writerParams);
        outlineData = { title: outline.title || writerParams.topic, metaDescription: outline.metaDescription || '', slug: outline.slug || '', outline: outline.outline || [], internalLinkSuggestions: outline.internalLinkSuggestions || [] };
        renderOutline();
      } catch (error) { outlineHost.innerHTML = `<div class="adm-error">${esc(error.message)}</div>`; }
      finally { setBusy(button, false); }
    });

    function syncOutline() {
      if (!outlineData) return;
      outlineData.title = outlineHost.querySelector('[data-outline-meta="title"]')?.value.trim() || outlineData.title;
      outlineData.metaDescription = outlineHost.querySelector('[data-outline-meta="metaDescription"]')?.value.trim() || '';
      outlineData.slug = outlineHost.querySelector('[data-outline-meta="slug"]')?.value.trim() || '';
      const rows = Array.from(outlineHost.querySelectorAll('.outline-row'));
      outlineData.outline = rows.map((row) => ({
        level: Number(row.querySelector('[data-outline-level]').value) === 3 ? 3 : 2,
        heading: row.querySelector('[data-outline-heading]').value.trim(),
        points: row.querySelector('[data-outline-points]').value.split('\n').map((s) => s.trim()).filter(Boolean)
      })).filter((item) => item.heading);
    }

    function renderOutline() {
      outlineHost.innerHTML = `<section class="card"><div class="card__head"><div><h2>ساختار پیشنهادی مقاله</h2><p>این ساختار را بازبینی و ویرایش کنید. سپس با تأیید شما متن کامل تولید می‌شود.</p></div></div><div class="card__body stack">
        <div class="form-grid">
          ${field({ label: 'عنوان مقاله', name: 'outline_title', value: outlineData.title, span: true, attrs: 'data-outline-meta="title"' })}
          ${field({ label: 'اسلاگ پیشنهادی', name: 'outline_slug', value: outlineData.slug, dir: 'ltr', attrs: 'data-outline-meta="slug"' })}
          ${field({ label: 'توضیحات متای پیشنهادی', name: 'outline_meta', type: 'textarea', rows: 2, value: outlineData.metaDescription, span: true, attrs: 'data-outline-meta="metaDescription"' })}
        </div>
        <div class="outline-editor">${outlineData.outline.map((item, index) => `<div class="outline-row" data-outline-index="${index}">
          <select class="select" data-outline-level aria-label="سطح تیتر"><option value="2" ${item.level === 2 ? 'selected' : ''}>H2</option><option value="3" ${item.level === 3 ? 'selected' : ''}>H3</option></select>
          <input class="input" data-outline-heading value="${esc(item.heading || '')}" placeholder="تیتر بخش">
          <button type="button" class="btn btn--ghost btn--icon" data-outline-remove="${index}" title="حذف بخش">${icon('trash')}</button>
          <textarea class="textarea points" data-outline-points rows="2" placeholder="نکات این بخش؛ هر خط یک نکته">${esc((item.points || []).join('\n'))}</textarea>
        </div>`).join('')}</div>
        <div class="row row--between">
          <button type="button" class="btn btn--soft btn--sm" data-outline-add>${icon('plus')} افزودن بخش</button>
          <span class="small faint">${outlineData.outline.length.toLocaleString('fa-IR')} بخش</span>
        </div>
        ${outlineData.internalLinkSuggestions.length ? `<div class="rec-suggestion"><div class="rec-suggestion__head"><h4>پیشنهاد لینک داخلی</h4></div>${outlineData.internalLinkSuggestions.map((l) => `<p><strong>${esc(l.anchor)}</strong> — ${esc(l.reason)} ${l.targetHint ? `(${esc(l.targetHint)})` : ''}</p>`).join('')}</div>` : ''}
        <div class="row row--between"><span class="small faint">محتوا فقط پس از تولید و تأیید شما ذخیره می‌شود.</span><button type="button" class="btn btn--primary" data-generate-article>${icon('spark')} تأیید ساختار و تولید مقاله</button></div>
      </div></section>`;
    }

    outlineHost.addEventListener('input', (event) => {
      if (event.target.matches('[data-outline-meta]') || event.target.matches('[data-outline-heading]') || event.target.matches('[data-outline-points]')) syncOutline();
    });
    outlineHost.addEventListener('change', (event) => { if (event.target.matches('[data-outline-level]')) syncOutline(); });
    outlineHost.addEventListener('click', async (event) => {
      if (event.target.closest('[data-outline-add]')) {
        syncOutline();
        outlineData.outline.push({ level: 2, heading: 'بخش جدید', points: [] });
        renderOutline();
        return;
      }
      const remove = event.target.closest('[data-outline-remove]');
      if (remove) {
        syncOutline();
        outlineData.outline.splice(Number(remove.dataset.outlineRemove), 1);
        renderOutline();
        return;
      }
      const generate = event.target.closest('[data-generate-article]');
      if (generate) {
        syncOutline();
        if (!outlineData.outline.length) return toast('حداقل یک بخش برای مقاله لازم است.', 'error');
        setBusy(generate, true);
        articleHost.innerHTML = `<section class="card"><div class="card__body">${loadingHtml('در حال نوشتن مقاله کامل بر اساس ساختار تأییدشده…')}</div></section>`;
        try {
          const response = await api.post('/api/admin/ai/blog/article', { ...writerParams, outline: outlineData.outline });
          articleData = response.article;
          renderArticle();
        } catch (error) { articleHost.innerHTML = `<div class="adm-error">${esc(error.message)}</div>`; }
        finally { setBusy(generate, false); }
      }
    });

    function renderArticle() {
      articleHost.innerHTML = `<section class="card"><div class="card__head"><div><h2>مقاله تولیدشده — بازبینی نهایی</h2><p>متن را ویرایش کنید. با کلیک روی «ذخیره پیش‌نویس» مقاله در وبلاگ ذخیره می‌شود، اما منتشر نمی‌شود؛ انتشار از ویرایشگر وبلاگ انجام می‌گیرد.</p></div></div><div class="card__body stack">
        <div class="form-grid">
          ${field({ label: 'عنوان مقاله', name: 'article_title', value: articleData.title, span: true, required: true })}
          ${field({ label: 'اسلاگ پیشنهادی', name: 'article_slug', value: articleData.slug, dir: 'ltr' })}
          ${field({ label: 'متن جایگزین تصویر شاخص (اختیاری)', name: 'article_alt', value: articleData.imageAlt })}
          ${field({ label: 'خلاصه مقاله', name: 'article_excerpt', type: 'textarea', rows: 2, value: articleData.excerpt, span: true })}
          ${field({ label: 'عنوان سئو', name: 'article_seo_title', value: articleData.seoTitle, span: true })}
          ${field({ label: 'توضیحات متا', name: 'article_meta_description', type: 'textarea', rows: 2, value: articleData.metaDescription, span: true })}
        </div>
        <div id="ai-article-editor"></div>
        ${articleData.internalLinkSuggestions.length ? `<div class="rec-suggestion"><div class="rec-suggestion__head"><h4>پیشنهاد لینک داخلی</h4></div>${articleData.internalLinkSuggestions.map((l) => `<p><strong>${esc(l.anchor)}</strong> — ${esc(l.reason)} ${l.targetHint ? `(${esc(l.targetHint)})` : ''}</p>`).join('')}</div>` : ''}
        <div class="row row--between"><span class="small faint">هیچ انتشار خودکاری انجام نمی‌شود؛ ابتدا پیش‌نویس ذخیره و بازبینی می‌شود.</span><button type="button" class="btn btn--primary" data-save-draft>${icon('check')} ذخیره پیش‌نویس مقاله</button></div>
        <div data-draft-result></div>
      </div></section>`;
      articleEditor = mountRichEditor(articleHost.querySelector('#ai-article-editor'), articleData.html || '');
      articleHost.querySelector('[data-save-draft]').addEventListener('click', async (event) => {
        const button = event.currentTarget;
        const title = articleHost.querySelector('[name="article_title"]').value.trim();
        const slug = articleHost.querySelector('[name="article_slug"]').value.trim();
        const excerpt = articleHost.querySelector('[name="article_excerpt"]').value.trim();
        const seoTitle = articleHost.querySelector('[name="article_seo_title"]').value.trim();
        const metaDescription = articleHost.querySelector('[name="article_meta_description"]').value.trim();
        const html = articleEditor.getHtml();
        const resultBox = articleHost.querySelector('[data-draft-result]');
        resultBox.innerHTML = '';
        if (title.length < 2) return toast('عنوان مقاله را وارد کنید.', 'error');
        if (html.replace(/<[^>]*>/g, '').trim().length < 20) return toast('متن مقاله خیلی کوتاه است.', 'error');
        setBusy(button, true);
        try {
          const data = await api.post('/api/admin/pages', {
            type: 'post', template: 'post', title, slug: slug || undefined, excerpt,
            content_html: html, status: 'draft',
            seo: {
              title: seoTitle || title, description: metaDescription || excerpt,
              focus_keyword: writerParams.primaryKeyword,
              secondary_keywords: writerParams.secondaryKeywords.join(', '),
              robots_index: 1, robots_follow: 1
            },
            tags: []
          });
          resultBox.innerHTML = `<div class="adm-success">مقاله به‌صورت پیش‌نویس ذخیره شد و هنوز منتشر نشده است. <a href="#/blog/edit/${data.page.id}" style="font-weight:700;text-decoration:underline">رفتن به ویرایشگر مقاله برای بازبینی و انتشار</a></div>`;
          toast('پیش‌نویس مقاله ذخیره شد.', 'success');
        } catch (error) { resultBox.innerHTML = `<div class="adm-error">${esc(error.message)}</div>`; }
        finally { setBusy(button, false); }
      });
    }
  }

  /* ------------------------------- E. Optimize ------------------------------- */

  function renderOptimize() {
    const options = entityOptions(entities, { htmlOnly: true, includeSpecial: false });
    contentEl.innerHTML = `<div class="stack">
      <section class="card"><div class="card__head"><div><h2>بهینه‌سازی محتوای موجود</h2><p>ابزار روی محتوای صفحات اختصاصی و مقالات وبلاگ کار می‌کند. نتیجه ابتدا به‌عنوان پیشنهاد نمایش داده می‌شود و فقط با تأیید شما روی محتوای فعلی اعمال می‌شود.</p></div></div>
        <div class="card__body">${options ? `<form id="ai-optimize-form" class="form-grid">
          ${field({ label: 'صفحه یا مقاله', name: 'entity', type: 'select', options: [{ value: '', label: 'انتخاب کنید…' }, ...entities.filter((e) => (e.entityType === 'post' || (e.entityType === 'page' && e.path !== '/')) && e.entityType !== 'special').map((e) => ({ value: `${e.entityType}:${e.entityId}`, label: `${e.title} — ${e.typeLabel}` }))], required: true })}
          ${field({ label: 'اقدام', name: 'action', type: 'select', options: Object.entries(ACTION_LABELS).map(([value, label]) => ({ value, label })) })}
          ${languageField('language', 'fa')}
          ${field({ label: 'متن یا بخش موردنظر (اختیاری)', name: 'focus', type: 'textarea', rows: 2, span: true, hint: 'اگر می‌خواهید مدل روی پاراگراف یا بخش خاصی تمرکز کند، آن را اینجا بنویسید یا از متن انتخاب کنید.' })}
          <div class="span-2 row row--between"><span class="small faint">برای صفحه اصلی از ویرایشگر بخش‌های صفحه اصلی استفاده کنید.</span><button type="submit" class="btn btn--primary">${icon('spark')} تولید پیشنهاد بهبود</button></div>
        </form>` : `<div class="empty"><div class="empty__icon">${icon('pages')}</div><h3>هنوز صفحه اختصاصی یا مقاله‌ای وجود ندارد</h3><p>ابتدا یک صفحه اختصاصی یا مقاله بسازید تا بتوانید محتوای آن را بهینه کنید.</p><a class="btn btn--primary btn--sm" href="#/blog/new">نوشتن مقاله جدید</a></div>`}</div>
      </section>
      <div data-ai-output></div>
    </div>`;
    const form = contentEl.querySelector('#ai-optimize-form');
    if (!form) return;
    const out = contentEl.querySelector('[data-ai-output]');
    let pendingApply = null;
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!form.entity.value) return toast('یک صفحه یا مقاله انتخاب کنید.', 'error');
      const keyParts = splitKey(form.entity.value);
      const button = form.querySelector('button[type="submit"]');
      setBusy(button, true);
      out.innerHTML = `<section class="card"><div class="card__body">${loadingHtml('در حال بررسی و بهبود محتوا…')}</div></section>`;
      try {
        const data = await api.post('/api/admin/ai/optimize', { ...keyParts, action: form.action.value, focus: form.focus.value.trim(), language: form.language.value });
        const result = data.result;
        const finalHtml = result.improvedHtml + (result.faqHtml && !result.improvedHtml.includes(result.faqHtml) ? result.faqHtml : '');
        pendingApply = { ...keyParts, action: form.action.value, improvedHtml: finalHtml, summary: result.summary };
        out.innerHTML = `<section class="card"><div class="card__head"><div><h2>پیشنهاد بهبود: ${esc(data.entity.title)}</h2><p>${esc(ACTION_LABELS[form.action.value])} — ${esc(result.provider)} / ${esc(result.model)}</p></div></div><div class="card__body stack">
          <div class="rec-suggestion"><div class="rec-suggestion__head"><h4>خلاصه تغییرات</h4></div><p>${esc(result.summary || '')}</p></div>
          ${result.headings?.length ? `<div class="rec-suggestion"><div class="rec-suggestion__head"><h4>تیترهای پیشنهادی</h4></div><ul>${result.headings.map((h) => `<li>${esc(h)}</li>`).join('')}</ul></div>` : ''}
          ${result.internalLinks?.length ? `<div class="rec-suggestion"><div class="rec-suggestion__head"><h4>پیشنهاد لینک داخلی</h4></div>${result.internalLinks.map((l) => `<p><strong>${esc(l.anchor)}</strong> → <span class="mono">${esc(l.url)}</span> — ${esc(l.reason)}</p>`).join('')}</div>` : ''}
          <div><h4 class="small" style="margin:0 0 6px">پیش‌نمایش محتوای بهبودیافته</h4><div class="ai-html-preview">${finalHtml}</div></div>
          <div class="row row--between"><span class="small faint">تا زمانی که «تأیید و اعمال» را نزنید، محتوای منتشرشده تغییر نمی‌کند.</span><div class="row"><button type="button" class="btn btn--ghost btn--sm" data-reject-optimize>رد کردن</button><button type="button" class="btn btn--primary btn--sm" data-apply-optimize>${icon('check')} تأیید و اعمال روی محتوا</button></div></div>
          <div data-optimize-result></div>
        </div></section>`;
      } catch (error) { out.innerHTML = `<div class="adm-error">${esc(error.message)}</div>`; }
      finally { setBusy(button, false); }
    });
    out.addEventListener('click', async (event) => {
      if (event.target.closest('[data-reject-optimize]')) { pendingApply = null; out.innerHTML = '<div class="adm-notice">پیشنهاد رد شد؛ محتوای فعلی تغییری نکرد.</div>'; return; }
      const apply = event.target.closest('[data-apply-optimize]');
      if (!apply || !pendingApply) return;
      setBusy(apply, true);
      try {
        await api.post('/api/admin/ai/optimize/apply', pendingApply);
        out.querySelector('[data-optimize-result]').innerHTML = '<div class="adm-success">پیشنهاد با تأیید شما روی محتوا اعمال شد.</div>';
        toast('محتوا با تأیید شما به‌روزرسانی شد.', 'success');
        pendingApply = null;
      } catch (error) { out.querySelector('[data-optimize-result]').innerHTML = `<div class="adm-error">${esc(error.message)}</div>`; }
      finally { setBusy(apply, false); }
    });
  }

  /* ------------------------------- F. AI site audit ------------------------------- */

  function renderAuditTool() {
    contentEl.innerHTML = `<div class="stack">
      <section class="card"><div class="card__head"><div><h2>ممیزی سراسری سئو</h2><p>بررسی واقعی صفحات منتشرشده برای مشکلات فنی، متادیتا، لینک‌های خراب، ALT تصاویر، وضعیت ایندکس و فرصت‌های بهبود محتوا. اگر کلید AI تنظیم شده باشد، خلاصه و اولویت‌بندی هوشمند هم اضافه می‌شود.</p></div><button type="button" class="btn btn--primary btn--sm" data-ai-audit-run>${icon('spark')} اجرای ممیزی</button></div></section>
      <div data-ai-audit-host></div>
    </div>`;
    const host = contentEl.querySelector('[data-ai-audit-host]');
    contentEl.querySelector('[data-ai-audit-run]').addEventListener('click', async (event) => {
      const button = event.currentTarget;
      setBusy(button, true);
      host.innerHTML = `<section class="card"><div class="card__body">${loadingHtml('در حال بررسی صفحات منتشرشده…')}</div></section>`;
      try {
        const data = await api.post('/api/admin/ai/audit', {});
        host.innerHTML = `<div class="stack">
          <section class="card"><div class="card__head"><div><h2>نتیجه بررسی خودکار</h2><p>بررسی‌های زیر قطعی و اندازه‌گیری‌شده‌اند؛ درصد پوشش از نسبت چک‌های موفق محاسبه می‌شود.</p></div></div><div class="card__body">${renderAudit(data.audit)}</div></section>
          <section class="card"><div class="card__head"><div><h2>جمع‌بندی هوش مصنوعی</h2><p>اولویت‌بندی بر اساس نتایج واقعی بررسی</p></div></div><div class="card__body">${data.aiSummary ? `<div class="rec-suggestion"><p>${esc(data.aiSummary.summary)}</p>${(data.aiSummary.topPriorities || []).map((p, i) => `<div class="rec-card"><p class="rec-card__title">${i + 1}. ${esc(p.title)}</p><p><strong>چرا مهم است:</strong> ${esc(p.why)}</p><p><strong>اقدام بعدی:</strong> ${esc(p.action)}</p></div>`).join('')}</div>` : `<div class="adm-notice">${data.aiConfigured === false ? 'کلید API هوش مصنوعی تنظیم نشده است؛ نتایج بالا همان ممیزی کامل فنی و ساختاری است. برای دریافت خلاصه هوشمند، کلید را در تنظیمات هوش مصنوعی ذخیره کنید.' : esc(data.aiError || 'تحلیل هوش مصنوعی در دسترس نبود.')}</div>`}</div></section>
        </div>`;
      } catch (error) { host.innerHTML = `<div class="adm-error">${esc(error.message)}</div>`; }
      finally { setBusy(button, false); }
    });
  }

  /* ------------------------------- Recommendations ------------------------------- */

  function renderRecommendations(status = 'pending') {
    contentEl.innerHTML = `<section class="card">
      <div class="card__head"><div><h2>پیشنهادهای هوش مصنوعی</h2><p>پیشنهادها را بررسی، تأیید یا رد کنید. تأیید پیشنهادهای تحلیلی صرفاً آن‌ها را بایگانی می‌کند؛ اعمال تغییرات متنی از ابزارهای متا و بهینه‌سازی انجام می‌شود.</p></div><a class="btn btn--soft btn--sm" href="#/ai?tool=analyze">${icon('spark')} تحلیل جدید</a></div>
      <div class="card__body">
        <div class="row row--between" style="margin-bottom:10px"><div class="tabs" data-rec-tabs>
          <button type="button" class="tab ${status === 'pending' ? 'is-active' : ''}" data-rec-status="pending">در انتظار</button>
          <button type="button" class="tab ${status === 'approved' ? 'is-active' : ''}" data-rec-status="approved">تأییدشده</button>
          <button type="button" class="tab ${status === 'dismissed' ? 'is-active' : ''}" data-rec-status="dismissed">ردشده</button>
        </div><span class="small faint" data-rec-count></span></div>
        <div data-rec-list><div class="loading-block"><div class="skeleton"></div><div class="skeleton"></div></div></div>
      </div>
    </section>`;
    const listHost = contentEl.querySelector('[data-rec-list]');
    const countEl = contentEl.querySelector('[data-rec-count]');
    const load = async (currentStatus = status) => {
      listHost.innerHTML = '<div class="loading-block"><div class="skeleton"></div><div class="skeleton"></div></div>';
      try {
        const data = await api.get(`/api/admin/ai/recommendations?status=${currentStatus}`);
        countEl.textContent = `${Number(data.summary.pending || 0).toLocaleString('fa-IR')} در انتظار · ${Number(data.summary.approved || 0).toLocaleString('fa-IR')} تأییدشده · ${Number(data.summary.dismissed || 0).toLocaleString('fa-IR')} ردشده`;
        if (!data.items.length) {
          listHost.innerHTML = `<div class="empty"><div class="empty__icon">${icon('check')}</div><h3>موردی در این وضعیت نیست</h3><p>پس از تحلیل سئوی یک صفحه، پیشنهادهای جدید در بخش «در انتظار» ظاهر می‌شوند.</p></div>`;
          return;
        }
        listHost.innerHTML = `<div class="ai-result">${data.items.map((item) => {
          const p = item.payload || {};
          const actionLabel = item.action === 'seo_analysis' ? 'تحلیل سئو' : item.action?.startsWith('optimize:') ? `بهینه‌سازی — ${ACTION_LABELS[item.action.split(':')[1]] || item.action}` : item.action === 'meta' ? 'متادیتا' : item.action;
          let body = '';
          if (p.problem) body = `<p><strong>مشکل:</strong> ${esc(p.problem)}</p><p><strong>چرا مهم است:</strong> ${esc(p.why || '')}</p><p><strong>پیشنهاد:</strong> ${esc(p.suggestion || '')}</p><p><strong>اجرا:</strong> ${esc(p.implementation || '')}</p>`;
          else if (p.summary) body = `<p>${esc(p.summary)}</p>`;
          else if (item.field) body = `<p><strong>${esc(item.field)}:</strong> ${esc(item.value || '')}</p>`;
          return `<div class="rec-suggestion">
            <div class="rec-suggestion__head"><h4>${esc(item.entityTitle || 'صفحه')} — ${esc(actionLabel)}</h4><div class="row">${p.priority ? badge(PRIORITY_LABELS[p.priority] || p.priority, PRIORITY_BADGES[p.priority] || 'muted') : ''}${badge(item.status === 'pending' ? 'در انتظار' : item.status === 'approved' ? 'تأییدشده' : 'ردشده', item.status === 'approved' ? 'success' : item.status === 'dismissed' ? 'muted' : 'warning')}</div></div>
            ${body}
            <div class="row row--between"><span class="small faint">${esc(new Date(item.createdAt).toLocaleString('fa-IR'))}</span>${item.status === 'pending' ? `<div class="row"><button type="button" class="btn btn--ghost btn--sm" data-rec-review="dismissed" data-rec-id="${item.id}">رد کردن</button><button type="button" class="btn btn--primary btn--sm" data-rec-review="approved" data-rec-id="${item.id}">${icon('check')} تأیید</button></div>` : ''}</div>
          </div>`;
        }).join('')}</div>`;
      } catch (error) { listHost.innerHTML = `<div class="adm-error">${esc(error.message)}</div>`; }
    };
    contentEl.querySelector('[data-rec-tabs]').addEventListener('click', (event) => {
      const tab = event.target.closest('[data-rec-status]');
      if (!tab) return;
      contentEl.querySelectorAll('[data-rec-status]').forEach((b) => b.classList.toggle('is-active', b === tab));
      load(tab.dataset.recStatus);
    });
    listHost.addEventListener('click', async (event) => {
      const btn = event.target.closest('[data-rec-review]');
      if (!btn) return;
      setBusy(btn, true);
      try {
        await api.post(`/api/admin/ai/recommendations/${btn.dataset.recId}/review`, { status: btn.dataset.recReview });
        toast(btn.dataset.recReview === 'approved' ? 'پیشنهاد تأیید شد.' : 'پیشنهاد رد شد.', 'success');
        const activeStatus = contentEl.querySelector('[data-rec-status].is-active')?.dataset.recStatus || 'pending';
        await load(activeStatus);
      } catch (error) { toast(error.message, 'error'); setBusy(btn, false); }
    });
    load(status);
  }

  renderActive();
}
