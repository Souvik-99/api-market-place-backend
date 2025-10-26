const mongoose = require('mongoose');

const usageLogSchema = new mongoose.Schema({
  subscriptionId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Subscription',
    required: true
  },
  apiId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'API',
    required: true
  },
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  timestamp: {
    type: Date,
    default: Date.now,
    required: true
  },
  request: {
    method: {
      type: String,
      enum: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS'],
      required: true
    },
    endpoint: {
      type: String,
      required: true,
      trim: true
    },
    fullUrl: {
      type: String,
      trim: true
    },
    headers: {
      userAgent: String,
      contentType: String,
      authorization: String, // Masked for security
      custom: mongoose.Schema.Types.Mixed
    },
    queryParams: mongoose.Schema.Types.Mixed,
    bodySize: {
      type: Number,
      default: 0,
      min: 0
    },
    ipAddress: {
      type: String,
      required: true
    },
    geolocation: {
      country: String,
      region: String,
      city: String,
      latitude: Number,
      longitude: Number
    }
  },
  response: {
    statusCode: {
      type: Number,
      required: true,
      min: 100,
      max: 599
    },
    statusText: String,
    headers: {
      contentType: String,
      contentLength: Number,
      custom: mongoose.Schema.Types.Mixed
    },
    bodySize: {
      type: Number,
      default: 0,
      min: 0
    },
    responseTime: {
      type: Number,
      required: true,
      min: 0
    },
    cacheHit: {
      type: Boolean,
      default: false
    }
  },
  error: {
    hasError: {
      type: Boolean,
      default: false
    },
    errorCode: String,
    errorMessage: String,
    errorType: {
      type: String,
      enum: ['client_error', 'server_error', 'network_error', 'timeout', 'rate_limit', 'auth_error']
    },
    stackTrace: String
  },
  performance: {
    dnsLookupTime: Number,
    tcpConnectTime: Number,
    tlsHandshakeTime: Number,
    firstByteTime: Number,
    downloadTime: Number,
    totalTime: Number
  },
  billing: {
    cost: {
      type: Number,
      default: 0,
      min: 0
    },
    currency: {
      type: String,
      default: 'USD',
      uppercase: true
    },
    billingModel: {
      type: String,
      enum: ['per_request', 'per_mb', 'per_minute', 'flat_rate'],
      default: 'per_request'
    },
    quotaUsed: {
      type: Number,
      default: 1,
      min: 0
    }
  },
  metadata: {
    apiVersion: String,
    clientVersion: String,
    sdkVersion: String,
    sessionId: String,
    requestId: {
      type: String,
      unique: true,
      sparse: true
    },
    correlationId: String,
    tags: [String],
    environment: {
      type: String,
      enum: ['production', 'staging', 'development', 'testing'],
      default: 'production'
    }
  },
  security: {
    authMethod: {
      type: String,
      enum: ['api_key', 'oauth', 'jwt', 'basic', 'none'],
      default: 'api_key'
    },
    isSecure: {
      type: Boolean,
      default: true
    },
    threatLevel: {
      type: String,
      enum: ['low', 'medium', 'high', 'critical'],
      default: 'low'
    },
    blocked: {
      type: Boolean,
      default: false
    },
    blockReason: String
  },
  analytics: {
    isBot: {
      type: Boolean,
      default: false
    },
    deviceType: {
      type: String,
      enum: ['desktop', 'mobile', 'tablet', 'server', 'unknown'],
      default: 'unknown'
    },
    browser: String,
    os: String,
    referrer: String,
    campaignId: String
  }
}, {
  timestamps: false, // We use custom timestamp field
  toJSON: {
    transform: function(doc, ret) {
      delete ret.__v;
      // Mask sensitive data
      if (ret.request && ret.request.headers && ret.request.headers.authorization) {
        ret.request.headers.authorization = '***MASKED***';
      }
      return ret;
    }
  }
});

// Indexes for performance
usageLogSchema.index({ subscriptionId: 1, timestamp: -1 });
usageLogSchema.index({ apiId: 1, timestamp: -1 });
usageLogSchema.index({ userId: 1, timestamp: -1 });
usageLogSchema.index({ timestamp: -1 });
usageLogSchema.index({ 'response.statusCode': 1 });
usageLogSchema.index({ 'error.hasError': 1 });
usageLogSchema.index({ 'request.ipAddress': 1 });

// Compound indexes for analytics
usageLogSchema.index({ apiId: 1, 'response.statusCode': 1, timestamp: -1 });
usageLogSchema.index({ userId: 1, 'error.hasError': 1, timestamp: -1 });
usageLogSchema.index({ subscriptionId: 1, 'billing.cost': 1, timestamp: -1 });

// TTL index to automatically delete old logs (keep for 1 year)
usageLogSchema.index({ timestamp: 1 }, { expireAfterSeconds: 365 * 24 * 60 * 60 });

// Virtual for success status
usageLogSchema.virtual('isSuccess').get(function() {
  return this.response.statusCode >= 200 && this.response.statusCode < 300 && !this.error.hasError;
});

// Virtual for response category
usageLogSchema.virtual('responseCategory').get(function() {
  const code = this.response.statusCode;
  if (code >= 200 && code < 300) return 'success';
  if (code >= 300 && code < 400) return 'redirect';
  if (code >= 400 && code < 500) return 'client_error';
  if (code >= 500) return 'server_error';
  return 'unknown';
});

// Virtual for data transfer (total bytes)
usageLogSchema.virtual('totalBytes').get(function() {
  return (this.request.bodySize || 0) + (this.response.bodySize || 0);
});

// Pre-save middleware
usageLogSchema.pre('save', function(next) {
  // Set error flag based on status code
  if (this.response.statusCode >= 400) {
    this.error.hasError = true;
    
    if (this.response.statusCode >= 400 && this.response.statusCode < 500) {
      this.error.errorType = 'client_error';
    } else if (this.response.statusCode >= 500) {
      this.error.errorType = 'server_error';
    }
  }
  
  // Generate request ID if not provided
  if (!this.metadata.requestId) {
    this.metadata.requestId = `req_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }
  
  // Set performance total time if not provided
  if (!this.performance.totalTime && this.response.responseTime) {
    this.performance.totalTime = this.response.responseTime;
  }
  
  next();
});

// Static method to log API usage
usageLogSchema.statics.logUsage = function(logData) {
  const log = new this(logData);
  return log.save();
};

// Static method to get usage statistics
usageLogSchema.statics.getUsageStats = function(filters = {}) {
  const matchStage = {};
  
  if (filters.apiId) {
    matchStage.apiId = mongoose.Types.ObjectId(filters.apiId);
  }
  
  if (filters.userId) {
    matchStage.userId = mongoose.Types.ObjectId(filters.userId);
  }
  
  if (filters.subscriptionId) {
    matchStage.subscriptionId = mongoose.Types.ObjectId(filters.subscriptionId);
  }
  
  if (filters.dateFrom || filters.dateTo) {
    matchStage.timestamp = {};
    if (filters.dateFrom) matchStage.timestamp.$gte = filters.dateFrom;
    if (filters.dateTo) matchStage.timestamp.$lte = filters.dateTo;
  }
  
  return this.aggregate([
    { $match: matchStage },
    {
      $group: {
        _id: null,
        totalRequests: { $sum: 1 },
        successfulRequests: {
          $sum: {
            $cond: [
              { $and: [{ $gte: ['$response.statusCode', 200] }, { $lt: ['$response.statusCode', 300] }] },
              1,
              0
            ]
          }
        },
        errorRequests: {
          $sum: { $cond: ['$error.hasError', 1, 0] }
        },
        averageResponseTime: { $avg: '$response.responseTime' },
        totalDataTransfer: { $sum: { $add: ['$request.bodySize', '$response.bodySize'] } },
        totalCost: { $sum: '$billing.cost' },
        uniqueUsers: { $addToSet: '$userId' },
        uniqueIPs: { $addToSet: '$request.ipAddress' }
      }
    },
    {
      $project: {
        totalRequests: 1,
        successfulRequests: 1,
        errorRequests: 1,
        successRate: {
          $multiply: [
            { $divide: ['$successfulRequests', '$totalRequests'] },
            100
          ]
        },
        errorRate: {
          $multiply: [
            { $divide: ['$errorRequests', '$totalRequests'] },
            100
          ]
        },
        averageResponseTime: { $round: ['$averageResponseTime', 2] },
        totalDataTransferMB: { $divide: ['$totalDataTransfer', 1048576] },
        totalCost: { $round: ['$totalCost', 2] },
        uniqueUserCount: { $size: '$uniqueUsers' },
        uniqueIPCount: { $size: '$uniqueIPs' }
      }
    }
  ]);
};

// Static method to get usage by time period
usageLogSchema.statics.getUsageByPeriod = function(filters = {}, groupBy = 'day') {
  const matchStage = {};
  
  if (filters.apiId) {
    matchStage.apiId = mongoose.Types.ObjectId(filters.apiId);
  }
  
  if (filters.userId) {
    matchStage.userId = mongoose.Types.ObjectId(filters.userId);
  }
  
  if (filters.dateFrom || filters.dateTo) {
    matchStage.timestamp = {};
    if (filters.dateFrom) matchStage.timestamp.$gte = filters.dateFrom;
    if (filters.dateTo) matchStage.timestamp.$lte = filters.dateTo;
  }
  
  let dateGrouping;
  switch (groupBy) {
    case 'hour':
      dateGrouping = {
        year: { $year: '$timestamp' },
        month: { $month: '$timestamp' },
        day: { $dayOfMonth: '$timestamp' },
        hour: { $hour: '$timestamp' }
      };
      break;
    case 'day':
      dateGrouping = {
        year: { $year: '$timestamp' },
        month: { $month: '$timestamp' },
        day: { $dayOfMonth: '$timestamp' }
      };
      break;
    case 'month':
      dateGrouping = {
        year: { $year: '$timestamp' },
        month: { $month: '$timestamp' }
      };
      break;
    default:
      dateGrouping = {
        year: { $year: '$timestamp' },
        month: { $month: '$timestamp' },
        day: { $dayOfMonth: '$timestamp' }
      };
  }
  
  return this.aggregate([
    { $match: matchStage },
    {
      $group: {
        _id: dateGrouping,
        requests: { $sum: 1 },
        successfulRequests: {
          $sum: {
            $cond: [
              { $and: [{ $gte: ['$response.statusCode', 200] }, { $lt: ['$response.statusCode', 300] }] },
              1,
              0
            ]
          }
        },
        errorRequests: { $sum: { $cond: ['$error.hasError', 1, 0] } },
        averageResponseTime: { $avg: '$response.responseTime' },
        totalCost: { $sum: '$billing.cost' },
        dataTransfer: { $sum: { $add: ['$request.bodySize', '$response.bodySize'] } }
      }
    },
    { $sort: { '_id.year': 1, '_id.month': 1, '_id.day': 1, '_id.hour': 1 } }
  ]);
};

// Static method to get top endpoints
usageLogSchema.statics.getTopEndpoints = function(filters = {}, limit = 10) {
  const matchStage = {};
  
  if (filters.apiId) {
    matchStage.apiId = mongoose.Types.ObjectId(filters.apiId);
  }
  
  if (filters.dateFrom || filters.dateTo) {
    matchStage.timestamp = {};
    if (filters.dateFrom) matchStage.timestamp.$gte = filters.dateFrom;
    if (filters.dateTo) matchStage.timestamp.$lte = filters.dateTo;
  }
  
  return this.aggregate([
    { $match: matchStage },
    {
      $group: {
        _id: {
          endpoint: '$request.endpoint',
          method: '$request.method'
        },
        requests: { $sum: 1 },
        averageResponseTime: { $avg: '$response.responseTime' },
        errorRate: {
          $avg: { $cond: ['$error.hasError', 1, 0] }
        }
      }
    },
    {
      $project: {
        endpoint: '$_id.endpoint',
        method: '$_id.method',
        requests: 1,
        averageResponseTime: { $round: ['$averageResponseTime', 2] },
        errorRate: { $multiply: ['$errorRate', 100] }
      }
    },
    { $sort: { requests: -1 } },
    { $limit: limit }
  ]);
};

// Static method to get error analysis
usageLogSchema.statics.getErrorAnalysis = function(filters = {}) {
  const matchStage = { 'error.hasError': true };
  
  if (filters.apiId) {
    matchStage.apiId = mongoose.Types.ObjectId(filters.apiId);
  }
  
  if (filters.dateFrom || filters.dateTo) {
    matchStage.timestamp = {};
    if (filters.dateFrom) matchStage.timestamp.$gte = filters.dateFrom;
    if (filters.dateTo) matchStage.timestamp.$lte = filters.dateTo;
  }
  
  return this.aggregate([
    { $match: matchStage },
    {
      $group: {
        _id: {
          statusCode: '$response.statusCode',
          errorType: '$error.errorType'
        },
        count: { $sum: 1 },
        endpoints: { $addToSet: '$request.endpoint' },
        lastOccurrence: { $max: '$timestamp' }
      }
    },
    {
      $project: {
        statusCode: '$_id.statusCode',
        errorType: '$_id.errorType',
        count: 1,
        affectedEndpoints: { $size: '$endpoints' },
        lastOccurrence: 1
      }
    },
    { $sort: { count: -1 } }
  ]);
};

module.exports = mongoose.model('UsageLog', usageLogSchema);
