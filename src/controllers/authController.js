const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const bcrypt = require('bcrypt');
const User = require('../../models/User');
const AuditLog = require('../../models/AuditLog');
const Notification = require('../../models/Notification');

/**
 * Authentication Controller
 * Handles authentication-specific operations
 */

class AuthController {

  /**
   * User login
   */
  async login(req, res) {
    try {
      const { email, password } = req.body;

      // Find user by email
      const user = await User.findOne({ email, isDeleted: false });

      if (!user) {
        return res.status(401).json({
          success: false,
          error: 'Invalid email or password'
        });
      }

      // Check if account is locked
      if (user.isAccountLocked()) {
        return res.status(423).json({
          success: false,
          error: 'Account is temporarily locked due to too many failed login attempts. Please try again later.'
        });
      }

      // Verify password
      const isPasswordValid = await bcrypt.compare(password, user.passwordHash);

      if (!isPasswordValid) {
        // Increment login attempts
        await user.incrementLoginAttempts();
        
        await AuditLog.create({
          userId: user._id,
          actionType: 'login_failed',
          category: 'authentication',
          description: 'Failed login attempt - invalid password',
          ipAddress: req.ip,
          userAgent: req.get('User-Agent')
        });

        return res.status(401).json({
          success: false,
          error: 'Invalid email or password'
        });
      }

      // Reset login attempts on successful login
      await user.resetLoginAttempts();

      // Update last login
      user.lastLogin = new Date();
      await user.save();

      // Generate JWT tokens
      const accessToken = jwt.sign(
        { 
          userId: user._id, 
          email: user.email, 
          role: user.role 
        },
        process.env.JWT_SECRET,
        { expiresIn: process.env.JWT_EXPIRES_IN || '15m' }
      );

      const refreshToken = jwt.sign(
        { userId: user._id, type: 'refresh' },
        process.env.REFRESH_TOKEN_SECRET || process.env.JWT_SECRET,
        { expiresIn: process.env.REFRESH_TOKEN_EXPIRES_IN || '7d' }
      );

      // Log successful login
      await AuditLog.create({
        userId: user._id,
        actionType: 'user_login',
        category: 'authentication',
        description: 'User logged in successfully',
        ipAddress: req.ip,
        userAgent: req.get('User-Agent')
      });

      // Remove sensitive data from response
      const userResponse = user.toObject();
      delete userResponse.passwordHash;
      delete userResponse.loginAttempts;

      res.json({
        success: true,
        message: 'Login successful',
        data: {
          user: userResponse,
          tokens: {
            accessToken,
            refreshToken,
            expiresIn: process.env.JWT_EXPIRES_IN || '15m'
          }
        }
      });

    } catch (error) {
      console.error('Login error:', error);
      res.status(500).json({
        success: false,
        error: 'Login failed. Please try again.'
      });
    }
  }

  /**
   * Refresh access token
   */
  async refreshToken(req, res) {
    try {
      const { refreshToken } = req.body;

      if (!refreshToken) {
        return res.status(401).json({
          success: false,
          error: 'Refresh token is required'
        });
      }

      // Verify refresh token
      const decoded = jwt.verify(
        refreshToken, 
        process.env.REFRESH_TOKEN_SECRET || process.env.JWT_SECRET
      );

      if (decoded.type !== 'refresh') {
        return res.status(401).json({
          success: false,
          error: 'Invalid refresh token'
        });
      }

      // Find user
      const user = await User.findById(decoded.userId).select('-passwordHash -loginAttempts');
      
      if (!user || user.isDeleted) {
        return res.status(401).json({
          success: false,
          error: 'User not found'
        });
      }

      // Generate new access token
      const accessToken = jwt.sign(
        { 
          userId: user._id, 
          email: user.email, 
          role: user.role 
        },
        process.env.JWT_SECRET,
        { expiresIn: process.env.JWT_EXPIRES_IN || '15m' }
      );

      // Log token refresh
      await AuditLog.create({
        userId: user._id,
        actionType: 'token_refreshed',
        category: 'authentication',
        description: 'Access token refreshed',
        ipAddress: req.ip,
        userAgent: req.get('User-Agent')
      });

      res.json({
        success: true,
        data: {
          accessToken,
          expiresIn: process.env.JWT_EXPIRES_IN || '15m'
        }
      });

    } catch (error) {
      if (error.name === 'JsonWebTokenError') {
        return res.status(401).json({
          success: false,
          error: 'Invalid refresh token'
        });
      }
      
      if (error.name === 'TokenExpiredError') {
        return res.status(401).json({
          success: false,
          error: 'Refresh token has expired'
        });
      }

      console.error('Refresh token error:', error);
      res.status(500).json({
        success: false,
        error: 'Token refresh failed'
      });
    }
  }

  /**
   * Logout user
   */
  async logout(req, res) {
    try {
      const userId = req.user.userId;

      // Log logout
      await AuditLog.create({
        userId: userId,
        actionType: 'user_logout',
        category: 'authentication',
        description: 'User logged out',
        ipAddress: req.ip,
        userAgent: req.get('User-Agent')
      });

      res.json({
        success: true,
        message: 'Logged out successfully'
      });

    } catch (error) {
      console.error('Logout error:', error);
      res.status(500).json({
        success: false,
        error: 'Logout failed'
      });
    }
  }

  /**
   * Forgot password - send reset token
   */
  async forgotPassword(req, res) {
    try {
      const { email } = req.body;

      const user = await User.findOne({ email, isDeleted: false });
      
      if (!user) {
        // Don't reveal if email exists or not for security
        return res.json({
          success: true,
          message: 'If an account with that email exists, a password reset link has been sent.'
        });
      }

      // Generate reset token
      const resetToken = crypto.randomBytes(32).toString('hex');
      const resetTokenExpiry = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

      // Save reset token to user
      user.passwordResetToken = resetToken;
      user.passwordResetExpires = resetTokenExpiry;
      await user.save();

      // Log password reset request
      await AuditLog.create({
        userId: user._id,
        actionType: 'password_reset_requested',
        category: 'security',
        description: 'User requested password reset',
        ipAddress: req.ip,
        userAgent: req.get('User-Agent')
      });

      // Create notification
      await Notification.createNotification({
        userId: user._id,
        type: 'password_reset_requested',
        title: 'Password Reset Requested',
        message: 'A password reset has been requested for your account. If this was not you, please contact support.',
        priority: 'high',
        category: 'security'
      });

      res.json({
        success: true,
        message: 'If an account with that email exists, a password reset link has been sent.',
        // In production, send this via email instead of returning it
        resetToken: resetToken
      });

    } catch (error) {
      console.error('Forgot password error:', error);
      res.status(500).json({
        success: false,
        error: 'Password reset request failed'
      });
    }
  }

  /**
   * Reset password with token
   */
  async resetPassword(req, res) {
    try {
      const { token, newPassword } = req.body;

      // Find user with valid reset token
      const user = await User.findOne({
        passwordResetToken: token,
        passwordResetExpires: { $gt: new Date() },
        isDeleted: false
      });

      if (!user) {
        return res.status(400).json({
          success: false,
          error: 'Invalid or expired reset token'
        });
      }

      // Hash new password
      const passwordHash = await bcrypt.hash(newPassword, 12);

      // Update user
      user.passwordHash = passwordHash;
      user.passwordChangedAt = new Date();
      user.passwordResetToken = undefined;
      user.passwordResetExpires = undefined;
      await user.save();

      // Log password reset
      await AuditLog.create({
        userId: user._id,
        actionType: 'password_reset_completed',
        category: 'security',
        description: 'User completed password reset',
        ipAddress: req.ip,
        userAgent: req.get('User-Agent')
      });

      // Create security notification
      await Notification.createNotification({
        userId: user._id,
        type: 'password_changed',
        title: 'Password Reset Successful',
        message: 'Your password has been reset successfully. If this was not you, please contact support immediately.',
        priority: 'high',
        category: 'security'
      });

      res.json({
        success: true,
        message: 'Password reset successfully'
      });

    } catch (error) {
      console.error('Reset password error:', error);
      res.status(500).json({
        success: false,
        error: 'Password reset failed'
      });
    }
  }

  /**
   * Resend email verification
   */
  async resendVerification(req, res) {
    try {
      const userId = req.user.userId;

      const user = await User.findById(userId);
      
      if (!user) {
        return res.status(404).json({
          success: false,
          error: 'User not found'
        });
      }

      if (user.verificationStatus) {
        return res.status(400).json({
          success: false,
          error: 'Email is already verified'
        });
      }

      // Generate new verification token
      const verificationToken = jwt.sign(
        { userId: user._id, type: 'email_verification' },
        process.env.JWT_SECRET,
        { expiresIn: '24h' }
      );

      // Log verification resend
      await AuditLog.create({
        userId: user._id,
        actionType: 'verification_resent',
        category: 'authentication',
        description: 'User requested new verification email',
        ipAddress: req.ip,
        userAgent: req.get('User-Agent')
      });

      res.json({
        success: true,
        message: 'Verification email sent successfully',
        // In production, send this via email instead of returning it
        verificationToken: verificationToken
      });

    } catch (error) {
      console.error('Resend verification error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to resend verification email'
      });
    }
  }

  /**
   * Check authentication status
   */
  async checkAuth(req, res) {
    try {
      const user = await User.findById(req.user.userId).select('-passwordHash -loginAttempts');

      if (!user) {
        return res.status(404).json({
          success: false,
          error: 'User not found'
        });
      }

      res.json({
        success: true,
        data: {
          authenticated: true,
          user: user
        }
      });

    } catch (error) {
      console.error('Check auth error:', error);
      res.status(500).json({
        success: false,
        error: 'Authentication check failed'
      });
    }
  }

  /**
   * Get user sessions/login history
   */
  async getLoginHistory(req, res) {
    try {
      const userId = req.user.userId;
      const { page = 1, limit = 10 } = req.query;

      const skip = (page - 1) * limit;

      const [loginHistory, total] = await Promise.all([
        AuditLog.find({
          userId: userId,
          actionType: { $in: ['user_login', 'login_failed', 'user_logout'] }
        })
        .sort({ timestamp: -1 })
        .skip(skip)
        .limit(parseInt(limit))
        .select('actionType timestamp ipAddress userAgent location'),
        
        AuditLog.countDocuments({
          userId: userId,
          actionType: { $in: ['user_login', 'login_failed', 'user_logout'] }
        })
      ]);

      const totalPages = Math.ceil(total / limit);

      res.json({
        success: true,
        data: {
          loginHistory,
          pagination: {
            currentPage: parseInt(page),
            totalPages,
            total,
            hasNextPage: page < totalPages,
            hasPrevPage: page > 1
          }
        }
      });

    } catch (error) {
      console.error('Get login history error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to fetch login history'
      });
    }
  }
}

module.exports = new AuthController();
