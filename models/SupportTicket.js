const mongoose = require('mongoose');

const commentSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  message: {
    type: String,
    required: true,
    trim: true,
    maxlength: 2000
  },
  isInternal: {
    type: Boolean,
    default: false
  },
  attachments: [{
    filename: String,
    url: String,
    size: Number,
    mimeType: String
  }],
  timestamp: {
    type: Date,
    default: Date.now
  }
}, { _id: true });

const supportTicketSchema = new mongoose.Schema({
  ticketNumber: {
    type: String,
    unique: true,
    required: true
  },
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  apiId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'API'
  },
  vendorId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  category: {
    type: String,
    enum: ['technical', 'billing', 'account', 'api_issue', 'feature_request', 'bug_report', 'general'],
    required: true,
    default: 'general'
  },
  title: {
    type: String,
    required: true,
    trim: true,
    maxlength: 200
  },
  description: {
    type: String,
    required: true,
    trim: true,
    maxlength: 5000
  },
  status: {
    type: String,
    enum: ['open', 'in_progress', 'waiting_for_customer', 'waiting_for_vendor', 'resolved', 'closed', 'cancelled'],
    default: 'open',
    required: true
  },
  priority: {
    type: String,
    enum: ['low', 'medium', 'high', 'urgent', 'critical'],
    default: 'medium',
    required: true
  },
  severity: {
    type: String,
    enum: ['minor', 'moderate', 'major', 'critical'],
    default: 'moderate'
  },
  assignedTo: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  assignedAt: {
    type: Date
  },
  assignedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  comments: [commentSchema],
  attachments: [{
    filename: {
      type: String,
      required: true
    },
    originalName: String,
    url: {
      type: String,
      required: true
    },
    size: {
      type: Number,
      required: true
    },
    mimeType: String,
    uploadedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    },
    uploadedAt: {
      type: Date,
      default: Date.now
    }
  }],
  tags: [{
    type: String,
    trim: true,
    lowercase: true
  }],
  relatedTickets: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'SupportTicket'
  }],
  escalation: {
    isEscalated: { type: Boolean, default: false },
    escalatedAt: Date,
    escalatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    },
    escalationReason: String,
    escalationLevel: {
      type: Number,
      min: 1,
      max: 3,
      default: 1
    }
  },
  sla: {
    responseTime: { type: Number }, // in hours
    resolutionTime: { type: Number }, // in hours
    firstResponseAt: Date,
    resolvedAt: Date,
    isBreached: { type: Boolean, default: false },
    breachReason: String
  },
  satisfaction: {
    rating: {
      type: Number,
      min: 1,
      max: 5
    },
    feedback: String,
    ratedAt: Date,
    ratedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    }
  },
  resolution: {
    summary: String,
    steps: [String],
    resolvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    },
    resolvedAt: Date,
    resolutionTime: Number, // in minutes
    followUpRequired: { type: Boolean, default: false },
    followUpDate: Date
  },
  metadata: {
    source: {
      type: String,
      enum: ['web', 'email', 'api', 'phone', 'chat'],
      default: 'web'
    },
    userAgent: String,
    ipAddress: String,
    referrer: String,
    subscriptionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Subscription'
    },
    errorLogs: [String],
    systemInfo: mongoose.Schema.Types.Mixed
  },
  notifications: {
    emailSent: { type: Boolean, default: false },
    smsNotified: { type: Boolean, default: false },
    lastNotificationAt: Date,
    notificationCount: { type: Number, default: 0 }
  },
  closedAt: {
    type: Date
  },
  closedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  closeReason: {
    type: String,
    enum: ['resolved', 'duplicate', 'invalid', 'wont_fix', 'user_cancelled']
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
supportTicketSchema.index({ ticketNumber: 1 }, { unique: true });
supportTicketSchema.index({ userId: 1 });
supportTicketSchema.index({ apiId: 1 });
supportTicketSchema.index({ vendorId: 1 });
supportTicketSchema.index({ assignedTo: 1 });
supportTicketSchema.index({ status: 1 });
supportTicketSchema.index({ priority: 1 });
supportTicketSchema.index({ category: 1 });
supportTicketSchema.index({ createdAt: -1 });
supportTicketSchema.index({ 'sla.isBreached': 1 });

// Compound indexes
supportTicketSchema.index({ status: 1, priority: -1, createdAt: -1 });
supportTicketSchema.index({ assignedTo: 1, status: 1 });
supportTicketSchema.index({ vendorId: 1, status: 1 });
supportTicketSchema.index({ userId: 1, status: 1, createdAt: -1 });

// Text search index
supportTicketSchema.index({ 
  title: 'text', 
  description: 'text', 
  tags: 'text',
  'comments.message': 'text'
});

// Virtual for days since creation
supportTicketSchema.virtual('daysSinceCreation').get(function() {
  const diffTime = new Date() - this.createdAt;
  return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
});

// Virtual for is overdue
supportTicketSchema.virtual('isOverdue').get(function() {
  if (this.status === 'closed' || this.status === 'resolved') return false;
  
  const priorityHours = {
    critical: 2,
    urgent: 4,
    high: 24,
    medium: 72,
    low: 168
  };
  
  const maxHours = priorityHours[this.priority] || 72;
  const hoursSinceCreation = (new Date() - this.createdAt) / (1000 * 60 * 60);
  
  return hoursSinceCreation > maxHours;
});

// Virtual for response time in hours
supportTicketSchema.virtual('responseTimeHours').get(function() {
  if (!this.sla.firstResponseAt) return null;
  return Math.round((this.sla.firstResponseAt - this.createdAt) / (1000 * 60 * 60));
});

// Pre-save middleware to generate ticket number
supportTicketSchema.pre('save', async function(next) {
  if (this.isNew && !this.ticketNumber) {
    const count = await this.constructor.countDocuments();
    const year = new Date().getFullYear();
    this.ticketNumber = `TKT-${year}-${String(count + 1).padStart(6, '0')}`;
  }
  
  // Set vendor ID based on API
  if (this.isNew && this.apiId && !this.vendorId) {
    const API = mongoose.model('API');
    const api = await API.findById(this.apiId).select('vendorId');
    if (api) {
      this.vendorId = api.vendorId;
    }
  }
  
  // Set SLA times based on priority
  if (this.isNew || this.isModified('priority')) {
    const slaHours = {
      critical: { response: 1, resolution: 4 },
      urgent: { response: 2, resolution: 8 },
      high: { response: 4, resolution: 24 },
      medium: { response: 8, resolution: 72 },
      low: { response: 24, resolution: 168 }
    };
    
    const sla = slaHours[this.priority] || slaHours.medium;
    this.sla.responseTime = sla.response;
    this.sla.resolutionTime = sla.resolution;
  }
  
  // Set first response time
  if (this.isModified('comments') && !this.sla.firstResponseAt) {
    const staffComment = this.comments.find(comment => {
      // Assume staff members are vendors or admins responding to user tickets
      return comment.userId.toString() !== this.userId.toString();
    });
    
    if (staffComment) {
      this.sla.firstResponseAt = staffComment.timestamp;
    }
  }
  
  // Set resolution time when status changes to resolved
  if (this.isModified('status') && this.status === 'resolved' && !this.resolution.resolvedAt) {
    this.resolution.resolvedAt = new Date();
    this.resolution.resolutionTime = Math.round((new Date() - this.createdAt) / (1000 * 60));
  }
  
  // Set closed date when status changes to closed
  if (this.isModified('status') && this.status === 'closed' && !this.closedAt) {
    this.closedAt = new Date();
  }
  
  next();
});

// Method to add comment
supportTicketSchema.methods.addComment = function(userId, message, isInternal = false, attachments = []) {
  this.comments.push({
    userId,
    message,
    isInternal,
    attachments,
    timestamp: new Date()
  });
  
  // Update status if waiting for customer/vendor
  if (this.status === 'waiting_for_customer' && userId.toString() === this.userId.toString()) {
    this.status = 'in_progress';
  } else if (this.status === 'waiting_for_vendor' && userId.toString() !== this.userId.toString()) {
    this.status = 'in_progress';
  }
  
  return this.save();
};

// Method to assign ticket
supportTicketSchema.methods.assignTo = function(assigneeId, assignedBy) {
  this.assignedTo = assigneeId;
  this.assignedAt = new Date();
  this.assignedBy = assignedBy;
  
  if (this.status === 'open') {
    this.status = 'in_progress';
  }
  
  return this.save();
};

// Method to escalate ticket
supportTicketSchema.methods.escalate = function(escalatedBy, reason, level = 1) {
  this.escalation = {
    isEscalated: true,
    escalatedAt: new Date(),
    escalatedBy,
    escalationReason: reason,
    escalationLevel: Math.min(level, 3)
  };
  
  // Increase priority if not already at highest
  const priorityLevels = ['low', 'medium', 'high', 'urgent', 'critical'];
  const currentIndex = priorityLevels.indexOf(this.priority);
  if (currentIndex < priorityLevels.length - 1) {
    this.priority = priorityLevels[currentIndex + 1];
  }
  
  return this.save();
};

// Method to resolve ticket
supportTicketSchema.methods.resolve = function(resolvedBy, summary, steps = []) {
  this.status = 'resolved';
  this.resolution = {
    summary,
    steps,
    resolvedBy,
    resolvedAt: new Date(),
    resolutionTime: Math.round((new Date() - this.createdAt) / (1000 * 60))
  };
  
  return this.save();
};

// Method to close ticket
supportTicketSchema.methods.close = function(closedBy, reason = 'resolved') {
  this.status = 'closed';
  this.closedAt = new Date();
  this.closedBy = closedBy;
  this.closeReason = reason;
  
  return this.save();
};

// Method to rate satisfaction
supportTicketSchema.methods.rateSatisfaction = function(rating, feedback = '', ratedBy) {
  this.satisfaction = {
    rating,
    feedback,
    ratedAt: new Date(),
    ratedBy
  };
  
  return this.save();
};

// Static method to find tickets by status
supportTicketSchema.statics.findByStatus = function(status) {
  return this.find({ status }).sort({ priority: -1, createdAt: -1 });
};

// Static method to find overdue tickets
supportTicketSchema.statics.findOverdue = function() {
  const now = new Date();
  
  return this.find({
    status: { $nin: ['closed', 'resolved'] },
    $expr: {
      $gt: [
        { $divide: [{ $subtract: [now, '$createdAt'] }, 1000 * 60 * 60] },
        '$sla.resolutionTime'
      ]
    }
  }).sort({ priority: -1, createdAt: 1 });
};

// Static method to find tickets by user
supportTicketSchema.statics.findByUser = function(userId, options = {}) {
  const query = { userId };
  
  if (options.status) {
    query.status = options.status;
  }
  
  if (options.category) {
    query.category = options.category;
  }
  
  return this.find(query).sort({ createdAt: -1 });
};

// Static method to find tickets by vendor
supportTicketSchema.statics.findByVendor = function(vendorId, options = {}) {
  const query = { vendorId };
  
  if (options.status) {
    query.status = options.status;
  }
  
  if (options.assignedTo) {
    query.assignedTo = options.assignedTo;
  }
  
  return this.find(query).sort({ priority: -1, createdAt: -1 });
};

// Static method to get ticket statistics
supportTicketSchema.statics.getStatistics = function(filters = {}) {
  const matchStage = {};
  
  if (filters.vendorId) {
    matchStage.vendorId = mongoose.Types.ObjectId(filters.vendorId);
  }
  
  if (filters.assignedTo) {
    matchStage.assignedTo = mongoose.Types.ObjectId(filters.assignedTo);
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
        total: { $sum: 1 },
        open: { $sum: { $cond: [{ $eq: ['$status', 'open'] }, 1, 0] } },
        inProgress: { $sum: { $cond: [{ $eq: ['$status', 'in_progress'] }, 1, 0] } },
        resolved: { $sum: { $cond: [{ $eq: ['$status', 'resolved'] }, 1, 0] } },
        closed: { $sum: { $cond: [{ $eq: ['$status', 'closed'] }, 1, 0] } },
        critical: { $sum: { $cond: [{ $eq: ['$priority', 'critical'] }, 1, 0] } },
        urgent: { $sum: { $cond: [{ $eq: ['$priority', 'urgent'] }, 1, 0] } },
        avgResolutionTime: { $avg: '$resolution.resolutionTime' },
        avgSatisfactionRating: { $avg: '$satisfaction.rating' }
      }
    }
  ]);
};

module.exports = mongoose.model('SupportTicket', supportTicketSchema);
