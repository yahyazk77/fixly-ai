'use strict';

const sharp = require('sharp');
const config = require('../config');
const { AppError } = require('../utils/errors');

const SUPPORTED_FORMATS = new Set(['jpeg', 'png', 'webp', 'gif']);

/**
 * Validate the real image content (not just the filename or MIME header),
 * auto-orient, downscale, and re-encode to a compact JPEG. This keeps AI cost
 * and bandwidth predictable while preserving readable screenshot text.
 */
async function prepareImage(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new AppError(400, 'EMPTY_IMAGE', 'The uploaded file is empty. Please choose a valid image.');
  }

  let metadata;
  try {
    metadata = await sharp(buffer, {
      failOn: 'error',
      limitInputPixels: config.image.maxInputPixels,
    }).metadata();
  } catch (error) {
    console.warn(`[image] rejected unreadable upload: ${error.message}`);
    throw new AppError(
      415,
      'INVALID_IMAGE',
      'That file could not be read as an image. Please upload a JPG, PNG, WebP, or GIF file.',
    );
  }

  if (!metadata.format || !SUPPORTED_FORMATS.has(metadata.format)) {
    throw new AppError(
      415,
      'UNSUPPORTED_IMAGE',
      'Unsupported image format. Please upload a JPG, PNG, WebP, or GIF file.',
    );
  }

  if (!metadata.width || !metadata.height) {
    throw new AppError(415, 'INVALID_IMAGE', 'That image appears to be damaged. Please try another file.');
  }

  try {
    const output = await sharp(buffer, {
      failOn: 'error',
      limitInputPixels: config.image.maxInputPixels,
    })
      .rotate()
      .resize({
        width: config.image.maxDimension,
        height: config.image.maxDimension,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .flatten({ background: '#ffffff' })
      .jpeg({
        quality: config.image.quality,
        mozjpeg: true,
        chromaSubsampling: '4:4:4',
      })
      .toBuffer();

    if (!output || output.length === 0) {
      throw new Error('Image encoder produced an empty buffer');
    }

    return {
      buffer: output,
      mimeType: 'image/jpeg',
      width: metadata.width,
      height: metadata.height,
      originalFormat: metadata.format,
      bytes: output.length,
    };
  } catch (error) {
    console.warn(`[image] processing failed: ${error.message}`);
    throw new AppError(
      422,
      'IMAGE_PROCESSING_FAILED',
      'FIXLY could not process that image. Please try a different screenshot or photo.',
    );
  }
}

module.exports = { prepareImage, SUPPORTED_FORMATS };
