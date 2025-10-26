/**
 * Error Handling Middleware
 * Centralized error handling for the User Service
 */

/**
 * Custom error class for application errors
 */
class AppError extends Error {
  constructor(message, statusCode, code = null) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.isOperational = true;

    Error.captureStackTrace(this, this.constructor);
  }
}

/**
 * Handle MongoDB duplicate key errors
 */
const handleDuplicateKeyError = (error) => {
  const field = Object.keys(error.keyValue)[0];
  const value = error.keyValue[field];
  
  let message = `${field} '${value}' already exists`;
  
  // Customize message for specific fields
  if (field === 'email') {
    message = 'Email address is already registered';
  } else if (field === 'username') {
    message = 'Username is already taken';
  }

  return new AppError(message, 400, 'DUPLICATE_KEY');
};

/**
 * Handle MongoDB validation errors
 */
const handleValidationError = (error) => {
  const errors = Object.values(error.errors).map(err => ({
    field: err.path,
    message: err.message,
    value: err.value
  }));

  return new AppError('Validation failed', 400, 'VALIDATION_ERROR', errors);
};

/**
 * Handle MongoDB cast errors (invalid ObjectId, etc.)
 */
const handleCastError = (error) => {
  const message = `Invalid ${error.path}: ${error.value}`;
  return new AppError(message, 400, 'INVALID_ID');
};

/**
 * Handle JWT errors
 */
const handleJWTError = (error) => {
  if (error.name === 'JsonWebTokenError') {
    return new AppError('Invalid token', 401, 'INVALID_TOKEN');
  }
  
  if (error.name === 'TokenExpiredError') {
    return new AppError('Token has expired', 401, 'TOKEN_EXPIRED');
  }

  return new AppError('Authentication failed', 401, 'AUTH_ERROR');
};

/**
 * Send error response in development
 */
const sendErrorDev = (err, res) => {
  res.status(err.statusCode || 500).json({
    success: false,
    error: err.message,
    code: err.code,
    stack: err.stack,
    details: err.details || null
  });
};

/**
 * Send error response in production
 */
const sendErrorProd = (err, res) => {
  // Operational, trusted error: send message to client
  if (err.isOperational) {
    res.status(err.statusCode).json({
      success: false,
      error: err.message,
      code: err.code,
      details: err.details || null
    });
  } else {
    // Programming or other unknown error: don't leak error details
    console.error('ERROR:', err);
    
    res.status(500).json({
      success: false,
      error: 'Something went wrong',
      code: 'INTERNAL_ERROR'
    });
  }
};

/**
 * Global error handling middleware
 */
const globalErrorHandler = (err, req, res, next) => {
  err.statusCode = err.statusCode || 500;

  // Handle specific error types
  let error = { ...err };
  error.message = err.message;

  // MongoDB duplicate key error
  if (err.code === 11000) {
    error = handleDuplicateKeyError(err);
  }

  // MongoDB validation error
  if (err.name === 'ValidationError') {
    error = handleValidationError(err);
  }

  // MongoDB cast error
  if (err.name === 'CastError') {
    error = handleCastError(err);
  }

  // JWT errors
  if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
    error = handleJWTError(err);
  }

  // Send error response
  if (process.env.NODE_ENV === 'development') {
    sendErrorDev(error, res);
  } else {
    sendErrorProd(error, res);
  }
};

/**
 * Handle async errors (wrapper function)
 */
const catchAsync = (fn) => {
  return (req, res, next) => {
    fn(req, res, next).catch(next);
  };
};

/**
 * Handle 404 errors for undefined routes
 */
const notFoundHandler = (req, res, next) => {
  const error = new AppError(
    `Route ${req.originalUrl} not found on User Service`,
    404,
    'ROUTE_NOT_FOUND'
  );
  next(error);
};

/**
 * Log errors for monitoring
 */
const errorLogger = (err, req, res, next) => {
  // Log error details
  console.error('Error occurred:', {
    message: err.message,
    stack: err.stack,
    url: req.originalUrl,
    method: req.method,
    ip: req.ip,
    userAgent: req.get('User-Agent'),
    userId: req.user?.userId,
    timestamp: new Date().toISOString()
  });

  next(err);
};

/**
 * Validation error formatter
 */
const formatValidationError = (errors) => {
  return errors.map(error => ({
    field: error.path || error.field,
    message: error.message,
    value: error.value || error.context?.value
  }));
};

/**
 * Create standardized error response
 */
const createErrorResponse = (message, statusCode = 500, code = null, details = null) => {
  return {
    success: false,
    error: message,
    code: code,
    details: details,
    timestamp: new Date().toISOString()
  };
};

/**
 * Handle rate limit errors
 */
const handleRateLimitError = (req, res, next) => {
  res.status(429).json(
    createErrorResponse(
      'Too many requests, please try again later',
      429,
      'RATE_LIMIT_EXCEEDED',
      {
        retryAfter: res.get('Retry-After'),
        limit: res.get('X-RateLimit-Limit'),
        remaining: res.get('X-RateLimit-Remaining')
      }
    )
  );
};

module.exports = {
  AppError,
  globalErrorHandler,
  catchAsync,
  notFoundHandler,
  errorLogger,
  formatValidationError,
  createErrorResponse,
  handleRateLimitError
};
