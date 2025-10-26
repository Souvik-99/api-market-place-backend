# API Marketplace Backend - Monolithic Architecture

This project has been converted from a microservices architecture to a monolithic architecture for simplified development and deployment.

## 🏗️ Architecture Overview

The application now runs as a single Node.js process that handles all API marketplace functionality:

- **Authentication & User Management**
- **API Catalog & Discovery**
- **Subscription Management**
- **Support Ticket System**

## 📁 Project Structure

```
api-marketplace-backend/
├── package.json              # Unified dependencies
├── server.js                 # Main entry point
├── app.js                    # Express application setup
├── .env.example              # Environment variables template
├── config/                   # Configuration files
├── models/                   # Shared MongoDB models
├── src/
│   ├── controllers/          # Business logic controllers
│   │   ├── authController.js
│   │   ├── userController.js
│   │   ├── apiController.js
│   │   ├── subscriptionController.js
│   │   ├── supportController.js
│   │   └── ratingController.js
│   ├── routes/               # API route definitions
│   │   ├── authRoutes.js
│   │   ├── userRoutes.js
│   │   ├── apiRoutes.js
│   │   ├── subscriptionRoutes.js
│   │   └── supportRoutes.js
│   ├── middleware/           # Express middleware
│   │   ├── auth.js
│   │   ├── errorHandler.js
│   │   ├── rateLimiter.js
│   │   └── validation.js
│   └── validators/           # Input validation schemas
└── services/                 # Legacy microservices (can be removed)
```

## 🚀 Quick Start

### Prerequisites

- Node.js >= 18.0.0
- MongoDB (local or remote)
- Redis (for caching and rate limiting)

### Installation

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Set up environment variables:**
   ```bash
   cp .env.example .env
   # Edit .env with your configuration
   ```

3. **Start MongoDB and Redis locally:**
   ```bash
   # MongoDB
   mongod

   # Redis
   redis-server
   ```

4. **Run the application:**
   ```bash
   # Development mode (with hot reload)
   npm run dev

   # Production mode
   npm start
   ```

The server will start on `http://localhost:3000` by default.

## 📡 API Endpoints

All endpoints are now available under a single server:

### Authentication
- `POST /api/v1/auth/login` - User login
- `POST /api/v1/auth/logout` - User logout
- `POST /api/v1/auth/refresh` - Refresh token
- `POST /api/v1/auth/forgot-password` - Request password reset
- `POST /api/v1/auth/reset-password` - Reset password

### Users
- `POST /api/v1/users/register` - Register new user
- `GET /api/v1/users/profile` - Get user profile
- `PATCH /api/v1/users/profile` - Update user profile
- `GET /api/v1/users` - Get all users (admin)

### APIs
- `GET /api/v1/apis` - List all APIs
- `POST /api/v1/apis` - Create new API (vendor)
- `GET /api/v1/apis/:id` - Get API details
- `PATCH /api/v1/apis/:id` - Update API (vendor)
- `DELETE /api/v1/apis/:id` - Delete API (vendor)

### Subscriptions
- `GET /api/v1/subscriptions` - Get user subscriptions
- `POST /api/v1/subscriptions` - Subscribe to API
- `DELETE /api/v1/subscriptions/:id` - Unsubscribe
- `POST /api/v1/subscriptions/:id/regenerate-key` - Regenerate API key

### Support
- `GET /api/v1/support/tickets` - Get user tickets
- `POST /api/v1/support/tickets` - Create support ticket
- `GET /api/v1/support/tickets/:id` - Get ticket details
- `PATCH /api/v1/support/tickets/:id` - Update ticket

### Health Check
- `GET /health` - Application health status

## 🔧 Configuration

### Environment Variables

Key environment variables (see `.env.example` for complete list):

```bash
# Server
NODE_ENV=development
PORT=3000

# Database
MONGODB_URI=mongodb://localhost:27017/api_marketplace

# Redis
REDIS_URL=redis://localhost:6379

# JWT
JWT_SECRET=your-secret-key
JWT_EXPIRES_IN=15m

# Rate Limiting
DISABLE_RATE_LIMIT=false
```

## 🧪 Testing

```bash
# Run tests
npm test

# Run tests in watch mode
npm run test:watch
```

## 📊 Monitoring

The application includes:

- **Health Check Endpoint**: `/health`
- **Request Logging**: Morgan middleware
- **Error Handling**: Centralized error handling
- **Rate Limiting**: Redis-based rate limiting

## 🔄 Migration from Microservices

This project was successfully converted from a microservices architecture. Key changes:

1. **Unified Dependencies**: Single `package.json` with all required packages
2. **Consolidated Routes**: All service routes combined into single Express app
3. **Shared Models**: MongoDB models accessible to all controllers
4. **Single Database**: All services use the same MongoDB database
5. **Removed Docker**: No longer requires Docker or docker-compose
6. **Simplified Deployment**: Single Node.js process

## 🚀 Deployment

### Local Development
```bash
npm run dev
```

### Production
```bash
npm start
```

### Process Management (PM2)
```bash
# Install PM2
npm install -g pm2

# Start application
pm2 start server.js --name "api-marketplace"

# Monitor
pm2 monit
```

## 📝 Notes

- The legacy `services/` directory contains the original microservices and can be safely removed after verification
- All functionality has been preserved in the monolithic structure
- Database schemas and models remain unchanged
- API endpoints maintain the same structure and behavior

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Run tests
5. Submit a pull request

## 📄 License

MIT License - see LICENSE file for details
