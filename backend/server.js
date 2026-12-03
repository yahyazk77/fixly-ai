'use strict';

const path = require('node:path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const compression = require('compression');
const multer = require('multer');

const config = require('./config');
const apiRouter = require('./routes/analyze');
const { AppError } = require('./utils/errors');

const app = express();

const frontendDir = path.join(__dirname, '..', 'frontend');
const indexPath = path.join(frontendDir, 'index.html');

app.disable('x-powered-by');
app.set('trust proxy', config.trustProxy ? 1 : false);

/*
|--------------------------------------------------------------------------
| Security
|--------------------------------------------------------------------------
*/

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        baseUri: ["'self'"],
        connectSrc: ["'self'"],
        fontSrc: ["'self'", 'data:'],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        objectSrc: ["'none'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        upgradeInsecureRequests: config.isProduction ? [] : null,
      },
    },

    crossOriginEmbedderPolicy: false,

    strictTransportSecurity: config.isProduction
      ? undefined
      : false,
  }),
);

/*
|--------------------------------------------------------------------------
| CORS
|--------------------------------------------------------------------------
*/

app.use(
  cors((req, callback) => {
    const options = {
      origin: true,
      methods: ['GET', 'POST', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Accept'],
      credentials: false,
      maxAge: 86_400,
    };

    const origin = req.headers.origin;

    // Requests without Origin header:
    // curl, server-to-server, etc.
    if (!origin) {
      return callback(null, options);
    }

    const normalized = origin.replace(/\/$/, '').toLowerCase();

    const self = `${req.protocol}://${req.get('host') || ''}`.toLowerCase();

    if (
      normalized === self ||
      config.allowedOrigins.includes(normalized)
    ) {
      return callback(null, options);
    }

    return callback(null, {
      ...options,
      origin: false,
    });
  }),
);

/*
|--------------------------------------------------------------------------
| General middleware
|--------------------------------------------------------------------------
*/

app.use(compression());

app.use(
  express.json({
    limit: '16kb',
    strict: true,
  }),
);

/*
|--------------------------------------------------------------------------
| Request logging
|--------------------------------------------------------------------------
*/

app.use((req, res, next) => {
  const startedAt = process.hrtime.bigint();

  res.on('finish', () => {
    if (!req.path.startsWith('/api')) {
      return;
    }

    const durationMs =
      Number(process.hrtime.bigint() - startedAt) / 1e6;

    console.log(
      `[http] ${req.method} ${req.path} ${res.statusCode} ${durationMs.toFixed(0)}ms`,
    );
  });

  next();
});

/*
|--------------------------------------------------------------------------
| API
|--------------------------------------------------------------------------
*/

app.use('/api', apiRouter);

/*
|--------------------------------------------------------------------------
| Frontend static files
|--------------------------------------------------------------------------
*/

app.use(
  express.static(frontendDir, {
    index: 'index.html',
    extensions: ['html'],
    etag: true,
    maxAge: config.isProduction ? '1h' : 0,

    setHeaders(res, filePath) {
      if (filePath.endsWith('index.html')) {
        res.setHeader('Cache-Control', 'no-cache');
      }
    },
  }),
);

/*
|--------------------------------------------------------------------------
| Unknown API routes
|--------------------------------------------------------------------------
*/

app.use('/api', (req, res) => {
  res.status(404).json({
    success: false,
    error: {
      code: 'NOT_FOUND',
      message: 'This API endpoint does not exist.',
    },
  });
});

/*
|--------------------------------------------------------------------------
| SPA fallback
|--------------------------------------------------------------------------
|
| IMPORTANT:
| Express 5 does NOT accept app.get('*').
| Using /{*splat} keeps this compatible with Express 5.
|
*/

app.get('/{*splat}', (req, res, next) => {
  if (req.path.startsWith('/api')) {
    return next();
  }

  res.sendFile(indexPath, (error) => {
    if (error) {
      next(error);
    }
  });
});

/*
|--------------------------------------------------------------------------
| Final 404
|--------------------------------------------------------------------------
*/

app.use((req, res) => {
  res.status(404).json({
    success: false,
    error: {
      code: 'NOT_FOUND',
      message: 'The requested resource was not found.',
    },
  });
});

/*
|--------------------------------------------------------------------------
| Error handler
|--------------------------------------------------------------------------
*/

/* eslint-disable no-unused-vars */

app.use((error, req, res, next) => {
  if (res.headersSent) {
    return next(error);
  }

  let status = 500;
  let code = 'INTERNAL_ERROR';
  let message =
    'Something went wrong on our side. Please try again.';

  /*
  |--------------------------------------------------------------------------
  | Application errors
  |--------------------------------------------------------------------------
  */

  if (error instanceof AppError) {
    status = error.status;
    code = error.code;

    message = error.expose
      ? error.message
      : 'Something went wrong while processing your request. Please try again.';
  }

  /*
  |--------------------------------------------------------------------------
  | Multer upload errors
  |--------------------------------------------------------------------------
  */

  else if (error instanceof multer.MulterError) {
    if (error.code === 'LIMIT_FILE_SIZE') {
      status = 413;
      code = 'IMAGE_TOO_LARGE';

      message = `That image is too large. The maximum size is ${config.maxUploadMB} MB.`;
    }

    else if (
      ['LIMIT_FILE_COUNT', 'LIMIT_UNEXPECTED_FILE'].includes(
        error.code,
      )
    ) {
      status = 400;
      code = 'INVALID_UPLOAD';

      message =
        'Please upload a single image file.';
    }

    else if (
      [
        'LIMIT_FIELD_VALUE',
        'LIMIT_FIELD_COUNT',
        'LIMIT_PART_COUNT',
      ].includes(error.code)
    ) {
      status = 400;
      code = 'INVALID_UPLOAD';

      message =
        'The upload contained too much data. Please try again with a single image.';
    }

    else {
      status = 400;
      code = 'INVALID_UPLOAD';

      message =
        'The upload could not be read. Please choose an image and try again.';
    }
  }

  /*
  |--------------------------------------------------------------------------
  | JSON / body errors
  |--------------------------------------------------------------------------
  */

  else if (error?.type === 'entity.too.large') {
    status = 413;
    code = 'PAYLOAD_TOO_LARGE';

    message =
      'The request was too large. Please try again with a smaller image.';
  }

  else if (
    error instanceof SyntaxError &&
    'body' in error
  ) {
    status = 400;
    code = 'INVALID_JSON';

    message =
      'The request could not be parsed.';
  }

  /*
  |--------------------------------------------------------------------------
  | Server logging
  |--------------------------------------------------------------------------
  */

  if (status >= 500) {
    console.error(
      `[error] ${code}: ${error?.message || 'Unknown error'}`,
    );

    if (error?.stack) {
      console.error(error.stack);
    }
  }

  /*
  |--------------------------------------------------------------------------
  | JSON response
  |--------------------------------------------------------------------------
  */

  res.status(status).json({
    success: false,
    error: {
      code,
      message,
    },
  });
});

/*
|--------------------------------------------------------------------------
| Start server
|--------------------------------------------------------------------------
|
| Vercel imports this module from api/[...path].js and invokes the exported
| Express app. Only start an HTTP listener when this file is executed
| directly, so a serverless import never leaves a dangling listener.
|
*/

if (require.main === module) {
  const server = app.listen(config.port, () => {
    const url = `http://localhost:${config.port}`;

    console.log('');
    console.log(
      '  FIXLY AI - Show it. Understand it. Fix it.',
    );

    console.log(`  Server running at ${url}`);
    console.log(`  Environment: ${config.env}`);
    console.log(
      `  AI provider: ${config.ai.style} / ${config.ai.model}`,
    );

    if (!config.ai.isConfigured) {
      console.warn('');
      console.warn(
        '  [!] AI analysis is not configured yet.',
      );

      console.warn(
        '    Add AI_API_KEY (and confirm AI_API_URL and AI_MODEL) in backend/.env,',
      );

      console.warn(
        '    then restart the server.',
      );
    }

    else {
      console.log(
        '  AI configuration detected.',
      );
    }

    console.log('');
  });

  /*
  |--------------------------------------------------------------------------
  | Graceful shutdown
  |--------------------------------------------------------------------------
  */

  function shutdown(signal) {
    console.log(
      `\n[server] ${signal} received, shutting down.`,
    );

    server.close(() => {
      process.exit(0);
    });

    setTimeout(() => {
      process.exit(1);
    }, 10_000).unref();
  }

  process.on('SIGINT', () => {
    shutdown('SIGINT');
  });

  process.on('SIGTERM', () => {
    shutdown('SIGTERM');
  });

  /*
  |--------------------------------------------------------------------------
  | Promise errors
  |--------------------------------------------------------------------------
  */

  process.on('unhandledRejection', (reason) => {
    console.error(
      '[server] Unhandled promise rejection:',
      reason?.stack || reason?.message || reason,
    );
  });

  /*
  |--------------------------------------------------------------------------
  | Unexpected exceptions
  |--------------------------------------------------------------------------
  */

  process.on('uncaughtException', (error) => {
    console.error(
      '[server] Uncaught exception:',
      error?.stack || error,
    );

    shutdown('uncaughtException');
  });
}

module.exports = app;
