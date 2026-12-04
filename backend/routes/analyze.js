'use strict';

const express = require('express');
const multer = require('multer');
const rateLimit = require('express-rate-limit');

const config = require('../config');
const { AppError, asyncHandler } = require('../utils/errors');
const { prepareImage } = require('../services/image');
const { requestAnalysis } = require('../services/ai');
const { parseModelResponse } = require('../utils/analysisResponse');

const router = express.Router();

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: config.maxUploadBytes,
    files: 1,
    fields: 8,
    fieldSize: 256 * 1024,
    parts: 12,
  },
  fileFilter(req, file, callback) {
    if (!ALLOWED_MIME_TYPES.has(String(file.mimetype).toLowerCase())) {
      return callback(
        new AppError(
          415,
          'UNSUPPORTED_IMAGE',
          'Unsupported file type. Please upload a JPG, PNG, WebP, or GIF image.',
        ),
      );
    }
    callback(null, true);
  },
});

const analyzeLimiter = rateLimit({
  windowMs: config.rateLimit.windowMs,
  limit: config.rateLimit.max,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler(req, res) {
    const retryAfterSeconds = Math.max(1, Math.ceil(config.rateLimit.windowMs / 1000));
    res.set('Retry-After', String(retryAfterSeconds));
    res.status(429).json({
      success: false,
      error: {
        code: 'RATE_LIMITED',
        message:
          'You have reached the analysis limit for now. Please wait a few minutes and try again.',
      },
    });
  },
});

/** Reject obviously oversized bodies before multer buffers them. */
function enforceUploadSize(req, res, next) {
  const declared = Number(req.headers['content-length']);
  const allowance = config.maxUploadBytes + 64 * 1024;

  if (Number.isFinite(declared) && declared > allowance) {
    return next(
      new AppError(
        413,
        'IMAGE_TOO_LARGE',
        `That upload is too large. The maximum image size is ${config.maxUploadMB} MB.`,
      ),
    );
  }

  next();
}

router.get('/config', (req, res) => {
  res.json({
    success: true,
    config: {
      configured: config.ai.isConfigured,
      codingConfigured: Boolean(config.ai.codingConfigured),
      maxUploadMB: config.maxUploadMB,
      maxQuestionLength: config.maxQuestionLength,
      maxChatMessageLength: config.maxChatMessageLength,
      maxHistoryMessages: config.maxHistoryMessages,
      acceptedTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
      languages: config.supportedLanguages,
      agents: [
        { id: 'general', label: 'General' },
        { id: 'coding', label: 'Coding' },
      ],
    },
  });
});

router.get('/health', (req, res) => {
  res.json({
    success: true,
    status: 'ok',
    aiConfigured: config.ai.isConfigured,
  });
});

function readBodyString(req, key, max = 4000) {
  const raw = typeof req.body?.[key] === 'string' ? req.body[key] : '';
  return raw.replace(/\u0000/g, '').trim().slice(0, max);
}

function readLanguage(req) {
  const raw = readBodyString(req, 'language', 20).toLowerCase();
  return config.supportedLanguages.some((l) => l.code === raw) ? raw : 'auto';
}

function readAgent(req) {
  const raw = readBodyString(req, 'agent', 20).toLowerCase();
  return raw === 'coding' ? 'coding' : 'general';
}

router.post(
  '/analyze',
  enforceUploadSize,
  analyzeLimiter,
  upload.single('image'),
  asyncHandler(async (req, res) => {
    const question = readBodyString(req, 'question', config.maxQuestionLength);
    const language = readLanguage(req);
    const agent = readAgent(req);
    const hasImage = Boolean(req.file);

    if (!hasImage && !question) {
      throw new AppError(400, 'INPUT_REQUIRED', 'Please upload an image, type a question, or both.');
    }

    if (question.length > config.maxQuestionLength) {
      throw new AppError(
        400,
        'QUESTION_TOO_LONG',
        `Your message is too long. Please keep it under ${config.maxQuestionLength} characters.`,
      );
    }

    if (!config.ai.isConfigured) {
      throw new AppError(
        503,
        'AI_NOT_CONFIGURED',
        'FIXLY AI is not connected to an AI provider yet. Add the required values to backend/.env and restart the server.',
      );
    }

    let prepared = null;
    if (hasImage) {
      prepared = await prepareImage(req.file.buffer);
    }

    const { text, processingMs, modelUsed } = await requestAnalysis({
      imageBuffer: prepared?.buffer,
      mimeType: prepared?.mimeType,
      question,
      language,
      mode: 'analyze',
      agent,
    });

    const analysis = parseModelResponse(text);

    res.json({
      success: true,
      analysis,
      meta: {
        processingMs,
        mode: 'analyze',
        hasImage,
        language,
        agent,
        modelUsed: typeof modelUsed === 'string' ? modelUsed : undefined,
      },
    });
  }),
);

router.post(
  '/chat',
  enforceUploadSize,
  analyzeLimiter,
  upload.single('image'),
  asyncHandler(async (req, res) => {
    const question = readBodyString(req, 'message', config.maxChatMessageLength)
      || readBodyString(req, 'question', config.maxChatMessageLength);
    const language = readLanguage(req);
    const agent = readAgent(req);
    const hasImage = Boolean(req.file);
    const newProblem = readBodyString(req, 'newProblem', 10).toLowerCase() === 'true';
    const contextHint = readBodyString(req, 'contextHint', 500);

    if (!hasImage && !question) {
      throw new AppError(400, 'INPUT_REQUIRED', 'Please type a message or attach an image.');
    }

    let history = [];
    const rawHistory = typeof req.body?.history === 'string' ? req.body.history : '';
    if (rawHistory) {
      try {
        const parsed = JSON.parse(rawHistory);
        if (Array.isArray(parsed)) history = parsed;
      } catch {
        history = [];
      }
    }

    // Bound history size defensively
    history = history
      .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
      .slice(-config.maxHistoryMessages)
      .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));

    if (newProblem) {
      history = []; // explicit new problem - do not mix old context
    }

    if (!config.ai.isConfigured) {
      throw new AppError(
        503,
        'AI_NOT_CONFIGURED',
        'FIXLY AI is not connected to an AI provider yet. Add the required values to backend/.env and restart the server.',
      );
    }

    let prepared = null;
    if (hasImage) {
      prepared = await prepareImage(req.file.buffer);
    }

    const hintParts = [];
    if (contextHint) hintParts.push(contextHint);
    if (newProblem) hintParts.push('User explicitly started a new problem. Ignore prior context.');
    if (hasImage && !newProblem) hintParts.push('A new image was attached in chat. Determine if it is related to the current problem or a different problem; set isNewProblem accordingly.');

    const { text, processingMs, modelUsed } = await requestAnalysis({
      imageBuffer: prepared?.buffer,
      mimeType: prepared?.mimeType,
      question,
      language,
      mode: 'chat',
      history,
      agent,
      contextHint: hintParts.join(' '),
    });

    const analysis = parseModelResponse(text);

    res.json({
      success: true,
      analysis,
      meta: {
        processingMs,
        mode: 'chat',
        hasImage,
        language,
        agent,
        newProblem: Boolean(newProblem || analysis.isNewProblem),
        modelUsed: typeof modelUsed === 'string' ? modelUsed : undefined,
      },
    });
  }),
);

module.exports = router;
