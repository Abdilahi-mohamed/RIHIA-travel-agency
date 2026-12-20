const express = require('express');
const { requireAuth } = require('../middleware/auth');
const {
  createRegistrationHandlers,
  flights,
  payment,
  paymentRegistrations,
  overview
} = require('../controllers/registrationController');

const createRegistrationRoutes = passportUpload => {
  const router = express.Router();
  const attachments = passportUpload.fields([{ name: 'passportScan', maxCount: 1 }, { name: 'photo', maxCount: 1 }]);
  for (const type of ['cumrah', 'hajj', 'visitors']) {
    const handlers = createRegistrationHandlers(type);
    router.post(`/${type}`, requireAuth, attachments, handlers.create);
    router.get(`/${type}`, requireAuth, handlers.list);
    router.get(`/${type}/:id`, requireAuth, handlers.get);
    router.put(`/${type}/:id`, requireAuth, attachments, handlers.update);
    router.get(`/${type}/:id/passport-scan`, requireAuth, handlers.passportScan);
    router.get(`/${type}/:id/photo`, requireAuth, handlers.photo);
    router.delete(`/${type}/:id`, requireAuth, handlers.remove);
  }
  router.get('/flights', requireAuth, flights);
  router.patch('/:type/:id/payment', requireAuth, payment);
  router.get('/overview', requireAuth, overview);
  router.get('/overview/registrations', requireAuth, paymentRegistrations);
  return router;
};

module.exports = createRegistrationRoutes;
