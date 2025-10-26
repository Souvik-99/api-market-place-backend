const mongoose = require('mongoose');

const ratingSchema = new mongoose.Schema({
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
  subscriptionId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Subscription',
    required: true
  },
  rating: {
    type: Number,
    required: true,
    min: 1,
    max: 5,
    validate: {
      validator: Number.isInteger,
      message: 'Rating must be an integer between 1 and 5'
    }
  },
  reviewText: {
    type: String,
    trim: true,
    maxlength: 2000
  },
  reviewTitle: {
    type: String,
    trim: true,
    maxlength: 100
  },
  aspects: {
    documentation: {
      type: Number,
      min: 1,
      max: 5,
      validate: {
        validator: Number.isInteger,
        message: 'Documentation rating must be an integer between 1 and 5'
      }
    },
    performance: {
      type: Number,
      min: 1,
      max: 5,
      validate: {
        validator: Number.isInteger,
        message: 'Performance rating must be an integer between 1 and 5'
      }
    },
    reliability: {
      type: Number,
      min: 1,
      max: 5,
      validate: {
        validator: Number.isInteger,
        message: 'Reliability rating must be an integer between 1 and 5'
      }
    },
    support: {
      type: Number,
      min: 1,
      max: 5,
      validate: {
        validator: Number.isInteger,
        message: 'Support rating must be an integer between 1 and 5'
      }
    },
    easeOfUse: {
      type: Number,
      min: 1,
      max: 5,
      validate: {
        validator: Number.isInteger,
        message: 'Ease of use rating must be an integer between 1 and 5'
      }
    },
    valueForMoney: {
      type: Number,
      min: 1,
      max: 5,
      validate: {
        validator: Number.isInteger,
        message: 'Value for money rating must be an integer between 1 and 5'
      }
    }
  },
  helpfulVotes: {
    count: {
      type: Number,
      default: 0,
      min: 0
    },
    voters: [{
      userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User'
      },
      isHelpful: {
        type: Boolean,
        required: true
      },
      votedAt: {
        type: Date,
        default: Date.now
      }
    }]
  },
  verified: {
    type: Boolean,
    default: false
  },
  verifiedAt: {
    type: Date
  },
  status: {
    type: String,
    enum: ['pending', 'approved', 'rejected', 'flagged'],
    default: 'pending'
  },
  moderationNotes: {
    type: String,
    trim: true
  },
  moderatedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  moderatedAt: {
    type: Date
  },
  flags: {
    isSpam: { type: Boolean, default: false },
    isInappropriate: { type: Boolean, default: false },
    isFake: { type: Boolean, default: false },
    reportCount: { type: Number, default: 0 },
    reports: [{
      reportedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User'
      },
      reason: {
        type: String,
        enum: ['spam', 'inappropriate', 'fake', 'offensive', 'irrelevant']
      },
      reportedAt: {
        type: Date,
        default: Date.now
      },
      notes: String
    }]
  },
  metadata: {
    usageDuration: Number, // days of usage before review
    planType: String,
    version: String, // API version when reviewed
    deviceType: {
      type: String,
      enum: ['desktop', 'mobile', 'tablet', 'server']
    },
    source: {
      type: String,
      enum: ['web', 'mobile', 'email'],
      default: 'web'
    }
  },
  editHistory: [{
    editedAt: {
      type: Date,
      default: Date.now
    },
    previousRating: Number,
    previousReviewText: String,
    reason: String
  }],
  response: {
    vendorResponse: {
      message: String,
      respondedAt: Date,
      respondedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User'
      }
    },
    adminResponse: {
      message: String,
      respondedAt: Date,
      respondedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User'
      }
    }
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
ratingSchema.index({ apiId: 1, createdAt: -1 });
ratingSchema.index({ userId: 1, createdAt: -1 });
ratingSchema.index({ apiId: 1, userId: 1 }, { unique: true }); // One rating per user per API
ratingSchema.index({ rating: 1 });
ratingSchema.index({ status: 1 });
ratingSchema.index({ verified: 1 });
ratingSchema.index({ 'helpfulVotes.count': -1 });

// Compound indexes
ratingSchema.index({ apiId: 1, status: 1, rating: -1 });
ratingSchema.index({ status: 1, createdAt: -1 });
ratingSchema.index({ 'flags.reportCount': -1, status: 1 });

// Text search index
ratingSchema.index({
  reviewText: 'text',
  reviewTitle: 'text'
});

// Virtual for helpful percentage
ratingSchema.virtual('helpfulPercentage').get(function() {
  if (this.helpfulVotes.voters.length === 0) return 0;
  const helpfulCount = this.helpfulVotes.voters.filter(vote => vote.isHelpful).length;
  return Math.round((helpfulCount / this.helpfulVotes.voters.length) * 100);
});

// Virtual for average aspect rating
ratingSchema.virtual('averageAspectRating').get(function() {
  const aspects = this.aspects;
  const aspectValues = Object.values(aspects).filter(val => val !== undefined && val !== null);
  
  if (aspectValues.length === 0) return null;
  
  const sum = aspectValues.reduce((acc, val) => acc + val, 0);
  return Math.round((sum / aspectValues.length) * 100) / 100;
});

// Virtual for is editable (within 24 hours)
ratingSchema.virtual('isEditable').get(function() {
  const hoursSinceCreation = (new Date() - this.createdAt) / (1000 * 60 * 60);
  return hoursSinceCreation <= 24 && this.status === 'approved';
});

// Pre-save middleware
ratingSchema.pre('save', async function(next) {
  // Verify user has active subscription to the API
  if (this.isNew) {
    const Subscription = mongoose.model('Subscription');
    const subscription = await Subscription.findOne({
      _id: this.subscriptionId,
      userId: this.userId,
      apiId: this.apiId,
      status: { $in: ['active', 'expired'] } // Allow rating even after expiry
    });
    
    if (!subscription) {
      const error = new Error('User must have a subscription to rate this API');
      error.name = 'ValidationError';
      return next(error);
    }
    
    // Set usage duration
    const usageDays = Math.floor((new Date() - subscription.startDate) / (1000 * 60 * 60 * 24));
    this.metadata.usageDuration = usageDays;
    this.metadata.planType = subscription.planDetails.name;
  }
  
  // Auto-verify if user has been using API for more than 7 days
  if (this.isNew && this.metadata.usageDuration >= 7) {
    this.verified = true;
    this.verifiedAt = new Date();
  }
  
  // Auto-approve if verified and no flags
  if (this.verified && !this.flags.isSpam && !this.flags.isInappropriate && !this.flags.isFake) {
    this.status = 'approved';
  }
  
  next();
});

// Post-save middleware to update API ratings
ratingSchema.post('save', async function(doc) {
  if (doc.status === 'approved') {
    await doc.updateAPIRating();
  }
});

// Post-remove middleware to update API ratings
ratingSchema.post('remove', async function(doc) {
  await doc.updateAPIRating();
});

// Method to update API rating
ratingSchema.methods.updateAPIRating = async function() {
  const API = mongoose.model('API');
  const Rating = mongoose.model('Rating');
  
  // Get all approved ratings for this API
  const ratings = await Rating.find({
    apiId: this.apiId,
    status: 'approved'
  });
  
  if (ratings.length === 0) {
    // No ratings, reset to defaults
    await API.findByIdAndUpdate(this.apiId, {
      'ratings.average': 0,
      'ratings.count': 0,
      'ratings.distribution': {
        five: 0, four: 0, three: 0, two: 0, one: 0
      }
    });
    return;
  }
  
  // Calculate new average and distribution
  const distribution = { five: 0, four: 0, three: 0, two: 0, one: 0 };
  let totalRating = 0;
  
  ratings.forEach(rating => {
    totalRating += rating.rating;
    switch (rating.rating) {
      case 5: distribution.five++; break;
      case 4: distribution.four++; break;
      case 3: distribution.three++; break;
      case 2: distribution.two++; break;
      case 1: distribution.one++; break;
    }
  });
  
  const average = Math.round((totalRating / ratings.length) * 100) / 100;
  
  await API.findByIdAndUpdate(this.apiId, {
    'ratings.average': average,
    'ratings.count': ratings.length,
    'ratings.distribution': distribution
  });
};

// Method to vote helpful
ratingSchema.methods.voteHelpful = function(userId, isHelpful) {
  // Remove existing vote from this user
  this.helpfulVotes.voters = this.helpfulVotes.voters.filter(
    vote => vote.userId.toString() !== userId.toString()
  );
  
  // Add new vote
  this.helpfulVotes.voters.push({
    userId,
    isHelpful,
    votedAt: new Date()
  });
  
  // Update count
  this.helpfulVotes.count = this.helpfulVotes.voters.filter(vote => vote.isHelpful).length;
  
  return this.save();
};

// Method to report rating
ratingSchema.methods.report = function(reportedBy, reason, notes = '') {
  this.flags.reports.push({
    reportedBy,
    reason,
    notes,
    reportedAt: new Date()
  });
  
  this.flags.reportCount = this.flags.reports.length;
  
  // Auto-flag if multiple reports
  if (this.flags.reportCount >= 3) {
    this.status = 'flagged';
    
    // Set specific flags based on report reasons
    const reasons = this.flags.reports.map(report => report.reason);
    if (reasons.includes('spam')) this.flags.isSpam = true;
    if (reasons.includes('inappropriate') || reasons.includes('offensive')) {
      this.flags.isInappropriate = true;
    }
    if (reasons.includes('fake')) this.flags.isFake = true;
  }
  
  return this.save();
};

// Method to moderate rating
ratingSchema.methods.moderate = function(moderatorId, status, notes = '') {
  this.status = status;
  this.moderatedBy = moderatorId;
  this.moderatedAt = new Date();
  this.moderationNotes = notes;
  
  return this.save();
};

// Method to add vendor response
ratingSchema.methods.addVendorResponse = function(vendorId, message) {
  this.response.vendorResponse = {
    message,
    respondedAt: new Date(),
    respondedBy: vendorId
  };
  
  return this.save();
};

// Method to edit rating
ratingSchema.methods.editRating = function(newRating, newReviewText, reason = '') {
  // Save edit history
  this.editHistory.push({
    editedAt: new Date(),
    previousRating: this.rating,
    previousReviewText: this.reviewText,
    reason
  });
  
  // Update rating
  this.rating = newRating;
  this.reviewText = newReviewText;
  
  return this.save();
};

// Static method to get rating statistics for API
ratingSchema.statics.getAPIRatingStats = function(apiId) {
  return this.aggregate([
    {
      $match: {
        apiId: mongoose.Types.ObjectId(apiId),
        status: 'approved'
      }
    },
    {
      $group: {
        _id: null,
        totalRatings: { $sum: 1 },
        averageRating: { $avg: '$rating' },
        distribution: {
          $push: '$rating'
        },
        averageAspects: {
          documentation: { $avg: '$aspects.documentation' },
          performance: { $avg: '$aspects.performance' },
          reliability: { $avg: '$aspects.reliability' },
          support: { $avg: '$aspects.support' },
          easeOfUse: { $avg: '$aspects.easeOfUse' },
          valueForMoney: { $avg: '$aspects.valueForMoney' }
        },
        verifiedCount: {
          $sum: { $cond: ['$verified', 1, 0] }
        }
      }
    },
    {
      $project: {
        totalRatings: 1,
        averageRating: { $round: ['$averageRating', 2] },
        distribution: {
          five: {
            $size: {
              $filter: {
                input: '$distribution',
                cond: { $eq: ['$$this', 5] }
              }
            }
          },
          four: {
            $size: {
              $filter: {
                input: '$distribution',
                cond: { $eq: ['$$this', 4] }
              }
            }
          },
          three: {
            $size: {
              $filter: {
                input: '$distribution',
                cond: { $eq: ['$$this', 3] }
              }
            }
          },
          two: {
            $size: {
              $filter: {
                input: '$distribution',
                cond: { $eq: ['$$this', 2] }
              }
            }
          },
          one: {
            $size: {
              $filter: {
                input: '$distribution',
                cond: { $eq: ['$$this', 1] }
              }
            }
          }
        },
        averageAspects: 1,
        verifiedCount: 1,
        verificationRate: {
          $multiply: [
            { $divide: ['$verifiedCount', '$totalRatings'] },
            100
          ]
        }
      }
    }
  ]);
};

// Static method to find top rated APIs
ratingSchema.statics.getTopRatedAPIs = function(limit = 10, minRatings = 5) {
  return this.aggregate([
    {
      $match: { status: 'approved' }
    },
    {
      $group: {
        _id: '$apiId',
        averageRating: { $avg: '$rating' },
        totalRatings: { $sum: 1 },
        verifiedRatings: { $sum: { $cond: ['$verified', 1, 0] } }
      }
    },
    {
      $match: {
        totalRatings: { $gte: minRatings }
      }
    },
    {
      $sort: {
        averageRating: -1,
        totalRatings: -1
      }
    },
    {
      $limit: limit
    },
    {
      $lookup: {
        from: 'apis',
        localField: '_id',
        foreignField: '_id',
        as: 'api'
      }
    },
    {
      $unwind: '$api'
    },
    {
      $project: {
        apiId: '$_id',
        apiName: '$api.name',
        averageRating: { $round: ['$averageRating', 2] },
        totalRatings: 1,
        verifiedRatings: 1
      }
    }
  ]);
};

module.exports = mongoose.model('Rating', ratingSchema);
