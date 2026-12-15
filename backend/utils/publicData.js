const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.NODE_ENV === 'production'
  ? process.env.JWT_SECRET
  : process.env.JWT_SECRET || 'cabiir-development-secret-change-me';

const publicUser = user => ({
  id: user._id,
  fullName: user.fullName,
  email: user.email,
  username: user.username,
  branch: user.branch,
  role: user.role || 'manager',
  profileImage: Boolean(user.profileImage),
  logoImage: Boolean(user.logoImage),
  createdAt: user.createdAt
});

const publicDeleted = item => {
  const data = item.toObject ? item.toObject() : item;
  if (data.recordType === 'user' && data.record) {
    const { passwordHash, ...safeRecord } = data.record;
    data.record = safeRecord;
  }
  return data;
};

const tokenFor = user => jwt.sign(
  { id: user._id.toString(), branch: user.branch, username: user.username },
  JWT_SECRET,
  { expiresIn: '8h' }
);

module.exports = { publicUser, publicDeleted, tokenFor, JWT_SECRET };
