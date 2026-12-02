'use strict';

const { AppError } = require('./errors');

/**
 * AI providers do not always honour JSON mode. This module validates and
 * normalises whatever comes back so the rest of the app can rely on a stable
 * shape, while failing safely when the output cannot be used at all.
 */

const LIMITS = {
  title: 140,
  summary: 5000,
  problem: 4000,
  why: 5000,
  step: 900,
  steps: 15,
  quickFix: 1500,
  warning: 2500,
  reason: 400,
  followUp: 6,
  followUpItem: 300,
  category: 48,
};

const ALIASES = {
  title: ['title', 'headline', 'issueTitle'],
  summary: ['summary', 'whatIFound', 'what_i_found', 'findings', 'observation', 'whatISee'],
  problem: ['problem', 'theProblem', 'issue', 'diagnosis'],
  why: ['why', 'whyThisHappens', 'why_this_happens', 'cause', 'possibleCause', 'possibleCauses'],
  steps: ['steps', 'whatYouShouldDo', 'what_you_should_do', 'instructions', 'solutionSteps', 'recommendedSteps'],
  quickFix: ['quickFix', 'quick_fix', 'quickSolution', 'simpleFix'],
  warning: ['warning', 'important', 'caution', 'safety'],
  confidence: ['confidence', 'certainty'],
  needsMoreInfo: ['needsMoreInfo', 'needs_more_information', 'insufficientInformation'],
  followUp: ['followUp', 'follow_up', 'whatWouldHelp', 'additionalInfoNeeded'],
  category: ['category', 'type'],
};

function pick(source, keys) {
  for (const key of keys) {
    if (source[key] !== undefined && source[key] !== null) return source[key];
  }
  return undefined;
}

function cleanString(value, max) {
  if (typeof value === 'number' && Number.isFinite(value)) value = String(value);
  if (typeof value !== 'string') return '';
  return value
    .replace(/\u0000/g, '')
    .replace(/\r\n/g, '\n')
    .trim()
    .slice(0, max);
}

/** Flatten strings, string arrays, and { title, detail } objects into readable text. */
function cleanBlock(value, max, { bullets = false } = {}) {
  if (Array.isArray(value)) {
    const parts = value
      .map((item) => {
        if (typeof item === 'string' || typeof item === 'number') return cleanString(String(item), max);
        if (item && typeof item === 'object') {
          const heading = cleanString(pick(item, ['title', 'name', 'step', 'label']), 160);
          const detail = cleanString(pick(item, ['detail', 'description', 'explanation', 'text']), max);
          return [heading, detail].filter(Boolean).join(': ');
        }
        return '';
      })
      .filter(Boolean)
      .slice(0, 20);

    if (parts.length === 0) return '';
    return bullets ? parts.map((part) => `- ${part}`).join('\n') : parts.join('\n\n');
  }

  if (value && typeof value === 'object') {
    return cleanString([pick(value, ['title', 'name']), pick(value, ['detail', 'description', 'text'])].filter(Boolean).join(': '), max);
  }

  return cleanString(value, max);
}

function cleanSteps(value) {
  let items = [];

  if (Array.isArray(value)) {
    items = value;
  } else if (typeof value === 'string') {
    items = value
      .split('\n')
      .map((line) => line.replace(/^\s*(?:\d+[.)]|[-*•])\s*/, '').trim())
      .filter(Boolean);
  }

  return items
    .map((item) => cleanBlock(item, LIMITS.step))
    .filter(Boolean)
    .slice(0, LIMITS.steps);
}

function cleanFollowUp(value) {
  const items = Array.isArray(value) ? value : typeof value === 'string' ? value.split('\n') : [];
  return items
    .map((item) => cleanString(item, LIMITS.followUpItem))
    .filter(Boolean)
    .slice(0, LIMITS.followUp);
}

function normalizeConfidence(value) {
  if (!value) return { level: null, reason: '' };

  if (typeof value === 'string') {
    const text = cleanString(value, 80).toLowerCase();
    if (/\b(high|certain|strong|confident)\b/.test(text)) return { level: 'high', reason: '' };
    if (/\b(medium|moderate|possible|likely)\b/.test(text)) return { level: 'medium', reason: '' };
    if (/\b(low|uncertain|limited|unclear|guess)\b/.test(text)) return { level: 'low', reason: '' };
    return { level: null, reason: cleanString(value, LIMITS.reason) };
  }

  if (typeof value === 'object') {
    const levelText = cleanString(value.level ?? value.rating ?? value.value, 80).toLowerCase();
    let level = null;
    if (/\b(high|certain|strong|confident)\b/.test(levelText)) level = 'high';
    else if (/\b(medium|moderate|possible|likely)\b/.test(levelText)) level = 'medium';
    else if (/\b(low|uncertain|limited|unclear|guess)\b/.test(levelText)) level = 'low';

    return { level, reason: cleanString(value.reason ?? value.explanation, LIMITS.reason) };
  }

  // Numeric confidence is intentionally ignored: a fabricated percentage is
  // less useful than an honest "not estimated".
  return { level: null, reason: '' };
}

function normalizeBoolean(value) {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') return ['true', 'yes', '1'].includes(value.trim().toLowerCase());
  return false;
}

function extractJson(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced ? fenced[1] : text).trim();

  try {
    return JSON.parse(candidate);
  } catch {
    // Fall through to brace extraction.
  }

  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start !== -1 && end > start) {
    try {
      return JSON.parse(candidate.slice(start, end + 1));
    } catch {
      return null;
    }
  }

  return null;
}

function hasUsefulContent(analysis) {
  return Boolean(
    analysis.summary ||
      analysis.problem ||
      analysis.why ||
      analysis.quickFix ||
      analysis.warning ||
      analysis.steps.length > 0,
  );
}

function normalizeAnalysis(raw) {
  const analysis = {
    title: cleanString(pick(raw, ALIASES.title), LIMITS.title),
    summary: cleanBlock(pick(raw, ALIASES.summary), LIMITS.summary),
    problem: cleanBlock(pick(raw, ALIASES.problem), LIMITS.problem),
    why: cleanBlock(pick(raw, ALIASES.why), LIMITS.why, { bullets: Array.isArray(pick(raw, ALIASES.why)) }),
    steps: cleanSteps(pick(raw, ALIASES.steps)),
    quickFix: cleanBlock(pick(raw, ALIASES.quickFix), LIMITS.quickFix),
    warning: cleanBlock(pick(raw, ALIASES.warning), LIMITS.warning),
    confidence: normalizeConfidence(pick(raw, ALIASES.confidence)),
    needsMoreInfo: normalizeBoolean(pick(raw, ALIASES.needsMoreInfo)),
    followUp: cleanFollowUp(pick(raw, ALIASES.followUp)),
    category: cleanString(pick(raw, ALIASES.category), LIMITS.category),
  };

  // If the model flagged insufficient information, make that explicit rather
  // than letting an empty "problem" card look like a successful diagnosis.
  if (analysis.needsMoreInfo && !analysis.problem && !analysis.summary) {
    analysis.summary =
      "The image does not contain enough clear information for a confident analysis. Upload a sharper image, include the full error message, or describe what you were doing when the issue appeared.";
  }

  return analysis;
}

function buildPlainTextFallback(text) {
  return {
    title: '',
    summary: text.slice(0, LIMITS.summary),
    problem: '',
    why: '',
    steps: [],
    quickFix: '',
    warning: '',
    confidence: { level: null, reason: '' },
    needsMoreInfo: false,
    followUp: [],
    category: '',
    format: 'text',
  };
}

function parseModelResponse(rawText) {
  const text = typeof rawText === 'string' ? rawText.replace(/\u0000/g, '').trim() : '';

  if (!text) {
    throw new AppError(
      502,
      'AI_EMPTY_RESPONSE',
      'The AI service returned an empty response. Please try again in a moment.',
    );
  }

  const parsed = extractJson(text);

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    // A plain-language answer is still useful, so fall back to showing it as
    // the summary. A broken JSON blob is not useful and gets a controlled error.
    const looksLikeBrokenJson = /^\s*[{[]/.test(text) || /"(?:summary|problem|steps)"\s*:/.test(text);
    if (looksLikeBrokenJson) {
      throw new AppError(
        502,
        'AI_INVALID_RESPONSE',
        'The AI returned a response FIXLY could not read. Please try again.',
      );
    }
    return buildPlainTextFallback(text);
  }

  const analysis = normalizeAnalysis(parsed);

  if (!hasUsefulContent(analysis)) {
    return buildPlainTextFallback(text);
  }

  return { ...analysis, format: 'structured' };
}

module.exports = { parseModelResponse };
