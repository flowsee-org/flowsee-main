import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

export const ROOT_DIR = path.resolve(here, '..');
export const PUBLIC_DIR = ROOT_DIR;
export const ADMIN_DIR = path.join(ROOT_DIR, 'admin');
export const DATA_DIR = process.env.DATA_DIR || path.join(ROOT_DIR, 'data');

export const IS_PRODUCTION = process.env.NODE_ENV === 'production';
export const PORT = Number(process.env.PORT) || 8080;
export const SESSION_COOKIE = 'flowsee_admin_session';
export const SESSION_HOURS = Number(process.env.SESSION_HOURS) || 12;

export const DB_URL = process.env.TURSO_DATABASE_URL || `file:${path.join(DATA_DIR, 'flowsee.db')}`;
export const DB_AUTH_TOKEN = process.env.TURSO_AUTH_TOKEN || '';

export const UPLOAD_MAX_BYTES = 8 * 1024 * 1024;

export const AI_PROVIDERS = {
  nvidia: {
    label: 'NVIDIA NIM',
    defaultModel: 'qwen/qwen4-35b-a3b',
    envKey: 'NVIDIA_API_KEY'
  },
  openai: {
    label: 'OpenAI',
    defaultModel: 'gpt-4o-mini',
    envKey: 'OPENAI_API_KEY'
  },
  anthropic: {
    label: 'Anthropic (Claude)',
    defaultModel: 'claude-haiku-5-5',
    envKey: 'ANTHROPIC_API_KEY'
  },
  gemini: {
    label: 'Google Gemini',
    defaultModel: 'gemini-2.0-flash',
    envKey: 'GEMINI_API_KEY'
  },
  openrouter: {
    label: 'OpenRouter',
    defaultModel: 'openai/gpt-4o-mini',
    envKey: 'OPENROUTER_API_KEY'
  }
};

export const GOOGLE_SCOPES = {
  gsc: ['https://www.googleapis.com/auth/webmasters.readonly', 'openid', 'email'],
  ga4: ['https://www.googleapis.com/auth/analytics.readonly', 'openid', 'email']
};
