const express = require('express');
const userController = require('../controllers/userController');
const { requireAuth, requireSuperadmin } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth, requireSuperadmin);
router.get('/', userController.list);
router.put('/:id', userController.update);
router.patch('/:id/password', userController.updatePassword);
router.delete('/:id', userController.remove);

module.exports = router;
