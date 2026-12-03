'use strict';

/**
 * Vercel serverless entry point.
 *
 * This catch-all function handles every /api/* request. It reuses the exact
 * same Express app used by `npm start`, so validation, rate limiting, image
 * processing, AI provider calls, and error handling stay unchanged.
 *
 * The API key is read from Vercel environment variables on the server only.
 */

module.exports = require('../backend/server');
