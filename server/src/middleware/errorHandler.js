import env from '../config/env.js';
import {
  redactSensitiveText,
  sanitizeValidationDetails,
} from '../utils/sanitizeError.js';

export const notFoundHandler = (req, res, next) => {
  const error = new Error(`Route not found: ${req.method} ${req.originalUrl}`);
  error.statusCode = 404;
  next(error);
};

export const errorHandler = (err, req, res, next) => {
  let statusCode = err.statusCode || 500;
  let message = err.message || 'Internal Server Error';
  let details = sanitizeValidationDetails(err.details);

  if (err.name === 'ValidationError') {
    statusCode = 400;
    const entries = Object.values(err.errors || {});
    const messages = entries.map((item) => item.message);
    message = messages.length > 0 ? messages.join(', ') : 'Validation failed.';
    details = sanitizeValidationDetails(
      entries.map((item) => ({ path: item.path || '', message: item.message }))
    );
  } else if (err.name === 'CastError') {
    statusCode = 400;
    message = `Invalid ${err.path || 'identifier'} format.`;
  } else if (err.code === 11000) {
    statusCode = 409;
    const keys = Object.keys(err.keyPattern || err.keyValue || {});
    if (keys.includes('normalizedName') && keys.includes('household')) {
      message = 'An ingredient with a compatible unit already exists in this household.';
    } else if (keys.length > 0) {
      const duplicateField = keys.find((k) => k !== 'household') || keys[0];
      message = `A record with that ${duplicateField} already exists.`;
    } else {
      message = 'Duplicate value conflict.';
    }
  } else if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
    statusCode = 401;
    message =
      err.name === 'TokenExpiredError'
        ? 'Authentication token has expired.'
        : 'Invalid authentication token.';
  } else if (err.type === 'entity.parse.failed') {
    statusCode = 400;
    message = 'Malformed JSON request body.';
  }

  const nodeEnv = process.env.NODE_ENV || env.nodeEnv;
  if (statusCode >= 500 && nodeEnv === 'production' && !err.statusCode) {
    message = 'Internal Server Error';
    details = undefined;
  }

  const response = {
    status: 'error',
    message: redactSensitiveText(String(message)),
  };

  if (details) {
    response.details = details;
  }

  if (nodeEnv === 'development' && err.stack) {
    response.stack = redactSensitiveText(String(err.stack));
  }

  res.status(statusCode).json(response);
};
