/**
 * Validation Middleware
 * Handles request validation using Joi schemas
 */

/**
 * Generic validation middleware factory
 */
const validateRequest = (schema) => {
  return (req, res, next) => {
    const validationResults = {};
    const errors = {};

    // Validate different parts of the request
    ['body', 'query', 'params'].forEach(key => {
      if (schema[key]) {
        const { error, value } = schema[key].validate(req[key], {
          abortEarly: false,
          allowUnknown: false,
          stripUnknown: true
        });

        if (error) {
          errors[key] = error.details.map(detail => ({
            field: detail.path.join('.'),
            message: detail.message,
            value: detail.context.value
          }));
        } else {
          validationResults[key] = value;
        }
      }
    });

    // If there are validation errors, return them
    if (Object.keys(errors).length > 0) {
      return res.status(400).json({
        success: false,
        error: 'Validation failed',
        details: errors
      });
    }

    // Replace request data with validated and sanitized data
    Object.keys(validationResults).forEach(key => {
      req[key] = validationResults[key];
    });

    next();
  };
};

/**
 * Validate request body only
 */
const validateBody = (schema) => {
  return validateRequest({ body: schema });
};

/**
 * Validate query parameters only
 */
const validateQuery = (schema) => {
  return validateRequest({ query: schema });
};

/**
 * Validate URL parameters only
 */
const validateParams = (schema) => {
  return validateRequest({ params: schema });
};

/**
 * Sanitize input data
 */
const sanitizeInput = (req, res, next) => {
  // Remove any potential XSS attempts
  const sanitize = (obj) => {
    if (typeof obj === 'string') {
      return obj
        .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '') // Remove script tags
        .replace(/javascript:/gi, '') // Remove javascript: protocol
        .replace(/on\w+\s*=/gi, '') // Remove event handlers
        .trim();
    }
    
    if (Array.isArray(obj)) {
      return obj.map(sanitize);
    }
    
    if (obj && typeof obj === 'object') {
      const sanitized = {};
      for (const key in obj) {
        sanitized[key] = sanitize(obj[key]);
      }
      return sanitized;
    }
    
    return obj;
  };

  // Sanitize request body
  if (req.body) {
    req.body = sanitize(req.body);
  }

  // Sanitize query parameters
  if (req.query) {
    req.query = sanitize(req.query);
  }

  next();
};

/**
 * Check for required fields
 */
const requireFields = (...fields) => {
  return (req, res, next) => {
    const missing = [];
    
    fields.forEach(field => {
      if (!req.body[field] && req.body[field] !== 0 && req.body[field] !== false) {
        missing.push(field);
      }
    });

    if (missing.length > 0) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields',
        missing: missing
      });
    }

    next();
  };
};

/**
 * Validate MongoDB ObjectId
 */
const validateObjectId = (paramName = 'id') => {
  return (req, res, next) => {
    const id = req.params[paramName];
    
    if (!id) {
      return res.status(400).json({
        success: false,
        error: `${paramName} parameter is required`
      });
    }

    // Check if it's a valid MongoDB ObjectId
    const mongoose = require('mongoose');
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        error: `Invalid ${paramName} format`
      });
    }

    next();
  };
};

/**
 * Validate email format
 */
const validateEmail = (req, res, next) => {
  const { email } = req.body;
  
  if (!email) {
    return res.status(400).json({
      success: false,
      error: 'Email is required'
    });
  }

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email)) {
    return res.status(400).json({
      success: false,
      error: 'Invalid email format'
    });
  }

  next();
};

/**
 * Validate password strength
 */
const validatePassword = (req, res, next) => {
  const { password } = req.body;
  
  if (!password) {
    return res.status(400).json({
      success: false,
      error: 'Password is required'
    });
  }

  const errors = [];

  if (password.length < 8) {
    errors.push('Password must be at least 8 characters long');
  }

  if (password.length > 128) {
    errors.push('Password must not exceed 128 characters');
  }

  if (!/(?=.*[a-z])/.test(password)) {
    errors.push('Password must contain at least one lowercase letter');
  }

  if (!/(?=.*[A-Z])/.test(password)) {
    errors.push('Password must contain at least one uppercase letter');
  }

  if (!/(?=.*\d)/.test(password)) {
    errors.push('Password must contain at least one number');
  }

  if (!/(?=.*[@$!%*?&])/.test(password)) {
    errors.push('Password must contain at least one special character (@$!%*?&)');
  }

  if (errors.length > 0) {
    return res.status(400).json({
      success: false,
      error: 'Password does not meet requirements',
      requirements: errors
    });
  }

  next();
};

/**
 * Trim whitespace from string fields
 */
const trimStrings = (req, res, next) => {
  const trimObject = (obj) => {
    if (typeof obj === 'string') {
      return obj.trim();
    }
    
    if (Array.isArray(obj)) {
      return obj.map(trimObject);
    }
    
    if (obj && typeof obj === 'object') {
      const trimmed = {};
      for (const key in obj) {
        trimmed[key] = trimObject(obj[key]);
      }
      return trimmed;
    }
    
    return obj;
  };

  if (req.body) {
    req.body = trimObject(req.body);
  }

  if (req.query) {
    req.query = trimObject(req.query);
  }

  next();
};

module.exports = {
  validateRequest,
  validateBody,
  validateQuery,
  validateParams,
  sanitizeInput,
  requireFields,
  validateObjectId,
  validateEmail,
  validatePassword,
  trimStrings
};
