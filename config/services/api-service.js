const atlasDB = require('../database');

/**
 * API Service Database Configuration for MongoDB Atlas
 */

class APIServiceDB {
  constructor() {
    this.serviceName = 'api-service';
    this.isConnected = false;
  }

  /**
   * Initialize API Service database connection to Atlas
   */
  async initialize() {
    try {
      console.log('🔄 Initializing API Service database connection...');

      // Get Atlas connection string for API service
      const connectionString = this.getConnectionString();

      // Connect to Atlas with API service specific options
      await atlasDB.connect(connectionString, this.serviceName, {
        // API service specific connection options
        maxPoolSize: 4, // Higher pool size for API operations
        appName: 'api-marketplace-api-service',
        
        // Read preference for API catalog operations
        readPreference: 'primaryPreferred', // Allow secondary reads for better performance
        readConcern: { level: 'local' } // Relaxed consistency for catalog browsing
      });

      this.isConnected = true;

      // Initialize API service specific configurations
      await this.setupAPIServiceConfig();

      console.log('✅ API Service database initialized successfully');
      return atlasDB.connection;

    } catch (error) {
      console.error('❌ API Service database initialization failed:', error);
      throw error;
    }
  }

  /**
   * Get connection string for API service
   */
  getConnectionString() {
    // Use local MongoDB connection string
    const mongoUri = process.env.MONGODB_URI || 'mongodb://localhost:27017/api_marketplace';
    return mongoUri;
  }

  /**
   * Setup API service specific configurations
   */
  async setupAPIServiceConfig() {
    try {
      // Create API service specific indexes
      await this.createAPIIndexes();

      // Setup API service specific collections
      await this.setupAPICollections();

      console.log('⚙️ API Service configurations applied');
    } catch (error) {
      console.error('❌ Failed to setup API Service config:', error);
      throw error;
    }
  }

  /**
   * Create indexes optimized for API operations on Atlas
   */
  async createAPIIndexes() {
    const API = require('./models/API');
    const Rating = require('./models/Rating');
    const UsageLog = require('./models/UsageLog');

    try {
      // API collection indexes
      await API.collection.createIndex(
        { vendorId: 1, status: 1 }, 
        { 
          background: true,
          name: 'vendor_status_idx'
        }
      );

      await API.collection.createIndex(
        { categories: 1, status: 1, isDeleted: 1 }, 
        { 
          background: true,
          name: 'category_status_deleted_idx'
        }
      );

      await API.collection.createIndex(
        { 'ratings.average': -1, 'ratings.count': -1 }, 
        { 
          background: true,
          name: 'ratings_sort_idx'
        }
      );

      // Text search index for API discovery
      await API.collection.createIndex(
        { 
          name: 'text', 
          description: 'text', 
          tags: 'text',
          categories: 'text'
        }, 
        { 
          background: true,
          name: 'api_search_idx',
          weights: {
            name: 10,
            tags: 5,
            categories: 3,
            description: 1
          }
        }
      );

      // Compound index for API listing with filters
      await API.collection.createIndex(
        { 
          status: 1, 
          isDeleted: 1, 
          'ratings.average': -1, 
          createdAt: -1 
        }, 
        { 
          background: true,
          name: 'api_listing_idx'
        }
      );

      // Rating collection indexes
      await Rating.collection.createIndex(
        { apiId: 1, userId: 1 }, 
        { 
          unique: true, 
          background: true,
          name: 'api_user_rating_idx'
        }
      );

      await Rating.collection.createIndex(
        { apiId: 1, status: 1, rating: -1 }, 
        { 
          background: true,
          name: 'api_rating_sort_idx'
        }
      );

      // Usage log indexes for API analytics
      await UsageLog.collection.createIndex(
        { apiId: 1, timestamp: -1 }, 
        { 
          background: true,
          name: 'api_usage_time_idx'
        }
      );

      // Config indexes for API service
      const Config = require('./models/Config');
      await Config.collection.createIndex(
        { category: 1, isPublic: 1 }, 
        { 
          background: true,
          name: 'api_config_idx'
        }
      );

      console.log('📊 API Service indexes created successfully');
    } catch (error) {
      console.error('❌ Failed to create API Service indexes:', error);
      throw error;
    }
  }

  /**
   * Setup API service collections with Atlas optimizations
   */
  async setupAPICollections() {
    try {
      const db = atlasDB.connection.db;

      const collections = ['apis', 'ratings', 'usagelogs'];
      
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
      console.error('❌ Failed to setup API Service collections:', error);
      throw error;
    }
  }

  /**
   * Get collection validators for data integrity
   */
  getCollectionValidator(collectionName) {
    const validators = {
      apis: {
        $jsonSchema: {
          bsonType: 'object',
          required: ['name', 'description', 'vendorId', 'status'],
          properties: {
            name: {
              bsonType: 'string',
              minLength: 1,
              maxLength: 100
            },
            status: {
              enum: ['active', 'inactive', 'deprecated', 'maintenance']
            },
            'ratings.average': {
              bsonType: 'number',
              minimum: 0,
              maximum: 5
            }
          }
        }
      },
      ratings: {
        $jsonSchema: {
          bsonType: 'object',
          required: ['apiId', 'userId', 'rating'],
          properties: {
            rating: {
              bsonType: 'int',
              minimum: 1,
              maximum: 5
            },
            status: {
              enum: ['pending', 'approved', 'rejected', 'flagged']
            }
          }
        }
      },
      usagelogs: {
        $jsonSchema: {
          bsonType: 'object',
          required: ['apiId', 'userId', 'timestamp'],
          properties: {
            'response.statusCode': {
              bsonType: 'int',
              minimum: 100,
              maximum: 599
            },
            'response.responseTime': {
              bsonType: 'number',
              minimum: 0
            }
          }
        }
      }
    };

    return validators[collectionName] || {};
  }

  /**
   * Health check for API service database
   */
  async healthCheck() {
    try {
      const health = await atlasDB.healthCheck();
      
      const API = require('./models/API');
      const Rating = require('./models/Rating');

      const apiCount = await API.countDocuments({ status: 'active', isDeleted: false });
      const ratingCount = await Rating.countDocuments({ status: 'approved' });

      return {
        ...health,
        service: 'api-service',
        collections: {
          apis: apiCount,
          ratings: ratingCount
        },
        isConnected: this.isConnected
      };
    } catch (error) {
      return {
        status: 'unhealthy',
        service: 'api-service',
        error: error.message,
        isConnected: false
      };
    }
  }

  /**
   * Get API service database statistics
   */
  async getStats() {
    try {
      const baseStats = await atlasDB.getStats();
      
      const API = require('./models/API');
      const Rating = require('./models/Rating');
      const UsageLog = require('./models/UsageLog');

      // API statistics
      const apiStats = await API.aggregate([
        {
          $group: {
            _id: null,
            totalAPIs: { $sum: 1 },
            activeAPIs: { $sum: { $cond: [{ $eq: ['$status', 'active'] }, 1, 0] } },
            averageRating: { $avg: '$ratings.average' },
            totalSubscribers: { $sum: '$metrics.totalSubscribers' }
          }
        }
      ]);

      // Rating statistics
      const ratingStats = await Rating.aggregate([
        {
          $group: {
            _id: null,
            totalRatings: { $sum: 1 },
            averageRating: { $avg: '$rating' },
            approvedRatings: { $sum: { $cond: [{ $eq: ['$status', 'approved'] }, 1, 0] } }
          }
        }
      ]);

      // Usage statistics (last 24 hours)
      const usageStats = await UsageLog.aggregate([
        {
          $match: {
            timestamp: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) }
          }
        },
        {
          $group: {
            _id: null,
            totalRequests: { $sum: 1 },
            averageResponseTime: { $avg: '$response.responseTime' },
            successRate: {
              $avg: {
                $cond: [
                  { $and: [{ $gte: ['$response.statusCode', 200] }, { $lt: ['$response.statusCode', 300] }] },
                  1,
                  0
                ]
              }
            }
          }
        }
      ]);

      return {
        ...baseStats,
        service: 'api-service',
        apiMetrics: apiStats[0] || {},
        ratingMetrics: ratingStats[0] || {},
        usageMetrics: usageStats[0] || {}
      };
    } catch (error) {
      throw new Error(`Failed to get API Service stats: ${error.message}`);
    }
  }

  /**
   * Cleanup API service data
   */
  async cleanup() {
    try {
      console.log('🧹 Starting API Service data cleanup...');

      const UsageLog = require('./models/UsageLog');
      const API = require('./models/API');

      // Cleanup old usage logs (keep 365 days)
      const usageResult = await UsageLog.deleteMany({
        timestamp: { $lt: new Date(Date.now() - 365 * 24 * 60 * 60 * 1000) }
      });

      // Cleanup soft-deleted APIs (after 90 days)
      const apiResult = await API.deleteMany({
        isDeleted: true,
        deletedAt: { $lt: new Date(Date.now() - 90 * 24 * 60 * 60 * 1000) }
      });

      console.log('✅ API Service cleanup completed:', {
        usageLogs: usageResult.deletedCount,
        apis: apiResult.deletedCount
      });

      return {
        usageLogs: usageResult.deletedCount,
        apis: apiResult.deletedCount
      };
    } catch (error) {
      console.error('❌ API Service cleanup failed:', error);
      throw error;
    }
  }

  /**
   * Cache popular APIs for better performance
   */
  async cachePopularAPIs() {
    try {
      const API = require('./models/API');
      
      // Get top 50 APIs by rating and usage
      const popularAPIs = await API.find({
        status: 'active',
        isDeleted: false
      })
      .sort({ 
        'ratings.average': -1, 
        'ratings.count': -1,
        'metrics.totalSubscribers': -1 
      })
      .limit(50)
      .lean();

      // In a real implementation, you would cache these in Redis
      console.log(`📦 Cached ${popularAPIs.length} popular APIs`);
      
      return popularAPIs;
    } catch (error) {
      console.error('❌ Failed to cache popular APIs:', error);
      throw error;
    }
  }
}

module.exports = new APIServiceDB();
