#!/bin/bash

# API Marketplace Monolithic Startup Script

echo "🚀 Starting API Marketplace Backend (Monolithic)"
echo "================================================"

# Check if .env file exists
if [ ! -f .env ]; then
    echo "⚠️  .env file not found. Creating from template..."
    cp .env.example .env
    echo "✅ Created .env file. Please configure it with your settings."
    echo ""
fi

# Check if node_modules exists
if [ ! -d node_modules ]; then
    echo "📦 Installing dependencies..."
    npm install
    echo ""
fi

# Start the application
echo "🔥 Starting server..."
echo "📍 Server will be available at: http://localhost:3000"
echo "🔗 Health check: http://localhost:3000/health"
echo "📚 API endpoints:"
echo "   - Auth: http://localhost:3000/api/v1/auth"
echo "   - Users: http://localhost:3000/api/v1/users"
echo "   - APIs: http://localhost:3000/api/v1/apis"
echo "   - Subscriptions: http://localhost:3000/api/v1/subscriptions"
echo "   - Support: http://localhost:3000/api/v1/support"
echo ""
echo "Press Ctrl+C to stop the server"
echo "================================================"

# Start in development mode
npm run dev
