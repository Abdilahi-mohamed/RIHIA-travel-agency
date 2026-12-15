const jwt = require('jsonwebtoken');
const User = require('../models/user');
const { JWT_SECRET } = require('../utils/publicData');

const requireAuth = async (req, res, next) => {
  try {
    const header = req.headers.authorization || '';
    if (!header.startsWith('Bearer ')) return res.status(401).json({ message: 'Authentication required.' });
    const payload = jwt.verify(header.slice(7), JWT_SECRET);
    const user = await User.findById(payload.id);
    if (!user) return res.status(401).json({ message: 'Session is no longer valid.' });
    req.user = user;
    next();
  } catch {
    res.status(401).json({ message: 'Authentication required.' });
  }
};

const requireBranch = branch => (req, res, next) => {
  if (req.user.branch !== branch) return res.status(403).json({ message: `This account cannot access the ${branch} dashboard.` });
  next();
};

const requireSuperadmin = (req, res, next) => {
  if (req.user.role !== 'superadmin') return res.status(403).json({ message: 'Only the superadmin can manage user accounts.' });
  next();
};

module.exports = { requireAuth, requireBranch, requireSuperadmin };
