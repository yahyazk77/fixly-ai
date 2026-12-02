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
    fields: 4,
    fieldSize: 8 * 1024,
    parts: 8,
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
      maxUploadMB: config.maxUploadMB,
      maxQuestionLength: config.maxQuestionLength,
      acceptedTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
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

router.post(
  '/analyze',
  enforceUploadSize,
  analyzeLimiter,
  upload.single('image'),
  asyncHandler(async (req, res) => {
    if (!req.file) {
      throw new AppError(400, 'IMAGE_REQUIRED', 'Please choose an image to analyze.');
    }

    const rawQuestion = typeof req.body?.question === 'string' ? req.body.question : '';
    const question = rawQuestion.replace(/\u0000/g, '').trim();

    if (question.length > config.maxQuestionLength) {
      throw new AppError(
        400,
        'QUESTION_TOO_LONG',
        `Your question is too long. Please keep it under ${config.maxQuestionLength} characters.`,
      );
    }

    if (!config.ai.isConfigured) {
      throw new AppError(
        503,
        'AI_NOT_CONFIGURED',
        'FIXLY AI is not connected to an AI provider yet. Add the required values to backend/.env and restart the server.',
      );
    }

    const prepared = await prepareImage(req.file.buffer);
    const { text, processingMs } = await requestAnalysis({
      imageBuffer: prepared.buffer,
      mimeType: prepared.mimeType,
      question,
    });

    const analysis = parseModelResponse(text);

    res.json({
      success: true,
      analysis,
      meta: {
        processingMs,
      },
    });
  }),
);

module.exports = router;
