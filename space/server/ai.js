import { dbRun, getSetting, nowIso } from './db.js';
import { AI_PROVIDERS, IS_PRODUCTION } from './config.js';
import { decryptSecret, HttpError, sanitizeRichHtml } from './security.js';

export function providerMeta(provider) {
  return AI_PROVIDERS[provider] || null;
}

export async function getAiRuntimeConfig({ includeSecret = false } = {}) {
  const config = (await getSetting('ai.config', null)) || {
    provider: 'nvidia',
    model: AI_PROVIDERS.nvidia.defaultModel,
    defaultLanguage: 'fa'
  };
  const provider = AI_PROVIDERS[process.env.AI_PROVIDER]
    ? process.env.AI_PROVIDER
    : AI_PROVIDERS[config.provider] ? config.provider : 'anthropic';
  const model = String(
    process.env.AI_MODEL || (provider === config.provider ? config.model : AI_PROVIDERS[provider].defaultModel) || AI_PROVIDERS[provider].defaultModel
  ).trim();
  const encryptedKey = await getSetting('ai.apiKeyEnc', '');
  const storedKey = encryptedKey ? await decryptSecret(encryptedKey) : '';
  const envKey = process.env[AI_PROVIDERS[provider].envKey] || '';
  const apiKey = storedKey || envKey;
  const keySource = storedKey ? 'settings' : envKey ? 'environment' : 'none';

  const base = {
    provider,
    model,
    defaultLanguage: config.defaultLanguage === 'en' ? 'en' : 'fa',
    hasApiKey: Boolean(apiKey),
    keySource
  };
  return includeSecret ? { ...base, apiKey } : base;
}

function repairJsonControlChars(candidate) {
  let inString = false;
  let escaped = false;
  let output = '';
  for (const ch of candidate) {
    if (inString) {
      if (escaped) { output += ch; escaped = false; continue; }
      if (ch === '\\') { output += ch; escaped = true; continue; }
      if (ch === '"') { output += ch; inString = false; continue; }
      if (ch === '\n') { output += '\\n'; continue; }
      if (ch === '\r') { output += '\\r'; continue; }
      if (ch === '\t') { output += '\\t'; continue; }
      output += ch;
    } else {
      if (ch === '"') inString = true;
      output += ch;
    }
  }
  return output;
}

function parseJsonResponse(text) {
  if (typeof text !== 'string') throw new Error('empty response');
  let cleaned = text.trim();
  const fence = cleaned.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fence) cleaned = fence[1].trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      const candidate = cleaned.slice(start, end + 1);
      try {
        return JSON.parse(candidate);
      } catch {
        return JSON.parse(repairJsonControlChars(candidate));
      }
    }
    throw new Error('invalid JSON');
  }
}

function extractJsonObject(text) {
  try {
    const parsed = parseJsonResponse(text);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  } catch {
    // fall through
  }
  throw new HttpError(502, 'پاسخ مدل هوش مصنوعی ساختار JSON معتبر نداشت. لطفاً دوباره تلاش کنید.');
}

async function logAi({ userId, provider, model, action, entityType, entityId, usage, durationMs, success, error }) {
  try {
    await dbRun(
      `INSERT INTO ai_logs (user_id, provider, model, action, entity_type, entity_id, prompt_tokens, completion_tokens, total_tokens, duration_ms, success, error, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        userId || null,
        provider,
        model,
        action,
        entityType || null,
        entityId || null,
        usage?.promptTokens ?? null,
        usage?.completionTokens ?? null,
        usage?.totalTokens ?? null,
        durationMs ?? null,
        success ? 1 : 0,
        error ? String(error).slice(0, 500) : null,
        nowIso()
      ]
    );
  } catch (logError) {
    console.error('AI log write failed:', logError.message);
  }
}

async function consumeSse(response, onEvent) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('stream unavailable');
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let boundary;
    while ((boundary = buffer.indexOf('\n\n')) !== -1) {
      const raw = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      let event = 'message';
      const dataLines = [];
      for (const line of raw.split(/\r?\n/)) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
      }
      if (!dataLines.length) continue;
      const payload = dataLines.join('\n');
      if (payload === '[DONE]') continue;
      let parsed = null;
      try { parsed = JSON.parse(payload); } catch { parsed = null; }
      onEvent(event, parsed, payload);
    }
  }
}

async function callAiOnce({
  action,
  system,
  user,
  json = false,
  maxTokens = 1800,
  temperature = 0.3,
  entityType = null,
  entityId = null,
  userId = null,
  timeoutMs = 120000
}) {
  const config = await getAiRuntimeConfig({ includeSecret: true });
  const { provider, model, apiKey } = config;
  if (!apiKey) {
    throw new HttpError(
      400,
      'کلید API هوش مصنوعی تنظیم نشده است. مدیر کل باید در بخش «تنظیمات هوش مصنوعی» کلید را ذخیره کند یا متغیر محیطی مربوطه را قرار دهد.'
    );
  }

  const startedAt = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    let text = '';
    let usage = null;
    let streamError = null;

    if (provider === 'openai' || provider === 'openrouter' || provider === 'nvidia') {
      const endpoint = provider === 'nvidia'
        ? `${(process.env.NVIDIA_BASE_URL || 'https://integrate.api.nvidia.com/v1').replace(/\/$/, '')}/chat/completions`
        : provider === 'openrouter'
          ? `${(process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1').replace(/\/$/, '')}/chat/completions`
          : `${(process.env.OPENAI_BASE_URL || process.env.OPENAI_API_BASE || 'https://api.openai.com/v1').replace(/\/$/, '')}/chat/completions`;
      const body = {
        model,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user }
        ],
        temperature,
        max_tokens: maxTokens,
        stream: true
      };
      if (provider === 'openai') body.stream_options = { include_usage: true };
      if (provider === 'nvidia') body.chat_template_kwargs = { enable_thinking: false };
      if (json && provider !== 'nvidia') body.response_format = { type: 'json_object' };
      const headers = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      };
      if (provider === 'openrouter') {
        headers['HTTP-Referer'] = process.env.SITE_URL || 'http://localhost:8080';
        headers['X-Title'] = 'FlowSee Workspace';
      }
      const response = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: controller.signal
      });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        const message = data?.error?.message || data?.message || `HTTP ${response.status}`;
        throw new HttpError(502, `سرویس ${AI_PROVIDERS[provider].label}: ${String(message).slice(0, 240)}`);
      }
      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('text/event-stream') && response.body) {
        await consumeSse(response, (_event, data) => {
          if (!data) return;
          if (data.error) streamError = data.error.message || data.error || 'stream error';
          const choice = data.choices?.[0];
          const delta = choice?.delta?.content ?? choice?.message?.content ?? '';
          if (typeof delta === 'string') text += delta;
          const u = data.usage;
          if (u) {
            usage = {
              promptTokens: Number(u.prompt_tokens ?? 0),
              completionTokens: Number(u.completion_tokens ?? 0),
              totalTokens: Number(u.total_tokens ?? 0)
            };
          }
        });
        if (streamError) throw new HttpError(502, `سرویس ${AI_PROVIDERS[provider].label}: ${String(streamError).slice(0, 240)}`);
      } else {
        const data = await response.json().catch(() => null);
        text = data?.choices?.[0]?.message?.content || '';
        const u = data?.usage;
        if (u) {
          usage = {
            promptTokens: Number(u.prompt_tokens ?? 0),
            completionTokens: Number(u.completion_tokens ?? 0),
            totalTokens: Number(u.total_tokens ?? 0)
          };
        }
      }
    } else if (provider === 'anthropic') {
      const anthropicBase = (process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com').replace(/\/$/, '');
      const response = await fetch(`${anthropicBase}/v1/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01'
        },
        body: JSON.stringify({
          model,
          max_tokens: maxTokens,
          temperature,
          system,
          messages: [{ role: 'user', content: user }],
          stream: true
        }),
        signal: controller.signal
      });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        const message = data?.error?.message || `HTTP ${response.status}`;
        throw new HttpError(502, `سرویس Anthropic: ${String(message).slice(0, 240)}`);
      }
      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('text/event-stream') && response.body) {
        let promptTokens = 0;
        let completionTokens = 0;
        await consumeSse(response, (event, data) => {
          if (!data) return;
          if (event === 'message_start') {
            promptTokens = Number(data.message?.usage?.input_tokens ?? promptTokens);
          } else if (event === 'content_block_delta') {
            if (data.delta?.type === 'text_delta' && typeof data.delta.text === 'string') text += data.delta.text;
          } else if (event === 'message_delta') {
            completionTokens = Number(data.usage?.output_tokens ?? completionTokens);
          } else if (event === 'error' || data.type === 'error') {
            streamError = data.error?.message || data.message || 'stream error';
          }
        });
        if (promptTokens || completionTokens) {
          usage = { promptTokens, completionTokens, totalTokens: promptTokens + completionTokens };
        }
        if (streamError) throw new HttpError(502, `سرویس Anthropic: ${String(streamError).slice(0, 240)}`);
      } else {
        const data = await response.json().catch(() => null);
        text = Array.isArray(data?.content)
          ? data.content.filter((part) => part.type === 'text').map((part) => part.text).join('\n')
          : '';
        const u = data?.usage;
        if (u) {
          usage = {
            promptTokens: Number(u.input_tokens ?? 0),
            completionTokens: Number(u.output_tokens ?? 0),
            totalTokens: Number(u.input_tokens ?? 0) + Number(u.output_tokens ?? 0)
          };
        }
      }
    } else if (provider === 'gemini') {
      const geminiBase = (process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/$/, '');
      const endpoint = `${geminiBase}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const generationConfig = { temperature, maxOutputTokens: maxTokens };
      if (json) generationConfig.responseMimeType = 'application/json';
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [{ text: user }] }],
          generationConfig
        }),
        signal: controller.signal
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        const message = data?.error?.message || `HTTP ${response.status}`;
        throw new HttpError(502, `سرویس Gemini: ${String(message).slice(0, 240)}`);
      }
      text = (data?.candidates?.[0]?.content?.parts || []).map((part) => part.text || '').join('');
      const u = data?.usageMetadata;
      if (u) {
        usage = {
          promptTokens: Number(u.promptTokenCount ?? 0),
          completionTokens: Number(u.candidatesTokenCount ?? 0),
          totalTokens: Number(u.totalTokenCount ?? 0)
        };
      }
    } else {
      throw new HttpError(400, 'ارائه‌دهنده هوش مصنوعی پشتیبانی نمی‌شود.');
    }

    clearTimeout(timeout);
    if (!text) throw new HttpError(502, 'پاسخ خالی از سرویس هوش مصنوعی دریافت شد.');
    const durationMs = Date.now() - startedAt;
    await logAi({ userId, provider, model, action, entityType, entityId, usage, durationMs, success: true, error: null });
    return { text, json: json ? extractJsonObject(text) : null, usage, provider, model, durationMs };
  } catch (error) {
    clearTimeout(timeout);
    const durationMs = Date.now() - startedAt;
    const message = error.name === 'AbortError' ? 'مهلت پاسخ سرویس هوش مصنوعی تمام شد.' : error.message;
    await logAi({
      userId, provider, model, action, entityType, entityId, usage: null, durationMs,
      success: false, error: message
    });
    if (error instanceof HttpError) throw error;
    throw new HttpError(502, `ارتباط با سرویس هوش مصنوعی برقرار نشد: ${String(message).slice(0, 200)}`);
  }
}

export async function callAi(options) {
  let lastError;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      return await callAiOnce(options);
    } catch (error) {
      lastError = error;
      const message = String(error?.message || '');
      const nonRetryable = error?.status === 400 || /کلید API|پشتیبانی نمی‌شود|incorrect api key|invalid|unauthorized|does not exist|مدل.*وجود ندارد|HTTP 40[13]/i.test(message);
      if (attempt === 2 || nonRetryable) throw error;
      await new Promise((resolve) => setTimeout(resolve, 900));
    }
  }
  throw lastError;
}

/* --------------------------------------------------------------------------
   Prompt builders
   -------------------------------------------------------------------------- */

const JSON_ONLY = 'فقط یک شیء JSON معتبر برگردان؛ هیچ متن اضافه، توضیح یا بلوک کد خارج از JSON ننویس.';

const ANALYST_SYSTEM = `تو یک متخصص ارشد سئوی محتوایی فارسی و انگلیسی هستی و برای تیم فلوسی کار می‌کنی.
هدف تو ارائه پیشنهادهای عملی، صادقانه و قابل اجراست؛ نه نمره‌سازی ساختگی.
هیچ آمار، حجم جستجو، رتبه یا ادعای تأییدنشده‌ای نساز. اگر داده کافی نیست، صریح بگو.
مخاطب گزارش، مدیر غیرمتخصص است؛ مشکل را ساده توضیح بده و راهکار دقیق بده.
${JSON_ONLY}`;

export async function aiAnalyzeEntity({ entity, seo, technicalIssues, language = 'fa', userId }) {
  const payload = {
    page: {
      type: entity.type,
      template: entity.template,
      title: entity.title,
      url: entity.publicPath,
      status: entity.status,
      excerpt: entity.excerpt || '',
      contentText: entity.contentText.slice(0, 9000),
      headings: entity.headings,
      seo: {
        title: seo?.title || '',
        description: seo?.description || '',
        focusKeyword: seo?.focus_keyword || '',
        secondaryKeywords: seo?.secondary_keywords || '',
        canonical: seo?.canonical_url || ''
      },
      technicalIssues: technicalIssues.map((issue) => ({
        check: issue.check,
        severity: issue.severity,
        message: issue.message
      }))
    },
    outputLanguage: language === 'en' ? 'English' : 'Persian (فارسی)'
  };

  const result = await callAi({
    action: 'seo_analysis',
    system: ANALYST_SYSTEM,
    user: `این صفحه را از نظر سئوی محتوایی تحلیل کن و خروجی را دقیقاً با این ساختار JSON بده:
{
  "summary": "خلاصه وضعیت صفحه در ۲ تا ۴ جمله، به زبان خروجی خواسته‌شده",
  "recommendations": [
    {
      "problem": "مشکل مشخصی که در این صفحه دیده‌ای",
      "why": "چرا این مشکل برای کاربر یا جستجو مهم است، به زبان ساده",
      "suggestion": "پیشنهاد بهبود مشخص",
      "priority": "high | medium | low",
      "implementation": "چطور این پیشنهاد را در همین صفحه اجرا کنیم"
    }
  ]
}
بین ۴ تا ۶ پیشنهاد بده و هر فیلد را کوتاه و مشخص بنویس. روی مسائل واقعی همین صفحه تمرکز کن و از توصیه‌های کلی یا تکراری پرهیز کن. اگر فیلد کلیدواژه اصلی خالی است یا عنوان/توضیحات با محتوا هم‌راستا نیست، حتماً بررسی کن.

اطلاعات صفحه:
${JSON.stringify(payload)}`,
    json: true,
    maxTokens: 2400,
    entityType: entity.type,
    entityId: entity.id,
    userId
  });
  const data = result.json || {};
  const recommendations = Array.isArray(data.recommendations) ? data.recommendations.slice(0, 10).map((rec) => ({
    problem: String(rec.problem || '').trim(),
    why: String(rec.why || '').trim(),
    suggestion: String(rec.suggestion || '').trim(),
    priority: ['high', 'medium', 'low'].includes(rec.priority) ? rec.priority : 'medium',
    implementation: String(rec.implementation || '').trim()
  })).filter((rec) => rec.problem && rec.suggestion) : [];

  return {
    summary: String(data.summary || '').trim(),
    recommendations,
    usage: result.usage,
    provider: result.provider,
    model: result.model,
    durationMs: result.durationMs
  };
}

export async function aiGenerateMeta({ entity, seo, language = 'fa', userId }) {
  const result = await callAi({
    action: 'meta_generation',
    system: `تو یک متخصص سئوی محتوایی و کپی‌رایتر هستی. پیشنهادهای طبیعی، انسانی و بدون اغراق می‌نوسی.
هیچ آمار یا ادعای اثبات‌نشده‌ای نساز. کلیدواژه را به‌صورت طبیعی به کار ببر و از تکرار مصنوعی پرهیز کن.
${JSON_ONLY}`,
    user: `برای این صفحه پیشنهادهای متادیتا تولید کن. زبان خروجی: ${language === 'en' ? 'English' : 'Persian (فارسی)'}.
خروجی دقیقاً این ساختار را داشته باشد:
{
  "titles": ["۳ عنوان سئو متفاوت، هر کدام حدود ۴۵ تا ۶۰ کاراکتر"],
  "descriptions": ["۳ توضیح متا متفاوت، هر کدام حدود ۱۲۰ تا ۱۶۰ کاراکتر"],
  "ogDescriptions": ["۲ توضیح برای Open Graph، کوتاه‌تر و اجتماعی‌تر"],
  "imageAlts": ["۲ متن جایگزین توصیفی برای تصویر شاخص صفحه"],
  "slugs": ["۳ پیشنهاد اسلاگ کوتاه، خوانا و بدون فاصله"]
}

اطلاعات صفحه:
${JSON.stringify({
    title: entity.title,
    type: entity.type,
    url: entity.publicPath,
    excerpt: entity.excerpt || '',
    contentText: entity.contentText.slice(0, 5000),
    currentSeo: {
      title: seo?.title || '',
      description: seo?.description || '',
      focusKeyword: seo?.focus_keyword || '',
      secondaryKeywords: seo?.secondary_keywords || ''
    }
  })}`,
    json: true,
    maxTokens: 1600,
    entityType: entity.type,
    entityId: entity.id,
    userId
  });
  const data = result.json || {};
  const cleanList = (value, max = 5, maxLength = 300) => (Array.isArray(value) ? value : [])
    .map((item) => String(item || '').trim())
    .filter(Boolean)
    .slice(0, max)
    .map((item) => item.slice(0, maxLength));

  return {
    titles: cleanList(data.titles, 4, 120),
    descriptions: cleanList(data.descriptions, 4, 300),
    ogDescriptions: cleanList(data.ogDescriptions, 3, 300),
    imageAlts: cleanList(data.imageAlts, 3, 200),
    slugs: cleanList(data.slugs, 5, 100),
    usage: result.usage,
    provider: result.provider,
    model: result.model
  };
}

export async function aiKeywordResearch({ topic, language = 'fa', userId }) {
  const result = await callAi({
    action: 'keyword_research',
    system: `تو یک استراتژیست محتوای سئو هستی. بر اساس دانش زبانی و بازار، ایده‌های کلیدواژه پیشنهاد می‌دهی؛
اما نباید هیچ عددی مثل حجم جستجو، سختی کلیدواژه، CPC یا رتبه گوگل بسازی. این‌ها تخمین کیفی هستند، نه داده تأییدشده.
کلیدواژه‌ها باید مرتبط با کسب‌وکار فضای کار اشتراکی باشند و به نیت جستجوی واقعی کاربر توجه کنند.
${JSON_ONLY}`,
    user: `موضوع یا کسب‌وکار: "${topic}"
زبان خروجی: ${language === 'en' ? 'English' : 'Persian (فارسی)'}
خروجی دقیقاً با این ساختار:
{
  "primary": ["۳ تا ۵ کلیدواژه اصلی"],
  "secondary": ["۵ تا ۸ کلیدواژه ثانویه"],
  "longTail": ["۶ تا ۱۰ کلیدواژه دنباله‌بلند"],
  "questions": ["۶ تا ۱۰ پرسش واقعی که کاربر ممکن است بپرسد"],
  "contentIdeas": [{"title": "ایده محتوا", "intent": "informational | commercial | transactional | navigational", "note": "توضیح کوتاه"}],
  "intentSummary": "خلاصه نیت جستجوی غالب و پیشنهاد تمرکز محتوایی در ۲ جمله"
}`,
    json: true,
    maxTokens: 2200,
    userId
  });
  const data = result.json || {};
  const list = (value) => (Array.isArray(value) ? value : []).map((v) => String(v || '').trim()).filter(Boolean);
  return {
    primary: list(data.primary),
    secondary: list(data.secondary),
    longTail: list(data.longTail),
    questions: list(data.questions),
    contentIdeas: (Array.isArray(data.contentIdeas) ? data.contentIdeas : []).map((idea) => ({
      title: String(idea.title || '').trim(),
      intent: String(idea.intent || 'informational').trim(),
      note: String(idea.note || '').trim()
    })).filter((idea) => idea.title),
    intentSummary: String(data.intentSummary || '').trim(),
    disclaimer: 'این موارد پیشنهادهای کیفی مبتنی بر مدل زبانی هستند؛ حجم جستجو، سختی کلیدواژه و رتبه گوگل در آن‌ها اندازه‌گیری نشده است.',
    usage: result.usage,
    provider: result.provider,
    model: result.model
  };
}

export async function aiGenerateOutline({ topic, primaryKeyword, secondaryKeywords = [], language = 'fa', audience = '', userId }) {
  const result = await callAi({
    action: 'blog_outline',
    system: `تو یک سردبیر محتوای سئو هستی. برای وبلاگ یک فضای کار اشتراکی در قزوین ساختار مقاله می‌سازی.
مقاله باید پاسخ‌محور، طبیعی و بدون آمار ساختگی باشد. هیچ آمار، نقل‌قول یا منبع جعلی نساز.
ساختار تیترها باید منطقی باشد: H1 را خود قالب صفحه می‌سازد، پس در outline فقط H2 و H3 بده.
${JSON_ONLY}`,
    user: `یک ساختار مقاله برای موضوع زیر بساز.
موضوع: ${topic}
کلیدواژه اصلی: ${primaryKeyword}
کلیدواژه‌های ثانویه: ${secondaryKeywords.join('، ') || 'ندارد'}
مخاطب: ${audience || 'فریلنسرها، تیم‌های کوچک و مشتریان یک فضای کار اشتراکی'}
زبان: ${language === 'en' ? 'English' : 'Persian (فارسی)'}
خروجی:
{
  "title": "عنوان پیشنهادی مقاله",
  "metaDescription": "توضیح متای پیشنهادی",
  "slug": "پیشنهاد اسلاگ",
  "outline": [{"heading": "تیتر H2", "level": 2, "points": ["نکته اول", "نکته دوم"]}, {"heading": "تیتر H3", "level": 3, "points": []}],
  "internalLinkSuggestions": [{"anchor": "متن لینک پیشنهادی", "reason": "چرا این لینک مفید است", "targetHint": "صفحه یا مقاله مرتبط"}]
}
Outline باید بین ۴ تا ۷ بخش H2 داشته باشد. از تکرار کلیدواژه به‌صورت مصنوعی پرهیز کن.`,
    json: true,
    maxTokens: 3200,
    userId
  });
  const data = result.json || {};
  const outline = (Array.isArray(data.outline) ? data.outline : []).map((item) => ({
    heading: String(item.heading || '').trim(),
    level: item.level === 3 ? 3 : 2,
    points: (Array.isArray(item.points) ? item.points : []).map((p) => String(p || '').trim()).filter(Boolean)
  })).filter((item) => item.heading);

  return {
    title: String(data.title || '').trim(),
    metaDescription: String(data.metaDescription || '').trim(),
    slug: String(data.slug || '').trim(),
    outline,
    internalLinkSuggestions: (Array.isArray(data.internalLinkSuggestions) ? data.internalLinkSuggestions : []).map((item) => ({
      anchor: String(item.anchor || '').trim(),
      reason: String(item.reason || '').trim(),
      targetHint: String(item.targetHint || '').trim()
    })).filter((item) => item.anchor),
    usage: result.usage,
    provider: result.provider,
    model: result.model
  };
}

export async function aiGenerateArticle({ topic, primaryKeyword, secondaryKeywords = [], language = 'fa', outline, audience = '', internalNotes = '', userId }) {
  const result = await callAi({
    action: 'blog_article',
    system: `تو یک نویسنده حرفه‌ای محتوای سئو هستی که برای فلوسی (فضای کار اشتراکی در قزوین) می‌نویسد.
مقاله باید انسانی، دقیق، کاربردی و بدون کلیشه باشد.
قواعد مهم:
- فقط از تگ‌های HTML مجاز استفاده کن: <h2>، <h3>، <p>، <ul>، <ol>، <li>، <blockquote>، <strong>، <em>، <a href="...">.
- هرگز <h1> تولید نکن؛ قالب صفحه عنوان مقاله را به‌صورت H1 نمایش می‌دهد.
- آمار، رقم، نقل‌قول، مطالعه یا منبع جعلی نساز. اگر داده تأییدشده‌ای نداری، کیفی و صادقانه بنویس.
- کلیدواژه اصلی را طبیعی به کار ببر و از تکرار مصنوعی پرهیز کن.
- لینک داخلی فقط به مسیرهای پیشنهادی معتبر بده و اگر مقصد را نمی‌دانی، از لینک ساختگی پرهیز کن.
- در پایان یک بخش پرسش‌های متداول کوتاه با H2 و پرسش‌ها با H3 اضافه کن.
- طول کل مقاله بین ۹۰۰ تا ۱۴۰۰ کلمه باشد؛ از پرگویی و تکرار بپرهیز.
${JSON_ONLY}`,
    user: `مقاله کامل را بر اساس این ساختار بنویس.
موضوع: ${topic}
کلیدواژه اصلی: ${primaryKeyword}
کلیدواژه‌های ثانویه: ${secondaryKeywords.join('، ') || 'ندارد'}
زبان: ${language === 'en' ? 'English' : 'Persian (فارسی)'}
مخاطب: ${audience || 'فریلنسرها، تیم‌های کوچک و کاربران فضای کار اشتراکی'}
ساختار تأییدشده:
${JSON.stringify(outline)}
نکات تکمیلی مدیر: ${internalNotes || 'ندارد'}

خروجی:
{
  "title": "عنوان نهایی",
  "excerpt": "خلاصه ۱ تا ۲ جمله‌ای",
  "html": "محتوای کامل مقاله با تگ‌های مجاز و بدون H1",
  "seoTitle": "عنوان سئوی پیشنهادی",
  "metaDescription": "توضیح متای پیشنهادی",
  "slug": "اسلاگ پیشنهادی",
  "imageAlt": "متن جایگزین پیشنهادی برای تصویر شاخص",
  "internalLinkSuggestions": [{"anchor": "متن لینک", "reason": "دلیل", "targetHint": "مقصد"}]
}`,
    json: true,
    maxTokens: 7500,
    temperature: 0.45,
    timeoutMs: 180000,
    userId
  });
  const data = result.json || {};
  return {
    title: String(data.title || '').trim(),
    excerpt: String(data.excerpt || '').trim(),
    html: sanitizeRichHtml(data.html || ''),
    seoTitle: String(data.seoTitle || '').trim(),
    metaDescription: String(data.metaDescription || '').trim(),
    slug: String(data.slug || '').trim(),
    imageAlt: String(data.imageAlt || '').trim(),
    internalLinkSuggestions: (Array.isArray(data.internalLinkSuggestions) ? data.internalLinkSuggestions : []).map((item) => ({
      anchor: String(item.anchor || '').trim(),
      reason: String(item.reason || '').trim(),
      targetHint: String(item.targetHint || '').trim()
    })).filter((item) => item.anchor),
    usage: result.usage,
    provider: result.provider,
    model: result.model
  };
}

const OPTIMIZE_INSTRUCTIONS = {
  rewrite: 'متن را روان‌تر، انسانی‌تر و خواناتر بازنویسی کن؛ معنا و واقعیت‌ها را تغییر نده و ادعای جدید نساز.',
  readability: 'خوانایی متن را برای مخاطب فارسی/انگلیسی بهتر کن: جمله‌های کوتاه‌تر، پاراگراف‌های منظم‌تر و انتقال واضح‌تر؛ بدون افزودن ادعای جدید.',
  headings: 'تیترهای H2 و H3 را دقیق‌تر، جستجوپذیرتر و متناسب با محتوا بازنویسی یا بازساختاری کن.',
  shorten: 'متن‌های تکراری و حاشیه‌ای را حذف کن و محتوا را بدون از دست دادن نکات مهم فشرده‌تر کن.',
  keywords: 'ارتباط محتوا با کلیدواژه اصلی و ثانویه را طبیعی‌تر کن؛ از تکرار مصنوعی و کیورد استافینگ پرهیز کن.',
  internal_links: 'فرصت‌های لینک‌سازی داخلی مفید را پیشنهاد بده و در صورت اطمینان از مقصد، لینک‌ها را در متن جاگذاری کن. مقصد ساختگی نساز.',
  faqs: 'یک بخش پرسش‌های متداول کوتاه و واقعی با H2 و پرسش‌ها با H3 به انتهای محتوا اضافه کن و پاسخ‌ها را صادقانه و بدون آمار ساختگی بنویس.'
};

export async function aiOptimizeContent({ entity, seo, action, focus = '', language = 'fa', userId }) {
  const instruction = OPTIMIZE_INSTRUCTIONS[action] || OPTIMIZE_INSTRUCTIONS.readability;
  const result = await callAi({
    action: `content_optimize:${action}`,
    system: `تو یک ویراستار سئوی حرفه‌ای هستی. محتوای HTML را улучاع می‌دهی بدون اینکه طراحی صفحه را خراب کنی.
فقط تگ‌های مجاز را نگه دار: <h2>، <h3>، <p>، <ul>، <ol>، <li>، <blockquote>، <strong>، <em>، <a href="...">، <img src="..." alt="...">.
هیچ <h1>، <script>، <style> یا ویژگی inline غیرضروری تولید نکن. آمار یا منبع جعلی نساز.
${JSON_ONLY}`,
    user: `این محتوا را بهینه کن.
نوع اقدام: ${action}
دستور: ${instruction}
زبان خروجی: ${language === 'en' ? 'English' : 'Persian (فارسی)'}
متن یا تمرکز انتخابی مدیر: ${focus || 'کل محتوا'}
کلیدواژه اصلی: ${seo?.focus_keyword || 'ثبت نشده'}
کلیدواژه‌های ثانویه: ${seo?.secondary_keywords || 'ثبت نشده'}
عنوان صفحه: ${entity.title}

محتوای فعلی (HTML):
${entity.html.slice(0, 14000)}

خروجی:
{
  "summary": "خلاصه تغییرات در ۲ تا ۳ جمله",
  "improvedHtml": "کل محتوای بهبودیافته با تگ‌های مجاز و بدون H1",
  "faqHtml": "در صورت تولید FAQ، فقط HTML بخش پرسش‌های متداول؛ وگرنه رشته خالی",
  "headings": ["پیشنهاد تیترهای بهتر در صورت وجود"],
  "internalLinks": [{"anchor": "متن لینک", "url": "مقصد", "reason": "دلیل"}]
}`,
    json: true,
    maxTokens: 4500,
    temperature: 0.35,
    entityType: entity.type,
    entityId: entity.id,
    userId
  });
  const data = result.json || {};
  return {
    summary: String(data.summary || '').trim(),
    improvedHtml: sanitizeRichHtml(data.improvedHtml || entity.html),
    faqHtml: sanitizeRichHtml(data.faqHtml || ''),
    headings: (Array.isArray(data.headings) ? data.headings : []).map((h) => String(h || '').trim()).filter(Boolean),
    internalLinks: (Array.isArray(data.internalLinks) ? data.internalLinks : []).map((item) => ({
      anchor: String(item.anchor || '').trim(),
      url: String(item.url || '').trim(),
      reason: String(item.reason || '').trim()
    })).filter((item) => item.anchor),
    usage: result.usage,
    provider: result.provider,
    model: result.model
  };
}

export async function aiSummarizeAudit({ audit, userId }) {
  const compact = {
    summary: audit.summary,
    issues: audit.issues.slice(0, 40).map((issue) => ({
      page: issue.entityTitle,
      url: issue.url,
      check: issue.check,
      severity: issue.severity,
      priority: issue.priority,
      message: issue.message,
      kind: issue.kind
    }))
  };
  const result = await callAi({
    action: 'site_seo_audit',
    system: `تو یک مشاور ارشد سئوی فنی هستی. نتایج یک بررسی خودکار را برای مدیر غیرمتخصص اولویت‌بندی می‌کنی.
فقط بر اساس داده‌های داده‌شده حرف بزن؛ آمار جدید نساز و عددی به عنوان امتیاز گوگل ارائه نده.
پیشنهادها باید کوتاه، روشن و قابل اجرا باشند.
${JSON_ONLY}`,
    user: `این نتایج بررسی خودکار سایت است. خروجی دقیقاً:
{
  "summary": "خلاصه وضعیت در ۲ تا ۴ جمله",
  "topPriorities": [{"title": "عنوان اولویت", "why": "چرا مهم است", "action": "اقدام بعدی مشخص"}]
}
حداکثر ۵ اولویت بده و روی مسائل با شدت critical و warning تمرکز کن.
داده‌ها:
${JSON.stringify(compact)}`,
    json: true,
    maxTokens: 1800,
    userId
  });
  const data = result.json || {};
  return {
    summary: String(data.summary || '').trim(),
    topPriorities: (Array.isArray(data.topPriorities) ? data.topPriorities : []).map((item) => ({
      title: String(item.title || '').trim(),
      why: String(item.why || '').trim(),
      action: String(item.action || '').trim()
    })).filter((item) => item.title),
    usage: result.usage,
    provider: result.provider,
    model: result.model
  };
}

export async function testAiConnection(userId) {
  const result = await callAi({
    action: 'connection_test',
    system: 'You are a connection test. Return valid JSON only.',
    user: 'Return exactly {"ok": true, "message": "connected"}.',
    json: true,
    maxTokens: 40,
    temperature: 0,
    userId
  });
  return {
    ok: Boolean(result.json?.ok),
    provider: result.provider,
    model: result.model,
    durationMs: result.durationMs,
    usage: result.usage
  };
}

export { IS_PRODUCTION };
