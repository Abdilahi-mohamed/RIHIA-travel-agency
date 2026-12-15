const express = require('express');
const recycleBinController = require('../controllers/recycleBinController');
const { requireAuth, requireBranch } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);
router.get('/', recycleBinController.list);
router.get('/:id', recycleBinController.get);
router.post('/:id/restore', requireBranch('hargeisa'), recycleBinController.restore);
router.delete('/:id', recycleBinController.remove);

module.exports = router;
