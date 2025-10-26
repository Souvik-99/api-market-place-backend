const atlasDB = require('../database');

/**
 * Support Service Database Configuration for MongoDB Atlas
 */

class SupportServiceDB {
  constructor() {
    this.serviceName = 'support-service';
    this.isConnected = false;
  }

  /**
   * Initialize Support Service database connection to Atlas
   */
  async initialize() {
    try {
      console.log('🔄 Initializing Support Service database connection...');

      const connectionString = this.getConnectionString();

      await atlasDB.connect(connectionString, this.serviceName, {
        maxPoolSize: 3,
        appName: 'api-marketplace-support-service',
        readPreference: 'primaryPreferred', // Allow secondary reads for ticket browsing
        readConcern: { level: 'local' }
      });

      this.isConnected = true;
      await this.setupSupportServiceConfig();

      console.log('✅ Support Service database initialized successfully');
      return atlasDB.connection;

    } catch (error) {
      console.error('❌ Support Service database initialization failed:', error);
      throw error;
    }
  }

  getConnectionString() {
    // Use local MongoDB connection string
    const mongoUri = process.env.MONGODB_URI || 'mongodb://localhost:27017/api_marketplace';
    return mongoUri;
  }

  async setupSupportServiceConfig() {
    try {
      await this.createSupportIndexes();
      await this.setupSupportCollections();
      console.log('⚙️ Support Service configurations applied');
    } catch (error) {
      console.error('❌ Failed to setup Support Service config:', error);
      throw error;
    }
  }

  async createSupportIndexes() {
    const SupportTicket = require('./models/SupportTicket');
    const Notification = require('./models/Notification');

    try {
      // Support ticket collection indexes
      await SupportTicket.collection.createIndex(
        { ticketNumber: 1 }, 
        { 
          unique: true, 
          background: true,
          name: 'ticket_number_unique_idx'
        }
      );

      await SupportTicket.collection.createIndex(
        { userId: 1, status: 1, createdAt: -1 }, 
        { 
          background: true,
          name: 'user_ticket_status_idx'
        }
      );

      await SupportTicket.collection.createIndex(
        { vendorId: 1, status: 1, priority: -1 }, 
        { 
          background: true,
          name: 'vendor_ticket_priority_idx'
        }
      );

      await SupportTicket.collection.createIndex(
        { assignedTo: 1, status: 1 }, 
        { 
          background: true,
          name: 'assigned_ticket_idx'
        }
      );

      await SupportTicket.collection.createIndex(
        { status: 1, priority: -1, createdAt: -1 }, 
        { 
          background: true,
          name: 'ticket_queue_idx'
        }
      );

      // Text search index for ticket content
      await SupportTicket.collection.createIndex(
        { 
          title: 'text', 
          description: 'text', 
          tags: 'text',
          'comments.message': 'text'
        }, 
        { 
          background: true,
          name: 'ticket_search_idx',
          weights: {
            title: 10,
            tags: 5,
            description: 3,
            'comments.message': 1
          }
        }
      );

      // Index for SLA tracking
      await SupportTicket.collection.createIndex(
        { 
          'sla.isBreached': 1, 
          status: 1,
          priority: -1
        }, 
        { 
          background: true,
          name: 'sla_breach_idx'
        }
      );

      // Index for escalated tickets
      await SupportTicket.collection.createIndex(
        { 
          'escalation.isEscalated': 1, 
          'escalation.escalationLevel': -1,
          createdAt: -1
        }, 
        { 
          background: true,
          name: 'escalation_idx'
        }
      );

      // Notification indexes for support service
      await Notification.collection.createIndex(
        { 
          userId: 1, 
          type: 1, 
          status: 1, 
          createdAt: -1 
        }, 
        { 
          background: true,
          name: 'support_notification_idx'
        }
      );

      console.log('📊 Support Service indexes created successfully');
    } catch (error) {
      console.error('❌ Failed to create Support Service indexes:', error);
      throw error;
    }
  }

  async setupSupportCollections() {
    try {
      const db = atlasDB.connection.db;
      const collections = ['supporttickets', 'notifications'];
      
      for (const collectionName of collections) {
        const exists = await db.listCollections({ name: collectionName }).hasNext();
        
        if (!exists) {
          await db.createCollection(collectionName, {
            validator: this.getCollectionValidator(collectionName)
          });
          console.log(`📁 Created collection: ${collectionName}`);
        }
      }
    } catch (error) {
      console.error('❌ Failed to setup Support Service collections:', error);
      throw error;
    }
  }

  getCollectionValidator(collectionName) {
    const validators = {
      supporttickets: {
        $jsonSchema: {
          bsonType: 'object',
          required: ['ticketNumber', 'userId', 'title', 'description', 'status', 'priority'],
          properties: {
            ticketNumber: {
              bsonType: 'string',
              pattern: '^TKT-[0-9]{4}-[0-9]{6}$'
            },
            status: {
              enum: ['open', 'in_progress', 'waiting_for_customer', 'waiting_for_vendor', 'resolved', 'closed', 'cancelled']
            },
            priority: {
              enum: ['low', 'medium', 'high', 'urgent', 'critical']
            },
            category: {
              enum: ['technical', 'billing', 'account', 'api_issue', 'feature_request', 'bug_report', 'general']
            }
          }
        }
      },
      notifications: {
        $jsonSchema: {
          bsonType: 'object',
          required: ['userId', 'type', 'title', 'message'],
          properties: {
            type: {
              bsonType: 'string'
            },
            status: {
              enum: ['unread', 'read', 'archived', 'deleted']
            },
            priority: {
              enum: ['low', 'medium', 'high', 'urgent']
            }
          }
        }
      }
    };

    return validators[collectionName] || {};
  }

  async healthCheck() {
    try {
      const health = await atlasDB.healthCheck();
      
      const SupportTicket = require('./models/SupportTicket');
      
      const ticketStats = await SupportTicket.aggregate([
        {
          $group: {
            _id: '$status',
            count: { $sum: 1 }
          }
        }
      ]);

      const overdueTickets = await SupportTicket.countDocuments({
        status: { $nin: ['closed', 'resolved'] },
        $expr: {
          $gt: [
            { $divide: [{ $subtract: [new Date(), '$createdAt'] }, 1000 * 60 * 60] },
            '$sla.resolutionTime'
          ]
        }
      });

      return {
        ...health,
        service: 'support-service',
        collections: {
          ticketsByStatus: ticketStats,
          overdueTickets
        },
        isConnected: this.isConnected
      };
    } catch (error) {
      return {
        status: 'unhealthy',
        service: 'support-service',
        error: error.message,
        isConnected: false
      };
    }
  }

  async getStats() {
    try {
      const baseStats = await atlasDB.getStats();
      
      const SupportTicket = require('./models/SupportTicket');
      const Notification = require('./models/Notification');

      // Ticket statistics
      const ticketStats = await SupportTicket.aggregate([
        {
          $group: {
            _id: null,
            totalTickets: { $sum: 1 },
            openTickets: { $sum: { $cond: [{ $eq: ['$status', 'open'] }, 1, 0] } },
            resolvedTickets: { $sum: { $cond: [{ $eq: ['$status', 'resolved'] }, 1, 0] } },
            averageResolutionTime: { $avg: '$resolution.resolutionTime' },
            averageSatisfactionRating: { $avg: '$satisfaction.rating' }
          }
        }
      ]);

      // Priority distribution
      const priorityStats = await SupportTicket.aggregate([
        {
          $group: {
            _id: '$priority',
            count: { $sum: 1 }
          }
        }
      ]);

      // Category distribution
      const categoryStats = await SupportTicket.aggregate([
        {
          $group: {
            _id: '$category',
            count: { $sum: 1 },
            averageResolutionTime: { $avg: '$resolution.resolutionTime' }
          }
        }
      ]);

      // SLA performance
      const slaStats = await SupportTicket.aggregate([
        {
          $match: {
            status: { $in: ['resolved', 'closed'] }
          }
        },
        {
          $group: {
            _id: null,
            totalResolved: { $sum: 1 },
            slaBreached: { $sum: { $cond: ['$sla.isBreached', 1, 0] } },
            averageFirstResponseTime: { $avg: '$sla.responseTime' }
          }
        },
        {
          $project: {
            totalResolved: 1,
            slaBreached: 1,
            slaCompliance: {
              $multiply: [
                { $divide: [{ $subtract: ['$totalResolved', '$slaBreached'] }, '$totalResolved'] },
                100
              ]
            },
            averageFirstResponseTime: 1
          }
        }
      ]);

      return {
        ...baseStats,
        service: 'support-service',
        ticketMetrics: ticketStats[0] || {},
        priorityDistribution: priorityStats,
        categoryDistribution: categoryStats,
        slaPerformance: slaStats[0] || {}
      };
    } catch (error) {
      throw new Error(`Failed to get Support Service stats: ${error.message}`);
    }
  }

  async cleanup() {
    try {
      console.log('🧹 Starting Support Service data cleanup...');

      const SupportTicket = require('./models/SupportTicket');
      const Notification = require('./models/Notification');

      // Cleanup old closed tickets (after 2 years)
      const ticketResult = await SupportTicket.deleteMany({
        status: 'closed',
        closedAt: { $lt: new Date(Date.now() - 2 * 365 * 24 * 60 * 60 * 1000) }
      });

      // Cleanup old support notifications (after 90 days)
      const notificationResult = await Notification.deleteMany({
        type: { $regex: /^(ticket_|support_)/ },
        status: { $in: ['read', 'archived'] },
        createdAt: { $lt: new Date(Date.now() - 90 * 24 * 60 * 60 * 1000) }
      });

      console.log('✅ Support Service cleanup completed:', {
        tickets: ticketResult.deletedCount,
        notifications: notificationResult.deletedCount
      });

      return {
        tickets: ticketResult.deletedCount,
        notifications: notificationResult.deletedCount
      };
    } catch (error) {
      console.error('❌ Support Service cleanup failed:', error);
      throw error;
    }
  }

  /**
   * Process SLA breaches and escalations
   */
  async processSLABreaches() {
    try {
      const SupportTicket = require('./models/SupportTicket');
      
      // Find tickets that have breached SLA
      const breachedTickets = await SupportTicket.find({
        status: { $nin: ['closed', 'resolved'] },
        'sla.isBreached': false,
        $expr: {
          $gt: [
            { $divide: [{ $subtract: [new Date(), '$createdAt'] }, 1000 * 60 * 60] },
            '$sla.resolutionTime'
          ]
        }
      });

      console.log(`🚨 Processing ${breachedTickets.length} SLA breaches`);

      let processedCount = 0;
      for (const ticket of breachedTickets) {
        // Mark as breached
        ticket.sla.isBreached = true;
        ticket.sla.breachReason = 'Resolution time exceeded';
        
        // Auto-escalate critical and urgent tickets
        if (['critical', 'urgent'].includes(ticket.priority) && !ticket.escalation.isEscalated) {
          ticket.escalation.isEscalated = true;
          ticket.escalation.escalatedAt = new Date();
          ticket.escalation.escalationReason = 'SLA breach - auto escalation';
          ticket.escalation.escalationLevel = 1;
        }
        
        await ticket.save();
        processedCount++;
      }

      return { processedCount };
    } catch (error) {
      console.error('❌ Failed to process SLA breaches:', error);
      throw error;
    }
  }

  /**
   * Generate support metrics report
   */
  async generateSupportReport(startDate, endDate) {
    try {
      const SupportTicket = require('./models/SupportTicket');
      
      const report = await SupportTicket.aggregate([
        {
          $match: {
            createdAt: {
              $gte: startDate,
              $lte: endDate
            }
          }
        },
        {
          $group: {
            _id: {
              date: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } }
            },
            ticketsCreated: { $sum: 1 },
            ticketsResolved: {
              $sum: {
                $cond: [
                  { $eq: ['$status', 'resolved'] },
                  1,
                  0
                ]
              }
            },
            averageResolutionTime: {
              $avg: {
                $cond: [
                  { $eq: ['$status', 'resolved'] },
                  '$resolution.resolutionTime',
                  null
                ]
              }
            },
            slaBreaches: {
              $sum: {
                $cond: ['$sla.isBreached', 1, 0]
              }
            }
          }
        },
        {
          $sort: { '_id.date': 1 }
        }
      ]);

      const summary = await SupportTicket.aggregate([
        {
          $match: {
            createdAt: {
              $gte: startDate,
              $lte: endDate
            }
          }
        },
        {
          $group: {
            _id: null,
            totalTickets: { $sum: 1 },
            resolvedTickets: { $sum: { $cond: [{ $eq: ['$status', 'resolved'] }, 1, 0] } },
            averageResolutionTime: { $avg: '$resolution.resolutionTime' },
            slaCompliance: {
              $avg: {
                $cond: ['$sla.isBreached', 0, 1]
              }
            },
            averageSatisfaction: { $avg: '$satisfaction.rating' }
          }
        }
      ]);

      return {
        period: {
          startDate: startDate.toISOString(),
          endDate: endDate.toISOString()
        },
        summary: summary[0] || {},
        dailyBreakdown: report
      };
    } catch (error) {
      console.error('❌ Failed to generate support report:', error);
      throw error;
    }
  }

  /**
   * Auto-assign tickets based on workload and expertise
   */
  async autoAssignTickets() {
    try {
      const SupportTicket = require('./models/SupportTicket');
      const User = require('./models/User');
      
      // Find unassigned tickets
      const unassignedTickets = await SupportTicket.find({
        status: 'open',
        assignedTo: { $exists: false }
      }).sort({ priority: -1, createdAt: 1 });

      // Find available support agents (vendors and admins)
      const supportAgents = await User.find({
        role: { $in: ['vendor', 'admin'] },
        isDeleted: false
      });

      console.log(`🔄 Auto-assigning ${unassignedTickets.length} tickets to ${supportAgents.length} agents`);

      // Simple round-robin assignment (in production, use more sophisticated logic)
      let assignedCount = 0;
      for (let i = 0; i < unassignedTickets.length; i++) {
        const ticket = unassignedTickets[i];
        const agent = supportAgents[i % supportAgents.length];
        
        if (agent) {
          await ticket.assignTo(agent._id, null); // System assignment
          assignedCount++;
        }
      }

      return { assignedCount };
    } catch (error) {
      console.error('❌ Failed to auto-assign tickets:', error);
      throw error;
    }
  }
}

module.exports = new SupportServiceDB();
