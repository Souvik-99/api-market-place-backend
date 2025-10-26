const express = require('express');
const subscriptionController = require('../controllers/subscriptionController');
const { authenticateToken } = require('../middleware/auth');
const { validateRequest } = require('../middleware/validation');
const Joi = require('joi');

const router = express.Router();

// Validators
const createSubscriptionValidator = {
  body: Joi.object({
    apiId: Joi.string().required(),
    planId: Joi.string().required()
  })
};

const validateApiKeyValidator = {
  body: Joi.object({
    apiKey: Joi.string().required()
  })
};

// Routes
router.post('/', authenticateToken, validateRequest(createSubscriptionValidator), subscriptionController.createSubscription);
router.get('/user', authenticateToken, subscriptionController.getUserSubscriptions);
router.get('/:id', authenticateToken, subscriptionController.getSubscriptionById);
router.patch('/:id/cancel', authenticateToken, subscriptionController.cancelSubscription);
router.post('/validate', validateRequest(validateApiKeyValidator), subscriptionController.validateApiKey);
router.get('/:id/usage', authenticateToken, subscriptionController.getUsageStats);
router.post('/:id/regenerate-key', authenticateToken, subscriptionController.regenerateApiKey);

router.get('/health', (req, res) => {
  res.json({ success: true, service: 'subscription-service', status: 'healthy' });
});

module.exports = router;
