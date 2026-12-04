'use strict';

/**
 * Centralised configuration.
 *
 * Every secret and tunable value comes from backend/.env. Nothing in this file
 * is exposed to the browser directly — the server only publishes a small,
 * non-sensitive subset through GET /api/config.
 */

const path = require('node:path');
const dotenv = require('dotenv');

dotenv.config({ path: path.join(__dirname, '.env') });

const env = process.env;
const isVercel = Boolean(env.VERCEL);

function readInt(name, fallback, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  const raw = env[name];
  if (raw === undefined || raw.trim() === '') return fallback;

  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value) || value < min || value > max) {
    console.warn(`[config] ${name} must be an integer between ${min} and ${max}. Using ${fallback}.`);
    return fallback;
  }
  return value;
}

function readBool(name, fallback) {
  const raw = env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(raw.trim().toLowerCase());
}

function readString(name, fallback = '') {
  const raw = env[name];
  return typeof raw === 'string' && raw.trim() !== '' ? raw.trim() : fallback;
}

const AI_DEFAULTS = {
  openai: {
    url: 'https://api.openai.com/v1/chat/completions',
    model: 'gpt-4o-mini',
  },
  anthropic: {
    url: 'https://api.anthropic.com/v1/messages',
    model: 'claude-3-5-sonnet-latest',
  },
};

const supportedStyles = Object.keys(AI_DEFAULTS);
let aiStyle = readString('AI_API_STYLE', 'openai').toLowerCase();

if (!supportedStyles.includes(aiStyle)) {
  console.warn(`[config] Unsupported AI_API_STYLE "${aiStyle}". Use one of: ${supportedStyles.join(', ')}. Falling back to "openai".`);
  aiStyle = 'openai';
}

const defaults = AI_DEFAULTS[aiStyle];
let aiApiUrl = readString('AI_API_URL', defaults.url);
const aiModel = readString('AI_MODEL', defaults.model);
const aiCodingModel = readString('AI_CODING_MODEL', aiModel);
const aiApiKey = readString('AI_API_KEY', '');

try {
  const parsed = new URL(aiApiUrl);
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('Unsupported protocol');
} catch {
  console.warn('[config] AI_API_URL is not a valid http(s) URL. AI analysis is disabled until it is fixed.');
  aiApiUrl = '';
}

// Vercel Functions accept request bodies up to 4.5 MB. Keep the app below that
// platform limit (multipart overhead included) while preserving the normal
// local limit everywhere else.
const requestedMaxUploadMB = Math.min(
  readInt('MAX_UPLOAD_MB', 10, { min: 1, max: 20 }),
  20,
);
const maxUploadMB = isVercel
  ? Math.min(requestedMaxUploadMB, 4)
  : requestedMaxUploadMB;
const allowedOrigins = readString('ALLOWED_ORIGINS', '')
  .split(',')
  .map((origin) => origin.trim().replace(/\/$/, ''))
  .filter(Boolean);

const config = {
  env: readString('NODE_ENV', 'development'),
  isProduction: readString('NODE_ENV', 'development') === 'production',
  port: readInt('PORT', 3000, { min: 1, max: 65535 }),
  trustProxy: readBool('TRUST_PROXY', isVercel),
  allowedOrigins,
  maxUploadMB,
  maxUploadBytes: maxUploadMB * 1024 * 1024,
  maxQuestionLength: 2000,
  maxChatMessageLength: 2000,
  maxHistoryMessages: 12,
  maxHistoryChars: 24000,
  supportedLanguages: [
    { code: 'auto', label: 'Auto-detect', nativeLabel: 'Auto-detect' },
    { code: 'en', label: 'English', nativeLabel: 'English' },
    { code: 'ur', label: 'Urdu', nativeLabel: 'اردو', rtl: true },
    { code: 'ur-latn', label: 'Roman Urdu', nativeLabel: 'Roman Urdu' },
    { code: 'pa', label: 'Punjabi', nativeLabel: 'ਪੰਜਾਬੀ' },
    { code: 'ps', label: 'Pashto', nativeLabel: 'پښتو', rtl: true },
    { code: 'sd', label: 'Sindhi', nativeLabel: 'سنڌي', rtl: true },
    { code: 'bal', label: 'Balochi', nativeLabel: 'بلوچی', rtl: true },
  ],
  rateLimit: {
    windowMs: readInt('RATE_LIMIT_WINDOW_MS', 10 * 60 * 1000, { min: 10_000, max: 24 * 60 * 60 * 1000 }),
    max: readInt('RATE_LIMIT_MAX', 20, { min: 1, max: 1000 }),
  },
  image: {
    maxDimension: readInt('IMAGE_MAX_DIMENSION', 1600, { min: 512, max: 2400 }),
    quality: readInt('IMAGE_JPEG_QUALITY', 86, { min: 40, max: 95 }),
    maxInputPixels: 64_000_000,
  },
  ai: {
    style: aiStyle,
    apiKey: aiApiKey,
    apiUrl: aiApiUrl,
    model: aiModel,
    codingModel: aiCodingModel,
    timeoutMs: readInt('AI_TIMEOUT_MS', 60_000, { min: 5_000, max: 120_000 }),
    maxTokens: readInt('AI_MAX_TOKENS', 1800, { min: 256, max: 8192 }),
    codingMaxTokens: readInt('AI_CODING_MAX_TOKENS', 2600, { min: 256, max: 8192 }),
    jsonMode: readBool('AI_JSON_MODE', true),
    isConfigured: Boolean(aiApiKey && aiApiUrl && aiModel),
    codingConfigured: Boolean(aiApiKey && aiApiUrl && aiCodingModel),
  },
};

module.exports = config;
