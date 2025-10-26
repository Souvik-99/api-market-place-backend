const atlasDB = require('../database');

/**
 * Subscription Service Database Configuration for MongoDB Atlas
 */

class SubscriptionServiceDB {
  constructor() {
    this.serviceName = 'subscription-service';
    this.isConnected = false;
  }

  /**
   * Initialize Subscription Service database connection to Atlas
   */
  async initialize() {
    try {
      console.log('🔄 Initializing Subscription Service database connection...');

      const connectionString = this.getConnectionString();

      await atlasDB.connect(connectionString, this.serviceName, {
        maxPoolSize: 4,
        appName: 'api-marketplace-subscription-service',
        readPreference: 'primary', // Ensure consistency for subscription operations
        readConcern: { level: 'majority' }
      });

      this.isConnected = true;
      await this.setupSubscriptionServiceConfig();

      console.log('✅ Subscription Service database initialized successfully');
      return atlasDB.connection;

    } catch (error) {
      console.error('❌ Subscription Service database initialization failed:', error);
      throw error;
    }
  }

  getConnectionString() {
    // Use local MongoDB connection string
    const mongoUri = process.env.MONGODB_URI || 'mongodb://localhost:27017/api_marketplace';
    return mongoUri;
  }

  async setupSubscriptionServiceConfig() {
    try {
      await this.createSubscriptionIndexes();
      await this.setupSubscriptionCollections();
      console.log('⚙️ Subscription Service configurations applied');
    } catch (error) {
      console.error('❌ Failed to setup Subscription Service config:', error);
      throw error;
    }
  }

  async createSubscriptionIndexes() {
    const Subscription = require('./models/Subscription');
    const UsageLog = require('./models/UsageLog');

    try {
      // Subscription collection indexes
      await Subscription.collection.createIndex(
        { userId: 1, apiId: 1 }, 
        { 
          background: true,
          name: 'user_api_subscription_idx'
        }
      );

      await Subscription.collection.createIndex(
        { apiKey: 1 }, 
        { 
          unique: true, 
          background: true,
          name: 'api_key_unique_idx'
        }
      );

      await Subscription.collection.createIndex(
        { status: 1, endDate: 1 }, 
        { 
          background: true,
          name: 'status_expiry_idx'
        }
      );

      await Subscription.collection.createIndex(
        { 'usageQuota.resetDate': 1 }, 
        { 
          background: true,
          name: 'quota_reset_idx'
        }
      );

      // Compound index for subscription management
      await Subscription.collection.createIndex(
        { 
          userId: 1, 
          status: 1, 
          endDate: -1 
        }, 
        { 
          background: true,
          name: 'user_subscription_mgmt_idx'
        }
      );

      // Index for API key validation (most frequent operation)
      await Subscription.collection.createIndex(
        { 
          apiKeyHash: 1, 
          status: 1 
        }, 
        { 
          background: true,
          name: 'api_key_validation_idx'
        }
      );

      // Usage log indexes for subscription service
      await UsageLog.collection.createIndex(
        { subscriptionId: 1, timestamp: -1 }, 
        { 
          background: true,
          name: 'subscription_usage_time_idx'
        }
      );

      // Payment indexes for subscription service
      const Payment = require('./models/Payment');
      await Payment.collection.createIndex(
        { subscriptionId: 1, status: 1, paymentDate: -1 }, 
        { 
          background: true,
          name: 'subscription_payment_idx'
        }
      );

      console.log('📊 Subscription Service indexes created successfully');
    } catch (error) {
      console.error('❌ Failed to create Subscription Service indexes:', error);
      throw error;
    }
  }

  async setupSubscriptionCollections() {
    try {
      const db = atlasDB.connection.db;
      const collections = ['subscriptions', 'usagelogs'];
      
      for (const collectionName of collections) {
        const exists = await db.listCollections({ name: collectionName }).hasNext();
        
        if (!exists) {
          await db.createCollection(collectionName, {
            validator: this.getCollectionValidator(collectionName)
          });
          console.log(`📁 Created collection: ${collectionName}`);
        }
      }
    } catch (error) {
      console.error('❌ Failed to setup Subscription Service collections:', error);
      throw error;
    }
  }

  getCollectionValidator(collectionName) {
    const validators = {
      subscriptions: {
        $jsonSchema: {
          bsonType: 'object',
          required: ['userId', 'apiId', 'apiKey', 'status'],
          properties: {
            status: {
              enum: ['active', 'expired', 'cancelled', 'suspended', 'pending']
            },
            apiKey: {
              bsonType: 'string',
              minLength: 32
            },
            'usageQuota.limit': {
              bsonType: 'number',
              minimum: 0
            },
            'usageQuota.used': {
              bsonType: 'number',
              minimum: 0
            }
          }
        }
      }
    };

    return validators[collectionName] || {};
  }

  async healthCheck() {
    try {
      const health = await atlasDB.healthCheck();
      
      const Subscription = require('./models/Subscription');
      const activeSubscriptions = await Subscription.countDocuments({ status: 'active' });
      const expiringSubscriptions = await Subscription.countDocuments({
        status: 'active',
        endDate: { $lte: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) } // Next 7 days
      });

      return {
        ...health,
        service: 'subscription-service',
        collections: {
          activeSubscriptions,
          expiringSubscriptions
        },
        isConnected: this.isConnected
      };
    } catch (error) {
      return {
        status: 'unhealthy',
        service: 'subscription-service',
        error: error.message,
        isConnected: false
      };
    }
  }

  async getStats() {
    try {
      const baseStats = await atlasDB.getStats();
      
      const Subscription = require('./models/Subscription');
      const UsageLog = require('./models/UsageLog');

      // Subscription statistics
      const subscriptionStats = await Subscription.aggregate([
        {
          $group: {
            _id: '$status',
            count: { $sum: 1 },
            totalRevenue: { $sum: '$planDetails.price' }
          }
        }
      ]);

      // Usage statistics (last 30 days)
      const usageStats = await UsageLog.aggregate([
        {
          $match: {
            timestamp: { $gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) }
          }
        },
        {
          $group: {
            _id: '$subscriptionId',
            requestCount: { $sum: 1 },
            averageResponseTime: { $avg: '$response.responseTime' }
          }
        },
        {
          $group: {
            _id: null,
            totalRequests: { $sum: '$requestCount' },
            activeSubscriptions: { $sum: 1 },
            averageRequestsPerSubscription: { $avg: '$requestCount' }
          }
        }
      ]);

      return {
        ...baseStats,
        service: 'subscription-service',
        subscriptionMetrics: subscriptionStats,
        usageMetrics: usageStats[0] || {}
      };
    } catch (error) {
      throw new Error(`Failed to get Subscription Service stats: ${error.message}`);
    }
  }

  async cleanup() {
    try {
      console.log('🧹 Starting Subscription Service data cleanup...');

      const Subscription = require('./models/Subscription');
      const UsageLog = require('./models/UsageLog');

      // Cleanup expired subscriptions (after 1 year)
      const expiredResult = await Subscription.deleteMany({
        status: 'expired',
        endDate: { $lt: new Date(Date.now() - 365 * 24 * 60 * 60 * 1000) }
      });

      // Cleanup old usage logs (keep 1 year)
      const usageResult = await UsageLog.deleteMany({
        timestamp: { $lt: new Date(Date.now() - 365 * 24 * 60 * 60 * 1000) }
      });

      console.log('✅ Subscription Service cleanup completed:', {
        expiredSubscriptions: expiredResult.deletedCount,
        usageLogs: usageResult.deletedCount
      });

      return {
        expiredSubscriptions: expiredResult.deletedCount,
        usageLogs: usageResult.deletedCount
      };
    } catch (error) {
      console.error('❌ Subscription Service cleanup failed:', error);
      throw error;
    }
  }

  /**
   * Process subscription renewals
   */
  async processRenewals() {
    try {
      const Subscription = require('./models/Subscription');
      
      // Find subscriptions expiring in the next 7 days with auto-renewal enabled
      const expiringSubscriptions = await Subscription.find({
        status: 'active',
        autoRenew: true,
        endDate: { 
          $gte: new Date(),
          $lte: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
        },
        'renewalSettings.enabled': true
      });

      console.log(`🔄 Processing ${expiringSubscriptions.length} subscription renewals`);

      // In a real implementation, you would:
      // 1. Process payments
      // 2. Extend subscription periods
      // 3. Send notifications
      // 4. Update usage quotas

      return {
        processed: expiringSubscriptions.length,
        subscriptions: expiringSubscriptions.map(sub => sub._id)
      };
    } catch (error) {
      console.error('❌ Failed to process renewals:', error);
      throw error;
    }
  }

  /**
   * Reset usage quotas for subscriptions
   */
  async resetUsageQuotas() {
    try {
      const Subscription = require('./models/Subscription');
      
      // Find subscriptions that need quota reset
      const subscriptionsToReset = await Subscription.find({
        status: 'active',
        'usageQuota.resetDate': { $lte: new Date() }
      });

      let resetCount = 0;
      for (const subscription of subscriptionsToReset) {
        await subscription.resetUsageQuota();
        resetCount++;
      }

      console.log(`🔄 Reset usage quotas for ${resetCount} subscriptions`);
      
      return { resetCount };
    } catch (error) {
      console.error('❌ Failed to reset usage quotas:', error);
      throw error;
    }
  }
}

module.exports = new SubscriptionServiceDB();
