const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const User = require('../models/user');
const { DeletedRecord } = require('../models/registrations');
const { publicUser } = require('../utils/publicData');

const list = async (_, res, next) => {
  try {
    const users = await User.find().select('-passwordHash').sort({ createdAt: -1 });
    res.json(users.map(publicUser));
  } catch (error) {
    next(error);
  }
};

const update = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid user ID.' });
    const fullName = String(req.body.fullName || '').trim();
    const username = String(req.body.username || '').trim().toLowerCase();
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const confirmPassword = String(req.body.confirmPassword || '');
    if (!fullName || !email || username.length < 3) {
      return res.status(400).json({ message: 'Full name, email, and a valid username are required.' });
    }
    if ((password || confirmPassword) && (password.length < 6 || password !== confirmPassword)) {
      return res.status(400).json({ message: 'Passwords must match and contain at least 6 characters.' });
    }
    const existing = await User.findById(req.params.id);
    if (!existing) return res.status(404).json({ message: 'User not found' });
    if (existing.role === 'superadmin' && req.user._id.toString() !== existing._id.toString()) {
      return res.status(403).json({ message: 'You cannot update another superadmin account.' });
    }
    const changes = { fullName, email, username };
    if (password) changes.passwordHash = await bcrypt.hash(password, 12);
    const data = await User.findByIdAndUpdate(req.params.id, changes, { new: true, runValidators: true })
      .select('-passwordHash');
    res.json(publicUser(data));
  } catch (error) {
    error.status = error.code === 11000 ? 409 : 400;
    error.message = error.code === 11000 ? 'That username or email is already in use.' : error.message;
    next(error);
  }
};

const updatePassword = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid user ID.' });
    const password = String(req.body.password || '');
    if (password.length < 6 || password !== req.body.confirmPassword) {
      return res.status(400).json({ message: 'Passwords must match and contain at least 6 characters.' });
    }
    const existing = await User.findById(req.params.id);
    if (!existing) return res.status(404).json({ message: 'User not found' });
    if (existing.role === 'superadmin' && req.user._id.toString() !== existing._id.toString()) {
      return res.status(403).json({ message: 'You cannot change another superadmin account password.' });
    }
    const data = await User.findByIdAndUpdate(
      req.params.id,
      { passwordHash: await bcrypt.hash(password, 12) },
      { new: true }
    ).select('-passwordHash');
    res.json(publicUser(data));
  } catch (error) {
    next(error);
  }
};

const remove = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid user ID.' });
    if (req.params.id === req.user._id.toString()) {
      return res.status(400).json({ message: 'You cannot delete your own account.' });
    }
    const data = await User.findById(req.params.id);
    if (!data) return res.status(404).json({ message: 'User not found' });
    if (data.role === 'superadmin') {
      return res.status(400).json({ message: 'Superadmin accounts cannot be deleted here.' });
    }
    await DeletedRecord.create({
      originalId: data._id,
      recordType: 'user',
      record: data.toObject(),
      deletedBy: { id: req.user._id, fullName: req.user.fullName, username: req.user.username }
    });
    await data.deleteOne();
    res.status(204).end();
  } catch (error) {
    next(error);
  }
};

module.exports = { list, update, updatePassword, remove };
