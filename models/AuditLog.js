const mongoose = require('mongoose');

const auditLogSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  actionType: {
    type: String,
    required: true,
    enum: [
      // User actions
      'user_login', 'user_logout', 'user_register', 'user_update', 'user_delete',
      'password_change', 'password_reset', '2fa_enable', '2fa_disable',
      
      // API actions
      'api_create', 'api_update', 'api_delete', 'api_publish', 'api_unpublish',
      'api_test', 'api_view',
      
      // Subscription actions
      'subscription_create', 'subscription_cancel', 'subscription_renew',
      'subscription_suspend', 'subscription_reactivate',
      
      // Payment actions
      'payment_process', 'payment_success', 'payment_failure', 'payment_refund',
      'payment_dispute',
      
      // Support actions
      'ticket_create', 'ticket_update', 'ticket_assign', 'ticket_resolve',
      'ticket_close', 'ticket_escalate',
      
      // Admin actions
      'admin_user_impersonate', 'admin_user_ban', 'admin_user_unban',
      'admin_api_approve', 'admin_api_reject', 'admin_system_config',
      
      // Security actions
      'security_login_failed', 'security_account_locked', 'security_suspicious_activity',
      'security_api_key_compromised', 'security_rate_limit_exceeded',
      
      // System actions
      'system_backup', 'system_maintenance', 'system_error', 'system_alert'
    ]
  },
  targetType: {
    type: String,
    enum: ['User', 'API', 'Subscription', 'Payment', 'SupportTicket', 'System', 'Config'],
    required: true
  },
  targetId: {
    type: mongoose.Schema.Types.ObjectId,
    required: function() {
      return this.targetType !== 'System';
    }
  },
  timestamp: {
    type: Date,
    default: Date.now,
    required: true
  },
  ipAddress: {
    type: String,
    required: true
  },
  userAgent: {
    type: String,
    trim: true
  },
  sessionId: {
    type: String
  },
  requestId: {
    type: String
  },
  details: {
    // Before and after values for updates
    before: mongoose.Schema.Types.Mixed,
    after: mongoose.Schema.Types.Mixed,
    
    // Additional context
    reason: String,
    description: String,
    metadata: mongoose.Schema.Types.Mixed,
    
    // Request details
    endpoint: String,
    method: String,
    statusCode: Number,
    responseTime: Number,
    
    // Error details
    error: {
      message: String,
      code: String,
      stack: String
    }
  },
  severity: {
    type: String,
    enum: ['low', 'medium', 'high', 'critical'],
    default: 'medium'
  },
  category: {
    type: String,
    enum: ['authentication', 'authorization', 'data_access', 'data_modification', 
           'system_access', 'security', 'compliance', 'performance', 'error'],
    required: true
  },
  source: {
    type: String,
    enum: ['web', 'api', 'mobile', 'system', 'admin', 'cron'],
    default: 'web'
  },
  geolocation: {
    country: String,
    region: String,
    city: String,
    latitude: Number,
    longitude: Number,
    timezone: String
  },
  compliance: {
    gdprRelevant: { type: Boolean, default: false },
    hipaaRelevant: { type: Boolean, default: false },
    pciRelevant: { type: Boolean, default: false },
    retentionPeriod: { type: Number, default: 2555 } // days (7 years default)
  },
  flags: {
    isAnomaly: { type: Boolean, default: false },
    isSuspicious: { type: Boolean, default: false },
    requiresReview: { type: Boolean, default: false },
    isAutomated: { type: Boolean, default: false },
    reviewed: { type: Boolean, default: false },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    },
    reviewedAt: Date,
    reviewNotes: String
  }
}, {
  timestamps: false, // We use custom timestamp
  toJSON: {
    transform: function(doc, ret) {
      delete ret.__v;
      // Remove sensitive data from details for non-admin users
      if (ret.details && ret.details.error && ret.details.error.stack) {
        ret.details.error.stack = '[REDACTED]';
      }
      return ret;
    }
  }
});

// Indexes for performance and queries
auditLogSchema.index({ userId: 1, timestamp: -1 });
auditLogSchema.index({ actionType: 1, timestamp: -1 });
auditLogSchema.index({ targetType: 1, targetId: 1, timestamp: -1 });
auditLogSchema.index({ timestamp: -1 });
auditLogSchema.index({ ipAddress: 1, timestamp: -1 });
auditLogSchema.index({ category: 1, timestamp: -1 });
auditLogSchema.index({ severity: 1, timestamp: -1 });

// Compound indexes for common queries
auditLogSchema.index({ userId: 1, actionType: 1, timestamp: -1 });
auditLogSchema.index({ category: 1, severity: 1, timestamp: -1 });
auditLogSchema.index({ 'flags.isSuspicious': 1, timestamp: -1 });
auditLogSchema.index({ 'flags.requiresReview': 1, 'flags.reviewed': 1 });

// TTL index based on compliance retention period
auditLogSchema.index({ timestamp: 1 }, { 
  expireAfterSeconds: 0, // Will be calculated based on compliance.retentionPeriod
  partialFilterExpression: { 'compliance.retentionPeriod': { $exists: true } }
});

// Text search index for details
auditLogSchema.index({
  'details.description': 'text',
  'details.reason': 'text',
  actionType: 'text'
});

// Virtual for age in days
auditLogSchema.virtual('ageInDays').get(function() {
  return Math.floor((new Date() - this.timestamp) / (1000 * 60 * 60 * 24));
});

// Virtual for is expired (based on retention period)
auditLogSchema.virtual('isExpired').get(function() {
  const retentionDays = this.compliance.retentionPeriod || 2555; // 7 years default
  return this.ageInDays > retentionDays;
});

// Pre-save middleware
auditLogSchema.pre('save', function(next) {
  // Set category based on action type if not provided
  if (!this.category) {
    this.category = this.getCategoryFromAction();
  }
  
  // Set severity based on action type if not provided
  if (!this.severity || this.severity === 'medium') {
    this.severity = this.getSeverityFromAction();
  }
  
  // Flag suspicious activities
  this.flags.isSuspicious = this.checkSuspiciousActivity();
  
  // Flag if requires review
  this.flags.requiresReview = this.checkRequiresReview();
  
  // Set compliance flags
  this.setComplianceFlags();
  
  next();
});

// Method to get category from action type
auditLogSchema.methods.getCategoryFromAction = function() {
  const actionCategoryMap = {
    'user_login': 'authentication',
    'user_logout': 'authentication',
    'user_register': 'authentication',
    'password_change': 'authentication',
    'password_reset': 'authentication',
    '2fa_enable': 'security',
    '2fa_disable': 'security',
    'security_login_failed': 'security',
    'security_account_locked': 'security',
    'security_suspicious_activity': 'security',
    'security_api_key_compromised': 'security',
    'security_rate_limit_exceeded': 'security',
    'user_update': 'data_modification',
    'user_delete': 'data_modification',
    'api_create': 'data_modification',
    'api_update': 'data_modification',
    'api_delete': 'data_modification',
    'api_view': 'data_access',
    'api_test': 'data_access',
    'admin_user_impersonate': 'system_access',
    'admin_system_config': 'system_access',
    'system_error': 'error',
    'system_backup': 'system_access',
    'system_maintenance': 'system_access'
  };
  
  return actionCategoryMap[this.actionType] || 'data_access';
};

// Method to get severity from action type
auditLogSchema.methods.getSeverityFromAction = function() {
  const criticalActions = [
    'user_delete', 'api_delete', 'admin_user_ban', 'security_api_key_compromised',
    'security_suspicious_activity', 'system_error'
  ];
  
  const highActions = [
    'admin_user_impersonate', 'admin_system_config', 'security_account_locked',
    'payment_dispute', 'security_rate_limit_exceeded'
  ];
  
  const lowActions = [
    'user_login', 'user_logout', 'api_view', 'api_test'
  ];
  
  if (criticalActions.includes(this.actionType)) return 'critical';
  if (highActions.includes(this.actionType)) return 'high';
  if (lowActions.includes(this.actionType)) return 'low';
  
  return 'medium';
};

// Method to check for suspicious activity
auditLogSchema.methods.checkSuspiciousActivity = function() {
  const suspiciousActions = [
    'security_login_failed', 'security_account_locked', 'security_suspicious_activity',
    'security_api_key_compromised', 'security_rate_limit_exceeded'
  ];
  
  return suspiciousActions.includes(this.actionType);
};

// Method to check if requires review
auditLogSchema.methods.checkRequiresReview = function() {
  const reviewActions = [
    'user_delete', 'api_delete', 'admin_user_ban', 'admin_user_impersonate',
    'security_api_key_compromised', 'payment_dispute', 'system_error'
  ];
  
  return reviewActions.includes(this.actionType) || this.severity === 'critical';
};

// Method to set compliance flags
auditLogSchema.methods.setComplianceFlags = function() {
  const gdprActions = [
    'user_register', 'user_update', 'user_delete', 'user_login'
  ];
  
  const pciActions = [
    'payment_process', 'payment_success', 'payment_failure', 'payment_refund'
  ];
  
  this.compliance.gdprRelevant = gdprActions.includes(this.actionType);
  this.compliance.pciRelevant = pciActions.includes(this.actionType);
  
  // Set longer retention for compliance-relevant logs
  if (this.compliance.gdprRelevant || this.compliance.pciRelevant) {
    this.compliance.retentionPeriod = 2555; // 7 years
  }
};

// Static method to log audit event
auditLogSchema.statics.logEvent = function(eventData) {
  const log = new this(eventData);
  return log.save();
};

// Static method to get audit statistics
auditLogSchema.statics.getAuditStats = function(filters = {}) {
  const matchStage = {};
  
  if (filters.userId) {
    matchStage.userId = mongoose.Types.ObjectId(filters.userId);
  }
  
  if (filters.actionType) {
    matchStage.actionType = filters.actionType;
  }
  
  if (filters.category) {
    matchStage.category = filters.category;
  }
  
  if (filters.severity) {
    matchStage.severity = filters.severity;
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
        totalEvents: { $sum: 1 },
        criticalEvents: { $sum: { $cond: [{ $eq: ['$severity', 'critical'] }, 1, 0] } },
        highEvents: { $sum: { $cond: [{ $eq: ['$severity', 'high'] }, 1, 0] } },
        suspiciousEvents: { $sum: { $cond: ['$flags.isSuspicious', 1, 0] } },
        reviewPendingEvents: { 
          $sum: { 
            $cond: [
              { $and: ['$flags.requiresReview', { $eq: ['$flags.reviewed', false] }] }, 
              1, 
              0
            ] 
          } 
        },
        uniqueUsers: { $addToSet: '$userId' },
        uniqueIPs: { $addToSet: '$ipAddress' },
        categories: { $addToSet: '$category' },
        actionTypes: { $addToSet: '$actionType' }
      }
    },
    {
      $project: {
        totalEvents: 1,
        criticalEvents: 1,
        highEvents: 1,
        suspiciousEvents: 1,
        reviewPendingEvents: 1,
        uniqueUserCount: { $size: '$uniqueUsers' },
        uniqueIPCount: { $size: '$uniqueIPs' },
        categoryCount: { $size: '$categories' },
        actionTypeCount: { $size: '$actionTypes' }
      }
    }
  ]);
};

// Static method to get events by time period
auditLogSchema.statics.getEventsByPeriod = function(filters = {}, groupBy = 'day') {
  const matchStage = {};
  
  if (filters.userId) {
    matchStage.userId = mongoose.Types.ObjectId(filters.userId);
  }
  
  if (filters.category) {
    matchStage.category = filters.category;
  }
  
  if (filters.severity) {
    matchStage.severity = filters.severity;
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
        events: { $sum: 1 },
        criticalEvents: { $sum: { $cond: [{ $eq: ['$severity', 'critical'] }, 1, 0] } },
        suspiciousEvents: { $sum: { $cond: ['$flags.isSuspicious', 1, 0] } },
        uniqueUsers: { $addToSet: '$userId' },
        actionTypes: { $addToSet: '$actionType' }
      }
    },
    {
      $project: {
        events: 1,
        criticalEvents: 1,
        suspiciousEvents: 1,
        uniqueUserCount: { $size: '$uniqueUsers' },
        actionTypeCount: { $size: '$actionTypes' }
      }
    },
    { $sort: { '_id.year': 1, '_id.month': 1, '_id.day': 1, '_id.hour': 1 } }
  ]);
};

// Static method to find suspicious activities
auditLogSchema.statics.findSuspiciousActivities = function(filters = {}) {
  const matchStage = { 'flags.isSuspicious': true };
  
  if (filters.userId) {
    matchStage.userId = mongoose.Types.ObjectId(filters.userId);
  }
  
  if (filters.dateFrom || filters.dateTo) {
    matchStage.timestamp = {};
    if (filters.dateFrom) matchStage.timestamp.$gte = filters.dateFrom;
    if (filters.dateTo) matchStage.timestamp.$lte = filters.dateTo;
  }
  
  return this.find(matchStage)
    .populate('userId', 'username email')
    .sort({ timestamp: -1 });
};

// Static method to find events requiring review
auditLogSchema.statics.findEventsRequiringReview = function() {
  return this.find({
    'flags.requiresReview': true,
    'flags.reviewed': false
  })
  .populate('userId', 'username email')
  .sort({ severity: -1, timestamp: -1 });
};

module.exports = mongoose.model('AuditLog', auditLogSchema);
