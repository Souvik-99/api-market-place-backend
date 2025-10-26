const SupportTicket = require('../../models/SupportTicket');
const Notification = require('../../models/Notification');
const AuditLog = require('../../models/AuditLog');

/**
 * Support Controller
 * Business logic for support ticket management
 */

class SupportController {

  /**
   * Create support ticket
   */
  async createTicket(req, res) {
    try {
      const { title, description, category, priority, apiId } = req.body;
      const userId = req.user.userId;

      // Generate ticket number
      const ticketCount = await SupportTicket.countDocuments();
      const ticketNumber = `TKT-${new Date().getFullYear()}-${String(ticketCount + 1).padStart(6, '0')}`;

      // Create ticket
      const ticket = new SupportTicket({
        ticketNumber,
        userId,
        title,
        description,
        category: category || 'general',
        priority: priority || 'medium',
        apiId
      });

      await ticket.save();

      // Create notification for user
      await Notification.createNotification({
        userId,
        type: 'ticket_created',
        title: 'Support Ticket Created',
        message: `Your support ticket ${ticketNumber} has been created and will be reviewed shortly.`,
        priority: 'medium',
        category: 'info',
        metadata: {
          relatedId: ticket._id,
          relatedType: 'SupportTicket'
        }
      });

      // Log ticket creation
      await AuditLog.create({
        userId,
        actionType: 'ticket_created',
        category: 'support',
        description: `Created support ticket: ${ticketNumber}`,
        resourceId: ticket._id,
        resourceType: 'SupportTicket',
        ipAddress: req.ip,
        userAgent: req.get('User-Agent')
      });

      const populatedTicket = await SupportTicket.findById(ticket._id)
        .populate('userId', 'fullName email')
        .populate('apiId', 'name');

      res.status(201).json({
        success: true,
        message: 'Support ticket created successfully',
        data: { ticket: populatedTicket }
      });

    } catch (error) {
      console.error('Create ticket error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to create support ticket'
      });
    }
  }

  /**
   * Get user tickets
   */
  async getUserTickets(req, res) {
    try {
      const userId = req.user.userId;
      const { page = 1, limit = 10, status, category } = req.query;

      const query = { userId };
      if (status) query.status = status;
      if (category) query.category = category;

      const skip = (page - 1) * limit;

      const [tickets, total] = await Promise.all([
        SupportTicket.find(query)
          .populate('apiId', 'name')
          .populate('assignedTo', 'fullName')
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(parseInt(limit)),
        SupportTicket.countDocuments(query)
      ]);

      const totalPages = Math.ceil(total / limit);

      res.json({
        success: true,
        data: {
          tickets,
          pagination: {
            currentPage: parseInt(page),
            totalPages,
            totalTickets: total,
            hasNextPage: page < totalPages,
            hasPrevPage: page > 1
          }
        }
      });

    } catch (error) {
      console.error('Get user tickets error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to fetch tickets'
      });
    }
  }

  /**
   * Get ticket by ID
   */
  async getTicketById(req, res) {
    try {
      const { id } = req.params;
      const userId = req.user.userId;

      const ticket = await SupportTicket.findOne({
        _id: id,
        userId: req.user.role === 'admin' ? { $exists: true } : userId
      })
      .populate('userId', 'fullName email')
      .populate('apiId', 'name')
      .populate('assignedTo', 'fullName email')
      .populate('comments.userId', 'fullName');

      if (!ticket) {
        return res.status(404).json({
          success: false,
          error: 'Ticket not found'
        });
      }

      res.json({
        success: true,
        data: { ticket }
      });

    } catch (error) {
      console.error('Get ticket error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to fetch ticket'
      });
    }
  }

  /**
   * Update ticket
   */
  async updateTicket(req, res) {
    try {
      const { id } = req.params;
      const updates = req.body;
      const userId = req.user.userId;

      const ticket = await SupportTicket.findById(id);
      if (!ticket) {
        return res.status(404).json({
          success: false,
          error: 'Ticket not found'
        });
      }

      // Check permissions
      const canUpdate = req.user.role === 'admin' || 
                       ticket.userId.toString() === userId.toString() ||
                       (ticket.assignedTo && ticket.assignedTo.toString() === userId.toString());

      if (!canUpdate) {
        return res.status(403).json({
          success: false,
          error: 'Access denied'
        });
      }

      // Update ticket
      Object.keys(updates).forEach(key => {
        if (key !== '_id' && key !== 'ticketNumber') {
          ticket[key] = updates[key];
        }
      });

      await ticket.save();

      // Log update
      await AuditLog.create({
        userId,
        actionType: 'ticket_updated',
        category: 'support',
        description: `Updated ticket: ${ticket.ticketNumber}`,
        resourceId: ticket._id,
        resourceType: 'SupportTicket',
        ipAddress: req.ip,
        userAgent: req.get('User-Agent')
      });

      const updatedTicket = await SupportTicket.findById(id)
        .populate('userId', 'fullName email')
        .populate('apiId', 'name')
        .populate('assignedTo', 'fullName email');

      res.json({
        success: true,
        message: 'Ticket updated successfully',
        data: { ticket: updatedTicket }
      });

    } catch (error) {
      console.error('Update ticket error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to update ticket'
      });
    }
  }

  /**
   * Add comment to ticket
   */
  async addComment(req, res) {
    try {
      const { id } = req.params;
      const { message, isInternal = false } = req.body;
      const userId = req.user.userId;

      const ticket = await SupportTicket.findById(id);
      if (!ticket) {
        return res.status(404).json({
          success: false,
          error: 'Ticket not found'
        });
      }

      // Check permissions
      const canComment = req.user.role === 'admin' || 
                        ticket.userId.toString() === userId.toString() ||
                        (ticket.assignedTo && ticket.assignedTo.toString() === userId.toString());

      if (!canComment) {
        return res.status(403).json({
          success: false,
          error: 'Access denied'
        });
      }

      // Add comment
      const comment = {
        userId,
        message,
        isInternal: isInternal && req.user.role === 'admin',
        createdAt: new Date()
      };

      ticket.comments.push(comment);
      ticket.lastActivity = new Date();
      await ticket.save();

      // Create notification for ticket owner (if comment is not from owner)
      if (userId.toString() !== ticket.userId.toString()) {
        await Notification.createNotification({
          userId: ticket.userId,
          type: 'ticket_updated',
          title: 'New Comment on Your Ticket',
          message: `A new comment has been added to your ticket ${ticket.ticketNumber}`,
          priority: 'medium',
          category: 'info',
          metadata: {
            relatedId: ticket._id,
            relatedType: 'SupportTicket'
          }
        });
      }

      res.json({
        success: true,
        message: 'Comment added successfully',
        data: { comment }
      });

    } catch (error) {
      console.error('Add comment error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to add comment'
      });
    }
  }

  /**
   * Get all tickets (admin only)
   */
  async getAllTickets(req, res) {
    try {
      const { 
        page = 1, 
        limit = 10, 
        status, 
        category, 
        priority, 
        assignedTo,
        search 
      } = req.query;

      const query = {};
      if (status) query.status = status;
      if (category) query.category = category;
      if (priority) query.priority = priority;
      if (assignedTo) query.assignedTo = assignedTo;

      if (search) {
        query.$or = [
          { ticketNumber: { $regex: search, $options: 'i' } },
          { title: { $regex: search, $options: 'i' } },
          { description: { $regex: search, $options: 'i' } }
        ];
      }

      const skip = (page - 1) * limit;

      const [tickets, total] = await Promise.all([
        SupportTicket.find(query)
          .populate('userId', 'fullName email')
          .populate('apiId', 'name')
          .populate('assignedTo', 'fullName email')
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(parseInt(limit)),
        SupportTicket.countDocuments(query)
      ]);

      const totalPages = Math.ceil(total / limit);

      res.json({
        success: true,
        data: {
          tickets,
          pagination: {
            currentPage: parseInt(page),
            totalPages,
            totalTickets: total,
            hasNextPage: page < totalPages,
            hasPrevPage: page > 1
          }
        }
      });

    } catch (error) {
      console.error('Get all tickets error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to fetch tickets'
      });
    }
  }

  /**
   * Assign ticket (admin only)
   */
  async assignTicket(req, res) {
    try {
      const { id } = req.params;
      const { assignedTo } = req.body;
      const userId = req.user.userId;

      const ticket = await SupportTicket.findById(id);
      if (!ticket) {
        return res.status(404).json({
          success: false,
          error: 'Ticket not found'
        });
      }

      // Assign ticket
      await ticket.assignTo(assignedTo, userId);

      res.json({
        success: true,
        message: 'Ticket assigned successfully'
      });

    } catch (error) {
      console.error('Assign ticket error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to assign ticket'
      });
    }
  }

  /**
   * Close ticket
   */
  async closeTicket(req, res) {
    try {
      const { id } = req.params;
      const { resolution } = req.body;
      const userId = req.user.userId;

      const ticket = await SupportTicket.findById(id);
      if (!ticket) {
        return res.status(404).json({
          success: false,
          error: 'Ticket not found'
        });
      }

      // Check permissions
      const canClose = req.user.role === 'admin' || 
                      (ticket.assignedTo && ticket.assignedTo.toString() === userId.toString());

      if (!canClose) {
        return res.status(403).json({
          success: false,
          error: 'Only assigned agents or admins can close tickets'
        });
      }

      // Close ticket
      await ticket.resolve(resolution, userId);

      res.json({
        success: true,
        message: 'Ticket closed successfully'
      });

    } catch (error) {
      console.error('Close ticket error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to close ticket'
      });
    }
  }
}

module.exports = new SupportController();
