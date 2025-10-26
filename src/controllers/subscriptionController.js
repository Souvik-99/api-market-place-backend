const Subscription = require('../../models/Subscription');
const API = require('../../models/API');
const Payment = require('../../models/Payment');
const UsageLog = require('../../models/UsageLog');
const AuditLog = require('../../models/AuditLog');

/**
 * Subscription Controller
 * Business logic for subscription management
 */

class SubscriptionController {

  /**
   * Create subscription (subscribe to API)
   */
  async createSubscription(req, res) {
    try {
      const { apiId, planId } = req.body;
      const userId = req.user.userId;

      // Check if API exists
      const api = await API.findOne({ _id: apiId, isDeleted: false, status: 'active' });
      if (!api) {
        return res.status(404).json({
          success: false,
          error: 'API not found or not available'
        });
      }

      // Check if user already has active subscription
      const existingSubscription = await Subscription.findOne({
        userId,
        apiId,
        status: 'active'
      });

      if (existingSubscription) {
        return res.status(400).json({
          success: false,
          error: 'You already have an active subscription to this API'
        });
      }

      // Find the selected plan
      const selectedPlan = api.pricing.plans.find(plan => plan._id.toString() === planId);
      if (!selectedPlan) {
        return res.status(400).json({
          success: false,
          error: 'Invalid plan selected'
        });
      }

      // Create subscription
      const subscription = new Subscription({
        userId,
        apiId,
        planDetails: selectedPlan,
        status: selectedPlan.price === 0 ? 'active' : 'pending'
      });

      // Generate API key
      await subscription.generateApiKey();
      await subscription.save();

      // If paid plan, create payment record
      if (selectedPlan.price > 0) {
        const payment = new Payment({
          subscriptionId: subscription._id,
          userId,
          apiId,
          amount: selectedPlan.price,
          currency: selectedPlan.currency || 'USD',
          status: 'pending',
          paymentMethod: { type: 'stripe' }
        });
        await payment.save();
      }

      // Log subscription creation
      await AuditLog.create({
        userId,
        actionType: 'subscription_created',
        category: 'subscription_management',
        description: `Subscribed to API: ${api.name}`,
        resourceId: subscription._id,
        resourceType: 'Subscription',
        ipAddress: req.ip,
        userAgent: req.get('User-Agent')
      });

      // Update API metrics
      await API.findByIdAndUpdate(apiId, {
        $inc: { 'metrics.totalSubscribers': 1 }
      });

      const populatedSubscription = await Subscription.findById(subscription._id)
        .populate('apiId', 'name description')
        .populate('userId', 'fullName email');

      res.status(201).json({
        success: true,
        message: 'Subscription created successfully',
        data: { subscription: populatedSubscription }
      });

    } catch (error) {
      console.error('Create subscription error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to create subscription'
      });
    }
  }

  /**
   * Get user subscriptions
   */
  async getUserSubscriptions(req, res) {
    try {
      const userId = req.user.userId;
      const { page = 1, limit = 10, status } = req.query;

      const query = { userId };
      if (status) query.status = status;

      const skip = (page - 1) * limit;

      const [subscriptions, total] = await Promise.all([
        Subscription.find(query)
          .populate('apiId', 'name description categories')
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(parseInt(limit)),
        Subscription.countDocuments(query)
      ]);

      const totalPages = Math.ceil(total / limit);

      res.json({
        success: true,
        data: {
          subscriptions,
          pagination: {
            currentPage: parseInt(page),
            totalPages,
            totalSubscriptions: total,
            hasNextPage: page < totalPages,
            hasPrevPage: page > 1
          }
        }
      });

    } catch (error) {
      console.error('Get user subscriptions error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to fetch subscriptions'
      });
    }
  }

  /**
   * Get subscription by ID
   */
  async getSubscriptionById(req, res) {
    try {
      const { id } = req.params;
      const userId = req.user.userId;

      const subscription = await Subscription.findOne({
        _id: id,
        userId: req.user.role === 'admin' ? { $exists: true } : userId
      })
      .populate('apiId', 'name description categories')
      .populate('userId', 'fullName email');

      if (!subscription) {
        return res.status(404).json({
          success: false,
          error: 'Subscription not found'
        });
      }

      res.json({
        success: true,
        data: { subscription }
      });

    } catch (error) {
      console.error('Get subscription error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to fetch subscription'
      });
    }
  }

  /**
   * Cancel subscription
   */
  async cancelSubscription(req, res) {
    try {
      const { id } = req.params;
      const userId = req.user.userId;

      const subscription = await Subscription.findOne({
        _id: id,
        userId: req.user.role === 'admin' ? { $exists: true } : userId
      });

      if (!subscription) {
        return res.status(404).json({
          success: false,
          error: 'Subscription not found'
        });
      }

      if (subscription.status === 'cancelled') {
        return res.status(400).json({
          success: false,
          error: 'Subscription is already cancelled'
        });
      }

      // Cancel subscription
      subscription.status = 'cancelled';
      subscription.cancelledAt = new Date();
      await subscription.save();

      // Log cancellation
      await AuditLog.create({
        userId,
        actionType: 'subscription_cancelled',
        category: 'subscription_management',
        description: `Cancelled subscription: ${subscription._id}`,
        resourceId: subscription._id,
        resourceType: 'Subscription',
        ipAddress: req.ip,
        userAgent: req.get('User-Agent')
      });

      res.json({
        success: true,
        message: 'Subscription cancelled successfully'
      });

    } catch (error) {
      console.error('Cancel subscription error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to cancel subscription'
      });
    }
  }

  /**
   * Validate API key
   */
  async validateApiKey(req, res) {
    try {
      const { apiKey } = req.body;

      if (!apiKey) {
        return res.status(400).json({
          success: false,
          error: 'API key is required'
        });
      }

      const subscription = await Subscription.findOne({
        apiKeyHash: Subscription.hashApiKey(apiKey),
        status: 'active'
      }).populate('apiId', 'name rateLimit');

      if (!subscription) {
        return res.status(401).json({
          success: false,
          error: 'Invalid or inactive API key'
        });
      }

      // Check if subscription is expired
      if (subscription.endDate && subscription.endDate < new Date()) {
        return res.status(401).json({
          success: false,
          error: 'Subscription has expired'
        });
      }

      // Check usage quota
      if (subscription.usageQuota.limit > 0 && 
          subscription.usageQuota.used >= subscription.usageQuota.limit) {
        return res.status(429).json({
          success: false,
          error: 'Usage quota exceeded'
        });
      }

      res.json({
        success: true,
        data: {
          subscription: {
            id: subscription._id,
            apiId: subscription.apiId._id,
            apiName: subscription.apiId.name,
            userId: subscription.userId,
            usageQuota: subscription.usageQuota,
            rateLimit: subscription.apiId.rateLimit
          }
        }
      });

    } catch (error) {
      console.error('Validate API key error:', error);
      res.status(500).json({
        success: false,
        error: 'API key validation failed'
      });
    }
  }

  /**
   * Get subscription usage statistics
   */
  async getUsageStats(req, res) {
    try {
      const { id } = req.params;
      const userId = req.user.userId;

      const subscription = await Subscription.findOne({
        _id: id,
        userId: req.user.role === 'admin' ? { $exists: true } : userId
      });

      if (!subscription) {
        return res.status(404).json({
          success: false,
          error: 'Subscription not found'
        });
      }

      // Get usage logs for last 30 days
      const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

      const usageStats = await UsageLog.aggregate([
        {
          $match: {
            subscriptionId: subscription._id,
            timestamp: { $gte: thirtyDaysAgo }
          }
        },
        {
          $group: {
            _id: {
              date: { $dateToString: { format: '%Y-%m-%d', date: '$timestamp' } }
            },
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
            averageResponseTime: { $avg: '$response.responseTime' }
          }
        },
        { $sort: { '_id.date': 1 } }
      ]);

      res.json({
        success: true,
        data: {
          subscription: {
            id: subscription._id,
            usageQuota: subscription.usageQuota
          },
          usageStats
        }
      });

    } catch (error) {
      console.error('Get usage stats error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to fetch usage statistics'
      });
    }
  }

  /**
   * Regenerate API key
   */
  async regenerateApiKey(req, res) {
    try {
      const { id } = req.params;
      const userId = req.user.userId;

      const subscription = await Subscription.findOne({
        _id: id,
        userId
      });

      if (!subscription) {
        return res.status(404).json({
          success: false,
          error: 'Subscription not found'
        });
      }

      // Generate new API key
      await subscription.generateApiKey();
      await subscription.save();

      // Log key regeneration
      await AuditLog.create({
        userId,
        actionType: 'api_key_regenerated',
        category: 'security',
        description: `Regenerated API key for subscription: ${subscription._id}`,
        resourceId: subscription._id,
        resourceType: 'Subscription',
        ipAddress: req.ip,
        userAgent: req.get('User-Agent')
      });

      res.json({
        success: true,
        message: 'API key regenerated successfully',
        data: {
          apiKey: subscription.apiKey
        }
      });

    } catch (error) {
      console.error('Regenerate API key error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to regenerate API key'
      });
    }
  }
}

module.exports = new SubscriptionController();
