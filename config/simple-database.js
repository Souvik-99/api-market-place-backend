const mongoose = require('mongoose');

/**
 * Simplified Local MongoDB Connection
 * Easy setup for 4 core microservices with local MongoDB
 */

class SimpleLocalDB {
  constructor() {
    this.isConnected = false;
    this.serviceName = '';
  }

  /**
   * Simple connection to Local MongoDB
   */
  async connect(serviceName = 'api-marketplace') {
    try {
      this.serviceName = serviceName;
      
      console.log(`🔄 Connecting ${serviceName} to Local MongoDB...`);

      // Get connection string from environment
      const mongoUri = process.env.MONGODB_URI || 'mongodb://localhost:27017/api_marketplace';
      
      console.log(`📡 Using MongoDB URI: ${mongoUri}`);

      // Simple local MongoDB connection options
      const options = {
        // Basic settings
        useNewUrlParser: true,
        useUnifiedTopology: true,
        
        // Local MongoDB optimized settings
        maxPoolSize: 10, // Higher pool size for local
        serverSelectionTimeoutMS: 5000,
        socketTimeoutMS: 45000,
        connectTimeoutMS: 10000,
        
        // No SSL for local
        ssl: false,
        
        // App identification
        appName: serviceName
      };

      await mongoose.connect(mongoUri, options);
      
      this.isConnected = true;
      console.log(`✅ ${serviceName} connected to Local MongoDB successfully`);
      
      // Simple event handlers
      mongoose.connection.on('error', (err) => {
        console.error(`❌ ${serviceName} MongoDB error:`, err.message);
      });

      mongoose.connection.on('disconnected', () => {
        console.warn(`⚠️ ${serviceName} MongoDB disconnected`);
        this.isConnected = false;
      });

      return mongoose.connection;

    } catch (error) {
      console.error(`❌ ${serviceName} MongoDB connection failed:`, error.message);
      throw error;
    }
  }

  /**
   * Simple health check
   */
  async healthCheck() {
    try {
      if (!this.isConnected) {
        return { status: 'disconnected', service: this.serviceName };
      }

      // Ping database
      await mongoose.connection.db.admin().ping();
      
      return {
        status: 'healthy',
        service: this.serviceName,
        database: mongoose.connection.name,
        host: mongoose.connection.host
      };
    } catch (error) {
      return {
        status: 'unhealthy',
        service: this.serviceName,
        error: error.message
      };
    }
  }

  /**
   * Graceful shutdown
   */
  async disconnect() {
    try {
      if (this.isConnected) {
        await mongoose.connection.close();
        console.log(`📴 ${this.serviceName} MongoDB connection closed`);
      }
    } catch (error) {
      console.error(`❌ Error closing ${this.serviceName} MongoDB connection:`, error);
    }
  }
}

// Export singleton
const simpleDB = new SimpleLocalDB();

// Handle process termination
process.on('SIGINT', async () => {
  await simpleDB.disconnect();
  process.exit(0);
});

process.on('SIGTERM', async () => {
  await simpleDB.disconnect();
  process.exit(0);
});

module.exports = simpleDB;
