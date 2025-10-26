const app = require('./app');

/**
 * API Marketplace Monolithic Server
 * Single entry point for the entire API Marketplace backend
 */

const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || '0.0.0.0';

// Handle uncaught exceptions
process.on('uncaughtException', (err) => {
  console.error('💥 UNCAUGHT EXCEPTION! Shutting down...');
  console.error('Error:', err.name, err.message);
  console.error('Stack:', err.stack);
  process.exit(1);
});

// Start server
const server = app.listen(PORT, HOST, () => {
  console.log(`🚀 API Marketplace Backend running on ${HOST}:${PORT}`);
  console.log(`📊 Environment: ${process.env.NODE_ENV || 'development'}`);
  console.log(`🔗 Health check: http://${HOST}:${PORT}/health`);
  console.log(`📚 API endpoints:`);
  console.log(`   Auth: http://${HOST}:${PORT}/api/v1/auth`);
  console.log(`   Users: http://${HOST}:${PORT}/api/v1/users`);
  console.log(`   APIs: http://${HOST}:${PORT}/api/v1/apis`);
  console.log(`   Subscriptions: http://${HOST}:${PORT}/api/v1/subscriptions`);
  console.log(`   Support: http://${HOST}:${PORT}/api/v1/support`);
});

// Handle unhandled promise rejections
process.on('unhandledRejection', (err, promise) => {
  console.error('💥 UNHANDLED REJECTION! Shutting down...');
  console.error('Error:', err.name, err.message);
  console.error('Promise:', promise);
  
  // Close server gracefully
  server.close(() => {
    process.exit(1);
  });
});

// Graceful shutdown
const gracefulShutdown = (signal) => {
  console.log(`🛑 ${signal} received. Starting graceful shutdown...`);
  
  server.close((err) => {
    if (err) {
      console.error('❌ Error during server shutdown:', err);
      process.exit(1);
    }
    
    console.log('✅ Server closed successfully');
    process.exit(0);
  });
  
  // Force shutdown after 10 seconds
  setTimeout(() => {
    console.error('⏰ Graceful shutdown timeout. Forcing shutdown...');
    process.exit(1);
  }, 10000);
};

// Listen for shutdown signals
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

module.exports = server;
