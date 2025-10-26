const atlasDB = require('../database');
const { connectDB } = require('../../models');

/**
 * User Service Database Configuration for MongoDB Atlas
 */

class UserServiceDB {
  constructor() {
    this.serviceName = 'user-service';
    this.isConnected = false;
  }

  /**
   * Initialize User Service database connection to Atlas
   */
  async initialize() {
    try {
      console.log('🔄 Initializing User Service database connection...');

      // Get Atlas connection string for user service
      const connectionString = this.getConnectionString();

      // Connect to Atlas with user service specific options
      await atlasDB.connect(connectionString, this.serviceName, {
        // User service specific connection options
        maxPoolSize: 3, // Lower pool size for user service
        appName: 'api-marketplace-user-service',
        
        // Read preference for user operations
        readPreference: 'primary', // Ensure consistency for auth operations
        readConcern: { level: 'majority' }
      });

      this.isConnected = true;

      // Initialize user service specific configurations
      await this.setupUserServiceConfig();

      console.log('✅ User Service database initialized successfully');
      return atlasDB.connection;

    } catch (error) {
      console.error('❌ User Service database initialization failed:', error);
      throw error;
    }
  }

  /**
   * Get connection string for user service
   */
  getConnectionString() {
    // Use local MongoDB connection string
    const mongoUri = process.env.MONGODB_URI || 'mongodb://localhost:27017/api_marketplace';
    return mongoUri;
  }

  /**
   * Setup user service specific configurations
   */
  async setupUserServiceConfig() {
    try {
      // Create user service specific indexes
      await this.createUserIndexes();

      // Setup user service specific collections
      await this.setupUserCollections();

      console.log('⚙️ User Service configurations applied');
    } catch (error) {
      console.error('❌ Failed to setup User Service config:', error);
      throw error;
    }
  }

  /**
   * Create indexes optimized for user operations on Atlas
   */
  async createUserIndexes() {
    const User = require('./models/User');
    const AuditLog = require('./models/AuditLog');

    try {
      // User collection indexes
      await User.collection.createIndex(
        { email: 1 }, 
        { 
          unique: true, 
          background: true,
          name: 'email_unique_idx'
        }
      );

      await User.collection.createIndex(
        { username: 1 }, 
        { 
          unique: true, 
          background: true,
          name: 'username_unique_idx'
        }
      );

      await User.collection.createIndex(
        { role: 1, isDeleted: 1 }, 
        { 
          background: true,
          name: 'role_deleted_idx'
        }
      );

      // Audit log indexes for user service
      await AuditLog.collection.createIndex(
        { userId: 1, actionType: 1, timestamp: -1 }, 
        { 
          background: true,
          name: 'user_audit_idx'
        }
      );

      // Notification indexes for user service
      const Notification = require('./models/Notification');
      await Notification.collection.createIndex(
        { userId: 1, status: 1, createdAt: -1 }, 
        { 
          background: true,
          name: 'user_notification_idx'
        }
      );

      console.log('📊 User Service indexes created successfully');
    } catch (error) {
      console.error('❌ Failed to create User Service indexes:', error);
      throw error;
    }
  }

  /**
   * Setup user service collections with Atlas optimizations
   */
  async setupUserCollections() {
    try {
      const db = atlasDB.connection.db;

      // Ensure collections exist with proper options
      const collections = ['users', 'auditlogs'];
      
      for (const collectionName of collections) {
        const exists = await db.listCollections({ name: collectionName }).hasNext();
        
        if (!exists) {
          await db.createCollection(collectionName, {
            // Atlas M0 optimizations
            capped: false,
            validator: this.getCollectionValidator(collectionName)
          });
          console.log(`📁 Created collection: ${collectionName}`);
        }
      }

    } catch (error) {
      console.error('❌ Failed to setup User Service collections:', error);
      throw error;
    }
  }

  /**
   * Get collection validators for data integrity
   */
  getCollectionValidator(collectionName) {
    const validators = {
      users: {
        $jsonSchema: {
          bsonType: 'object',
          required: ['email', 'passwordHash', 'username', 'role'],
          properties: {
            email: {
              bsonType: 'string',
              pattern: '^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}$'
            },
            username: {
              bsonType: 'string',
              minLength: 3,
              maxLength: 30
            },
            role: {
              enum: ['user', 'vendor', 'admin']
            },
            verificationStatus: {
              bsonType: 'bool'
            }
          }
        }
      },
      auditlogs: {
        $jsonSchema: {
          bsonType: 'object',
          required: ['userId', 'actionType', 'timestamp'],
          properties: {
            actionType: {
              bsonType: 'string'
            },
            timestamp: {
              bsonType: 'date'
            }
          }
        }
      }
    };

    return validators[collectionName] || {};
  }

  /**
   * Health check for user service database
   */
  async healthCheck() {
    try {
      const health = await atlasDB.healthCheck();
      
      // Add user service specific health checks
      const User = require('./models/User');
      const userCount = await User.countDocuments();

      return {
        ...health,
        service: 'user-service',
        collections: {
          users: userCount
        },
        isConnected: this.isConnected
      };
    } catch (error) {
      return {
        status: 'unhealthy',
        service: 'user-service',
        error: error.message,
        isConnected: false
      };
    }
  }

  /**
   * Get user service database statistics
   */
  async getStats() {
    try {
      const baseStats = await atlasDB.getStats();
      
      // Add user service specific stats
      const User = require('./models/User');
      const AuditLog = require('./models/AuditLog');

      const userStats = await User.aggregate([
        {
          $group: {
            _id: null,
            totalUsers: { $sum: 1 },
            verifiedUsers: { $sum: { $cond: ['$verificationStatus', 1, 0] } },
            usersByRole: {
              $push: {
                role: '$role',
                count: 1
              }
            }
          }
        }
      ]);

      const auditStats = await AuditLog.aggregate([
        {
          $match: {
            timestamp: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } // Last 24 hours
          }
        },
        {
          $group: {
            _id: '$actionType',
            count: { $sum: 1 }
          }
        }
      ]);

      return {
        ...baseStats,
        service: 'user-service',
        userMetrics: userStats[0] || {},
        recentAuditActions: auditStats
      };
    } catch (error) {
      throw new Error(`Failed to get User Service stats: ${error.message}`);
    }
  }

  /**
   * Cleanup user service data
   */
  async cleanup() {
    try {
      console.log('🧹 Starting User Service data cleanup...');

      const AuditLog = require('./models/AuditLog');
      const User = require('./models/User');

      // Cleanup old audit logs (keep 90 days for user actions)
      const auditResult = await AuditLog.deleteMany({
        timestamp: { $lt: new Date(Date.now() - 90 * 24 * 60 * 60 * 1000) },
        category: { $in: ['authentication', 'authorization'] }
      });

      // Cleanup soft-deleted users (after 30 days)
      const userResult = await User.deleteMany({
        isDeleted: true,
        deletedAt: { $lt: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) }
      });

      console.log('✅ User Service cleanup completed:', {
        auditLogs: auditResult.deletedCount,
        users: userResult.deletedCount
      });

      return {
        auditLogs: auditResult.deletedCount,
        users: userResult.deletedCount
      };
    } catch (error) {
      console.error('❌ User Service cleanup failed:', error);
      throw error;
    }
  }
}

module.exports = new UserServiceDB();
