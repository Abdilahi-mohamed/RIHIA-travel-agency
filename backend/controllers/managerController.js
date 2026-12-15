const User = require('../models/user');
const { publicUser } = require('../utils/publicData');

const getProfile = async (req, res, next) => {
  try {
    if (!req.user.profileImage) return res.status(404).end();
    res.sendFile(req.user.profileImage);
  } catch (error) {
    next(error);
  }
};

const updateProfile = async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ message: 'A valid image is required' });
    await User.findByIdAndUpdate(req.user._id, { profileImage: req.file.path });
    res.json({ message: 'Profile image updated.' });
  } catch (error) {
    next(error);
  }
};

const updateAccount = async (req, res, next) => {
  try {
    const fullName = String(req.body.fullName || '').trim();
    const username = String(req.body.username || '').trim().toLowerCase();
    const email = String(req.body.email || '').trim().toLowerCase();
    if (!fullName || !email || username.length < 3) {
      return res.status(400).json({ message: 'Full name, email, and a valid username are required.' });
    }
    const user = await User.findByIdAndUpdate(
      req.user._id,
      { fullName, username, email },
      { new: true, runValidators: true }
    ).select('-passwordHash');
    res.json(publicUser(user));
  } catch (error) {
    error.status = error.code === 11000 ? 409 : 400;
    error.message = error.code === 11000 ? 'That username or email is already in use.' : error.message;
    next(error);
  }
};

const getLogo = async (req, res, next) => {
  try {
    if (!req.user.logoImage) return res.status(404).end();
    res.sendFile(req.user.logoImage);
  } catch (error) {
    next(error);
  }
};

const updateLogo = async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ message: 'A valid image is required' });
    await User.findByIdAndUpdate(req.user._id, { logoImage: req.file.path });
    res.json({ message: 'Dashboard logo updated.' });
  } catch (error) {
    next(error);
  }
};

module.exports = { getProfile, updateProfile, updateAccount, getLogo, updateLogo };
