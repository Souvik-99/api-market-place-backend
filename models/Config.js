const mongoose = require('mongoose');

const configSchema = new mongoose.Schema({
  key: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    uppercase: true,
    match: [/^[A-Z_][A-Z0-9_]*$/, 'Config key must be uppercase with underscores']
  },
  value: {
    type: mongoose.Schema.Types.Mixed,
    required: true
  },
  dataType: {
    type: String,
    enum: ['string', 'number', 'boolean', 'object', 'array'],
    required: true
  },
  category: {
    type: String,
    enum: [
      'system', 'payment', 'notification', 'security', 'api', 
      'ui', 'feature_flags', 'limits', 'integrations', 'compliance'
    ],
    required: true,
    default: 'system'
  },
  description: {
    type: String,
    required: true,
    trim: true,
    maxlength: 500
  },
  isPublic: {
    type: Boolean,
    default: false
  },
  isEditable: {
    type: Boolean,
    default: true
  },
  validation: {
    required: { type: Boolean, default: false },
    min: Number,
    max: Number,
    minLength: Number,
    maxLength: Number,
    pattern: String,
    enum: [String],
    customValidator: String
  },
  metadata: {
    environment: {
      type: String,
      enum: ['development', 'staging', 'production', 'all'],
      default: 'all'
    },
    version: {
      type: String,
      default: '1.0.0'
    },
    tags: [String],
    owner: String,
    lastModifiedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    },
    changeReason: String,
    impact: {
      type: String,
      enum: ['low', 'medium', 'high', 'critical'],
      default: 'low'
    }
  },
  history: [{
    previousValue: mongoose.Schema.Types.Mixed,
    newValue: mongoose.Schema.Types.Mixed,
    changedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    },
    changedAt: {
      type: Date,
      default: Date.now
    },
    reason: String,
    version: String
  }],
  cache: {
    ttl: { type: Number, default: 300 }, // seconds
    lastCached: Date,
    cacheKey: String
  },
  flags: {
    isDeprecated: { type: Boolean, default: false },
    deprecatedAt: Date,
    deprecationReason: String,
    isExperimental: { type: Boolean, default: false },
    requiresRestart: { type: Boolean, default: false },
    isSecret: { type: Boolean, default: false }
  }
}, {
  timestamps: true,
  toJSON: {
    transform: function(doc, ret) {
      delete ret.__v;
      // Hide secret values in JSON output
      if (ret.flags && ret.flags.isSecret) {
        ret.value = '[HIDDEN]';
      }
      return ret;
    }
  }
});

// Indexes
configSchema.index({ key: 1 }, { unique: true });
configSchema.index({ category: 1 });
configSchema.index({ isPublic: 1 });
configSchema.index({ 'metadata.environment': 1 });
configSchema.index({ 'flags.isDeprecated': 1 });
configSchema.index({ updatedAt: -1 });

// Compound indexes
configSchema.index({ category: 1, isPublic: 1 });
configSchema.index({ 'metadata.environment': 1, category: 1 });

// Virtual for formatted value
configSchema.virtual('formattedValue').get(function() {
  if (this.flags.isSecret) return '[HIDDEN]';
  
  switch (this.dataType) {
    case 'boolean':
      return Boolean(this.value);
    case 'number':
      return Number(this.value);
    case 'object':
    case 'array':
      return typeof this.value === 'string' ? JSON.parse(this.value) : this.value;
    default:
      return String(this.value);
  }
});

// Virtual for is cached
configSchema.virtual('isCached').get(function() {
  if (!this.cache.lastCached) return false;
  const cacheAge = (new Date() - this.cache.lastCached) / 1000;
  return cacheAge < this.cache.ttl;
});

// Pre-save middleware
configSchema.pre('save', function(next) {
  // Validate value based on data type
  if (this.isModified('value')) {
    const validationError = this.validateValue();
    if (validationError) {
      return next(new Error(validationError));
    }
  }
  
  // Store history if value changed
  if (this.isModified('value') && !this.isNew) {
    this.history.push({
      previousValue: this._original?.value,
      newValue: this.value,
      changedBy: this.metadata.lastModifiedBy,
      changedAt: new Date(),
      reason: this.metadata.changeReason,
      version: this.metadata.version
    });
  }
  
  // Generate cache key
  this.cache.cacheKey = `config:${this.key}`;
  
  // Convert value to appropriate type for storage
  this.value = this.convertValueForStorage();
  
  next();
});

// Post-init middleware to store original value
configSchema.post('init', function() {
  this._original = this.toObject();
});

// Method to validate value
configSchema.methods.validateValue = function() {
  const { validation, dataType, value } = this;
  
  // Check required
  if (validation.required && (value === null || value === undefined || value === '')) {
    return 'Value is required';
  }
  
  // Type-specific validation
  switch (dataType) {
    case 'string':
      if (typeof value !== 'string') return 'Value must be a string';
      if (validation.minLength && value.length < validation.minLength) {
        return `Value must be at least ${validation.minLength} characters`;
      }
      if (validation.maxLength && value.length > validation.maxLength) {
        return `Value must be at most ${validation.maxLength} characters`;
      }
      if (validation.pattern && !new RegExp(validation.pattern).test(value)) {
        return 'Value does not match required pattern';
      }
      if (validation.enum && !validation.enum.includes(value)) {
        return `Value must be one of: ${validation.enum.join(', ')}`;
      }
      break;
      
    case 'number':
      const numValue = Number(value);
      if (isNaN(numValue)) return 'Value must be a number';
      if (validation.min !== undefined && numValue < validation.min) {
        return `Value must be at least ${validation.min}`;
      }
      if (validation.max !== undefined && numValue > validation.max) {
        return `Value must be at most ${validation.max}`;
      }
      break;
      
    case 'boolean':
      if (typeof value !== 'boolean' && value !== 'true' && value !== 'false') {
        return 'Value must be a boolean';
      }
      break;
      
    case 'object':
      try {
        if (typeof value === 'string') JSON.parse(value);
      } catch (e) {
        return 'Value must be valid JSON object';
      }
      break;
      
    case 'array':
      try {
        const parsed = typeof value === 'string' ? JSON.parse(value) : value;
        if (!Array.isArray(parsed)) return 'Value must be an array';
      } catch (e) {
        return 'Value must be valid JSON array';
      }
      break;
  }
  
  return null;
};

// Method to convert value for storage
configSchema.methods.convertValueForStorage = function() {
  switch (this.dataType) {
    case 'boolean':
      return Boolean(this.value);
    case 'number':
      return Number(this.value);
    case 'object':
    case 'array':
      return typeof this.value === 'string' ? this.value : JSON.stringify(this.value);
    default:
      return String(this.value);
  }
};

// Method to get typed value
configSchema.methods.getTypedValue = function() {
  switch (this.dataType) {
    case 'boolean':
      return Boolean(this.value);
    case 'number':
      return Number(this.value);
    case 'object':
    case 'array':
      return typeof this.value === 'string' ? JSON.parse(this.value) : this.value;
    default:
      return String(this.value);
  }
};

// Method to update value
configSchema.methods.updateValue = function(newValue, changedBy, reason = '') {
  this.metadata.lastModifiedBy = changedBy;
  this.metadata.changeReason = reason;
  this.value = newValue;
  return this.save();
};

// Method to deprecate config
configSchema.methods.deprecate = function(reason = '') {
  this.flags.isDeprecated = true;
  this.flags.deprecatedAt = new Date();
  this.flags.deprecationReason = reason;
  return this.save();
};

// Static method to get config value
configSchema.statics.getValue = async function(key, defaultValue = null) {
  try {
    const config = await this.findOne({ key: key.toUpperCase() });
    if (!config) return defaultValue;
    return config.getTypedValue();
  } catch (error) {
    console.error(`Error getting config value for ${key}:`, error);
    return defaultValue;
  }
};

// Static method to set config value
configSchema.statics.setValue = async function(key, value, changedBy, options = {}) {
  const config = await this.findOne({ key: key.toUpperCase() });
  
  if (config) {
    if (!config.isEditable) {
      throw new Error('Configuration is not editable');
    }
    return config.updateValue(value, changedBy, options.reason);
  } else {
    // Create new config
    const newConfig = new this({
      key: key.toUpperCase(),
      value,
      dataType: options.dataType || this.inferDataType(value),
      category: options.category || 'system',
      description: options.description || `Configuration for ${key}`,
      isPublic: options.isPublic || false,
      metadata: {
        lastModifiedBy: changedBy,
        changeReason: options.reason || 'Initial creation'
      }
    });
    
    return newConfig.save();
  }
};

// Static method to infer data type
configSchema.statics.inferDataType = function(value) {
  if (typeof value === 'boolean') return 'boolean';
  if (typeof value === 'number') return 'number';
  if (Array.isArray(value)) return 'array';
  if (typeof value === 'object' && value !== null) return 'object';
  return 'string';
};

// Static method to get configs by category
configSchema.statics.getByCategory = function(category, includeSecrets = false) {
  const query = { category };
  
  if (!includeSecrets) {
    query['flags.isSecret'] = { $ne: true };
  }
  
  return this.find(query).sort({ key: 1 });
};

// Static method to get public configs
configSchema.statics.getPublicConfigs = function() {
  return this.find({ 
    isPublic: true,
    'flags.isDeprecated': false,
    'flags.isSecret': false
  }).sort({ category: 1, key: 1 });
};

// Static method to initialize default configs
configSchema.statics.initializeDefaults = async function() {
  const defaults = [
    // System configs
    {
      key: 'SYSTEM_NAME',
      value: 'API Marketplace',
      dataType: 'string',
      category: 'system',
      description: 'Name of the API marketplace platform',
      isPublic: true
    },
    {
      key: 'SYSTEM_VERSION',
      value: '1.0.0',
      dataType: 'string',
      category: 'system',
      description: 'Current version of the platform',
      isPublic: true
    },
    {
      key: 'MAINTENANCE_MODE',
      value: false,
      dataType: 'boolean',
      category: 'system',
      description: 'Enable/disable maintenance mode',
      isPublic: true
    },
    
    // Payment configs
    {
      key: 'PLATFORM_FEE_RATE',
      value: 0.05,
      dataType: 'number',
      category: 'payment',
      description: 'Platform fee rate (5%)',
      validation: { min: 0, max: 1 }
    },
    {
      key: 'PROCESSING_FEE_RATE',
      value: 0.029,
      dataType: 'number',
      category: 'payment',
      description: 'Payment processing fee rate (2.9%)',
      validation: { min: 0, max: 1 }
    },
    
    // API limits
    {
      key: 'DEFAULT_RATE_LIMIT',
      value: 1000,
      dataType: 'number',
      category: 'limits',
      description: 'Default API rate limit per hour',
      validation: { min: 1 }
    },
    {
      key: 'MAX_API_KEY_LENGTH',
      value: 64,
      dataType: 'number',
      category: 'limits',
      description: 'Maximum length for API keys',
      validation: { min: 32, max: 128 }
    },
    
    // Security configs
    {
      key: 'JWT_EXPIRY_MINUTES',
      value: 15,
      dataType: 'number',
      category: 'security',
      description: 'JWT token expiry time in minutes',
      validation: { min: 5, max: 60 }
    },
    {
      key: 'MAX_LOGIN_ATTEMPTS',
      value: 5,
      dataType: 'number',
      category: 'security',
      description: 'Maximum login attempts before account lock',
      validation: { min: 3, max: 10 }
    },
    
    // Feature flags
    {
      key: 'ENABLE_2FA',
      value: true,
      dataType: 'boolean',
      category: 'feature_flags',
      description: 'Enable two-factor authentication',
      isPublic: true
    },
    {
      key: 'ENABLE_API_TESTING',
      value: true,
      dataType: 'boolean',
      category: 'feature_flags',
      description: 'Enable API sandbox testing',
      isPublic: true
    },
    
    // Notification configs
    {
      key: 'EMAIL_NOTIFICATIONS_ENABLED',
      value: true,
      dataType: 'boolean',
      category: 'notification',
      description: 'Enable email notifications'
    },
    {
      key: 'NOTIFICATION_RETENTION_DAYS',
      value: 90,
      dataType: 'number',
      category: 'notification',
      description: 'Days to retain notifications',
      validation: { min: 30, max: 365 }
    }
  ];
  
  for (const config of defaults) {
    const existing = await this.findOne({ key: config.key });
    if (!existing) {
      await this.create(config);
    }
  }
};

// Static method to export configs
configSchema.statics.exportConfigs = function(category = null, includeSecrets = false) {
  const query = {};
  
  if (category) {
    query.category = category;
  }
  
  if (!includeSecrets) {
    query['flags.isSecret'] = { $ne: true };
  }
  
  return this.find(query)
    .select('key value dataType category description isPublic validation metadata flags')
    .sort({ category: 1, key: 1 });
};

module.exports = mongoose.model('Config', configSchema);
