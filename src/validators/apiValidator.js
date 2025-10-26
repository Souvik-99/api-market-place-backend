const Joi = require('joi');

/**
 * API Service Validators
 * Input validation schemas for API operations
 */

// Create API validation
const createApiValidator = {
  body: Joi.object({
    name: Joi.string()
      .min(3)
      .max(100)
      .required()
      .messages({
        'string.min': 'API name must be at least 3 characters long',
        'string.max': 'API name must not exceed 100 characters',
        'any.required': 'API name is required'
      }),
    
    description: Joi.string()
      .min(10)
      .max(1000)
      .required()
      .messages({
        'string.min': 'Description must be at least 10 characters long',
        'string.max': 'Description must not exceed 1000 characters',
        'any.required': 'Description is required'
      }),
    
    endpointUrl: Joi.string()
      .uri()
      .required()
      .messages({
        'string.uri': 'Please provide a valid endpoint URL',
        'any.required': 'Endpoint URL is required'
      }),
    
    categories: Joi.array()
      .items(Joi.string().valid(
        'authentication', 'payment', 'social_media', 'communication',
        'data_analytics', 'machine_learning', 'weather', 'finance',
        'e_commerce', 'productivity', 'entertainment', 'news',
        'transportation', 'health', 'education', 'other'
      ))
      .min(1)
      .max(5)
      .required()
      .messages({
        'array.min': 'At least one category is required',
        'array.max': 'Maximum 5 categories allowed',
        'any.required': 'Categories are required'
      }),
    
    tags: Joi.array()
      .items(Joi.string().max(30))
      .max(10)
      .optional()
      .messages({
        'array.max': 'Maximum 10 tags allowed',
        'string.max': 'Each tag must not exceed 30 characters'
      }),
    
    version: Joi.string()
      .pattern(/^v?\d+\.\d+\.\d+$/)
      .default('1.0.0')
      .messages({
        'string.pattern.base': 'Version must be in format: 1.0.0 or v1.0.0'
      }),
    
    documentation: Joi.object({
      url: Joi.string().uri().optional(),
      description: Joi.string().max(500).optional()
    }).optional(),
    
    pricing: Joi.object({
      model: Joi.string()
        .valid('free', 'freemium', 'subscription', 'pay_per_use', 'tiered')
        .required(),
      
      plans: Joi.array().items(
        Joi.object({
          name: Joi.string().required(),
          price: Joi.number().min(0).required(),
          currency: Joi.string().length(3).default('USD'),
          billingCycle: Joi.string().valid('monthly', 'yearly', 'one_time').required(),
          features: Joi.array().items(Joi.string()).required(),
          requestLimit: Joi.number().min(0).optional(),
          rateLimit: Joi.number().min(0).optional()
        })
      ).min(1).required()
    }).required(),
    
    authentication: Joi.object({
      type: Joi.string()
        .valid('api_key', 'oauth2', 'jwt', 'basic_auth', 'none')
        .required(),
      
      description: Joi.string().max(200).optional(),
      
      parameters: Joi.object().optional()
    }).required(),
    
    rateLimit: Joi.object({
      requests: Joi.number().min(1).required(),
      period: Joi.string().valid('second', 'minute', 'hour', 'day').required()
    }).optional(),
    
    status: Joi.string()
      .valid('draft', 'active', 'inactive', 'deprecated', 'maintenance')
      .default('draft'),
    
    isPublic: Joi.boolean().default(true),
    
    supportEmail: Joi.string().email().optional(),
    
    termsOfService: Joi.string().uri().optional(),
    
    privacyPolicy: Joi.string().uri().optional()
  })
};

// Update API validation
const updateApiValidator = {
  body: Joi.object({
    name: Joi.string().min(3).max(100).optional(),
    description: Joi.string().min(10).max(1000).optional(),
    endpointUrl: Joi.string().uri().optional(),
    categories: Joi.array()
      .items(Joi.string().valid(
        'authentication', 'payment', 'social_media', 'communication',
        'data_analytics', 'machine_learning', 'weather', 'finance',
        'e_commerce', 'productivity', 'entertainment', 'news',
        'transportation', 'health', 'education', 'other'
      ))
      .min(1)
      .max(5)
      .optional(),
    tags: Joi.array().items(Joi.string().max(30)).max(10).optional(),
    version: Joi.string().pattern(/^v?\d+\.\d+\.\d+$/).optional(),
    documentation: Joi.object({
      url: Joi.string().uri().optional(),
      description: Joi.string().max(500).optional()
    }).optional(),
    pricing: Joi.object({
      model: Joi.string().valid('free', 'freemium', 'subscription', 'pay_per_use', 'tiered').required(),
      plans: Joi.array().items(
        Joi.object({
          name: Joi.string().required(),
          price: Joi.number().min(0).required(),
          currency: Joi.string().length(3).default('USD'),
          billingCycle: Joi.string().valid('monthly', 'yearly', 'one_time').required(),
          features: Joi.array().items(Joi.string()).required(),
          requestLimit: Joi.number().min(0).optional(),
          rateLimit: Joi.number().min(0).optional()
        })
      ).min(1).required()
    }).optional(),
    authentication: Joi.object({
      type: Joi.string().valid('api_key', 'oauth2', 'jwt', 'basic_auth', 'none').required(),
      description: Joi.string().max(200).optional(),
      parameters: Joi.object().optional()
    }).optional(),
    rateLimit: Joi.object({
      requests: Joi.number().min(1).required(),
      period: Joi.string().valid('second', 'minute', 'hour', 'day').required()
    }).optional(),
    status: Joi.string().valid('draft', 'active', 'inactive', 'deprecated', 'maintenance').optional(),
    isPublic: Joi.boolean().optional(),
    supportEmail: Joi.string().email().optional(),
    termsOfService: Joi.string().uri().optional(),
    privacyPolicy: Joi.string().uri().optional()
  }).min(1).messages({
    'object.min': 'At least one field must be provided for update'
  })
};

// Get APIs query validation
const getApisQueryValidator = {
  query: Joi.object({
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(100).default(10),
    category: Joi.string().valid(
      'authentication', 'payment', 'social_media', 'communication',
      'data_analytics', 'machine_learning', 'weather', 'finance',
      'e_commerce', 'productivity', 'entertainment', 'news',
      'transportation', 'health', 'education', 'other'
    ).optional(),
    status: Joi.string().valid('draft', 'active', 'inactive', 'deprecated', 'maintenance').optional(),
    pricing: Joi.string().valid('free', 'freemium', 'subscription', 'pay_per_use', 'tiered').optional(),
    search: Joi.string().max(100).optional(),
    sortBy: Joi.string().valid('createdAt', 'name', 'rating', 'popularity', 'price').default('createdAt'),
    sortOrder: Joi.string().valid('asc', 'desc').default('desc'),
    vendorId: Joi.string().optional(),
    minRating: Joi.number().min(0).max(5).optional(),
    maxPrice: Joi.number().min(0).optional(),
    tags: Joi.alternatives().try(
      Joi.string(),
      Joi.array().items(Joi.string())
    ).optional()
  })
};

// Rate API validation
const rateApiValidator = {
  body: Joi.object({
    rating: Joi.number()
      .integer()
      .min(1)
      .max(5)
      .required()
      .messages({
        'number.min': 'Rating must be between 1 and 5',
        'number.max': 'Rating must be between 1 and 5',
        'any.required': 'Rating is required'
      }),
    
    review: Joi.string()
      .min(10)
      .max(1000)
      .optional()
      .messages({
        'string.min': 'Review must be at least 10 characters long',
        'string.max': 'Review must not exceed 1000 characters'
      }),
    
    aspects: Joi.object({
      documentation: Joi.number().integer().min(1).max(5).optional(),
      performance: Joi.number().integer().min(1).max(5).optional(),
      reliability: Joi.number().integer().min(1).max(5).optional(),
      support: Joi.number().integer().min(1).max(5).optional(),
      pricing: Joi.number().integer().min(1).max(5).optional()
    }).optional()
  })
};

// API test validation
const testApiValidator = {
  body: Joi.object({
    method: Joi.string()
      .valid('GET', 'POST', 'PUT', 'PATCH', 'DELETE')
      .default('GET'),
    
    endpoint: Joi.string()
      .required()
      .messages({
        'any.required': 'Endpoint is required'
      }),
    
    headers: Joi.object().optional(),
    
    queryParams: Joi.object().optional(),
    
    body: Joi.alternatives().try(
      Joi.object(),
      Joi.string(),
      Joi.array()
    ).optional(),
    
    timeout: Joi.number()
      .integer()
      .min(1000)
      .max(30000)
      .default(10000)
      .messages({
        'number.min': 'Timeout must be at least 1000ms',
        'number.max': 'Timeout must not exceed 30000ms'
      })
  })
};

module.exports = {
  createApiValidator,
  updateApiValidator,
  getApisQueryValidator,
  rateApiValidator,
  testApiValidator
};
