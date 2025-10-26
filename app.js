require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const compression = require('compression');

// Import database connection
const simpleDB = require('./config/simple-database');

// Import routes
const userRoutes = require('./src/routes/userRoutes');
const authRoutes = require('./src/routes/authRoutes');
const apiRoutes = require('./src/routes/apiRoutes');
const subscriptionRoutes = require('./src/routes/subscriptionRoutes');
const supportRoutes = require('./src/routes/supportRoutes');

// Import middleware
const { apiLimiter } = require('./src/middleware/rateLimiter');
const { 
  globalErrorHandler, 
  notFoundHandler, 
  errorLogger 
} = require('./src/middleware/errorHandler');
const { sanitizeInput, trimStrings } = require('./src/middleware/validation');

// Create Express app
const app = express();

/**
 * Security Middleware
 */
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      scriptSrc: ["'self'"],
      imgSrc: ["'self'", "data:", "https:"],
    },
  },
  crossOriginEmbedderPolicy: false
}));

/**
 * CORS Configuration
 */
app.use(cors({
  origin: function (origin, callback) {
    // Allow requests with no origin (like mobile apps or curl requests)
    if (!origin) return callback(null, true);
    
    const allowedOrigins = [
      'http://localhost:3000',
      'http://localhost:3001',
      'http://localhost:8080',
      'http://127.0.0.1:3000',
      process.env.FRONTEND_URL
    ].filter(Boolean);
    
    if (allowedOrigins.indexOf(origin) !== -1) {
      callback(null, true);
    } else {
      callback(new Error('Not allowed by CORS'));
    }
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With']
}));

/**
 * General Middleware
 */
app.use(compression()); // Compress responses
app.use(express.json({ limit: '10mb' })); // Parse JSON bodies
app.use(express.urlencoded({ extended: true, limit: '10mb' })); // Parse URL-encoded bodies

// Request logging
if (process.env.NODE_ENV === 'development') {
  app.use(morgan('dev'));
} else {
  app.use(morgan('combined'));
}

// Input sanitization and trimming
app.use(sanitizeInput);
app.use(trimStrings);

// Rate limiting
app.use('/api/', apiLimiter);

/**
 * Database Connection
 */
simpleDB.connect('api-marketplace-monolith')
  .then(() => {
    console.log('✅ API Marketplace connected to MongoDB');
  })
  .catch((error) => {
    console.error('❌ API Marketplace MongoDB connection failed:', error);
    process.exit(1);
  });

/**
 * Routes
 */

// Health check route (before other routes)
app.get('/health', (req, res) => {
  res.json({
    success: true,
    service: 'api-marketplace-backend',
    status: 'healthy',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    memory: process.memoryUsage(),
    version: process.env.npm_package_version || '1.0.0'
  });
});

// API routes
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/users', userRoutes);
app.use('/api/v1/apis', apiRoutes);
app.use('/api/v1/subscriptions', subscriptionRoutes);
app.use('/api/v1/support', supportRoutes);

// Root route
app.get('/', (req, res) => {
  res.json({
    success: true,
    message: 'API Marketplace - Monolithic Backend',
    version: '1.0.0',
    endpoints: {
      auth: '/api/v1/auth',
      users: '/api/v1/users',
      apis: '/api/v1/apis',
      subscriptions: '/api/v1/subscriptions',
      support: '/api/v1/support',
      health: '/health'
    },
    documentation: '/api/docs'
  });
});

/**
 * Error Handling Middleware
 */

// Log errors
app.use(errorLogger);

// Handle 404 errors
app.use(notFoundHandler);

// Global error handler (must be last)
app.use(globalErrorHandler);

/**
 * Graceful Shutdown
 */
process.on('SIGTERM', () => {
  console.log('🛑 SIGTERM received. Shutting down gracefully...');
  simpleDB.disconnect();
});

process.on('SIGINT', () => {
  console.log('🛑 SIGINT received. Shutting down gracefully...');
  simpleDB.disconnect();
});

module.exports = app;
