const express = require('express');
const mongoose = require('mongoose');

const createHealthRoutes = isDatabaseReady => {
  const router = express.Router();
  router.get('/health', (_, res) => {
    const connected = mongoose.connection.readyState === 1 && isDatabaseReady();
    res.status(connected ? 200 : 503).json({
      status: connected ? 'ok' : 'unavailable',
      database: connected ? 'connected' : 'disconnected'
    });
  });
  return router;
};

module.exports = createHealthRoutes;
