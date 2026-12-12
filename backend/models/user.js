const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  fullName: { type: String, required: true, trim: true, maxlength: 100 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 120 },
  username: { type: String, required: true, unique: true, lowercase: true, trim: true, minlength: 3, maxlength: 40 },
  passwordHash: { type: String, required: true },
  branch: { type: String, enum: ['hargeisa', 'jidda'], required: true },
  role: { type: String, enum: ['manager', 'superadmin'], default: 'manager' },
  profileImage: String,
  logoImage: String
}, { timestamps: true });

module.exports = mongoose.models.User || mongoose.model('User', userSchema, 'users');
