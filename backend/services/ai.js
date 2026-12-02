'use strict';

const config = require('../config');
const { AppError } = require('../utils/errors');
const { SYSTEM_PROMPT, buildUserPrompt } = require('../prompts');

const USER_AGENT = 'FIXLY-AI/1.0';

function safeLogSnippet(value) {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .slice(0, 300);
}

async function postJson(url, headers, body, signal) {
  let response;

  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': USER_AGENT, ...headers },
      body: JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (error?.name === 'AbortError') {
      throw new AppError(
        504,
        'AI_TIMEOUT',
        'FIXLY AI took too long to analyze that image. Please try again with a smaller or clearer image.',
      );
    }

    console.error(`[ai] network error: ${safeLogSnippet(error?.message)}`);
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

async function callOpenAiCompatible({ imageBuffer, mimeType, question, signal }) {
  const dataUri = `data:${mimeType};base64,${imageBuffer.toString('base64')}`;

  const data = await postJson(
    config.ai.apiUrl,
    { Authorization: `Bearer ${config.ai.apiKey}` },
    {
      model: config.ai.model,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        {
          role: 'user',
          content: [
            { type: 'text', text: buildUserPrompt(question) },
            { type: 'image_url', image_url: { url: dataUri, detail: 'high' } },
          ],
        },
      ],
      max_tokens: config.ai.maxTokens,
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
      'The AI service returned an empty analysis. Please try again.',
    );
  }

  return text;
}

async function callAnthropic({ imageBuffer, mimeType, question, signal }) {
  const data = await postJson(
    config.ai.apiUrl,
    {
      'x-api-key': config.ai.apiKey,
      'anthropic-version': '2023-06-01',
    },
    {
      model: config.ai.model,
      max_tokens: config.ai.maxTokens,
      system: SYSTEM_PROMPT,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'image',
              source: {
                type: 'base64',
                media_type: mimeType,
                data: imageBuffer.toString('base64'),
              },
            },
            { type: 'text', text: buildUserPrompt(question) },
          ],
        },
      ],
    },
    signal,
  );

  const text = extractAnthropicText(data);

  if (!text) {
    console.error(`[ai] empty completion (stop_reason=${safeLogSnippet(data?.stop_reason)})`);
    throw new AppError(
      502,
      'AI_EMPTY_RESPONSE',
      'The AI service returned an empty analysis. Please try again.',
    );
  }

  return text;
}

/**
 * Send a prepared image to the configured vision provider.
 * The provider is selected by AI_API_STYLE; the route layer never needs to know.
 */
async function requestAnalysis({ imageBuffer, mimeType, question }) {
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
    const payload = { imageBuffer, mimeType, question, signal: controller.signal };
    const text =
      config.ai.style === 'anthropic'
        ? await callAnthropic(payload)
        : await callOpenAiCompatible(payload);

    return { text, processingMs: Date.now() - startedAt };
  } finally {
    clearTimeout(timeout);
  }
}

module.exports = { requestAnalysis };
