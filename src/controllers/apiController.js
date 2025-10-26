const API = require('../../models/API');
const Rating = require('../../models/Rating');
const UsageLog = require('../../models/UsageLog');
const AuditLog = require('../../models/AuditLog');

/**
 * API Controller
 * Business logic for API management operations
 */

class APIController {

  /**
   * Create a new API
   */
  async createAPI(req, res) {
    try {
      const vendorId = req.user.userId;
      const apiData = { ...req.body, vendorId };

      // Check if API name already exists for this vendor
      const existingAPI = await API.findOne({
        name: apiData.name,
        vendorId: vendorId,
        isDeleted: false
      });

      if (existingAPI) {
        return res.status(400).json({
          success: false,
          error: 'API with this name already exists'
        });
      }

      // Create API
      const api = new API(apiData);
      await api.save();

      // Log API creation
      await AuditLog.create({
        userId: vendorId,
        actionType: 'api_created',
        category: 'api_management',
        description: `Created API: ${api.name}`,
        resourceId: api._id,
        resourceType: 'API',
        ipAddress: req.ip,
        userAgent: req.get('User-Agent')
      });

      res.status(201).json({
        success: true,
        message: 'API created successfully',
        data: { api }
      });

    } catch (error) {
      console.error('Create API error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to create API'
      });
    }
  }

  /**
   * Get all APIs with filtering and pagination
   */
  async getAPIs(req, res) {
    try {
      const {
        page = 1,
        limit = 10,
        category,
        status,
        pricing,
        search,
        sortBy = 'createdAt',
        sortOrder = 'desc',
        vendorId,
        minRating,
        maxPrice,
        tags
      } = req.query;

      // Build query
      const query = { isDeleted: false };

      // Only show active APIs to non-vendors, vendors can see their own APIs
      if (req.user?.role !== 'vendor' && req.user?.role !== 'admin') {
        query.status = 'active';
        query.isPublic = true;
      }

      if (category) query.categories = { $in: [category] };
      if (status) query.status = status;
      if (pricing) query['pricing.model'] = pricing;
      if (vendorId) query.vendorId = vendorId;
      if (minRating) query['ratings.average'] = { $gte: parseFloat(minRating) };

      if (search) {
        query.$or = [
          { name: { $regex: search, $options: 'i' } },
          { description: { $regex: search, $options: 'i' } },
          { tags: { $in: [new RegExp(search, 'i')] } }
        ];
      }

      if (tags) {
        const tagArray = Array.isArray(tags) ? tags : [tags];
        query.tags = { $in: tagArray };
      }

      if (maxPrice) {
        query['pricing.plans.price'] = { $lte: parseFloat(maxPrice) };
      }

      // Calculate pagination
      const skip = (page - 1) * limit;
      const sortOptions = { [sortBy]: sortOrder === 'desc' ? -1 : 1 };

      // Execute query
      const [apis, total] = await Promise.all([
        API.find(query)
          .populate('vendorId', 'fullName company username')
          .sort(sortOptions)
          .skip(skip)
          .limit(parseInt(limit))
          .lean(),
        API.countDocuments(query)
      ]);

      // Calculate pagination info
      const totalPages = Math.ceil(total / limit);

      res.json({
        success: true,
        data: {
          apis,
          pagination: {
            currentPage: parseInt(page),
            totalPages,
            totalAPIs: total,
            hasNextPage: page < totalPages,
            hasPrevPage: page > 1,
            limit: parseInt(limit)
          }
        }
      });

    } catch (error) {
      console.error('Get APIs error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to fetch APIs'
      });
    }
  }

  /**
   * Get API by ID
   */
  async getAPIById(req, res) {
    try {
      const { id } = req.params;

      const api = await API.findOne({
        _id: id,
        isDeleted: false
      }).populate('vendorId', 'fullName company username email');

      if (!api) {
        return res.status(404).json({
          success: false,
          error: 'API not found'
        });
      }

      // Check if user can view this API
      if (api.status !== 'active' && 
          (!req.user || (req.user.userId.toString() !== api.vendorId._id.toString() && req.user.role !== 'admin'))) {
        return res.status(403).json({
          success: false,
          error: 'Access denied'
        });
      }

      // Increment view count
      await API.findByIdAndUpdate(id, {
        $inc: { 'metrics.totalViews': 1 }
      });

      res.json({
        success: true,
        data: { api }
      });

    } catch (error) {
      console.error('Get API by ID error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to fetch API'
      });
    }
  }

  /**
   * Update API
   */
  async updateAPI(req, res) {
    try {
      const { id } = req.params;
      const updates = req.body;
      const userId = req.user.userId;

      // Find API
      const api = await API.findOne({ _id: id, isDeleted: false });

      if (!api) {
        return res.status(404).json({
          success: false,
          error: 'API not found'
        });
      }

      // Check ownership (vendor can only update their own APIs)
      if (req.user.role !== 'admin' && api.vendorId.toString() !== userId.toString()) {
        return res.status(403).json({
          success: false,
          error: 'Access denied. You can only update your own APIs.'
        });
      }

      // Update API
      const updatedAPI = await API.findByIdAndUpdate(
        id,
        { $set: updates },
        { new: true, runValidators: true }
      ).populate('vendorId', 'fullName company username');

      // Log API update
      await AuditLog.create({
        userId: userId,
        actionType: 'api_updated',
        category: 'api_management',
        description: `Updated API: ${updatedAPI.name}. Fields: ${Object.keys(updates).join(', ')}`,
        resourceId: api._id,
        resourceType: 'API',
        ipAddress: req.ip,
        userAgent: req.get('User-Agent')
      });

      res.json({
        success: true,
        message: 'API updated successfully',
        data: { api: updatedAPI }
      });

    } catch (error) {
      console.error('Update API error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to update API'
      });
    }
  }

  /**
   * Delete API (soft delete)
   */
  async deleteAPI(req, res) {
    try {
      const { id } = req.params;
      const userId = req.user.userId;

      // Find API
      const api = await API.findOne({ _id: id, isDeleted: false });

      if (!api) {
        return res.status(404).json({
          success: false,
          error: 'API not found'
        });
      }

      // Check ownership
      if (req.user.role !== 'admin' && api.vendorId.toString() !== userId.toString()) {
        return res.status(403).json({
          success: false,
          error: 'Access denied. You can only delete your own APIs.'
        });
      }

      // Soft delete
      api.isDeleted = true;
      api.deletedAt = new Date();
      await api.save();

      // Log API deletion
      await AuditLog.create({
        userId: userId,
        actionType: 'api_deleted',
        category: 'api_management',
        description: `Deleted API: ${api.name}`,
        resourceId: api._id,
        resourceType: 'API',
        ipAddress: req.ip,
        userAgent: req.get('User-Agent')
      });

      res.json({
        success: true,
        message: 'API deleted successfully'
      });

    } catch (error) {
      console.error('Delete API error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to delete API'
      });
    }
  }

  /**
   * Get vendor's APIs
   */
  async getVendorAPIs(req, res) {
    try {
      const vendorId = req.user.userId;
      const { page = 1, limit = 10, status } = req.query;

      const query = { vendorId, isDeleted: false };
      if (status) query.status = status;

      const skip = (page - 1) * limit;

      const [apis, total] = await Promise.all([
        API.find(query)
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(parseInt(limit)),
        API.countDocuments(query)
      ]);

      const totalPages = Math.ceil(total / limit);

      res.json({
        success: true,
        data: {
          apis,
          pagination: {
            currentPage: parseInt(page),
            totalPages,
            totalAPIs: total,
            hasNextPage: page < totalPages,
            hasPrevPage: page > 1
          }
        }
      });

    } catch (error) {
      console.error('Get vendor APIs error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to fetch vendor APIs'
      });
    }
  }

  /**
   * Get API statistics
   */
  async getAPIStats(req, res) {
    try {
      const { id } = req.params;
      const userId = req.user.userId;

      // Find API
      const api = await API.findOne({ _id: id, isDeleted: false });

      if (!api) {
        return res.status(404).json({
          success: false,
          error: 'API not found'
        });
      }

      // Check ownership
      if (req.user.role !== 'admin' && api.vendorId.toString() !== userId.toString()) {
        return res.status(403).json({
          success: false,
          error: 'Access denied'
        });
      }

      // Get usage statistics (last 30 days)
      const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

      const usageStats = await UsageLog.aggregate([
        {
          $match: {
            apiId: api._id,
            timestamp: { $gte: thirtyDaysAgo }
          }
        },
        {
          $group: {
            _id: {
              date: { $dateToString: { format: '%Y-%m-%d', date: '$timestamp' } }
            },
            totalRequests: { $sum: 1 },
            successfulRequests: {
              $sum: {
                $cond: [
                  { $and: [{ $gte: ['$response.statusCode', 200] }, { $lt: ['$response.statusCode', 300] }] },
                  1,
                  0
                ]
              }
            },
            averageResponseTime: { $avg: '$response.responseTime' }
          }
        },
        { $sort: { '_id.date': 1 } }
      ]);

      res.json({
        success: true,
        data: {
          api: {
            id: api._id,
            name: api.name,
            metrics: api.metrics
          },
          usageStats
        }
      });

    } catch (error) {
      console.error('Get API stats error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to fetch API statistics'
      });
    }
  }

  /**
   * Search APIs
   */
  async searchAPIs(req, res) {
    try {
      const { q, category, limit = 10 } = req.query;

      if (!q || q.trim().length < 2) {
        return res.status(400).json({
          success: false,
          error: 'Search query must be at least 2 characters long'
        });
      }

      const query = {
        isDeleted: false,
        status: 'active',
        isPublic: true,
        $text: { $search: q }
      };

      if (category) {
        query.categories = { $in: [category] };
      }

      const apis = await API.find(query)
        .populate('vendorId', 'fullName company')
        .select('name description categories tags ratings pricing')
        .limit(parseInt(limit))
        .sort({ score: { $meta: 'textScore' } });

      res.json({
        success: true,
        data: { apis }
      });

    } catch (error) {
      console.error('Search APIs error:', error);
      res.status(500).json({
        success: false,
        error: 'Search failed'
      });
    }
  }
}

module.exports = new APIController();
