const mongoose = require('mongoose');

const paymentSchema = new mongoose.Schema({
  subscriptionId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Subscription',
    required: true
  },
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
  amount: {
    type: Number,
    required: true,
    min: 0
  },
  currency: {
    type: String,
    required: true,
    uppercase: true,
    default: 'USD'
  },
  paymentMethod: {
    type: {
      type: String,
      enum: ['card', 'bank_transfer', 'paypal', 'crypto', 'wallet'],
      required: true
    },
    details: {
      last4: String,
      brand: String,
      expiryMonth: Number,
      expiryYear: Number,
      fingerprint: String
    },
    billingAddress: {
      line1: String,
      line2: String,
      city: String,
      state: String,
      postalCode: String,
      country: String
    }
  },
  transactionId: {
    type: String,
    required: true,
    unique: true
  },
  stripePaymentIntentId: {
    type: String,
    unique: true,
    sparse: true
  },
  stripeChargeId: {
    type: String,
    unique: true,
    sparse: true
  },
  status: {
    type: String,
    enum: ['pending', 'processing', 'completed', 'failed', 'cancelled', 'refunded', 'partially_refunded'],
    default: 'pending',
    required: true
  },
  paymentDate: {
    type: Date,
    default: Date.now
  },
  completedAt: {
    type: Date
  },
  failedAt: {
    type: Date
  },
  failureReason: {
    code: String,
    message: String,
    declineCode: String
  },
  invoiceUrl: {
    type: String
  },
  receiptUrl: {
    type: String
  },
  description: {
    type: String,
    trim: true
  },
  metadata: {
    planName: String,
    billingCycle: String,
    isRenewal: { type: Boolean, default: false },
    promoCode: String,
    discountAmount: { type: Number, default: 0 },
    taxAmount: { type: Number, default: 0 },
    processingFee: { type: Number, default: 0 }
  },
  refund: {
    amount: { type: Number, default: 0 },
    reason: String,
    refundedAt: Date,
    refundId: String,
    status: {
      type: String,
      enum: ['pending', 'succeeded', 'failed', 'cancelled']
    }
  },
  dispute: {
    isDisputed: { type: Boolean, default: false },
    disputeId: String,
    reason: String,
    status: String,
    evidence: mongoose.Schema.Types.Mixed,
    disputedAt: Date,
    resolvedAt: Date
  },
  fees: {
    platformFee: { type: Number, default: 0 },
    processingFee: { type: Number, default: 0 },
    vendorAmount: { type: Number, required: true }
  },
  reconciliation: {
    isReconciled: { type: Boolean, default: false },
    reconciledAt: Date,
    batchId: String,
    settlementDate: Date
  },
  retry: {
    count: { type: Number, default: 0 },
    maxRetries: { type: Number, default: 3 },
    nextRetryAt: Date,
    lastRetryAt: Date,
    retryReason: String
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
paymentSchema.index({ subscriptionId: 1 });
paymentSchema.index({ userId: 1 });
paymentSchema.index({ apiId: 1 });
paymentSchema.index({ transactionId: 1 }, { unique: true });
paymentSchema.index({ stripePaymentIntentId: 1 }, { sparse: true });
paymentSchema.index({ status: 1 });
paymentSchema.index({ paymentDate: -1 });
paymentSchema.index({ completedAt: -1 });

// Compound indexes
paymentSchema.index({ userId: 1, status: 1, paymentDate: -1 });
paymentSchema.index({ apiId: 1, status: 1, paymentDate: -1 });
paymentSchema.index({ status: 1, paymentDate: -1 });

// Virtual for net amount (after fees)
paymentSchema.virtual('netAmount').get(function() {
  return this.amount - (this.fees.platformFee || 0) - (this.fees.processingFee || 0);
});

// Virtual for total fees
paymentSchema.virtual('totalFees').get(function() {
  return (this.fees.platformFee || 0) + (this.fees.processingFee || 0);
});

// Virtual for is refundable
paymentSchema.virtual('isRefundable').get(function() {
  const refundableStatuses = ['completed'];
  const daysSincePayment = (new Date() - this.completedAt) / (1000 * 60 * 60 * 24);
  return refundableStatuses.includes(this.status) && daysSincePayment <= 30; // 30 days refund window
});

// Pre-save middleware
paymentSchema.pre('save', function(next) {
  // Set completion date when status changes to completed
  if (this.isModified('status') && this.status === 'completed' && !this.completedAt) {
    this.completedAt = new Date();
  }
  
  // Set failure date when status changes to failed
  if (this.isModified('status') && this.status === 'failed' && !this.failedAt) {
    this.failedAt = new Date();
  }
  
  // Calculate vendor amount (after platform fees)
  if (this.isModified('amount') || this.isModified('fees')) {
    const platformFeeRate = 0.05; // 5% platform fee
    const processingFeeRate = 0.029; // 2.9% processing fee
    
    if (!this.fees.platformFee) {
      this.fees.platformFee = Math.round(this.amount * platformFeeRate * 100) / 100;
    }
    
    if (!this.fees.processingFee) {
      this.fees.processingFee = Math.round(this.amount * processingFeeRate * 100) / 100;
    }
    
    this.fees.vendorAmount = this.amount - this.fees.platformFee - this.fees.processingFee;
  }
  
  next();
});

// Method to mark as completed
paymentSchema.methods.markCompleted = function(transactionDetails = {}) {
  this.status = 'completed';
  this.completedAt = new Date();
  
  if (transactionDetails.stripeChargeId) {
    this.stripeChargeId = transactionDetails.stripeChargeId;
  }
  
  if (transactionDetails.receiptUrl) {
    this.receiptUrl = transactionDetails.receiptUrl;
  }
  
  return this.save();
};

// Method to mark as failed
paymentSchema.methods.markFailed = function(reason = {}) {
  this.status = 'failed';
  this.failedAt = new Date();
  this.failureReason = reason;
  
  return this.save();
};

// Method to process refund
paymentSchema.methods.processRefund = function(amount, reason = '') {
  const refundAmount = amount || this.amount;
  
  this.refund = {
    amount: refundAmount,
    reason: reason,
    refundedAt: new Date(),
    status: 'pending'
  };
  
  if (refundAmount >= this.amount) {
    this.status = 'refunded';
  } else {
    this.status = 'partially_refunded';
  }
  
  return this.save();
};

// Method to schedule retry
paymentSchema.methods.scheduleRetry = function(reason = '') {
  if (this.retry.count >= this.retry.maxRetries) {
    return this.markFailed({ message: 'Maximum retry attempts exceeded' });
  }
  
  this.retry.count += 1;
  this.retry.lastRetryAt = new Date();
  this.retry.retryReason = reason;
  
  // Schedule next retry (exponential backoff)
  const delayMinutes = Math.pow(2, this.retry.count) * 30; // 30min, 1hr, 2hr, 4hr
  this.retry.nextRetryAt = new Date(Date.now() + delayMinutes * 60 * 1000);
  
  return this.save();
};

// Static method to find payments by status
paymentSchema.statics.findByStatus = function(status) {
  return this.find({ status });
};

// Static method to find payments for user
paymentSchema.statics.findByUser = function(userId, options = {}) {
  const query = { userId };
  
  if (options.status) {
    query.status = options.status;
  }
  
  if (options.dateFrom) {
    query.paymentDate = { $gte: options.dateFrom };
  }
  
  if (options.dateTo) {
    query.paymentDate = { ...query.paymentDate, $lte: options.dateTo };
  }
  
  return this.find(query).sort({ paymentDate: -1 });
};

// Static method to find payments for API
paymentSchema.statics.findByAPI = function(apiId, options = {}) {
  const query = { apiId };
  
  if (options.status) {
    query.status = options.status;
  }
  
  if (options.dateFrom) {
    query.paymentDate = { $gte: options.dateFrom };
  }
  
  if (options.dateTo) {
    query.paymentDate = { ...query.paymentDate, $lte: options.dateTo };
  }
  
  return this.find(query).sort({ paymentDate: -1 });
};

// Static method to get revenue analytics
paymentSchema.statics.getRevenueAnalytics = function(filters = {}) {
  const matchStage = { status: 'completed' };
  
  if (filters.apiId) {
    matchStage.apiId = mongoose.Types.ObjectId(filters.apiId);
  }
  
  if (filters.userId) {
    matchStage.userId = mongoose.Types.ObjectId(filters.userId);
  }
  
  if (filters.dateFrom || filters.dateTo) {
    matchStage.completedAt = {};
    if (filters.dateFrom) matchStage.completedAt.$gte = filters.dateFrom;
    if (filters.dateTo) matchStage.completedAt.$lte = filters.dateTo;
  }
  
  return this.aggregate([
    { $match: matchStage },
    {
      $group: {
        _id: null,
        totalRevenue: { $sum: '$amount' },
        totalFees: { $sum: { $add: ['$fees.platformFee', '$fees.processingFee'] } },
        netRevenue: { $sum: '$fees.vendorAmount' },
        paymentCount: { $sum: 1 },
        averagePayment: { $avg: '$amount' }
      }
    }
  ]);
};

// Static method to find pending retries
paymentSchema.statics.findPendingRetries = function() {
  return this.find({
    status: 'failed',
    'retry.nextRetryAt': { $lte: new Date() },
    'retry.count': { $lt: '$retry.maxRetries' }
  });
};

module.exports = mongoose.model('Payment', paymentSchema);
