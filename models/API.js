const mongoose = require('mongoose');

const pricingPlanSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true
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
  features: [{
    type: String,
    trim: true
  }],
  requestLimit: {
    type: Number,
    required: true,
    min: 0
  },
  rateLimit: {
    requestsPerSecond: { type: Number, default: 10 },
    requestsPerMinute: { type: Number, default: 600 },
    requestsPerHour: { type: Number, default: 36000 }
  },
  supportLevel: {
    type: String,
    enum: ['basic', 'standard', 'premium'],
    default: 'basic'
  },
  isActive: {
    type: Boolean,
    default: true
  }
}, { _id: true });

const apiSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true,
    maxlength: 100
  },
  description: {
    type: String,
    required: true,
    trim: true,
    maxlength: 1000
  },
  shortDescription: {
    type: String,
    trim: true,
    maxlength: 200
  },
  vendorId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  categories: [{
    type: String,
    trim: true,
    lowercase: true
  }],
  tags: [{
    type: String,
    trim: true,
    lowercase: true
  }],
  pricingPlans: [pricingPlanSchema],
  ratings: {
    average: {
      type: Number,
      default: 0,
      min: 0,
      max: 5
    },
    count: {
      type: Number,
      default: 0,
      min: 0
    },
    distribution: {
      five: { type: Number, default: 0 },
      four: { type: Number, default: 0 },
      three: { type: Number, default: 0 },
      two: { type: Number, default: 0 },
      one: { type: Number, default: 0 }
    }
  },
  responseTime: {
    average: { type: Number, default: 0 }, // in milliseconds
    p95: { type: Number, default: 0 },
    p99: { type: Number, default: 0 }
  },
  authType: {
    type: String,
    enum: ['api_key', 'oauth', 'basic', 'bearer'],
    required: true,
    default: 'api_key'
  },
  usageLimits: {
    defaultRequestsPerMonth: { type: Number, default: 1000 },
    maxRequestsPerSecond: { type: Number, default: 10 },
    maxPayloadSize: { type: Number, default: 1048576 }, // 1MB in bytes
    allowedMethods: [{
      type: String,
      enum: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'],
      default: ['GET', 'POST']
    }]
  },
  endpointUrl: {
    type: String,
    required: true,
    trim: true,
    match: [/^https?:\/\/.+/, 'Please enter a valid URL']
  },
  baseUrl: {
    type: String,
    trim: true
  },
  documentation: {
    url: String,
    content: String,
    openApiSpec: mongoose.Schema.Types.Mixed,
    examples: [{
      title: String,
      description: String,
      request: mongoose.Schema.Types.Mixed,
      response: mongoose.Schema.Types.Mixed
    }]
  },
  version: {
    type: String,
    required: true,
    default: '1.0.0',
    match: [/^\d+\.\d+\.\d+$/, 'Version must follow semantic versioning (x.y.z)']
  },
  status: {
    type: String,
    enum: ['active', 'inactive', 'deprecated', 'maintenance'],
    default: 'active',
    required: true
  },
  healthCheck: {
    url: String,
    method: { type: String, default: 'GET' },
    expectedStatus: { type: Number, default: 200 },
    timeout: { type: Number, default: 5000 },
    lastChecked: Date,
    isHealthy: { type: Boolean, default: true }
  },
  metrics: {
    totalRequests: { type: Number, default: 0 },
    totalSubscribers: { type: Number, default: 0 },
    totalRevenue: { type: Number, default: 0 },
    averageResponseTime: { type: Number, default: 0 },
    errorRate: { type: Number, default: 0 },
    uptime: { type: Number, default: 100 }
  },
  compliance: {
    gdprCompliant: { type: Boolean, default: false },
    hipaaCompliant: { type: Boolean, default: false },
    soc2Compliant: { type: Boolean, default: false },
    certifications: [String]
  },
  isDeleted: {
    type: Boolean,
    default: false
  },
  deletedAt: {
    type: Date
  },
  approvedAt: {
    type: Date
  },
  approvedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }
}, {
  timestamps: true,
  toJSON: {
    transform: function(doc, ret) {
      delete ret.__v;
      return ret;
    }
  }
});

// Indexes
apiSchema.index({ vendorId: 1 });
apiSchema.index({ status: 1 });
apiSchema.index({ categories: 1 });
apiSchema.index({ tags: 1 });
apiSchema.index({ 'ratings.average': -1 });
apiSchema.index({ createdAt: -1 });
apiSchema.index({ isDeleted: 1 });
apiSchema.index({ name: 'text', description: 'text', tags: 'text' });

// Compound indexes
apiSchema.index({ status: 1, isDeleted: 1, 'ratings.average': -1 });
apiSchema.index({ categories: 1, status: 1, isDeleted: 1 });

// Virtual for subscriber count
apiSchema.virtual('subscriberCount', {
  ref: 'Subscription',
  localField: '_id',
  foreignField: 'apiId',
  count: true,
  match: { status: 'active' }
});

// Method to update ratings
apiSchema.methods.updateRating = function(newRating) {
  const currentAvg = this.ratings.average;
  const currentCount = this.ratings.count;
  
  // Update distribution
  this.ratings.distribution[this.getRatingKey(newRating)]++;
  
  // Calculate new average
  const newCount = currentCount + 1;
  const newAverage = ((currentAvg * currentCount) + newRating) / newCount;
  
  this.ratings.average = Math.round(newAverage * 100) / 100; // Round to 2 decimal places
  this.ratings.count = newCount;
  
  return this.save();
};

// Helper method to get rating key
apiSchema.methods.getRatingKey = function(rating) {
  const ratingMap = { 5: 'five', 4: 'four', 3: 'three', 2: 'two', 1: 'one' };
  return ratingMap[rating] || 'one';
};

// Method to check if API is available
apiSchema.methods.isAvailable = function() {
  return this.status === 'active' && !this.isDeleted;
};

// Static method to find active APIs
apiSchema.statics.findActive = function() {
  return this.find({ status: 'active', isDeleted: false });
};

// Static method to search APIs
apiSchema.statics.searchAPIs = function(query, filters = {}) {
  const searchQuery = { isDeleted: false };
  
  if (query) {
    searchQuery.$text = { $search: query };
  }
  
  if (filters.categories && filters.categories.length > 0) {
    searchQuery.categories = { $in: filters.categories };
  }
  
  if (filters.tags && filters.tags.length > 0) {
    searchQuery.tags = { $in: filters.tags };
  }
  
  if (filters.minRating) {
    searchQuery['ratings.average'] = { $gte: filters.minRating };
  }
  
  if (filters.status) {
    searchQuery.status = filters.status;
  }
  
  return this.find(searchQuery);
};

// Static method to get popular APIs
apiSchema.statics.getPopular = function(limit = 10) {
  return this.find({ status: 'active', isDeleted: false })
    .sort({ 'ratings.average': -1, 'ratings.count': -1 })
    .limit(limit);
};

// Pre-save middleware
apiSchema.pre('save', function(next) {
  if (this.isModified('name')) {
    this.name = this.name.trim();
  }
  
  if (this.isModified('description')) {
    this.description = this.description.trim();
  }
  
  // Ensure at least one pricing plan exists
  if (this.pricingPlans.length === 0) {
    this.pricingPlans.push({
      name: 'Basic',
      price: 0,
      billingCycle: 'monthly',
      features: ['Basic API access'],
      requestLimit: 1000
    });
  }
  
  next();
});

module.exports = mongoose.model('API', apiSchema);
