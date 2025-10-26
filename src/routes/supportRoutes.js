const express = require('express');
const supportController = require('../controllers/supportController');
const { authenticateToken, requireAdmin } = require('../middleware/auth');
const { validateRequest } = require('../middleware/validation');
const Joi = require('joi');

const router = express.Router();

// Validators
const createTicketValidator = {
  body: Joi.object({
    title: Joi.string().min(5).max(200).required(),
    description: Joi.string().min(10).max(2000).required(),
    category: Joi.string().valid('technical', 'billing', 'account', 'api_issue', 'feature_request', 'bug_report', 'general').optional(),
    priority: Joi.string().valid('low', 'medium', 'high', 'urgent').optional(),
    apiId: Joi.string().optional()
  })
};

const addCommentValidator = {
  body: Joi.object({
    message: Joi.string().min(1).max(1000).required(),
    isInternal: Joi.boolean().optional()
  })
};

const assignTicketValidator = {
  body: Joi.object({
    assignedTo: Joi.string().required()
  })
};

// Routes
router.post('/', authenticateToken, validateRequest(createTicketValidator), supportController.createTicket);
router.get('/user', authenticateToken, supportController.getUserTickets);
router.get('/all', authenticateToken, requireAdmin, supportController.getAllTickets);
router.get('/:id', authenticateToken, supportController.getTicketById);
router.patch('/:id', authenticateToken, supportController.updateTicket);
router.post('/:id/comments', authenticateToken, validateRequest(addCommentValidator), supportController.addComment);
router.patch('/:id/assign', authenticateToken, requireAdmin, validateRequest(assignTicketValidator), supportController.assignTicket);
router.patch('/:id/close', authenticateToken, supportController.closeTicket);

router.get('/health', (req, res) => {
  res.json({ success: true, service: 'support-service', status: 'healthy' });
});

module.exports = router;
