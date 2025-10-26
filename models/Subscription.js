const mongoose = require('mongoose');
const crypto = require('crypto');

const subscriptionSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  apiId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'API',
    required: true
  },
  planDetails: {
    planId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true
    },
    name: {
      type: String,
      required: true
    },
    price: {
      type: Number,
      required: true,
      min: 0
    },
    billingCycle: {
      type: String,
      enum: ['monthly', 'yearly', 'one-time', 'usage-based'],
      required: true
    },
    features: [String],
    requestLimit: {
      type: Number,
      required: true,
      min: 0
    },
    rateLimit: {
      requestsPerSecond: { type: Number, default: 10 },
      requestsPerMinute: { type: Number, default: 600 },
      requestsPerHour: { type: Number, default: 36000 }
    }
  },
  startDate: {
    type: Date,
    required: true,
    default: Date.now
  },
  endDate: {
    type: Date,
    required: true
  },
  status: {
    type: String,
    enum: ['active', 'expired', 'cancelled', 'suspended', 'pending'],
    default: 'pending',
    required: true
  },
  apiKey: {
    type: String,
    required: true,
    unique: true
  },
  apiKeyHash: {
    type: String,
    required: true
  },
  usageQuota: {
    limit: {
      type: Number,
      required: true
    },
    used: {
      type: Number,
      default: 0,
      min: 0
    },
    resetDate: {
      type: Date,
      required: true
    },
    resetPeriod: {
      type: String,
      enum: ['daily', 'weekly', 'monthly', 'yearly'],
      default: 'monthly'
    }
  },
  autoRenew: {
    type: Boolean,
    default: true
  },
  renewalSettings: {
    enabled: { type: Boolean, default: true },
    notifyBefore: { type: Number, default: 7 }, // days before expiry
    lastNotified: Date,
    maxRetries: { type: Number, default: 3 },
    retryCount: { type: Number, default: 0 }
  },
  paymentDetails: {
    lastPaymentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Payment'
    },
    nextPaymentDate: Date,
    paymentMethodId: String,
    currency: {
      type: String,
      default: 'USD',
      uppercase: true
    }
  },
  usage: {
    totalRequests: { type: Number, default: 0 },
    currentPeriodRequests: { type: Number, default: 0 },
    lastRequestDate: Date,
    averageResponseTime: { type: Number, default: 0 },
    errorCount: { type: Number, default: 0 },
    successRate: { type: Number, default: 100 }
  },
  restrictions: {
    allowedIPs: [String],
    allowedDomains: [String],
    blockedIPs: [String],
    allowedMethods: [{
      type: String,
      enum: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH']
    }],
    maxPayloadSize: { type: Number, default: 1048576 } // 1MB
  },
  metadata: {
    source: String, // web, mobile, api
    referrer: String,
    campaignId: String,
    notes: String
  },
  cancellationDetails: {
    cancelledAt: Date,
    cancelledBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    },
    reason: String,
    refundAmount: Number,
    refundProcessed: { type: Boolean, default: false }
  }
}, {
  timestamps: true,
  toJSON: {
    transform: function(doc, ret) {
      delete ret.apiKeyHash;
      delete ret.__v;
      return ret;
    }
  }
});

// Indexes
subscriptionSchema.index({ userId: 1 });
subscriptionSchema.index({ apiId: 1 });
subscriptionSchema.index({ apiKey: 1 }, { unique: true });
subscriptionSchema.index({ status: 1 });
subscriptionSchema.index({ endDate: 1 });
subscriptionSchema.index({ 'usageQuota.resetDate': 1 });
subscriptionSchema.index({ createdAt: -1 });

// Compound indexes
subscriptionSchema.index({ userId: 1, apiId: 1 });
subscriptionSchema.index({ status: 1, endDate: 1 });
subscriptionSchema.index({ apiId: 1, status: 1 });

// Virtual for days remaining
subscriptionSchema.virtual('daysRemaining').get(function() {
  if (this.status !== 'active') return 0;
  const now = new Date();
  const diffTime = this.endDate - now;
  return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
});

// Virtual for usage percentage
subscriptionSchema.virtual('usagePercentage').get(function() {
  if (this.usageQuota.limit === 0) return 0;
  return Math.round((this.usageQuota.used / this.usageQuota.limit) * 100);
});

// Virtual for is expired
subscriptionSchema.virtual('isExpired').get(function() {
  return new Date() > this.endDate;
});

// Pre-save middleware to generate API key
subscriptionSchema.pre('save', async function(next) {
  if (this.isNew || this.isModified('apiKey')) {
    // Generate API key if not provided
    if (!this.apiKey) {
      this.apiKey = this.generateApiKey();
    }
    
    // Hash the API key for storage
    this.apiKeyHash = crypto
      .createHash('sha256')
      .update(this.apiKey)
      .digest('hex');
  }
  
  // Set end date based on billing cycle if not provided
  if (this.isNew && !this.endDate) {
    this.endDate = this.calculateEndDate();
  }
  
  // Set usage quota reset date
  if (this.isNew || this.isModified('usageQuota.resetPeriod')) {
    this.usageQuota.resetDate = this.calculateResetDate();
  }
  
  next();
});

// Method to generate API key
subscriptionSchema.methods.generateApiKey = function() {
  const prefix = 'amp'; // api marketplace prefix
  const randomBytes = crypto.randomBytes(32).toString('hex');
  return `${prefix}_${randomBytes}`;
};

// Method to calculate end date
subscriptionSchema.methods.calculateEndDate = function() {
  const start = this.startDate || new Date();
  const endDate = new Date(start);
  
  switch (this.planDetails.billingCycle) {
    case 'monthly':
      endDate.setMonth(endDate.getMonth() + 1);
      break;
    case 'yearly':
      endDate.setFullYear(endDate.getFullYear() + 1);
      break;
    case 'one-time':
      endDate.setFullYear(endDate.getFullYear() + 10); // 10 years for one-time
      break;
    default:
      endDate.setMonth(endDate.getMonth() + 1);
  }
  
  return endDate;
};

// Method to calculate reset date for usage quota
subscriptionSchema.methods.calculateResetDate = function() {
  const now = new Date();
  const resetDate = new Date(now);
  
  switch (this.usageQuota.resetPeriod) {
    case 'daily':
      resetDate.setDate(resetDate.getDate() + 1);
      resetDate.setHours(0, 0, 0, 0);
      break;
    case 'weekly':
      resetDate.setDate(resetDate.getDate() + (7 - resetDate.getDay()));
      resetDate.setHours(0, 0, 0, 0);
      break;
    case 'monthly':
      resetDate.setMonth(resetDate.getMonth() + 1);
      resetDate.setDate(1);
      resetDate.setHours(0, 0, 0, 0);
      break;
    case 'yearly':
      resetDate.setFullYear(resetDate.getFullYear() + 1);
      resetDate.setMonth(0);
      resetDate.setDate(1);
      resetDate.setHours(0, 0, 0, 0);
      break;
    default:
      resetDate.setMonth(resetDate.getMonth() + 1);
      resetDate.setDate(1);
      resetDate.setHours(0, 0, 0, 0);
  }
  
  return resetDate;
};

// Method to verify API key
subscriptionSchema.statics.verifyApiKey = async function(apiKey) {
  const hashedKey = crypto
    .createHash('sha256')
    .update(apiKey)
    .digest('hex');
  
  return this.findOne({
    apiKeyHash: hashedKey,
    status: 'active'
  }).populate('userId apiId');
};

// Method to check if subscription is valid
subscriptionSchema.methods.isValid = function() {
  return this.status === 'active' && !this.isExpired;
};

// Method to check usage limit
subscriptionSchema.methods.canMakeRequest = function() {
  if (!this.isValid()) return false;
  
  // Check if quota reset is needed
  if (new Date() > this.usageQuota.resetDate) {
    this.resetUsageQuota();
  }
  
  return this.usageQuota.used < this.usageQuota.limit;
};

// Method to increment usage
subscriptionSchema.methods.incrementUsage = function(responseTime = 0, success = true) {
  this.usageQuota.used += 1;
  this.usage.totalRequests += 1;
  this.usage.currentPeriodRequests += 1;
  this.usage.lastRequestDate = new Date();
  
  // Update average response time
  if (responseTime > 0) {
    const totalRequests = this.usage.totalRequests;
    const currentAvg = this.usage.averageResponseTime || 0;
    this.usage.averageResponseTime = ((currentAvg * (totalRequests - 1)) + responseTime) / totalRequests;
  }
  
  // Update success rate
  if (!success) {
    this.usage.errorCount += 1;
  }
  
  const successRequests = this.usage.totalRequests - this.usage.errorCount;
  this.usage.successRate = (successRequests / this.usage.totalRequests) * 100;
  
  return this.save();
};

// Method to reset usage quota
subscriptionSchema.methods.resetUsageQuota = function() {
  this.usageQuota.used = 0;
  this.usageQuota.resetDate = this.calculateResetDate();
  this.usage.currentPeriodRequests = 0;
  return this.save();
};

// Method to cancel subscription
subscriptionSchema.methods.cancel = function(cancelledBy, reason = '') {
  this.status = 'cancelled';
  this.cancellationDetails = {
    cancelledAt: new Date(),
    cancelledBy: cancelledBy,
    reason: reason
  };
  return this.save();
};

// Static method to find expiring subscriptions
subscriptionSchema.statics.findExpiring = function(days = 7) {
  const futureDate = new Date();
  futureDate.setDate(futureDate.getDate() + days);
  
  return this.find({
    status: 'active',
    endDate: { $lte: futureDate, $gt: new Date() },
    'renewalSettings.enabled': true
  });
};

// Static method to find expired subscriptions
subscriptionSchema.statics.findExpired = function() {
  return this.find({
    status: 'active',
    endDate: { $lt: new Date() }
  });
};

module.exports = mongoose.model('Subscription', subscriptionSchema);
