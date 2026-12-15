const express = require('express');
const authController = require('../controllers/authController');
const { requireAuth, requireSuperadmin } = require('../middleware/auth');

const router = express.Router();
router.post('/login', authController.login);
router.post('/register', requireAuth, requireSuperadmin, authController.register);
router.post('/forgot-password', authController.forgotPassword);
router.get('/me', requireAuth, authController.currentUser);
router.post('/logout', requireAuth, authController.logout);

module.exports = router;
