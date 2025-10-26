const Rating = require('../../models/Rating');
const API = require('../../models/API');
const AuditLog = require('../../models/AuditLog');

/**
 * Rating Controller
 * Business logic for API rating operations
 */

class RatingController {

  /**
   * Rate an API
   */
  async rateAPI(req, res) {
    try {
      const { id: apiId } = req.params;
      const { rating, review, aspects } = req.body;
      const userId = req.user.userId;

      // Check if API exists
      const api = await API.findOne({ _id: apiId, isDeleted: false, status: 'active' });
      if (!api) {
        return res.status(404).json({
          success: false,
          error: 'API not found'
        });
      }

      // Check if user already rated this API
      const existingRating = await Rating.findOne({ apiId, userId });
      if (existingRating) {
        return res.status(400).json({
          success: false,
          error: 'You have already rated this API'
        });
      }

      // Create rating
      const newRating = new Rating({
        apiId,
        userId,
        rating,
        review,
        aspects
      });

      await newRating.save();

      // Update API rating
      await api.updateRating();

      // Log rating
      await AuditLog.create({
        userId,
        actionType: 'api_rated',
        category: 'api_interaction',
        description: `Rated API: ${api.name} with ${rating} stars`,
        resourceId: apiId,
        resourceType: 'API',
        ipAddress: req.ip,
        userAgent: req.get('User-Agent')
      });

      res.status(201).json({
        success: true,
        message: 'Rating submitted successfully',
        data: { rating: newRating }
      });

    } catch (error) {
      console.error('Rate API error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to submit rating'
      });
    }
  }

  /**
   * Get API ratings
   */
  async getAPIRatings(req, res) {
    try {
      const { id: apiId } = req.params;
      const { page = 1, limit = 10, sortBy = 'createdAt', sortOrder = 'desc' } = req.query;

      const skip = (page - 1) * limit;
      const sortOptions = { [sortBy]: sortOrder === 'desc' ? -1 : 1 };

      const [ratings, total] = await Promise.all([
        Rating.find({ apiId, status: 'approved' })
          .populate('userId', 'fullName username')
          .sort(sortOptions)
          .skip(skip)
          .limit(parseInt(limit)),
        Rating.countDocuments({ apiId, status: 'approved' })
      ]);

      const totalPages = Math.ceil(total / limit);

      res.json({
        success: true,
        data: {
          ratings,
          pagination: {
            currentPage: parseInt(page),
            totalPages,
            totalRatings: total,
            hasNextPage: page < totalPages,
            hasPrevPage: page > 1
          }
        }
      });

    } catch (error) {
      console.error('Get API ratings error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to fetch ratings'
      });
    }
  }
}

module.exports = new RatingController();
