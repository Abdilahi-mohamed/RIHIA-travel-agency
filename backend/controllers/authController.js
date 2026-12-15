const bcrypt = require('bcryptjs');
const User = require('../models/user');
const { publicUser, tokenFor } = require('../utils/publicData');

const login = async (req, res, next) => {
  try {
    const username = String(req.body.username || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const user = await User.findOne({ username });
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      return res.status(401).json({ message: 'Username or password is incorrect.' });
    }
    res.json({ token: tokenFor(user), user: publicUser(user) });
  } catch (error) {
    next(error);
  }
};

const register = async (req, res, next) => {
  try {
    const { fullName, email, username, password, confirmPassword, branch } = req.body;
    if (!fullName || !email || !username || !password || password !== confirmPassword || !['hargeisa', 'jidda'].includes(branch)) {
      return res.status(400).json({ message: 'Complete all fields and select a valid branch.' });
    }
    const normalizedEmail = String(email).trim().toLowerCase();
    const normalizedUsername = String(username).trim().toLowerCase();
    const passwordHash = await bcrypt.hash(password, 12);
    const user = await User.create({
      fullName: String(fullName).trim(),
      email: normalizedEmail,
      username: normalizedUsername,
      passwordHash,
      branch
    });
    res.status(201).json({ user: publicUser(user), message: 'Account created. You can now log in.' });
  } catch (error) {
    error.status = error.code === 11000 ? 409 : 400;
    error.message = error.code === 11000 ? 'That username or email is already in use.' : error.message;
    next(error);
  }
};

const forgotPassword = async (req, res, next) => {
  try {
    const identifier = String(req.body.identifier || '').trim().toLowerCase();
    if (!identifier) return res.status(400).json({ message: 'Enter your username or email.' });
    const user = await User.findOne({ $or: [{ username: identifier }, { email: identifier }] });
    if (!user) return res.status(404).json({ message: 'No account was found for that username or email.' });
    res.json({ message: 'Password reset is not active yet. Please contact the Hargeisa manager to update your password.' });
  } catch (error) {
    next(error);
  }
};

const currentUser = (req, res) => res.json({ user: publicUser(req.user) });
const logout = (_, res) => res.status(204).end();

module.exports = { login, register, forgotPassword, currentUser, logout };
