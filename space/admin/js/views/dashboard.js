import { api } from '../api.js';
import { badge, dt, esc, icon, renderAudit, sparkline, statusBadge, PRIORITY_LABELS, PRIORITY_BADGES, RESERVATION_STATUS_LABELS, RESERVATION_STATUS_BADGES, RESERVATION_TYPE_LABELS } from '../ui.js';

const fmt = (value, digits = 0) => {
  const n = Number(value || 0);
  return n.toLocaleString('fa-IR', { maximumFractionDigits: digits, minimumFractionDigits: digits });
};
const pct = (value) => `${(Number(value || 0) * 100).toLocaleString('fa-IR', { maximumFractionDigits: 2 })}٪`;

export function renderGscPerformance(gsc, { compact = false } = {}) {
  if (!gsc || !gsc.connected) {
    return `<div class="empty" style="padding:22px 14px"><div class="empty__icon">${icon('search')}</div><h3>Search Console متصل نیست</h3><p>برای نمایش کلیک‌ها، نمایش‌ها و کوئری‌های واقعی گوگل، حساب گوگل را متصل کنید.</p><a class="btn btn--soft btn--sm" href="#/integrations">اتصال Search Console</a></div>`;
  }
  if (gsc.error) {
    return `<div class="adm-error">${esc(gsc.error)}</div><p class="serp-note">ممکن است دسترسی گوگل منقضی شده باشد؛ از بخش اتصالات گوگل اتصال را دوباره برقرار کنید.</p>`;
  }
  const totals = gsc.totals || {};
  const prev = gsc.previous || {};
  const clickDelta = Number(prev.clicks || 0) > 0 ? ((Number(totals.clicks || 0) - Number(prev.clicks || 0)) / Number(prev.clicks || 0)) * 100 : null;
  const queries = (gsc.topQueries || []).slice(0, compact ? 5 : 10);
  const pages = (gsc.topPages || []).slice(0, compact ? 3 : 10);
  return `<div class="stack">
    <div class="row row--between">
      <span class="small muted">${esc(gsc.resourceName || gsc.siteUrl || '')}</span>
      <span class="small faint">${esc(gsc.range?.startDate || '')} تا ${esc(gsc.range?.endDate || '')}</span>
    </div>
    <div class="performance-grid">
      <div class="perf-stat"><span>کلیک‌ها</span><strong>${fmt(totals.clicks)}</strong>${clickDelta !== null ? `<small class="faint">${clickDelta >= 0 ? '▲' : '▼'} ${fmt(Math.abs(clickDelta), 1)}٪ نسبت به دوره قبل</small>` : ''}</div>
      <div class="perf-stat"><span>نمایش‌ها</span><strong>${fmt(totals.impressions)}</strong></div>
      <div class="perf-stat"><span>نرخ کلیک (CTR)</span><strong>${pct(totals.ctr)}</strong></div>
      <div class="perf-stat"><span>میانگین جایگاه</span><strong>${fmt(totals.position, 1)}</strong></div>
    </div>
    ${sparkline((gsc.trend || []).map((d) => d.clicks))}
    <div class="${compact ? 'grid-2' : 'grid-2'}">
      <div>
        <h4 class="small" style="margin:0 0 5px">کوئری‌های برتر</h4>
        ${queries.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>کوئری</th><th>کلیک</th><th>نمایش</th></tr></thead><tbody>${queries.map((q) => `<tr><td>${esc(q.query)}</td><td>${fmt(q.clicks)}</td><td>${fmt(q.impressions)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="small faint">داده‌ای برای این بازه ثبت نشده است.</p>'}
      </div>
      <div>
        <h4 class="small" style="margin:0 0 5px">صفحات برتر</h4>
        ${pages.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>صفحه</th><th>کلیک</th><th>نمایش</th></tr></thead><tbody>${pages.map((p) => `<tr><td class="mono" style="max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(p.page)}</td><td>${fmt(p.clicks)}</td><td>${fmt(p.impressions)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="small faint">داده‌ای ثبت نشده است.</p>'}
      </div>
    </div>
    <p class="serp-note">داده‌ها مستقیم از Google Search Console و برای بازه ۲۸ روزه اخیر (با تأخیر معمول داده گوگل) دریافت شده‌اند.</p>
  </div>`;
}

export function renderGa4Performance(ga4, { compact = false } = {}) {
  if (!ga4 || !ga4.connected) {
    return `<div class="empty" style="padding:22px 14px"><div class="empty__icon">${icon('spark')}</div><h3>Google Analytics متصل نیست</h3><p>برای مشاهده بازدیدکنندگان، منابع ترافیک و صفحات محبوب، GA4 را متصل کنید.</p><a class="btn btn--soft btn--sm" href="#/integrations">اتصال Google Analytics</a></div>`;
  }
  if (ga4.error) return `<div class="adm-error">${esc(ga4.error)}</div>`;
  const totals = ga4.totals || {};
  const pages = (ga4.topPages || []).slice(0, compact ? 4 : 10);
  const channels = (ga4.channels || []).slice(0, compact ? 4 : 10);
  return `<div class="stack">
    <div class="row row--between">
      <span class="small muted">${esc(ga4.resourceName || ga4.propertyId || '')}</span>
      <span class="small faint">${esc(ga4.range?.label || '۲۸ روز گذشته')}</span>
    </div>
    <div class="performance-grid">
      <div class="perf-stat"><span>کاربران فعال</span><strong>${fmt(totals.activeUsers)}</strong></div>
      <div class="perf-stat"><span>نشست‌ها</span><strong>${fmt(totals.sessions)}</strong></div>
      <div class="perf-stat"><span>نرخ تعامل</span><strong>${pct(totals.engagementRate)}</strong></div>
      <div class="perf-stat"><span>بازدید صفحه</span><strong>${fmt(totals.pageViews)}</strong></div>
    </div>
    ${sparkline((ga4.trend || []).map((d) => d.sessions))}
    <div class="grid-2">
      <div>
        <h4 class="small" style="margin:0 0 5px">صفحات محبوب</h4>
        ${pages.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>صفحه</th><th>بازدید</th><th>کاربر</th></tr></thead><tbody>${pages.map((p) => `<tr><td class="mono" style="max-width:190px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(p.page)}</td><td>${fmt(p.pageViews)}</td><td>${fmt(p.activeUsers)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="small faint">داده‌ای ثبت نشده است.</p>'}
      </div>
      <div>
        <h4 class="small" style="margin:0 0 5px">منابع ترافیک</h4>
        ${channels.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>منبع</th><th>نشست</th></tr></thead><tbody>${channels.map((c) => `<tr><td>${esc(c.channel)}</td><td>${fmt(c.sessions)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="small faint">داده‌ای ثبت نشده است.</p>'}
      </div>
    </div>
    <p class="serp-note">داده‌ها مستقیم از Google Analytics 4 برای ۲۸ روز گذشته دریافت شده‌اند.</p>
  </div>`;
}

export async function renderDashboard(ctx) {
  const data = await api.get('/api/admin/dashboard');
  const { counts, contentByStatus, seo, performance, recommendations, notifications } = data;

  const maxStatus = Math.max(1, ...['page', 'post'].flatMap((type) => ['draft', 'published', 'scheduled'].map((status) => Number(contentByStatus[type][status] || 0))));
  const barChart = `<div class="bar-chart" role="img" aria-label="نمودار وضعیت محتوای سایت">
    ${['page', 'post'].map((type) => {
      const label = type === 'page' ? 'صفحات' : 'مقالات';
      return `<div class="bar-chart__col"><div class="bar-chart__bars">
        ${['published', 'draft', 'scheduled'].map((status) => {
          const value = Number(contentByStatus[type][status] || 0);
          return `<span class="bar-chart__bar bar-chart__bar--${status}" style="height:${Math.max(4, Math.round((value / maxStatus) * 100))}%" title="${status}: ${value}"></span>`;
        }).join('')}
      </div><span class="bar-chart__label">${label}</span></div>`;
    }).join('')}
  </div>
  <div class="bar-legend"><span><i style="background:var(--ink)"></i>منتشرشده</span><span><i style="background:rgba(26,23,21,.22)"></i>پیش‌نویس</span><span><i style="background:var(--orange)"></i>زمان‌بندی‌شده</span></div>`;

  const notificationsHtml = notifications.length ? `<div class="notice-list">${notifications.map((n) => `<div class="notice-item notice-item--${esc(n.type)}"><span class="notice-item__dot"></span><div><strong>${esc(n.title)}</strong><p>${esc(n.text)} <a href="${esc(n.link)}">مشاهده</a></p></div></div>`).join('')}</div>` : `<div class="empty"><div class="empty__icon">${icon('check')}</div><h3>همه‌چیز مرتب است</h3><p>در حال حاضر اعلان مهمی وجود ندارد.</p></div>`;

  const changesHtml = data.recentChanges.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>عنوان</th><th>نوع</th><th>وضعیت</th><th>آخرین تغییر</th><th></th></tr></thead><tbody>${data.recentChanges.map((item) => `<tr>
    <td><span class="cell-title">${esc(item.title)}</span><span class="cell-sub">${esc(item.updatedBy || '')}</span></td>
    <td>${item.type === 'post' ? 'مقاله' : item.template === 'home' ? 'صفحه اصلی' : 'صفحه'}</td>
    <td>${statusBadge(item.status)}</td>
    <td class="small muted nowrap">${esc(dt(item.updatedAt))}</td>
    <td><a class="btn btn--ghost btn--sm" href="#/${item.type === 'post' ? 'blog' : 'pages'}/edit/${item.id}">${icon('edit')} ویرایش</a></td>
  </tr>`).join('')}</tbody></table></div>` : `<div class="empty"><div class="empty__icon">${icon('pages')}</div><h3>هنوز تغییری ثبت نشده است</h3></div>`;

  const recsHtml = recommendations.length ? recommendations.map((rec) => {
    const payload = rec.payload || {};
    return `<div class="rec-card">
      <div class="rec-card__meta">${badge('پیشنهاد هوش مصنوعی', 'orange')}${payload.priority ? badge(PRIORITY_LABELS[payload.priority] || payload.priority, PRIORITY_BADGES[payload.priority] || 'muted') : ''}<span class="small faint">${esc(rec.entityTitle || '')}</span></div>
      <p class="rec-card__title">${esc((payload.problem || 'پیشنهاد بهبود محتوا').slice(0, 130))}</p>
      ${payload.suggestion ? `<p>${esc(payload.suggestion.slice(0, 180))}</p>` : ''}
    </div>`;
  }).join('') + `<a class="btn btn--soft btn--sm" style="margin-top:8px" href="#/ai?tool=recommendations">بازبینی همه پیشنهادها</a>` : `<div class="empty" style="padding:20px 12px"><div class="empty__icon">${icon('ai')}</div><h3>پیشنهاد بازی نیست</h3><p>در بخش دستیار هوش مصنوعی یک صفحه را تحلیل کنید تا پیشنهادها اینجا ثبت شوند.</p><a class="btn btn--soft btn--sm" href="#/ai?tool=analyze">تحلیل یک صفحه</a></div>`;

  const reservationsHtml = data.recentReservations.length ? `<div class="stack-sm">${data.recentReservations.map((r) => `<div class="rec-card"><div class="rec-card__meta">${badge(RESERVATION_STATUS_LABELS[r.status] || r.status, RESERVATION_STATUS_BADGES[r.status] || 'muted')}<span class="small faint">${esc(dt(r.start_at))}</span></div><p class="rec-card__title">${esc(r.customer_name)} — ${esc(RESERVATION_TYPE_LABELS[r.type] || r.type)}</p><p>${esc(r.phone || r.email || '')}</p></div>`).join('')}</div>` : `<div class="empty" style="padding:18px 12px"><div class="empty__icon">${icon('calendar')}</div><h3>هنوز رزروی ثبت نشده</h3><p>درخواست‌های رزرو از اینستاگرام یا تلفن را اینجا ثبت و پیگیری کنید.</p><a class="btn btn--soft btn--sm" href="#/reservations">مدیریت رزروها</a></div>`;

  ctx.root.innerHTML = `<div class="page-head">
      <div><h1 class="page-head__title">سلام ${esc(ctx.state.user.name.split(' ')[0] || '')} 👋</h1><p class="page-head__text">این نمای کلی از وضعیت واقعی سایت، محتوا، سئو و ابزارهای متصل است.</p></div>
      <div class="page-actions"><a class="btn btn--soft btn--sm" href="#/pages/new">${icon('plus')} صفحه جدید</a><a class="btn btn--primary btn--sm" href="#/blog/new">${icon('edit')} مقاله جدید</a></div>
    </div>

    <div class="kpi-grid">
      <div class="kpi"><div class="kpi__icon">${icon('pages')}</div><div><p class="kpi__label">صفحات منتشرشده</p><p class="kpi__value">${esc(counts.pagesPublished)}</p><p class="kpi__note">${esc(counts.pagesDraft)} پیش‌نویس · ${esc(counts.pagesScheduled)} زمان‌بندی‌شده</p></div></div>
      <div class="kpi"><div class="kpi__icon">${icon('blog')}</div><div><p class="kpi__label">مقالات منتشرشده</p><p class="kpi__value">${esc(counts.postsPublished)}</p><p class="kpi__note">${esc(counts.postsDraft)} پیش‌نویس · ${esc(counts.postsScheduled)} زمان‌بندی‌شده</p></div></div>
      <div class="kpi"><div class="kpi__icon">${icon('seo')}</div><div><p class="kpi__label">پوشش بررسی‌های سئو</p><p class="kpi__value">${esc(seo.summary.healthPercent)}٪</p><p class="kpi__note">${esc(seo.summary.issues.critical)} بحرانی · ${esc(seo.summary.issues.warning)} هشدار</p></div></div>
      <div class="kpi"><div class="kpi__icon">${icon('calendar')}</div><div><p class="kpi__label">رزروهای در انتظار</p><p class="kpi__value">${esc(data.pendingReservations)}</p><p class="kpi__note">از ${esc(data.recentReservations.length)} رزرو اخیر</p></div></div>
    </div>

    <div class="dash-grid">
      <div class="dash-col">
        <section class="card">
          <div class="card__head"><div><h2>عملکرد جستجوی گوگل</h2><p>Google Search Console — داده واقعی در صورت اتصال</p></div><a class="btn btn--ghost btn--sm" href="#/integrations">${icon('plug')} مدیریت اتصال</a></div>
          <div class="card__body">${renderGscPerformance(performance.gsc, { compact: true })}</div>
        </section>

        <section class="card">
          <div class="card__head"><div><h2>ترافیک سایت</h2><p>Google Analytics 4 — داده واقعی در صورت اتصال</p></div><a class="btn btn--ghost btn--sm" href="#/integrations">${icon('plug')} مدیریت اتصال</a></div>
          <div class="card__body">${renderGa4Performance(performance.ga4, { compact: true })}</div>
        </section>

        <section class="card">
          <div class="card__head"><div><h2>ترکیب محتوای سایت</h2><p>تعداد صفحات و مقالات بر اساس وضعیت انتشار</p></div></div>
          <div class="card__body">${barChart}</div>
        </section>

        <section class="card">
          <div class="card__head"><div><h2>آخرین تغییرات محتوا</h2><p>بر اساس آخرین ویرایش‌های ثبت‌شده</p></div><a class="btn btn--ghost btn--sm" href="#/pages">همه صفحات</a></div>
          <div class="card__body card__body--flush">${changesHtml}</div>
        </section>
      </div>

      <div class="dash-col">
        <section class="card">
          <div class="card__head"><h2>اعلان‌های مهم</h2></div>
          <div class="card__body">${notificationsHtml}</div>
        </section>

        <section class="card">
          <div class="card__head"><div><h2>پیشنهادهای هوش مصنوعی</h2><p>${esc(data.recommendationCounts.pending || 0)} مورد در انتظار بررسی</p></div></div>
          <div class="card__body">${recsHtml}</div>
        </section>

        <section class="card">
          <div class="card__head"><div><h2>رزروهای اخیر</h2><p>آخرین درخواست‌های ثبت‌شده در سامانه</p></div><a class="btn btn--ghost btn--sm" href="#/reservations">مدیریت</a></div>
          <div class="card__body">${reservationsHtml}</div>
        </section>

        <section class="card">
          <div class="card__head"><div><h2>ممیزی سئو</h2><p>بررسی‌های فنی و ساختاری واقعی</p></div><a class="btn btn--ghost btn--sm" href="#/seo">جزئیات</a></div>
          <div class="card__body">${seo.topIssues.length ? `<div class="issue-list">${seo.topIssues.slice(0, 4).map((issue) => `<details class="issue"><summary>${badge(issue.severity === 'critical' ? 'بحرانی' : issue.severity === 'warning' ? 'هشدار' : 'اطلاع', issue.severity === 'critical' ? 'danger' : issue.severity === 'warning' ? 'warning' : 'info')}<span class="issue__entity">${esc(issue.entityTitle || '')}</span><span>${esc(issue.message || '')}</span></summary><div class="issue__body"><p><strong>راهکار:</strong> ${esc(issue.suggestedFix || '')}</p></div></details>`).join('')}</div>` : `<div class="empty" style="padding:16px 10px"><div class="empty__icon">${icon('check')}</div><h3>ایرادی پیدا نشد</h3></div>`}</div>
        </section>

        <section class="card">
          <div class="card__head"><h2>مصرف هوش مصنوعی (۳۰ روز)</h2></div>
          <div class="card__body">
            <div class="performance-grid" style="grid-template-columns:repeat(3,minmax(0,1fr))">
              <div class="perf-stat"><span>درخواست‌ها</span><strong>${esc(fmt(data.ai.usage.calls))}</strong></div>
              <div class="perf-stat"><span>توکن‌ها</span><strong>${esc(fmt(data.ai.usage.tokens))}</strong></div>
              <div class="perf-stat"><span>خطاها</span><strong>${esc(fmt(data.ai.usage.errors))}</strong></div>
            </div>
            <p class="serp-note">${data.ai.configured ? `ارائه‌دهنده فعال: ${esc(data.ai.provider)} / ${esc(data.ai.model)}` : 'کلید API هنوز تنظیم نشده است.'} ${ctx.state.user.role === 'admin' ? '<a href="#/settings/ai" style="color:var(--orange-text);font-weight:600">تنظیمات هوش مصنوعی</a>' : ''}</p>
          </div>
        </section>
      </div>
    </div>`;
}
