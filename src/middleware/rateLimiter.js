const rateLimit = require('express-rate-limit');
const { RedisStore } = require('rate-limit-redis');
const redis = require('redis');

/**
 * Rate Limiting Middleware
 * Protects against brute force attacks and API abuse
 */

// Create Redis client for rate limiting
let redisClient;
try {
  redisClient = redis.createClient({
    url: process.env.REDIS_URL || 'redis://localhost:6379'
  });
  redisClient.connect();
} catch (error) {
  console.warn('Redis not available for rate limiting, using memory store');
}

/**
 * General API rate limiter
 */
const apiLimiter = process.env.NODE_ENV === "development" ? (req, res, next) => next() : rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // Limit each IP to 100 requests per windowMs
  message: {
    success: false,
    error: 'Too many requests from this IP, please try again later.',
    retryAfter: '15 minutes'
  },
  standardHeaders: true, // Return rate limit info in the `RateLimit-*` headers
  legacyHeaders: false, // Disable the `X-RateLimit-*` headers
  store: redisClient ? new RedisStore({
    sendCommand: (...args) => redisClient.sendCommand(args),
    prefix: 'rl:api:'
  }) : undefined
});

/**
 * Strict rate limiter for authentication endpoints
 */
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5, // Limit each IP to 5 login attempts per windowMs
  message: {
    success: false,
    error: 'Too many authentication attempts, please try again later.',
    retryAfter: '15 minutes'
  },
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true, // Don't count successful requests
  store: redisClient ? new RedisStore({
    sendCommand: (...args) => redisClient.sendCommand(args),
    prefix: 'rl:auth:'
  }) : undefined
});

/**
 * Registration rate limiter
 */
const registerLimiter = rateLimit({
  windowMs: process.env.NODE_ENV === 'development' ? undefined : 60 * 60 * 1000, // 1 hour
  max: process.env.NODE_ENV === 'development' ? undefined : 3, // Limit each IP to 3 registration attempts per hour
  message: {
    success: false,
    error: 'Too many registration attempts, please try again later 1.',
    retryAfter: '1 hour'
  },
  standardHeaders: true,
  legacyHeaders: false,
  store: redisClient ? new RedisStore({
    sendCommand: (...args) => redisClient.sendCommand(args),
    prefix: 'rl:register:'
  }) : undefined
});

/**
 * Password reset rate limiter
 */
const passwordResetLimiter = process.env.NODE_ENV === "development" ? (req, res, next) => next() : rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 3, // Limit each IP to 3 password reset attempts per hour
  message: {
    success: false,
    error: 'Too many password reset attempts, please try again later.',
    retryAfter: '1 hour'
  },
  standardHeaders: true,
  legacyHeaders: false,
  store: redisClient ? new RedisStore({
    sendCommand: (...args) => redisClient.sendCommand(args),
    prefix: 'rl:reset:'
  }) : undefined
});

/**
 * Email verification rate limiter
 */
const verificationLimiter = rateLimit({
  windowMs: 10 * 60 * 1000, // 10 minutes
  max: 3, // Limit each IP to 3 verification attempts per 10 minutes
  message: {
    success: false,
    error: 'Too many verification attempts, please try again later.',
    retryAfter: '10 minutes'
  },
  standardHeaders: true,
  legacyHeaders: false,
  store: redisClient ? new RedisStore({
    sendCommand: (...args) => redisClient.sendCommand(args),
    prefix: 'rl:verify:'
  }) : undefined
});

/**
 * Profile update rate limiter
 */
const profileUpdateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10, // Limit each IP to 10 profile updates per 15 minutes
  message: {
    success: false,
    error: 'Too many profile update attempts, please try again later.',
    retryAfter: '15 minutes'
  },
  standardHeaders: true,
  legacyHeaders: false,
  store: redisClient ? new RedisStore({
    sendCommand: (...args) => redisClient.sendCommand(args),
    prefix: 'rl:profile:'
  }) : undefined
});

/**
 * Custom rate limiter factory
 */
const createRateLimiter = (options = {}) => {
  const defaultOptions = {
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 100,
    message: {
      success: false,
      error: 'Rate limit exceeded, please try again later.'
    },
    standardHeaders: true,
    legacyHeaders: false
  };

  const limiterOptions = { ...defaultOptions, ...options };

  if (redisClient) {
    limiterOptions.store = new RedisStore({
      sendCommand: (...args) => redisClient.sendCommand(args),
      prefix: options.prefix || 'rl:custom:'
    });
  }

  return rateLimit(limiterOptions);
};

/**
 * User-specific rate limiter (requires authentication)
 */
const userRateLimiter = (options = {}) => {
  return rateLimit({
    windowMs: options.windowMs || 15 * 60 * 1000,
    max: options.max || 100,
    keyGenerator: (req) => {
      // Use user ID if authenticated, otherwise fall back to IP
      return req.user ? `user:${req.user.userId}` : req.ip;
    },
    message: {
      success: false,
      error: options.message || 'Rate limit exceeded for your account, please try again later.'
    },
    standardHeaders: true,
    legacyHeaders: false,
    store: redisClient ? new RedisStore({
      sendCommand: (...args) => redisClient.sendCommand(args),
      prefix: options.prefix || 'rl:user:'
    }) : undefined
  });
};

/**
 * Sliding window rate limiter for more precise control
 */
const slidingWindowLimiter = (windowMs, maxRequests) => {
  return async (req, res, next) => {
    if (!redisClient) {
      return next(); // Skip if Redis is not available
    }

    try {
      const key = `sliding:${req.ip}`;
      const now = Date.now();
      const window = now - windowMs;

      // Remove old entries and add current request
      await redisClient.zRemRangeByScore(key, 0, window);
      await redisClient.zAdd(key, { score: now, value: now.toString() });
      
      // Set expiration
      await redisClient.expire(key, Math.ceil(windowMs / 1000));
      
      // Count requests in current window
      const count = await redisClient.zCard(key);

      if (count > maxRequests) {
        return res.status(429).json({
          success: false,
          error: 'Rate limit exceeded',
          retryAfter: Math.ceil(windowMs / 1000)
        });
      }

      next();
    } catch (error) {
      console.error('Sliding window rate limiter error:', error);
      next(); // Continue on error
    }
  };
};

module.exports = {
  apiLimiter,
  authLimiter,
  registerLimiter,
  passwordResetLimiter,
  verificationLimiter,
  profileUpdateLimiter,
  createRateLimiter,
  userRateLimiter,
  slidingWindowLimiter
};
