const express = require('express');
const dns = require('dns');
const mongoose = require('mongoose');
const cors = require('cors');
const multer = require('multer');
const bcrypt = require('bcryptjs');
const path = require('path');
const fs = require('fs');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const createHealthRoutes = require('./routes/healthRoutes');
const authRoutes = require('./routes/authRoutes');
const createRegistrationRoutes = require('./routes/registrationRoutes');
const userRoutes = require('./routes/userRoutes');
const recycleBinRoutes = require('./routes/recycleBinRoutes');
const createManagerRoutes = require('./routes/managerRoutes');
const User = require('./models/user');
const {
  initializeRegistrationNumbers,
  compactRegistrationNumbers
} = require('./services/registrationService');
const { JWT_SECRET } = require('./utils/publicData');

const app = express();
const PORT = process.env.PORT || 5000;
if (!JWT_SECRET) {
  console.error('JWT_SECRET is required in production.');
  process.exit(1);
}

const corsOrigins = new Set([
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'https://rihlatravel.me',
  'https://www.rihlatravel.me',
  'https://rihia-travel-agency-myyjzrtf6-abdilahi-mohameds-projects.vercel.app',
  ...String(process.env.CORS_ORIGINS || '')
    .split(',')
    .map(origin => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean)
]);
const dnsServers = String(process.env.MONGODB_DNS_SERVERS || '8.8.8.8,1.1.1.1')
  .split(',')
  .map(server => server.trim())
  .filter(Boolean);
if (dnsServers.length) dns.setServers(dnsServers);

const uploads = process.env.UPLOAD_DIR || path.join(__dirname, 'uploads');
const passportUploads = process.env.PASSPORT_UPLOAD_DIR ||
  path.join(__dirname, 'private', 'passport-scans');
fs.mkdirSync(uploads, { recursive: true });
fs.mkdirSync(passportUploads, { recursive: true });

app.use(cors({
  origin: (origin, callback) => {
    if (!origin || corsOrigins.has(origin)) return callback(null, true);
    callback(new Error('This origin is not allowed by CORS.'));
  },
  credentials: true
}));
app.use(express.json({ limit: '100kb' }));
app.use('/uploads', express.static(uploads));

const storage = multer.diskStorage({
  destination: uploads,
  filename: (_, file, callback) => callback(
    null,
    `profile-${Date.now()}${path.extname(file.originalname).toLowerCase()}`
  )
});
const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_, file, callback) => callback(null, /^image\/(jpeg|png|webp|gif)$/.test(file.mimetype))
});
const passportUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 2 },
  fileFilter: (_, file, callback) => {
    const extension = path.extname(file.originalname).toLowerCase();
    const allowed = {
      'application/pdf': ['.pdf'],
      'image/jpeg': ['.jpg', '.jpeg'],
      'image/png': ['.png']
    };
    if (file.fieldname === 'photo' && !['image/jpeg', 'image/png'].includes(file.mimetype)) {
      return callback(Object.assign(new Error('Photo must be a JPG or PNG image.'), { status: 400 }));
    }
    if (allowed[file.mimetype] && allowed[file.mimetype].includes(extension)) {
      return callback(null, true);
    }
    const error = new Error('Passport scan must be a PDF, JPG, JPEG, or PNG file.');
    error.status = 400;
    callback(error);
  }
});

let databaseReady = false;
app.use('/api', createHealthRoutes(() => databaseReady));
app.use('/api', (req, res, next) => {
  if (mongoose.connection.readyState !== 1) {
    res.set('Retry-After', '5');
    return res.status(503).json({ message: 'Database is unavailable. The server will retry its connection.' });
  }
  if (!databaseReady) {
    res.set('Retry-After', '5');
    return res.status(503).json({ message: 'Database is initializing. Please try again shortly.' });
  }
  next();
});

app.use('/api/auth', authRoutes);
app.use('/api', createRegistrationRoutes(passportUpload));
app.use('/api/users', userRoutes);
app.use('/api/recycle-bin', recycleBinRoutes);
app.use('/api/manager', createManagerRoutes(upload));

const frontendDist = path.join(__dirname, '..', 'frontend', 'dist');
if (process.env.NODE_ENV === 'production') {
  app.use(express.static(frontendDist));
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(frontendDist, 'index.html'), error => {
      if (error) next(error);
    });
  });
}

app.use((error, _, res, __) => {
  const status = error.status ||
    (error instanceof multer.MulterError ? error.code === 'LIMIT_FILE_SIZE' ? 413 : 400 : 500);
  const validationLabels = {
    fullName: 'Full name',
    phone: 'Phone number',
    passportNumber: 'Passport number',
    date: 'Registration date',
    goDate: 'Go date',
    backDate: 'Back date',
    places: 'Places to visit',
    moneyAmount: 'Money amount'
  };
  const invalidFields = error.name === 'ValidationError'
    ? Object.keys(error.errors || {}).map(field => validationLabels[field] || field)
    : [];
  const message = error.name === 'ValidationError'
    ? invalidFields.length
      ? `Please check these fields: ${invalidFields.join(', ')}.`
      : 'Please complete all required fields. Phone number is optional and may be left blank.'
    : error.message || 'Server error';
  res.status(status).json({ message });
});

async function seedManagers() {
  const defaults = [
    {
      fullName: 'Yasiin Mohamed',
      email: process.env.HARGEISA_EMAIL || 'hargeisa.manager@cabiir.local',
      username: process.env.HARGEISA_USERNAME || 'yasiin',
      password: process.env.HARGEISA_PASSWORD || 'yasiin123',
      branch: 'hargeisa'
    },
    {
      fullName: 'Jidda Manager',
      email: process.env.JIDDA_EMAIL || 'jidda.manager@cabiir.local',
      username: process.env.JIDDA_USERNAME || 'jidda',
      password: process.env.JIDDA_PASSWORD || 'jidda123',
      branch: 'jidda'
    }
  ];
  for (const manager of defaults) {
    const [usernameOwner, emailOwner] = await Promise.all([
      User.findOne({ username: manager.username }),
      User.findOne({ email: manager.email })
    ]);
    if (usernameOwner && emailOwner && !usernameOwner._id.equals(emailOwner._id)) {
      throw new Error(`The configured ${manager.branch} manager username and email belong to different accounts.`);
    }
    const existing = usernameOwner || emailOwner;
    if (existing) {
      if (existing.branch !== manager.branch) {
        throw new Error(`The configured ${manager.branch} manager username or email belongs to another branch.`);
      }
      continue;
    }
    const { password, ...managerData } = manager;
    await User.create({ ...managerData, passwordHash: await bcrypt.hash(password, 12) });
  }
}

async function seedSuperadmin() {
  const password = process.env.SUPERADMIN_PASSWORD;
  if (!password) return;
  const username = String(process.env.SUPERADMIN_USERNAME || 'rihlasuperadmin').trim().toLowerCase();
  const email = String(process.env.SUPERADMIN_EMAIL || 'rihlasuperadmin@cabiir.local').trim().toLowerCase();
  if (username.length < 3 || !email || password.length < 6) {
    throw new Error('Superadmin username, email, and a password of at least 6 characters are required.');
  }
  const admins = await User.find({ role: 'superadmin' }).select('_id');
  if (admins.length > 1) throw new Error('Multiple superadmin accounts exist; resolve the duplicate accounts before startup.');
  if (admins.length === 1) return;
  const [usernameOwner, emailOwner] = await Promise.all([
    User.findOne({ username }),
    User.findOne({ email })
  ]);
  if (usernameOwner && emailOwner && !usernameOwner._id.equals(emailOwner._id)) {
    throw new Error('The configured superadmin username and email belong to different accounts.');
  }
  const existing = usernameOwner || emailOwner;
  if (existing && existing.role !== 'superadmin') {
    throw new Error('The configured superadmin username or email already belongs to a non-superadmin account.');
  }
  await User.create({
    fullName: 'RIHLA Super Admin',
    email,
    username,
    passwordHash: await bcrypt.hash(password, 12),
    branch: 'hargeisa',
    role: 'superadmin'
  });
}

async function connectDatabase() {
  if (!process.env.MONGODB_URI) {
    console.error('MONGODB_URI is required.');
    process.exit(1);
  }
  if (process.env.NODE_ENV === 'production' &&
      (!process.env.HARGEISA_PASSWORD || !process.env.JIDDA_PASSWORD)) {
    console.error('HARGEISA_PASSWORD and JIDDA_PASSWORD are required in production.');
    process.exit(1);
  }
  while (true) {
    try {
      await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
      await seedManagers();
      await seedSuperadmin();
      await initializeRegistrationNumbers();
      await compactRegistrationNumbers();
      databaseReady = true;
      console.log('MongoDB connected; manager accounts ready.');
      return;
    } catch (error) {
      console.error('MongoDB connection failed; retrying in 5 seconds:', error.message);
      await new Promise(resolve => setTimeout(resolve, 5000));
    }
  }
}

app.listen(PORT, () => {
  console.log(`SAFA Travel Agency API running on ${PORT}`);
  connectDatabase();
});
