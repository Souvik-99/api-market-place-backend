const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  type: {
    type: String,
    enum: [
      // Subscription notifications
      'subscription_created', 'subscription_renewed', 'subscription_expiring', 
      'subscription_expired', 'subscription_cancelled', 'subscription_suspended',
      
      // Payment notifications
      'payment_successful', 'payment_failed', 'payment_refunded', 
      'payment_dispute', 'invoice_generated',
      
      // API notifications
      'api_approved', 'api_rejected', 'api_updated', 'api_deprecated',
      'api_maintenance', 'api_outage', 'api_restored',
      
      // Support notifications
      'ticket_created', 'ticket_updated', 'ticket_assigned', 
      'ticket_resolved', 'ticket_closed', 'ticket_escalated',
      
      // Security notifications
      'login_suspicious', 'password_changed', 'api_key_compromised',
      'account_locked', 'new_device_login', '2fa_enabled', '2fa_disabled',
      
      // System notifications
      'system_maintenance', 'system_update', 'terms_updated',
      'privacy_policy_updated', 'feature_announcement',
      
      // Marketing notifications
      'promotion_available', 'newsletter', 'product_update',
      'usage_report', 'billing_summary'
    ],
    required: true
  },
  title: {
    type: String,
    required: true,
    trim: true,
    maxlength: 200
  },
  message: {
    type: String,
    required: true,
    trim: true,
    maxlength: 1000
  },
  status: {
    type: String,
    enum: ['unread', 'read', 'archived', 'deleted'],
    default: 'unread'
  },
  priority: {
    type: String,
    enum: ['low', 'medium', 'high', 'urgent'],
    default: 'medium'
  },
  category: {
    type: String,
    enum: ['info', 'success', 'warning', 'error', 'security'],
    default: 'info'
  },
  channels: {
    inApp: {
      enabled: { type: Boolean, default: true },
      delivered: { type: Boolean, default: false },
      deliveredAt: Date
    },
    email: {
      enabled: { type: Boolean, default: false },
      delivered: { type: Boolean, default: false },
      deliveredAt: Date,
      emailId: String,
      bounced: { type: Boolean, default: false },
      opened: { type: Boolean, default: false },
      openedAt: Date
    },
    sms: {
      enabled: { type: Boolean, default: false },
      delivered: { type: Boolean, default: false },
      deliveredAt: Date,
      smsId: String,
      failed: { type: Boolean, default: false }
    },
    push: {
      enabled: { type: Boolean, default: false },
      delivered: { type: Boolean, default: false },
      deliveredAt: Date,
      pushId: String,
      clicked: { type: Boolean, default: false },
      clickedAt: Date
    }
  },
  metadata: {
    relatedId: mongoose.Schema.Types.ObjectId,
    relatedType: {
      type: String,
      enum: ['API', 'Subscription', 'Payment', 'SupportTicket', 'User', 'System']
    },
    actionUrl: String,
    actionText: String,
    imageUrl: String,
    tags: [String],
    templateId: String,
    variables: mongoose.Schema.Types.Mixed,
    source: {
      type: String,
      enum: ['system', 'admin', 'api', 'webhook', 'scheduled'],
      default: 'system'
    }
  },
  scheduling: {
    scheduledFor: Date,
    isScheduled: { type: Boolean, default: false },
    sent: { type: Boolean, default: false },
    sentAt: Date,
    retryCount: { type: Number, default: 0 },
    maxRetries: { type: Number, default: 3 },
    nextRetryAt: Date
  },
  personalization: {
    recipientName: String,
    recipientEmail: String,
    locale: { type: String, default: 'en' },
    timezone: String,
    customData: mongoose.Schema.Types.Mixed
  },
  analytics: {
    delivered: { type: Boolean, default: false },
    opened: { type: Boolean, default: false },
    clicked: { type: Boolean, default: false },
    converted: { type: Boolean, default: false },
    deliveryTime: Number, // milliseconds
    openTime: Number, // milliseconds from delivery
    clickTime: Number // milliseconds from delivery
  },
  readAt: {
    type: Date
  },
  archivedAt: {
    type: Date
  },
  deletedAt: {
    type: Date
  },
  expiresAt: {
    type: Date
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
notificationSchema.index({ userId: 1, createdAt: -1 });
notificationSchema.index({ userId: 1, status: 1, createdAt: -1 });
notificationSchema.index({ type: 1, createdAt: -1 });
notificationSchema.index({ status: 1 });
notificationSchema.index({ priority: 1, createdAt: -1 });
notificationSchema.index({ 'scheduling.scheduledFor': 1, 'scheduling.sent': 1 });
notificationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

// Compound indexes
notificationSchema.index({ userId: 1, type: 1, status: 1 });
notificationSchema.index({ 'metadata.relatedType': 1, 'metadata.relatedId': 1 });

// Virtual for is expired
notificationSchema.virtual('isExpired').get(function() {
  return this.expiresAt && new Date() > this.expiresAt;
});

// Virtual for delivery status
notificationSchema.virtual('deliveryStatus').get(function() {
  const channels = this.channels;
  const delivered = [];
  const failed = [];
  
  if (channels.inApp.enabled) {
    if (channels.inApp.delivered) delivered.push('in-app');
    else failed.push('in-app');
  }
  
  if (channels.email.enabled) {
    if (channels.email.delivered && !channels.email.bounced) delivered.push('email');
    else failed.push('email');
  }
  
  if (channels.sms.enabled) {
    if (channels.sms.delivered && !channels.sms.failed) delivered.push('sms');
    else failed.push('sms');
  }
  
  if (channels.push.enabled) {
    if (channels.push.delivered) delivered.push('push');
    else failed.push('push');
  }
  
  return { delivered, failed };
});

// Pre-save middleware
notificationSchema.pre('save', function(next) {
  // Set expiration date if not provided (default 30 days)
  if (this.isNew && !this.expiresAt) {
    this.expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  }
  
  // Set read timestamp when status changes to read
  if (this.isModified('status') && this.status === 'read' && !this.readAt) {
    this.readAt = new Date();
  }
  
  // Set archived timestamp when status changes to archived
  if (this.isModified('status') && this.status === 'archived' && !this.archivedAt) {
    this.archivedAt = new Date();
  }
  
  // Set deleted timestamp when status changes to deleted
  if (this.isModified('status') && this.status === 'deleted' && !this.deletedAt) {
    this.deletedAt = new Date();
  }
  
  // Set personalization data from user if not provided
  if (this.isNew && this.userId && !this.personalization.recipientName) {
    this.populate('userId', 'fullName email preferences.language')
      .then(notification => {
        if (notification.userId) {
          this.personalization.recipientName = notification.userId.fullName;
          this.personalization.recipientEmail = notification.userId.email;
          this.personalization.locale = notification.userId.preferences?.language || 'en';
        }
      });
  }
  
  next();
});

// Method to mark as read
notificationSchema.methods.markAsRead = function() {
  this.status = 'read';
  this.readAt = new Date();
  return this.save();
};

// Method to mark as archived
notificationSchema.methods.archive = function() {
  this.status = 'archived';
  this.archivedAt = new Date();
  return this.save();
};

// Method to mark as deleted
notificationSchema.methods.softDelete = function() {
  this.status = 'deleted';
  this.deletedAt = new Date();
  return this.save();
};

// Method to mark channel as delivered
notificationSchema.methods.markDelivered = function(channel, deliveryId = null) {
  if (!this.channels[channel]) return false;
  
  this.channels[channel].delivered = true;
  this.channels[channel].deliveredAt = new Date();
  
  if (deliveryId) {
    this.channels[channel][`${channel}Id`] = deliveryId;
  }
  
  // Update analytics
  this.analytics.delivered = true;
  if (!this.analytics.deliveryTime) {
    this.analytics.deliveryTime = new Date() - this.createdAt;
  }
  
  return this.save();
};

// Method to mark email as opened
notificationSchema.methods.markEmailOpened = function() {
  if (this.channels.email.delivered && !this.channels.email.opened) {
    this.channels.email.opened = true;
    this.channels.email.openedAt = new Date();
    
    this.analytics.opened = true;
    this.analytics.openTime = new Date() - this.channels.email.deliveredAt;
    
    return this.save();
  }
  return Promise.resolve(this);
};

// Method to mark push as clicked
notificationSchema.methods.markPushClicked = function() {
  if (this.channels.push.delivered && !this.channels.push.clicked) {
    this.channels.push.clicked = true;
    this.channels.push.clickedAt = new Date();
    
    this.analytics.clicked = true;
    this.analytics.clickTime = new Date() - this.channels.push.deliveredAt;
    
    return this.save();
  }
  return Promise.resolve(this);
};

// Method to schedule notification
notificationSchema.methods.schedule = function(scheduledFor) {
  this.scheduling.scheduledFor = scheduledFor;
  this.scheduling.isScheduled = true;
  this.scheduling.sent = false;
  return this.save();
};

// Method to mark as sent
notificationSchema.methods.markSent = function() {
  this.scheduling.sent = true;
  this.scheduling.sentAt = new Date();
  return this.save();
};

// Static method to create notification
notificationSchema.statics.createNotification = function(notificationData) {
  const notification = new this(notificationData);
  return notification.save();
};

// Static method to get unread count for user
notificationSchema.statics.getUnreadCount = function(userId) {
  return this.countDocuments({
    userId: userId,
    status: 'unread'
  });
};

// Static method to get notifications for user
notificationSchema.statics.getForUser = function(userId, options = {}) {
  const query = { userId };
  
  if (options.status) {
    query.status = options.status;
  } else {
    query.status = { $ne: 'deleted' };
  }
  
  if (options.type) {
    query.type = options.type;
  }
  
  if (options.category) {
    query.category = options.category;
  }
  
  if (options.priority) {
    query.priority = options.priority;
  }
  
  const queryBuilder = this.find(query);
  
  if (options.limit) {
    queryBuilder.limit(options.limit);
  }
  
  if (options.skip) {
    queryBuilder.skip(options.skip);
  }
  
  return queryBuilder.sort({ createdAt: -1 });
};

// Static method to find scheduled notifications
notificationSchema.statics.findScheduled = function() {
  return this.find({
    'scheduling.isScheduled': true,
    'scheduling.sent': false,
    'scheduling.scheduledFor': { $lte: new Date() }
  });
};

// Static method to find notifications for retry
notificationSchema.statics.findForRetry = function() {
  return this.find({
    'scheduling.sent': false,
    'scheduling.retryCount': { $lt: '$scheduling.maxRetries' },
    'scheduling.nextRetryAt': { $lte: new Date() }
  });
};

// Static method to bulk mark as read
notificationSchema.statics.bulkMarkAsRead = function(userId, notificationIds = []) {
  const query = { userId, status: 'unread' };
  
  if (notificationIds.length > 0) {
    query._id = { $in: notificationIds };
  }
  
  return this.updateMany(query, {
    $set: {
      status: 'read',
      readAt: new Date()
    }
  });
};

// Static method to cleanup old notifications
notificationSchema.statics.cleanup = function(daysOld = 90) {
  const cutoffDate = new Date(Date.now() - daysOld * 24 * 60 * 60 * 1000);
  
  return this.deleteMany({
    $or: [
      { status: 'deleted' },
      { 
        status: 'archived',
        archivedAt: { $lt: cutoffDate }
      },
      {
        status: 'read',
        readAt: { $lt: cutoffDate }
      }
    ]
  });
};

// Static method to get notification analytics
notificationSchema.statics.getAnalytics = function(filters = {}) {
  const matchStage = {};
  
  if (filters.userId) {
    matchStage.userId = mongoose.Types.ObjectId(filters.userId);
  }
  
  if (filters.type) {
    matchStage.type = filters.type;
  }
  
  if (filters.dateFrom || filters.dateTo) {
    matchStage.createdAt = {};
    if (filters.dateFrom) matchStage.createdAt.$gte = filters.dateFrom;
    if (filters.dateTo) matchStage.createdAt.$lte = filters.dateTo;
  }
  
  return this.aggregate([
    { $match: matchStage },
    {
      $group: {
        _id: null,
        totalNotifications: { $sum: 1 },
        unreadCount: { $sum: { $cond: [{ $eq: ['$status', 'unread'] }, 1, 0] } },
        readCount: { $sum: { $cond: [{ $eq: ['$status', 'read'] }, 1, 0] } },
        deliveredCount: { $sum: { $cond: ['$analytics.delivered', 1, 0] } },
        openedCount: { $sum: { $cond: ['$analytics.opened', 1, 0] } },
        clickedCount: { $sum: { $cond: ['$analytics.clicked', 1, 0] } },
        averageDeliveryTime: { $avg: '$analytics.deliveryTime' },
        averageOpenTime: { $avg: '$analytics.openTime' },
        typeDistribution: { $addToSet: '$type' },
        priorityDistribution: { $addToSet: '$priority' }
      }
    },
    {
      $project: {
        totalNotifications: 1,
        unreadCount: 1,
        readCount: 1,
        deliveredCount: 1,
        openedCount: 1,
        clickedCount: 1,
        readRate: {
          $multiply: [
            { $divide: ['$readCount', '$totalNotifications'] },
            100
          ]
        },
        deliveryRate: {
          $multiply: [
            { $divide: ['$deliveredCount', '$totalNotifications'] },
            100
          ]
        },
        openRate: {
          $multiply: [
            { $divide: ['$openedCount', '$deliveredCount'] },
            100
          ]
        },
        clickRate: {
          $multiply: [
            { $divide: ['$clickedCount', '$openedCount'] },
            100
          ]
        },
        averageDeliveryTime: { $round: ['$averageDeliveryTime', 2] },
        averageOpenTime: { $round: ['$averageOpenTime', 2] }
      }
    }
  ]);
};

module.exports = mongoose.model('Notification', notificationSchema);
