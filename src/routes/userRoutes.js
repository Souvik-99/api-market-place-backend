const express = require('express');
const userController = require('../controllers/userController');
const { validateRequest } = require('../middleware/validation');
const { 
  authenticateToken, 
  requireAdmin, 
  requireOwnershipOrAdmin 
} = require('../middleware/auth');
const { 
  apiLimiter, 
  registerLimiter, 
  profileUpdateLimiter 
} = require('../middleware/rateLimiter');
const {
  registerValidator,
  updateProfileValidator,
  changePasswordValidator,
  verifyEmailValidator,
  getUsersQueryValidator
} = require('../validators/userValidator');

const router = express.Router();

/**
 * User Registration Routes
 */

// @route   POST /api/v1/users/register
// @desc    Register a new user
// @access  Public
router.post('/register',
  registerLimiter,
  validateRequest(registerValidator),
  userController.register
);

// @route   POST /api/v1/users/verify-email
// @desc    Verify user email address
// @access  Public
router.post('/verify-email',
  validateRequest(verifyEmailValidator),
  userController.verifyEmail
);

/**
 * User Profile Routes
 */

// @route   GET /api/v1/users/profile
// @desc    Get current user profile
// @access  Private
router.get('/profile',
  authenticateToken,
  userController.getProfile
);

// @route   PATCH /api/v1/users/profile
// @desc    Update user profile
// @access  Private
router.patch('/profile',
  authenticateToken,
  profileUpdateLimiter,
  validateRequest(updateProfileValidator),
  userController.updateProfile
);

// @route   DELETE /api/v1/users/profile
// @desc    Delete user account (soft delete)
// @access  Private
router.delete('/profile',
  authenticateToken,
  userController.deleteAccount
);

/**
 * Password Management Routes
 */

// @route   PATCH /api/v1/users/change-password
// @desc    Change user password
// @access  Private
router.patch('/change-password',
  authenticateToken,
  validateRequest(changePasswordValidator),
  userController.changePassword
);

/**
 * Admin Routes
 */

// @route   GET /api/v1/users
// @desc    Get all users (admin only)
// @access  Private (Admin)
router.get('/',
  authenticateToken,
  requireAdmin,
  apiLimiter,
  validateRequest(getUsersQueryValidator),
  userController.getUsers
);

// @route   GET /api/v1/users/:id
// @desc    Get user by ID
// @access  Private (Admin or Owner)
router.get('/:id',
  authenticateToken,
  requireOwnershipOrAdmin('id'),
  userController.getProfile
);

/**
 * Health Check Route
 */

// @route   GET /api/v1/users/health
// @desc    Health check for user service
// @access  Public
router.get('/health', (req, res) => {
  res.json({
    success: true,
    service: 'user-service',
    status: 'healthy',
    timestamp: new Date().toISOString()
  });
});

module.exports = router;
