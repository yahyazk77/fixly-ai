'use strict';

const config = require('../config');
const { AppError } = require('../utils/errors');
const { SYSTEM_PROMPT, buildUserPrompt, resolveLanguage } = require('../prompts');

const USER_AGENT = 'FIXLY-AI/1.0';

function safeLogSnippet(value) {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .slice(0, 300);
}

async function postJson(url, headers, body, signal) {
  let response;
  let lastNetworkError;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': USER_AGENT, ...headers },
        body: JSON.stringify(body),
        signal,
      });
      lastNetworkError = null;
      if (!response.ok && [502, 503, 504].includes(response.status) && attempt === 0 && !signal?.aborted) {
        await response.text().catch(() => '');
        console.warn(`[ai] retryable provider status ${response.status}, retrying...`);
        await new Promise((r) => setTimeout(r, 700));
        response = null;
        continue;
      }
      break;
    } catch (error) {
      if (error?.name === 'AbortError') {
        throw new AppError(
          504,
          'AI_TIMEOUT',
          'FIXLY AI took too long to respond. Please try again.',
        );
      }
      lastNetworkError = error;
      console.error(`[ai] network error (attempt ${attempt + 1}): ${safeLogSnippet(error?.message)}`);
      if (attempt === 0 && !signal?.aborted) {
        await new Promise((r) => setTimeout(r, 600));
        continue;
      }
    }
  }

  if (!response) {
    console.error(`[ai] network error: ${safeLogSnippet(lastNetworkError?.message)}`);
    throw new AppError(
      503,
      'AI_UNAVAILABLE',
      'FIXLY AI could not reach its AI provider. Please check your connection and try again.',
    );
  }

  const rawBody = await response.text();
  let data = null;

  try {
    data = rawBody ? JSON.parse(rawBody) : null;
  } catch {
    data = null;
  }

  if (!response.ok) {
    const providerMessage = data?.error?.message || data?.message || rawBody;
    console.error(`[ai] provider responded ${response.status}: ${safeLogSnippet(providerMessage)}`);

    if (response.status === 401 || response.status === 403) {
      throw new AppError(
        503,
        'AI_AUTH_FAILED',
        'FIXLY AI could not connect to its AI provider. Please try again later.',
      );
    }

    if (response.status === 429) {
      throw new AppError(
        503,
        'AI_BUSY',
        'FIXLY AI is handling a lot of requests right now. Please wait a moment and try again.',
      );
    }

    if (response.status === 413) {
      throw new AppError(
        413,
        'AI_PAYLOAD_TOO_LARGE',
        'That image is too large for the AI provider. Please upload a smaller image.',
      );
    }

    if (response.status >= 500) {
      throw new AppError(
        503,
        'AI_UNAVAILABLE',
        'The AI service is temporarily unavailable. Please try again in a moment.',
      );
    }

    throw new AppError(
      502,
      'AI_BAD_REQUEST',
      'The AI provider could not process this request. Please try a different image.',
    );
  }

  if (!data || typeof data !== 'object') {
    console.error('[ai] provider returned a non-JSON response');
    throw new AppError(
      502,
      'AI_INVALID_RESPONSE',
      'The AI service returned an unreadable response. Please try again.',
    );
  }

  return data;
}

function extractOpenAiText(data) {
  const message = data?.choices?.[0]?.message;
  const content = message?.content;

  if (typeof content === 'string') return content.trim();

  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part === 'string' ? part : part?.text || ''))
      .filter(Boolean)
      .join('\n')
      .trim();
  }

  return '';
}

function extractAnthropicText(data) {
  if (!Array.isArray(data?.content)) return '';
  return data.content
    .filter((part) => part?.type === 'text' && typeof part.text === 'string')
    .map((part) => part.text)
    .join('\n')
    .trim();
}

function sanitizeHistory(history) {
  if (!Array.isArray(history)) return [];
  const max = Number.isFinite(config.maxHistoryMessages) ? config.maxHistoryMessages : 12;
  return history
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant'))
    .slice(-max)
    .map((m) => {
      const text = String(m.content ?? '').replace(/\u0000/g, '').trim().slice(0, 4000);
      return { role: m.role, content: text };
    })
    .filter((m) => m.content);
}

function buildOpenAiUserContent({ prompt, imageBuffer, mimeType }) {
  if (imageBuffer && mimeType) {
    const dataUri = `data:${mimeType};base64,${imageBuffer.toString('base64')}`;
    return [
      { type: 'text', text: prompt },
      { type: 'image_url', image_url: { url: dataUri, detail: 'high' } },
    ];
  }
  return prompt;
}

function buildAnthropicUserContent({ prompt, imageBuffer, mimeType }) {
  const parts = [];
  if (imageBuffer && mimeType) {
    parts.push({
      type: 'image',
      source: {
        type: 'base64',
        media_type: mimeType,
        data: imageBuffer.toString('base64'),
      },
    });
  }
  parts.push({ type: 'text', text: prompt });
  return parts;
}

async function callOpenAiCompatible({ imageBuffer, mimeType, question, language, mode, history, agent, contextHint, signal }) {
  const prompt = buildUserPrompt({ question, language, hasImage: Boolean(imageBuffer), mode, agent, contextHint });
  const messages = [{ role: 'system', content: SYSTEM_PROMPT }];

  if (mode === 'chat') {
    for (const item of sanitizeHistory(history)) {
      messages.push({ role: item.role, content: item.content });
    }
  }

  messages.push({
    role: 'user',
    content: buildOpenAiUserContent({ prompt, imageBuffer, mimeType }),
  });

  const selectedModel = agent === 'coding' && config.ai.codingModel ? config.ai.codingModel : config.ai.model;
  const maxTokens = agent === 'coding' ? (config.ai.codingMaxTokens || config.ai.maxTokens) : config.ai.maxTokens;

  const data = await postJson(
    config.ai.apiUrl,
    { Authorization: `Bearer ${config.ai.apiKey}` },
    {
      model: selectedModel,
      messages,
      max_tokens: maxTokens,
      ...(config.ai.jsonMode ? { response_format: { type: 'json_object' } } : {}),
    },
    signal,
  );

  const text = extractOpenAiText(data);
  if (!text) {
    const finishReason = data?.choices?.[0]?.finish_reason;
    const refusal = data?.choices?.[0]?.message?.refusal;
    console.error(
      `[ai] empty completion${finishReason ? ` (finish_reason=${safeLogSnippet(finishReason)})` : ''}${
        refusal ? `: ${safeLogSnippet(refusal)}` : ''
      }`,
    );
    throw new AppError(
      502,
      'AI_EMPTY_RESPONSE',
      'The AI service returned an empty response. Please try again.',
    );
  }
  return text;
}

async function callAnthropic({ imageBuffer, mimeType, question, language, mode, history, agent, contextHint, signal }) {
  const prompt = buildUserPrompt({ question, language, hasImage: Boolean(imageBuffer), mode, agent, contextHint });
  const messages = [];

  if (mode === 'chat') {
    for (const item of sanitizeHistory(history)) {
      // Anthropic messages must alternate in practice; keep simple text content.
      messages.push({ role: item.role, content: item.content });
    }
  }

  messages.push({
    role: 'user',
    content: buildAnthropicUserContent({ prompt, imageBuffer, mimeType }),
  });

  const selectedModel = agent === 'coding' && config.ai.codingModel ? config.ai.codingModel : config.ai.model;
  const maxTokens = agent === 'coding' ? (config.ai.codingMaxTokens || config.ai.maxTokens) : config.ai.maxTokens;

  const data = await postJson(
    config.ai.apiUrl,
    {
      'x-api-key': config.ai.apiKey,
      'anthropic-version': '2023-06-01',
    },
    {
      model: selectedModel,
      max_tokens: maxTokens,
      system: SYSTEM_PROMPT,
      messages,
    },
    signal,
  );

  const text = extractAnthropicText(data);
  if (!text) {
    console.error(`[ai] empty completion (stop_reason=${safeLogSnippet(data?.stop_reason)})`);
    throw new AppError(
      502,
      'AI_EMPTY_RESPONSE',
      'The AI service returned an empty response. Please try again.',
    );
  }
  return text;
}

/**
 * Send a request to the configured AI provider.
 * Supports image-only, text-only, image+text, and follow-up chat.
 */
async function requestAnalysis({ imageBuffer, mimeType, question, language = 'auto', mode = 'analyze', history = [], agent = 'general', contextHint = '' }) {
  if (!config.ai.isConfigured) {
    throw new AppError(
      503,
      'AI_NOT_CONFIGURED',
      'FIXLY AI is not connected to an AI provider yet. Add AI_API_KEY, AI_API_URL, and AI_MODEL to backend/.env, then restart the server.',
    );
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), config.ai.timeoutMs);
  const startedAt = Date.now();

  try {
    const payload = {
      imageBuffer,
      mimeType,
      question,
      language: resolveLanguage(language),
      mode: mode === 'chat' ? 'chat' : 'analyze',
      history,
      agent: agent === 'coding' ? 'coding' : 'general',
      contextHint: typeof contextHint === 'string' ? contextHint.slice(0, 500) : '',
      signal: controller.signal,
    };
    const text =
      config.ai.style === 'anthropic'
        ? await callAnthropic(payload)
        : await callOpenAiCompatible(payload);

    return { text, processingMs: Date.now() - startedAt, modelUsed: payload.agent === 'coding' ? config.ai.codingModel : config.ai.model };
  } finally {
    clearTimeout(timeout);
  }
}

module.exports = { requestAnalysis };
