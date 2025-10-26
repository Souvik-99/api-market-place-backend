const express = require('express');
const authController = require('../controllers/authController');
const { validateRequest } = require('../middleware/validation');
const { authenticateToken } = require('../middleware/auth');
const { 
  authLimiter, 
  passwordResetLimiter, 
  verificationLimiter 
} = require('../middleware/rateLimiter');
const {
  loginValidator,
  forgotPasswordValidator,
  resetPasswordValidator
} = require('../validators/userValidator');

const router = express.Router();

/**
 * Authentication Routes
 */

// @route   POST /api/v1/auth/login
// @desc    User login
// @access  Public
router.post('/login',
  authLimiter,
  validateRequest(loginValidator),
  authController.login
);

// @route   POST /api/v1/auth/logout
// @desc    User logout
// @access  Private
router.post('/logout',
  authenticateToken,
  authController.logout
);

// @route   POST /api/v1/auth/refresh-token
// @desc    Refresh access token
// @access  Public
router.post('/refresh-token',
  authController.refreshToken
);

// @route   GET /api/v1/auth/me
// @desc    Check authentication status
// @access  Private
router.get('/me',
  authenticateToken,
  authController.checkAuth
);

/**
 * Password Recovery Routes
 */

// @route   POST /api/v1/auth/forgot-password
// @desc    Send password reset token
// @access  Public
router.post('/forgot-password',
  passwordResetLimiter,
  validateRequest(forgotPasswordValidator),
  authController.forgotPassword
);

// @route   POST /api/v1/auth/reset-password
// @desc    Reset password with token
// @access  Public
router.post('/reset-password',
  passwordResetLimiter,
  validateRequest(resetPasswordValidator),
  authController.resetPassword
);

/**
 * Email Verification Routes
 */

// @route   POST /api/v1/auth/resend-verification
// @desc    Resend email verification
// @access  Private
router.post('/resend-verification',
  authenticateToken,
  verificationLimiter,
  authController.resendVerification
);

/**
 * User Session Management
 */

// @route   GET /api/v1/auth/login-history
// @desc    Get user login history
// @access  Private
router.get('/login-history',
  authenticateToken,
  authController.getLoginHistory
);

/**
 * Health Check Route
 */

// @route   GET /api/v1/auth/health
// @desc    Health check for auth service
// @access  Public
router.get('/health', (req, res) => {
  res.json({
    success: true,
    service: 'auth-service',
    status: 'healthy',
    timestamp: new Date().toISOString()
  });
});

module.exports = router;
