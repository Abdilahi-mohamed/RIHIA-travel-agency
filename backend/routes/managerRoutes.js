const express = require('express');
const managerController = require('../controllers/managerController');
const { requireAuth, requireBranch } = require('../middleware/auth');

const createManagerRoutes = upload => {
  const router = express.Router();
  router.get('/profile', requireAuth, managerController.getProfile);
  router.put('/profile', requireAuth, upload.single('profile'), managerController.updateProfile);
  router.patch('/account', requireAuth, managerController.updateAccount);
  router.get('/logo', requireAuth, requireBranch('hargeisa'), managerController.getLogo);
  router.put('/logo', requireAuth, requireBranch('hargeisa'), upload.single('logo'), managerController.updateLogo);
  return router;
};

module.exports = createManagerRoutes;
