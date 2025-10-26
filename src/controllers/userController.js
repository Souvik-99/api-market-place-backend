const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const User = require('../../models/User');
const AuditLog = require('../../models/AuditLog');
const Notification = require('../../models/Notification');

/**
 * User Controller
 * Business logic for user operations
 */

class UserController {
  
  /**
   * Register a new user
   */
  async register(req, res) {
    try {
      const { email, password, username, fullName, role, phoneNumber, company } = req.body;

      // Check if user already exists
      const existingUser = await User.findOne({
        $or: [{ email }, { username }]
      });

      if (existingUser) {
        return res.status(400).json({
          success: false,
          error: existingUser.email === email ? 'Email already registered' : 'Username already taken'
        });
      }

      // Hash password
      const passwordHash = await bcrypt.hash(password, 12);

      // Create user
      const user = new User({
        email,
        passwordHash,
        username,
        fullName,
        role: role || 'user',
        phoneNumber,
        company,
        verificationStatus: false
      });

      await user.save();

      // Generate verification token
      const verificationToken = jwt.sign(
        { userId: user._id, type: 'email_verification' },
        process.env.JWT_SECRET,
        { expiresIn: '24h' }
      );

      // Log registration
      await AuditLog.create({
        userId: user._id,
        actionType: 'user_registered',
        category: 'authentication',
        description: `User registered with email: ${email}`,
        ipAddress: req.ip,
        userAgent: req.get('User-Agent')
      });

      // Create welcome notification
      await Notification.createNotification({
        userId: user._id,
        type: 'account_created',
        title: 'Welcome to API Marketplace!',
        message: 'Your account has been created successfully. Please verify your email to get started.',
        priority: 'medium',
        category: 'info'
      });

      // Remove sensitive data from response
      const userResponse = user.toObject();
      delete userResponse.passwordHash;
      delete userResponse.loginAttempts;

      res.status(201).json({
        success: true,
        message: 'User registered successfully. Please check your email for verification.',
        data: {
          user: userResponse,
          verificationToken // In production, send this via email
        }
      });

    } catch (error) {
      console.error('Registration error:', error);
      res.status(500).json({
        success: false,
        error: 'Registration failed. Please try again.'
      });
    }
  }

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
   * Get user profile
   */
  async getProfile(req, res) {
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
        data: { user }
      });

    } catch (error) {
      console.error('Get profile error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to fetch profile'
      });
    }
  }

  /**
   * Update user profile
   */
  async updateProfile(req, res) {
    try {
      const userId = req.user.userId;
      const updates = req.body;

      // Remove fields that shouldn't be updated via this endpoint
      delete updates.email;
      delete updates.password;
      delete updates.role;
      delete updates.verificationStatus;

      const user = await User.findByIdAndUpdate(
        userId,
        { $set: updates },
        { new: true, runValidators: true }
      ).select('-passwordHash -loginAttempts');

      if (!user) {
        return res.status(404).json({
          success: false,
          error: 'User not found'
        });
      }

      // Log profile update
      await AuditLog.create({
        userId: user._id,
        actionType: 'profile_updated',
        category: 'user_management',
        description: `Profile updated. Fields: ${Object.keys(updates).join(', ')}`,
        ipAddress: req.ip,
        userAgent: req.get('User-Agent')
      });

      res.json({
        success: true,
        message: 'Profile updated successfully',
        data: { user }
      });

    } catch (error) {
      console.error('Update profile error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to update profile'
      });
    }
  }

  /**
   * Change password
   */
  async changePassword(req, res) {
    try {
      const { currentPassword, newPassword } = req.body;
      const userId = req.user.userId;

      const user = await User.findById(userId);
      if (!user) {
        return res.status(404).json({
          success: false,
          error: 'User not found'
        });
      }

      // Verify current password
      const isCurrentPasswordValid = await bcrypt.compare(currentPassword, user.passwordHash);
      if (!isCurrentPasswordValid) {
        return res.status(400).json({
          success: false,
          error: 'Current password is incorrect'
        });
      }

      // Hash new password
      const newPasswordHash = await bcrypt.hash(newPassword, 12);

      // Update password
      user.passwordHash = newPasswordHash;
      user.passwordChangedAt = new Date();
      await user.save();

      // Log password change
      await AuditLog.create({
        userId: user._id,
        actionType: 'password_changed',
        category: 'security',
        description: 'User changed password',
        ipAddress: req.ip,
        userAgent: req.get('User-Agent')
      });

      // Create security notification
      await Notification.createNotification({
        userId: user._id,
        type: 'password_changed',
        title: 'Password Changed',
        message: 'Your password has been changed successfully.',
        priority: 'high',
        category: 'security'
      });

      res.json({
        success: true,
        message: 'Password changed successfully'
      });

    } catch (error) {
      console.error('Change password error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to change password'
      });
    }
  }

  /**
   * Verify email
   */
  async verifyEmail(req, res) {
    try {
      const { token } = req.body;

      // Verify token
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      
      if (decoded.type !== 'email_verification') {
        return res.status(400).json({
          success: false,
          error: 'Invalid verification token'
        });
      }

      const user = await User.findById(decoded.userId);
      if (!user) {
        return res.status(404).json({
          success: false,
          error: 'User not found'
        });
      }

      if (user.verificationStatus) {
        return res.status(400).json({
          success: false,
          error: 'Email already verified'
        });
      }

      // Update verification status
      user.verificationStatus = true;
      user.verifiedAt = new Date();
      await user.save();

      // Log email verification
      await AuditLog.create({
        userId: user._id,
        actionType: 'email_verified',
        category: 'authentication',
        description: 'User verified email address',
        ipAddress: req.ip,
        userAgent: req.get('User-Agent')
      });

      // Create welcome notification
      await Notification.createNotification({
        userId: user._id,
        type: 'email_verified',
        title: 'Email Verified Successfully',
        message: 'Your email has been verified. You can now access all features of the API Marketplace.',
        priority: 'medium',
        category: 'success'
      });

      res.json({
        success: true,
        message: 'Email verified successfully'
      });

    } catch (error) {
      if (error.name === 'JsonWebTokenError') {
        return res.status(400).json({
          success: false,
          error: 'Invalid verification token'
        });
      }
      
      if (error.name === 'TokenExpiredError') {
        return res.status(400).json({
          success: false,
          error: 'Verification token has expired'
        });
      }

      console.error('Email verification error:', error);
      res.status(500).json({
        success: false,
        error: 'Email verification failed'
      });
    }
  }

  /**
   * Get users (admin only)
   */
  async getUsers(req, res) {
    try {
      const {
        page = 1,
        limit = 10,
        role,
        verified,
        search,
        sortBy = 'createdAt',
        sortOrder = 'desc'
      } = req.query;

      // Build query
      const query = { isDeleted: false };
      
      if (role) query.role = role;
      if (verified !== undefined) query.verificationStatus = verified === 'true';
      
      if (search) {
        query.$or = [
          { fullName: { $regex: search, $options: 'i' } },
          { email: { $regex: search, $options: 'i' } },
          { username: { $regex: search, $options: 'i' } }
        ];
      }

      // Calculate pagination
      const skip = (page - 1) * limit;
      const sortOptions = { [sortBy]: sortOrder === 'desc' ? -1 : 1 };

      // Execute query
      const [users, total] = await Promise.all([
        User.find(query)
          .select('-passwordHash -loginAttempts')
          .sort(sortOptions)
          .skip(skip)
          .limit(parseInt(limit)),
        User.countDocuments(query)
      ]);

      // Calculate pagination info
      const totalPages = Math.ceil(total / limit);
      const hasNextPage = page < totalPages;
      const hasPrevPage = page > 1;

      res.json({
        success: true,
        data: {
          users,
          pagination: {
            currentPage: parseInt(page),
            totalPages,
            totalUsers: total,
            hasNextPage,
            hasPrevPage,
            limit: parseInt(limit)
          }
        }
      });

    } catch (error) {
      console.error('Get users error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to fetch users'
      });
    }
  }

  /**
   * Delete user account (soft delete)
   */
  async deleteAccount(req, res) {
    try {
      const userId = req.user.userId;

      const user = await User.findById(userId);
      if (!user) {
        return res.status(404).json({
          success: false,
          error: 'User not found'
        });
      }

      // Soft delete
      user.isDeleted = true;
      user.deletedAt = new Date();
      await user.save();

      // Log account deletion
      await AuditLog.create({
        userId: user._id,
        actionType: 'account_deleted',
        category: 'user_management',
        description: 'User deleted their account',
        ipAddress: req.ip,
        userAgent: req.get('User-Agent')
      });

      res.json({
        success: true,
        message: 'Account deleted successfully'
      });

    } catch (error) {
      console.error('Delete account error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to delete account'
      });
    }
  }
}

module.exports = new UserController();
