const mongoose = require('mongoose');

/**
 * MongoDB Atlas Database Configuration
 * Optimized for free tier (M0) with proper connection management
 */

class AtlasDatabase {
  constructor() {
    this.connection = null;
    this.isConnected = false;
    this.connectionAttempts = 0;
    this.maxRetries = 5;
    this.retryDelay = 5000; // 5 seconds
  }

  /**
   * Get Atlas connection options optimized for free tier
   */
  getConnectionOptions(serviceName) {
    return {
      // Basic connection settings
      useNewUrlParser: true,
      useUnifiedTopology: true,
      
      // Connection pool settings for Atlas M0 (free tier)
      maxPoolSize: 5, // M0 supports max 500 connections, keep it low per service
      minPoolSize: 1,
      maxIdleTimeMS: 30000, // Close connections after 30s of inactivity
      waitQueueTimeoutMS: 5000,
      
      // Timeout settings optimized for cloud latency
      serverSelectionTimeoutMS: 10000,
      socketTimeoutMS: 45000,
      connectTimeoutMS: 10000,
      
      // Buffer settings
      bufferMaxEntries: 0,
      bufferCommands: false,
      
      // Atlas-specific settings
      retryWrites: true,
      w: 'majority',
      readPreference: 'primary',
      readConcern: { level: 'majority' },
      
      // Compression to reduce bandwidth usage
      compressors: ['zlib'],
      zlibCompressionLevel: 6,
      
      // Security settings (required for Atlas)
      ssl: true,
      sslValidate: true,
      authSource: 'admin',
      
      // Monitoring and debugging
      appName: serviceName || 'api-marketplace',
      heartbeatFrequencyMS: 10000,
      
      // Atlas M0 specific optimizations
      maxStalenessSeconds: 90, // Allow slightly stale reads for better performance
      localThresholdMS: 15, // Account for cloud latency
      
      // Connection monitoring
      monitorCommands: process.env.NODE_ENV === 'development'
    };
  }

  /**
   * Connect to MongoDB Atlas with retry logic
   */
  async connect(connectionString, serviceName, options = {}) {
    try {
      // Validate connection string
      if (!connectionString) {
        throw new Error('MongoDB Atlas connection string is required');
      }

      if (!connectionString.includes('mongodb+srv://')) {
        throw new Error('Invalid Atlas connection string. Must use mongodb+srv:// format');
      }

      // Merge options
      const connectionOptions = {
        ...this.getConnectionOptions(serviceName),
        ...options
      };

      console.log(`🔄 Connecting to MongoDB Atlas (${serviceName})...`);
      
      await mongoose.connect(connectionString, connectionOptions);
      
      this.connection = mongoose.connection;
      this.isConnected = true;
      this.connectionAttempts = 0;

      console.log(`✅ MongoDB Atlas connected successfully (${serviceName})`);
      console.log(`📊 Database: ${this.connection.name}`);
      console.log(`🌐 Host: ${this.connection.host}`);

      // Set up connection event handlers
      this.setupEventHandlers(serviceName);

      return this.connection;

    } catch (error) {
      this.connectionAttempts++;
      console.error(`❌ MongoDB Atlas connection failed (${serviceName}):`, error.message);
      
      if (this.connectionAttempts < this.maxRetries) {
        console.log(`🔄 Retrying connection in ${this.retryDelay / 1000}s... (${this.connectionAttempts}/${this.maxRetries})`);
        await this.delay(this.retryDelay);
        return this.connect(connectionString, serviceName, options);
      } else {
        console.error(`💥 Max connection attempts reached for ${serviceName}`);
        throw error;
      }
    }
  }

  /**
   * Set up connection event handlers
   */
  setupEventHandlers(serviceName) {
    // Connection error handler
    this.connection.on('error', (err) => {
      console.error(`❌ MongoDB Atlas error (${serviceName}):`, err);
      this.isConnected = false;
    });

    // Disconnection handler
    this.connection.on('disconnected', () => {
      console.warn(`⚠️ MongoDB Atlas disconnected (${serviceName})`);
      this.isConnected = false;
    });

    // Reconnection handler
    this.connection.on('reconnected', () => {
      console.log(`🔄 MongoDB Atlas reconnected (${serviceName})`);
      this.isConnected = true;
    });

    // Connection state changes
    this.connection.on('connected', () => {
      console.log(`🔗 MongoDB Atlas connected (${serviceName})`);
      this.isConnected = true;
    });

    // Handle application termination
    process.on('SIGINT', () => this.gracefulShutdown(serviceName));
    process.on('SIGTERM', () => this.gracefulShutdown(serviceName));
  }

  /**
   * Graceful shutdown
   */
  async gracefulShutdown(serviceName) {
    try {
      if (this.connection && this.isConnected) {
        console.log(`📴 Closing MongoDB Atlas connection (${serviceName})...`);
        await this.connection.close();
        console.log(`✅ MongoDB Atlas connection closed (${serviceName})`);
      }
    } catch (error) {
      console.error(`❌ Error during MongoDB shutdown (${serviceName}):`, error);
    } finally {
      process.exit(0);
    }
  }

  /**
   * Health check for Atlas connection
   */
  async healthCheck() {
    try {
      if (!this.connection || !this.isConnected) {
        return {
          status: 'unhealthy',
          message: 'Not connected to MongoDB Atlas'
        };
      }

      // Ping the database
      await this.connection.db.admin().ping();
      
      const state = this.connection.readyState;
      const states = {
        0: 'disconnected',
        1: 'connected',
        2: 'connecting',
        3: 'disconnecting'
      };

      return {
        status: state === 1 ? 'healthy' : 'unhealthy',
        state: states[state],
        host: this.connection.host,
        port: this.connection.port,
        name: this.connection.name,
        readyState: state,
        collections: await this.connection.db.listCollections().toArray().then(cols => cols.length)
      };
    } catch (error) {
      return {
        status: 'unhealthy',
        error: error.message
      };
    }
  }

  /**
   * Get connection statistics
   */
  async getStats() {
    try {
      if (!this.connection || !this.isConnected) {
        throw new Error('Not connected to MongoDB Atlas');
      }

      const stats = await this.connection.db.stats();
      const serverStatus = await this.connection.db.admin().serverStatus();

      return {
        database: {
          name: stats.db,
          collections: stats.collections,
          dataSize: this.formatBytes(stats.dataSize),
          storageSize: this.formatBytes(stats.storageSize),
          indexes: stats.indexes,
          indexSize: this.formatBytes(stats.indexSize),
          avgObjSize: this.formatBytes(stats.avgObjSize)
        },
        server: {
          version: serverStatus.version,
          uptime: serverStatus.uptime,
          connections: serverStatus.connections,
          network: {
            bytesIn: this.formatBytes(serverStatus.network?.bytesIn || 0),
            bytesOut: this.formatBytes(serverStatus.network?.bytesOut || 0),
            numRequests: serverStatus.network?.numRequests || 0
          }
        },
        atlas: {
          tier: 'M0 (Free)',
          maxConnections: 500,
          currentConnections: this.connection.readyState === 1 ? 1 : 0
        }
      };
    } catch (error) {
      throw new Error(`Failed to get Atlas stats: ${error.message}`);
    }
  }

  /**
   * Format bytes to human readable format
   */
  formatBytes(bytes) {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  }

  /**
   * Delay utility for retry logic
   */
  delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * Get connection string for specific service
   */
  static getConnectionString(serviceName) {
    const baseUri = process.env.MONGODB_ATLAS_URI;
    const username = process.env[`MONGODB_${serviceName.toUpperCase()}_USER`] || process.env.MONGODB_USER;
    const password = process.env[`MONGODB_${serviceName.toUpperCase()}_PASSWORD`] || process.env.MONGODB_PASSWORD;
    const database = process.env.MONGODB_DATABASE || 'api_marketplace';

    if (!baseUri || !username || !password) {
      throw new Error(`Missing MongoDB Atlas credentials for ${serviceName}`);
    }

    // Replace placeholders in connection string
    return baseUri
      .replace('<username>', encodeURIComponent(username))
      .replace('<password>', encodeURIComponent(password))
      .replace('<database>', database);
  }

  /**
   * Initialize database with Atlas-specific optimizations
   */
  async initialize(serviceName) {
    try {
      console.log(`🔧 Initializing Atlas database for ${serviceName}...`);

      // Create indexes optimized for Atlas
      await this.createAtlasOptimizedIndexes();

      // Set up Atlas-specific configurations
      await this.configureAtlasSettings();

      console.log(`✅ Atlas database initialized for ${serviceName}`);
    } catch (error) {
      console.error(`❌ Atlas initialization failed for ${serviceName}:`, error);
      throw error;
    }
  }

  /**
   * Create indexes optimized for Atlas free tier
   */
  async createAtlasOptimizedIndexes() {
    // Implementation would be service-specific
    // This is a placeholder for Atlas-optimized index creation
    console.log('📊 Creating Atlas-optimized indexes...');
  }

  /**
   * Configure Atlas-specific settings
   */
  async configureAtlasSettings() {
    // Set read preference for better performance on Atlas
    if (this.connection) {
      // Configure for Atlas M0 cluster
      console.log('⚙️ Configuring Atlas-specific settings...');
    }
  }
}

// Export singleton instance
module.exports = new AtlasDatabase();
