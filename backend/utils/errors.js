'use strict';

/**
 * Operational errors are safe to show to the user.
 * Anything else is treated as an unexpected internal error.
 */
class AppError extends Error {
  constructor(status, code, message, { expose = true, cause } = {}) {
    super(message, cause ? { cause } : undefined);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.expose = expose;
  }
}

/** Wrap async route handlers so rejected promises always reach the error middleware. */
function asyncHandler(handler) {
  return function wrappedHandler(req, res, next) {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

module.exports = { AppError, asyncHandler };
