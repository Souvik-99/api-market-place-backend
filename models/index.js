const mongoose = require('mongoose');

// Import all models
const User = require('./User');
const API = require('./API');
const Subscription = require('./Subscription');
const Payment = require('./Payment');
const SupportTicket = require('./SupportTicket');
const UsageLog = require('./UsageLog');
const AuditLog = require('./AuditLog');
const Rating = require('./Rating');
const Notification = require('./Notification');
const Config = require('./Config');

// Database connection configuration optimized for MongoDB Atlas
const connectDB = async (mongoUri, options = {}) => {
  try {
    // Atlas-optimized connection options for free tier
    const defaultOptions = {
      useNewUrlParser: true,
      useUnifiedTopology: true,
      
      // Connection pool settings optimized for Atlas free tier (M0)
      maxPoolSize: 5, // Reduced for free tier limits
      minPoolSize: 1,
      maxIdleTimeMS: 30000,
      
      // Timeout settings for Atlas cloud connectivity
      serverSelectionTimeoutMS: 10000, // Increased for cloud latency
      socketTimeoutMS: 45000,
      connectTimeoutMS: 10000,
      
      // Buffer settings
      bufferMaxEntries: 0,
      bufferCommands: false,
      
      // Atlas-specific settings
      retryWrites: true,
      w: 'majority',
      readPreference: 'primary',
      
      // Compression for bandwidth efficiency
      compressors: ['zlib'],
      
      // Authentication settings
      authSource: 'admin',
      ssl: true, // Always use SSL with Atlas
      sslValidate: true,
      
      // Heartbeat settings for Atlas
      heartbeatFrequencyMS: 10000,
      
      // Application name for Atlas monitoring
      appName: process.env.SERVICE_NAME || 'api-marketplace'
    };

    const connectionOptions = { ...defaultOptions, ...options };

    // Validate Atlas connection string format
    if (!mongoUri || !mongoUri.includes('mongodb+srv://')) {
      throw new Error('Invalid MongoDB Atlas connection string. Must use mongodb+srv:// format');
    }

    await mongoose.connect(mongoUri, connectionOptions);

    console.log('✅ MongoDB connected successfully');

    // Handle connection events
    mongoose.connection.on('error', (err) => {
      console.error('❌ MongoDB connection error:', err);
    });

    mongoose.connection.on('disconnected', () => {
      console.warn('⚠️ MongoDB disconnected');
    });

    mongoose.connection.on('reconnected', () => {
      console.log('🔄 MongoDB reconnected');
    });

    // Graceful shutdown
    process.on('SIGINT', async () => {
      try {
        await mongoose.connection.close();
        console.log('📴 MongoDB connection closed through app termination');
        process.exit(0);
      } catch (err) {
        console.error('❌ Error during MongoDB shutdown:', err);
        process.exit(1);
      }
    });

  } catch (error) {
    console.error('❌ MongoDB connection failed:', error);
    process.exit(1);
  }
};

// Initialize database with default data
const initializeDatabase = async () => {
  try {
    console.log('🔧 Initializing database...');

    // Initialize default configurations
    await Config.initializeDefaults();
    console.log('✅ Default configurations initialized');

    // Create indexes for better performance
    await createIndexes();
    console.log('✅ Database indexes created');

    console.log('✅ Database initialization completed');
  } catch (error) {
    console.error('❌ Database initialization failed:', error);
    throw error;
  }
};

// Create additional indexes for performance
const createIndexes = async () => {
  try {
    // User indexes
    await User.collection.createIndex({ email: 1 }, { unique: true });
    await User.collection.createIndex({ username: 1 }, { unique: true });
    await User.collection.createIndex({ role: 1, isDeleted: 1 });

    // API indexes
    await API.collection.createIndex({ vendorId: 1, status: 1 });
    await API.collection.createIndex({ categories: 1, status: 1, isDeleted: 1 });
    await API.collection.createIndex({ 'ratings.average': -1, 'ratings.count': -1 });

    // Subscription indexes
    await Subscription.collection.createIndex({ userId: 1, apiId: 1 });
    await Subscription.collection.createIndex({ apiKey: 1 }, { unique: true });
    await Subscription.collection.createIndex({ status: 1, endDate: 1 });

    // Payment indexes
    await Payment.collection.createIndex({ userId: 1, status: 1, paymentDate: -1 });
    await Payment.collection.createIndex({ apiId: 1, status: 1, paymentDate: -1 });
    await Payment.collection.createIndex({ transactionId: 1 }, { unique: true });

    // Support ticket indexes
    await SupportTicket.collection.createIndex({ userId: 1, status: 1, createdAt: -1 });
    await SupportTicket.collection.createIndex({ vendorId: 1, status: 1, priority: -1 });
    await SupportTicket.collection.createIndex({ assignedTo: 1, status: 1 });

    // Usage log indexes (with TTL)
    await UsageLog.collection.createIndex({ timestamp: 1 }, { expireAfterSeconds: 31536000 }); // 1 year
    await UsageLog.collection.createIndex({ subscriptionId: 1, timestamp: -1 });
    await UsageLog.collection.createIndex({ apiId: 1, timestamp: -1 });

    // Audit log indexes (with TTL)
    await AuditLog.collection.createIndex({ timestamp: 1 }, { expireAfterSeconds: 220752000 }); // 7 years
    await AuditLog.collection.createIndex({ userId: 1, timestamp: -1 });
    await AuditLog.collection.createIndex({ actionType: 1, timestamp: -1 });

    // Rating indexes
    await Rating.collection.createIndex({ apiId: 1, userId: 1 }, { unique: true });
    await Rating.collection.createIndex({ apiId: 1, status: 1, rating: -1 });

    // Notification indexes
    await Notification.collection.createIndex({ userId: 1, status: 1, createdAt: -1 });
    await Notification.collection.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });

    console.log('📊 Additional performance indexes created');
  } catch (error) {
    console.error('❌ Error creating indexes:', error);
    throw error;
  }
};

// Health check function
const healthCheck = async () => {
  try {
    const state = mongoose.connection.readyState;
    const states = {
      0: 'disconnected',
      1: 'connected',
      2: 'connecting',
      3: 'disconnecting'
    };

    return {
      status: state === 1 ? 'healthy' : 'unhealthy',
      state: states[state],
      host: mongoose.connection.host,
      port: mongoose.connection.port,
      name: mongoose.connection.name
    };
  } catch (error) {
    return {
      status: 'unhealthy',
      error: error.message
    };
  }
};

// Get database statistics
const getStats = async () => {
  try {
    const stats = await mongoose.connection.db.stats();
    
    // Get collection counts
    const collections = await Promise.all([
      User.countDocuments(),
      API.countDocuments(),
      Subscription.countDocuments(),
      Payment.countDocuments(),
      SupportTicket.countDocuments(),
      UsageLog.countDocuments(),
      AuditLog.countDocuments(),
      Rating.countDocuments(),
      Notification.countDocuments(),
      Config.countDocuments()
    ]);

    return {
      database: {
        name: stats.db,
        collections: stats.collections,
        dataSize: stats.dataSize,
        storageSize: stats.storageSize,
        indexes: stats.indexes,
        indexSize: stats.indexSize
      },
      documents: {
        users: collections[0],
        apis: collections[1],
        subscriptions: collections[2],
        payments: collections[3],
        supportTickets: collections[4],
        usageLogs: collections[5],
        auditLogs: collections[6],
        ratings: collections[7],
        notifications: collections[8],
        configs: collections[9],
        total: collections.reduce((sum, count) => sum + count, 0)
      }
    };
  } catch (error) {
    throw new Error(`Failed to get database stats: ${error.message}`);
  }
};

// Cleanup old data
const cleanup = async (options = {}) => {
  try {
    console.log('🧹 Starting database cleanup...');

    const results = {};

    // Cleanup old notifications (default 90 days)
    if (options.cleanupNotifications !== false) {
      const notificationResult = await Notification.cleanup(options.notificationDays || 90);
      results.notifications = notificationResult.deletedCount;
    }

    // Cleanup old audit logs (based on retention policy)
    if (options.cleanupAuditLogs !== false) {
      const auditResult = await AuditLog.deleteMany({
        timestamp: { $lt: new Date(Date.now() - (options.auditLogDays || 2555) * 24 * 60 * 60 * 1000) }
      });
      results.auditLogs = auditResult.deletedCount;
    }

    // Cleanup old usage logs (default 365 days)
    if (options.cleanupUsageLogs !== false) {
      const usageResult = await UsageLog.deleteMany({
        timestamp: { $lt: new Date(Date.now() - (options.usageLogDays || 365) * 24 * 60 * 60 * 1000) }
      });
      results.usageLogs = usageResult.deletedCount;
    }

    // Cleanup soft-deleted users (default 30 days after deletion)
    if (options.cleanupUsers !== false) {
      const userResult = await User.deleteMany({
        isDeleted: true,
        deletedAt: { $lt: new Date(Date.now() - (options.userDays || 30) * 24 * 60 * 60 * 1000) }
      });
      results.users = userResult.deletedCount;
    }

    console.log('✅ Database cleanup completed:', results);
    return results;
  } catch (error) {
    console.error('❌ Database cleanup failed:', error);
    throw error;
  }
};

// Export models and utilities
module.exports = {
  // Models
  User,
  API,
  Subscription,
  Payment,
  SupportTicket,
  UsageLog,
  AuditLog,
  Rating,
  Notification,
  Config,

  // Database utilities
  connectDB,
  initializeDatabase,
  createIndexes,
  healthCheck,
  getStats,
  cleanup,

  // Mongoose instance
  mongoose
};
