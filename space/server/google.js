import { dbGet, dbRun, getSetting, nowIso } from './db.js';
import { GOOGLE_SCOPES } from './config.js';
import { decryptSecret, encryptSecret, HttpError, randomToken, siteUrl } from './security.js';

const CONNECTIONS = ['gsc', 'ga4'];

export async function getGoogleClientConfig(req = null) {
  const config = (await getSetting('integrations.config', null)) || {};
  const clientId = config.googleClientId || process.env.GOOGLE_CLIENT_ID || '';
  const storedSecret = config.googleClientSecretEnc ? await decryptSecret(config.googleClientSecretEnc) : '';
  const clientSecret = storedSecret || process.env.GOOGLE_CLIENT_SECRET || '';
  const base = req ? siteUrl(req) : (process.env.SITE_URL || '').replace(/\/+$/, '');
  const redirectUri = base ? `${base}/api/admin/integrations/google/callback` : '';
  return {
    clientId,
    clientSecret,
    redirectUri,
    configured: Boolean(clientId && clientSecret && redirectUri)
  };
}

export async function getGoogleStatus(req = null) {
  const config = await getGoogleClientConfig(req);
  const connections = {};
  for (const service of CONNECTIONS) {
    const row = await dbGet('SELECT * FROM google_connections WHERE service = ? LIMIT 1', [service]);
    connections[service] = row ? {
      connected: Boolean(row.refresh_token_enc || row.access_token_enc),
      accountEmail: row.account_email || '',
      resourceId: row.resource_id || '',
      resourceName: row.resource_name || '',
      resources: (() => { try { return JSON.parse(row.resources_json || '[]'); } catch { return []; } })(),
      connectedAt: row.connected_at || null,
      updatedAt: row.updated_at || null
    } : {
      connected: false,
      accountEmail: '',
      resourceId: '',
      resourceName: '',
      resources: [],
      connectedAt: null,
      updatedAt: null
    };
  }
  return {
    configured: config.configured,
    clientIdPresent: Boolean(config.clientId),
    clientSecretPresent: Boolean(config.clientSecret),
    redirectUri: config.redirectUri,
    gsc: connections.gsc,
    ga4: connections.ga4
  };
}

export async function createGoogleAuthUrl(req, service, user) {
  if (!GOOGLE_SCOPES[service]) throw new HttpError(400, 'سرویس گوگل نامعتبر است.');
  const config = await getGoogleClientConfig(req);
  if (!config.configured) {
    throw new HttpError(400, 'ابتدا Client ID و Client Secret گوگل را در بخش تنظیمات اتصال ذخیره کنید.');
  }
  const state = randomToken(24);
  const now = nowIso();
  await dbRun('DELETE FROM oauth_states WHERE expires_at <= ?', [now]);
  await dbRun(
    'INSERT INTO oauth_states (state, user_id, service, expires_at, created_at) VALUES (?, ?, ?, ?, ?)',
    [state, user.id, service, new Date(Date.now() + 10 * 60 * 1000).toISOString(), now]
  );
  const params = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: 'code',
    scope: GOOGLE_SCOPES[service].join(' '),
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

async function exchangeGoogleCode(code, redirectUri, req = null) {
  const config = await getGoogleClientConfig(req);
  const body = new URLSearchParams({
    code,
    client_id: config.clientId,
    client_secret: config.clientSecret,
    redirect_uri: redirectUri,
    grant_type: 'authorization_code'
  });
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new HttpError(502, `تبادل کد ورود گوگل ناموفق بود: ${String(data?.error_description || data?.error || response.status).slice(0, 200)}`);
  }
  return data;
}

async function fetchGoogleEmail(accessToken) {
  try {
    const response = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` }
    });
    if (!response.ok) return '';
    const data = await response.json();
    return data.email || '';
  } catch {
    return '';
  }
}

async function googleGet(accessToken, url) {
  const response = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new HttpError(502, `دریافت اطلاعات از گوگل ناموفق بود: ${String(data?.error?.message || response.status).slice(0, 220)}`);
  }
  return data;
}

export async function listGscSites(accessToken) {
  const data = await googleGet(accessToken, 'https://www.googleapis.com/webmasters/v3/sites');
  return (data.siteEntry || []).map((site) => ({
    id: site.siteUrl,
    name: site.siteUrl,
    permissionLevel: site.permissionLevel || ''
  }));
}

export async function listGa4Properties(accessToken) {
  const data = await googleGet(accessToken, 'https://analyticsadmin.googleapis.com/v1beta/accountSummaries?pageSize=200');
  const resources = [];
  for (const account of data.accountSummaries || []) {
    for (const property of account.propertySummaries || []) {
      resources.push({
        id: property.property,
        name: `${account.displayName || account.account || 'Account'} — ${property.displayName || property.property}`
      });
    }
  }
  return resources;
}

export async function handleGoogleCallback(code, state, req = null) {
  if (!code || !state) throw new HttpError(400, 'پارامترهای بازگشت گوگل ناقص است.');
  const stateRow = await dbGet('SELECT * FROM oauth_states WHERE state = ? LIMIT 1', [state]);
  if (!stateRow || stateRow.expires_at <= nowIso()) {
    throw new HttpError(400, 'درخواست اتصال گوگل منقضی یا نامعتبر است. دوباره تلاش کنید.');
  }
  await dbRun('DELETE FROM oauth_states WHERE state = ?', [state]);

  const service = stateRow.service;
  if (!GOOGLE_SCOPES[service]) throw new HttpError(400, 'سرویس گوگل نامعتبر است.');
  const config = await getGoogleClientConfig(req);
  const tokens = await exchangeGoogleCode(code, config.redirectUri, req);
  const email = await fetchGoogleEmail(tokens.access_token);
  const accessTokenEnc = await encryptSecret(tokens.access_token || '');
  const refreshTokenEnc = tokens.refresh_token ? await encryptSecret(tokens.refresh_token) : '';
  const expiresAt = new Date(Date.now() + Number(tokens.expires_in || 3600) * 1000).toISOString();

  let resources = [];
  let resourceError = '';
  try {
    resources = service === 'gsc' ? await listGscSites(tokens.access_token) : await listGa4Properties(tokens.access_token);
  } catch (error) {
    resourceError = error.message;
  }

  const existing = await dbGet('SELECT * FROM google_connections WHERE service = ? LIMIT 1', [service]);
  const savedConfig = (await getSetting('integrations.config', null)) || {};
  const preferred = service === 'gsc' ? savedConfig.gscSiteUrl : savedConfig.ga4PropertyId;
  const chosen = resources.find((r) => r.id === preferred) || resources[0] || null;

  if (existing) {
    await dbRun(
      `UPDATE google_connections SET access_token_enc = ?, refresh_token_enc = COALESCE(NULLIF(?, ''), refresh_token_enc),
        token_expires_at = ?, scope = ?, account_email = ?, resource_id = ?, resource_name = ?, resources_json = ?,
        connected_by = ?, connected_at = ?, updated_at = ? WHERE service = ?`,
      [
        accessTokenEnc, refreshTokenEnc, expiresAt, tokens.scope || GOOGLE_SCOPES[service].join(' '),
        email, chosen?.id || '', chosen?.name || '', JSON.stringify(resources),
        stateRow.user_id, nowIso(), nowIso(), service
      ]
    );
  } else {
    await dbRun(
      `INSERT INTO google_connections (service, access_token_enc, refresh_token_enc, token_expires_at, scope, account_email,
        resource_id, resource_name, resources_json, connected_by, connected_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        service, accessTokenEnc, refreshTokenEnc, expiresAt, tokens.scope || GOOGLE_SCOPES[service].join(' '),
        email, chosen?.id || '', chosen?.name || '', JSON.stringify(resources),
        stateRow.user_id, nowIso(), nowIso()
      ]
    );
  }

  return { service, userId: Number(stateRow.user_id), resourceCount: resources.length, resourceError, resourceName: chosen?.name || '' };
}

export async function refreshGoogleAccessToken(service) {
  const connection = await dbGet('SELECT * FROM google_connections WHERE service = ? LIMIT 1', [service]);
  if (!connection) throw new HttpError(400, 'ابتدا حساب گوگل را متصل کنید.');
  const existingAccess = await decryptSecret(connection.access_token_enc);
  const expiresAt = connection.token_expires_at ? new Date(connection.token_expires_at).getTime() : 0;
  if (existingAccess && expiresAt > Date.now() + 60_000) return existingAccess;

  const refreshToken = await decryptSecret(connection.refresh_token_enc);
  if (!refreshToken) throw new HttpError(400, 'توکن تازه‌سازی گوگل موجود نیست؛ اتصال را دوباره برقرار کنید.');
  const config = await getGoogleClientConfig();
  if (!config.clientId || !config.clientSecret) throw new HttpError(400, 'تنظیمات OAuth گوگل کامل نیست.');

  const body = new URLSearchParams({
    client_id: config.clientId,
    client_secret: config.clientSecret,
    refresh_token: refreshToken,
    grant_type: 'refresh_token'
  });
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    await dbRun('UPDATE google_connections SET updated_at = ? WHERE service = ?', [nowIso(), service]);
    throw new HttpError(502, `تازه‌سازی دسترسی گوگل ناموفق بود: ${String(data?.error_description || data?.error || response.status).slice(0, 200)}`);
  }
  const accessToken = data.access_token;
  const accessTokenEnc = await encryptSecret(accessToken);
  const newExpiresAt = new Date(Date.now() + Number(data.expires_in || 3600) * 1000).toISOString();
  await dbRun(
    'UPDATE google_connections SET access_token_enc = ?, token_expires_at = ?, updated_at = ? WHERE service = ?',
    [accessTokenEnc, newExpiresAt, nowIso(), service]
  );
  return accessToken;
}

export async function setGoogleResource(service, resourceId) {
  const connection = await dbGet('SELECT * FROM google_connections WHERE service = ? LIMIT 1', [service]);
  if (!connection) throw new HttpError(400, 'ابتدا حساب گوگل را متصل کنید.');
  let resources = [];
  try { resources = JSON.parse(connection.resources_json || '[]'); } catch { resources = []; }
  const selected = resources.find((resource) => resource.id === resourceId);
  if (!selected) throw new HttpError(400, 'منبع انتخاب‌شده در فهرست حساب متصل پیدا نشد.');
  await dbRun(
    'UPDATE google_connections SET resource_id = ?, resource_name = ?, updated_at = ? WHERE service = ?',
    [selected.id, selected.name, nowIso(), service]
  );
  return selected;
}

export async function disconnectGoogle(service) {
  await dbRun('DELETE FROM google_connections WHERE service = ?', [service]);
}

async function googleApi(service, url, options = {}) {
  let accessToken = await refreshGoogleAccessToken(service);
  const call = (token) => fetch(url, {
    ...options,
    headers: {
      ...(options.headers || {}),
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    }
  });
  let response = await call(accessToken);
  if (response.status === 401) {
    // Force a refresh once.
    await dbRun('UPDATE google_connections SET token_expires_at = ? WHERE service = ?', [new Date(0).toISOString(), service]);
    accessToken = await refreshGoogleAccessToken(service);
    response = await call(accessToken);
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const message = data?.error?.message || data?.error_description || `HTTP ${response.status}`;
    throw new HttpError(502, `Google API: ${String(message).slice(0, 240)}`);
  }
  return data;
}

function dateString(date) {
  return date.toISOString().slice(0, 10);
}

export async function getGscPerformance({ days = 28 } = {}) {
  const connection = await dbGet("SELECT * FROM google_connections WHERE service = 'gsc' LIMIT 1");
  if (!connection || !connection.resource_id) return { connected: false, needsProperty: Boolean(connection) };
  const end = new Date();
  end.setUTCDate(end.getUTCDate() - 2);
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - (days - 1));
  const prevEnd = new Date(start);
  prevEnd.setUTCDate(prevEnd.getUTCDate() - 1);
  const prevStart = new Date(prevEnd);
  prevStart.setUTCDate(prevStart.getUTCDate() - (days - 1));

  const endpoint = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(connection.resource_id)}/searchAnalytics/query`;
  const query = async (body) => googleApi('gsc', endpoint, { method: 'POST', body: JSON.stringify(body) });

  try {
    const [totalsRes, prevRes, trendRes, queryRes, pageRes] = await Promise.all([
      query({ startDate: dateString(start), endDate: dateString(end), rowLimit: 1 }),
      query({ startDate: dateString(prevStart), endDate: dateString(prevEnd), rowLimit: 1 }),
      query({ startDate: dateString(start), endDate: dateString(end), dimensions: ['date'], rowLimit: 1000 }),
      query({ startDate: dateString(start), endDate: dateString(end), dimensions: ['query'], rowLimit: 10 }),
      query({ startDate: dateString(start), endDate: dateString(end), dimensions: ['page'], rowLimit: 10 })
    ]);
    const normalizeRow = (row) => ({
      clicks: Number(row?.clicks || 0),
      impressions: Number(row?.impressions || 0),
      ctr: Number(row?.ctr || 0),
      position: Number(row?.position || 0)
    });
    const totalsRow = totalsRes.rows?.[0] || { clicks: 0, impressions: 0, ctr: 0, position: 0 };
    return {
      connected: true,
      siteUrl: connection.resource_id,
      resourceName: connection.resource_name || connection.resource_id,
      accountEmail: connection.account_email || '',
      range: { startDate: dateString(start), endDate: dateString(end), days },
      totals: normalizeRow(totalsRow),
      previous: normalizeRow(prevRes.rows?.[0] || { clicks: 0, impressions: 0, ctr: 0, position: 0 }),
      trend: (trendRes.rows || []).map((row) => ({ date: row.keys?.[0] || '', ...normalizeRow(row) })),
      topQueries: (queryRes.rows || []).map((row) => ({ query: row.keys?.[0] || '', ...normalizeRow(row) })),
      topPages: (pageRes.rows || []).map((row) => ({ page: row.keys?.[0] || '', ...normalizeRow(row) })),
      fetchedAt: nowIso()
    };
  } catch (error) {
    return {
      connected: true,
      siteUrl: connection.resource_id,
      resourceName: connection.resource_name || connection.resource_id,
      error: error.message,
      fetchedAt: nowIso()
    };
  }
}

export async function getGa4Performance() {
  const connection = await dbGet("SELECT * FROM google_connections WHERE service = 'ga4' LIMIT 1");
  if (!connection || !connection.resource_id) return { connected: false, needsProperty: Boolean(connection) };
  const endpoint = `https://analyticsdata.googleapis.com/v1beta/${connection.resource_id}:runReport`;
  const dateRanges = [{ startDate: '28daysAgo', endDate: 'today' }];

  try {
    const [overview, trend, pages, channels] = await Promise.all([
      googleApi('ga4', endpoint, {
        method: 'POST',
        body: JSON.stringify({
          dateRanges,
          metrics: [
            { name: 'activeUsers' }, { name: 'sessions' }, { name: 'engagedSessions' },
            { name: 'engagementRate' }, { name: 'screenPageViews' }
          ]
        })
      }),
      googleApi('ga4', endpoint, {
        method: 'POST',
        body: JSON.stringify({
          dateRanges,
          dimensions: [{ name: 'date' }],
          metrics: [{ name: 'activeUsers' }, { name: 'sessions' }],
          orderBys: [{ dimension: { dimensionName: 'date' } }],
          limit: 60
        })
      }),
      googleApi('ga4', endpoint, {
        method: 'POST',
        body: JSON.stringify({
          dateRanges,
          dimensions: [{ name: 'pagePath' }],
          metrics: [{ name: 'screenPageViews' }, { name: 'activeUsers' }],
          orderBys: [{ metric: { metricName: 'screenPageViews' }, desc: true }],
          limit: 10
        })
      }),
      googleApi('ga4', endpoint, {
        method: 'POST',
        body: JSON.stringify({
          dateRanges,
          dimensions: [{ name: 'sessionDefaultChannelGroup' }],
          metrics: [{ name: 'sessions' }],
          orderBys: [{ metric: { metricName: 'sessions' }, desc: true }],
          limit: 10
        })
      })
    ]);

    const metricValue = (row, index) => Number(row?.metricValues?.[index]?.value || 0);
    const dimensionValue = (row, index) => row?.dimensionValues?.[index]?.value || '';
    const overviewRow = overview.rows?.[0];
    const totalUsers = metricValue(overviewRow, 0);
    const sessions = metricValue(overviewRow, 1);
    const engagedSessions = metricValue(overviewRow, 2);
    const engagementRate = metricValue(overviewRow, 3);
    const pageViews = metricValue(overviewRow, 4);

    return {
      connected: true,
      propertyId: connection.resource_id,
      resourceName: connection.resource_name || connection.resource_id,
      accountEmail: connection.account_email || '',
      range: { label: '۲۸ روز گذشته' },
      totals: { activeUsers: totalUsers, sessions, engagedSessions, engagementRate, pageViews },
      trend: (trend.rows || []).map((row) => ({
        date: dimensionValue(row, 0),
        activeUsers: metricValue(row, 0),
        sessions: metricValue(row, 1)
      })),
      topPages: (pages.rows || []).map((row) => ({
        page: dimensionValue(row, 0),
        pageViews: metricValue(row, 0),
        activeUsers: metricValue(row, 1)
      })),
      channels: (channels.rows || []).map((row) => ({
        channel: dimensionValue(row, 0),
        sessions: metricValue(row, 0)
      })),
      fetchedAt: nowIso()
    };
  } catch (error) {
    return {
      connected: true,
      propertyId: connection.resource_id,
      resourceName: connection.resource_name || connection.resource_id,
      error: error.message,
      fetchedAt: nowIso()
    };
  }
}
