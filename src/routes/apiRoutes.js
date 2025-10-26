const express = require('express');
const apiController = require('../controllers/apiController');
const ratingController = require('../controllers/ratingController');
const { validateRequest } = require('../middleware/validation');
const { authenticateToken, optionalAuth, requireVendor, requireAdmin } = require('../middleware/auth');
const { apiLimiter } = require('../middleware/rateLimiter');
const {
  createApiValidator,
  updateApiValidator,
  getApisQueryValidator,
  rateApiValidator
} = require('../validators/apiValidator');

const router = express.Router();

/**
 * Public API Routes
 */

// @route   GET /api/v1/apis
// @desc    Get all APIs with filtering
// @access  Public
router.get('/',
  optionalAuth,
  validateRequest(getApisQueryValidator),
  apiController.getAPIs
);

// @route   GET /api/v1/apis/search
// @desc    Search APIs
// @access  Public
router.get('/search',
  apiController.searchAPIs
);

// @route   GET /api/v1/apis/:id
// @desc    Get API by ID
// @access  Public
router.get('/:id',
  optionalAuth,
  apiController.getAPIById
);

// @route   GET /api/v1/apis/:id/ratings
// @desc    Get API ratings
// @access  Public
router.get('/:id/ratings',
  ratingController.getAPIRatings
);

/**
 * Protected API Routes
 */

// @route   POST /api/v1/apis
// @desc    Create new API
// @access  Private (Vendor)
router.post('/',
  authenticateToken,
  requireVendor,
  validateRequest(createApiValidator),
  apiController.createAPI
);

// @route   PATCH /api/v1/apis/:id
// @desc    Update API
// @access  Private (Owner/Admin)
router.patch('/:id',
  authenticateToken,
  validateRequest(updateApiValidator),
  apiController.updateAPI
);

// @route   DELETE /api/v1/apis/:id
// @desc    Delete API
// @access  Private (Owner/Admin)
router.delete('/:id',
  authenticateToken,
  apiController.deleteAPI
);

// @route   GET /api/v1/apis/vendor/my-apis
// @desc    Get vendor's APIs
// @access  Private (Vendor)
router.get('/vendor/my-apis',
  authenticateToken,
  requireVendor,
  apiController.getVendorAPIs
);

// @route   GET /api/v1/apis/:id/stats
// @desc    Get API statistics
// @access  Private (Owner/Admin)
router.get('/:id/stats',
  authenticateToken,
  apiController.getAPIStats
);

// @route   POST /api/v1/apis/:id/rate
// @desc    Rate an API
// @access  Private
router.post('/:id/rate',
  authenticateToken,
  validateRequest(rateApiValidator),
  ratingController.rateAPI
);

/**
 * Health Check Route
 */
router.get('/health', (req, res) => {
  res.json({
    success: true,
    service: 'api-service',
    status: 'healthy',
    timestamp: new Date().toISOString()
  });
});

module.exports = router;
