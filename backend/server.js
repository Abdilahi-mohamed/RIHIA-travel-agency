const express = require('express');
const dns = require('dns');
const mongoose = require('mongoose');
const cors = require('cors');
const multer = require('multer');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const app = express();
const PORT = process.env.PORT || 5000;
const JWT_SECRET = process.env.NODE_ENV === 'production'
  ? process.env.JWT_SECRET
  : process.env.JWT_SECRET || 'cabiir-development-secret-change-me';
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
const dnsServers = String(process.env.MONGODB_DNS_SERVERS || '8.8.8.8,1.1.1.1').split(',').map(server => server.trim()).filter(Boolean);
if (dnsServers.length) dns.setServers(dnsServers);
const uploads = process.env.UPLOAD_DIR || path.join(__dirname, 'uploads');
const passportUploads = process.env.PASSPORT_UPLOAD_DIR || path.join(__dirname, 'private', 'passport-scans');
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

const storage = multer.diskStorage({ destination: uploads, filename: (_, file, cb) => cb(null, `profile-${Date.now()}${path.extname(file.originalname).toLowerCase()}`) });
const upload = multer({ storage, limits: { fileSize: 5 * 1024 * 1024 }, fileFilter: (_, file, cb) => cb(null, /^image\/(jpeg|png|webp|gif)$/.test(file.mimetype)) });
const passportUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 }, fileFilter: (_, file, cb) => {
  const extension = path.extname(file.originalname).toLowerCase();
  const allowed = { 'application/pdf': ['.pdf'], 'image/jpeg': ['.jpg', '.jpeg'], 'image/png': ['.png'] };
  if (allowed[file.mimetype]?.includes(extension)) return cb(null, true);
  const error = new Error('Passport scan must be a PDF, JPG, JPEG, or PNG file.');
  error.status = 400;
  cb(error);
} });
const registrationSchema = new mongoose.Schema({ registrationNumber: { type: Number, min: 1, unique: true, sparse: true }, fullName: { type: String, required: true, trim: true, maxlength: 100 }, phone: { type: String, required: false, trim: true, maxlength: 30 }, passportNumber: { type: String, required: true, trim: true, maxlength: 40 }, date: { type: String, required: true }, goDate: { type: String, required: true }, backDate: { type: String, required: true }, hotel: { type: String, trim: true, maxlength: 120 }, places: { type: String, trim: true, maxlength: 500 }, reference: { type: String, default: '—', trim: true, maxlength: 80 }, moneyAmount: { type: Number, default: 0, min: 0 }, paid: { type: Boolean, default: false }, passportScan: { filename: String, originalName: String, mimetype: String } }, { timestamps: true });
const registrationCounterSchema = new mongoose.Schema({ _id: String, sequence: { type: Number, required: true } }, { versionKey: false });
const RegistrationCounter = mongoose.model('RegistrationCounter', registrationCounterSchema, 'registrationCounters');
const deletedSchema = new mongoose.Schema({ originalId: { type: mongoose.Schema.Types.ObjectId, required: true }, recordType: { type: String, enum: ['cumrah', 'hajj', 'visitors', 'user'], required: true }, record: { type: mongoose.Schema.Types.Mixed, required: true }, deletedBy: { id: mongoose.Schema.Types.ObjectId, fullName: String, username: String }, deletedAt: { type: Date, default: Date.now } }, { timestamps: true });
const models = { cumrah: mongoose.model('CumrahRegistration', registrationSchema, 'cumrahRegistrations'), hajj: mongoose.model('HajjRegistration', registrationSchema, 'hajjRegistrations'), visitors: mongoose.model('VisitorRegistration', registrationSchema, 'visitorRegistrations') };
const DeletedRecord = mongoose.model('DeletedRecord', deletedSchema, 'deletedRecords');
const User = require('./models/user');
const optionalRegistrationFields = ['phone', 'hotel'];
const cleanPayload = body => { const allowed = ['fullName', 'phone', 'passportNumber', 'date', 'goDate', 'backDate', 'hotel', 'places', 'reference']; const payload = Object.fromEntries(allowed.filter(key => body[key] !== undefined && !(optionalRegistrationFields.includes(key) && !String(body[key]).trim())).map(key => [key, String(body[key]).trim()])); if (body.moneyAmount !== undefined) payload.moneyAmount = Number(body.moneyAmount); if (body.paid !== undefined) payload.paid = body.paid === true || body.paid === 'true'; return payload; };
const nextRegistrationNumber = async () => {
  const counter = await RegistrationCounter.findOneAndUpdate(
    { _id: 'registrations' },
    { $inc: { sequence: 1 } },
    { new: true, upsert: true }
  );
  return counter.sequence;
};
let registrationMutationQueue = Promise.resolve();
const withRegistrationMutation = operation => {
  const result = registrationMutationQueue.then(operation);
  registrationMutationQueue = result.then(() => undefined, () => undefined);
  return result;
};
const initializeRegistrationNumbers = async () => {
  const records = (await Promise.all(Object.entries(models).map(async ([type, Model]) =>
    (await Model.find().select('_id registrationNumber createdAt').lean()).map(record => ({ ...record, type }))
  ))).flat();
  records.sort((left, right) =>
    new Date(left.createdAt || 0).getTime() - new Date(right.createdAt || 0).getTime() ||
    String(left._id).localeCompare(String(right._id))
  );
  const maxExistingNumber = records.reduce((max, record) => Math.max(max, record.registrationNumber || 0), 0);
  await RegistrationCounter.findOneAndUpdate(
    { _id: 'registrations' },
    { $max: { sequence: maxExistingNumber } },
    { upsert: true }
  );
  for (const record of records) {
    if (record.registrationNumber) continue;
    const registrationNumber = await nextRegistrationNumber();
    await models[record.type].updateOne(
      { _id: record._id, $or: [{ registrationNumber: { $exists: false } }, { registrationNumber: null }] },
      { $set: { registrationNumber } }
    );
  }
};
const compactRegistrationNumbers = async () => {
  const records = (await Promise.all(Object.entries(models).map(async ([type, Model]) =>
    (await Model.find().select('_id registrationNumber createdAt').lean()).map(record => ({ ...record, type }))
  ))).flat();
  records.sort((left, right) =>
    (left.registrationNumber || Number.MAX_SAFE_INTEGER) - (right.registrationNumber || Number.MAX_SAFE_INTEGER) ||
    new Date(left.createdAt || 0).getTime() - new Date(right.createdAt || 0).getTime() ||
    String(left._id).localeCompare(String(right._id))
  );
  for (const [index, record] of records.entries()) {
    const registrationNumber = index + 1;
    if (record.registrationNumber === registrationNumber) continue;
    await models[record.type].updateOne(
      { _id: record._id },
      { $set: { registrationNumber } }
    );
  }
  await RegistrationCounter.findOneAndUpdate(
    { _id: 'registrations' },
    { $set: { sequence: records.length } },
    { upsert: true }
  );
};
const savePassportScan = async file => {
  if (!file) return undefined;
  const extension = path.extname(file.originalname).toLowerCase();
  const validSignature = extension === '.pdf' ? file.buffer.subarray(0, 5).toString() === '%PDF-' :
    extension === '.png' ? file.buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) :
      extension === '.jpg' || extension === '.jpeg' ? file.buffer.subarray(0, 3).equals(Buffer.from([255, 216, 255])) : false;
  if (!validSignature) {
    const error = new Error('The uploaded passport scan is not a valid PDF, JPG, JPEG, or PNG file.');
    error.status = 400;
    throw error;
  }
  const filename = `passport-${crypto.randomUUID()}${extension}`;
  await fs.promises.writeFile(path.join(passportUploads, filename), file.buffer, { flag: 'wx', mode: 0o600 });
  return { filename, originalName: path.basename(file.originalname).replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 120), mimetype: file.mimetype };
};
const removePassportScan = async scan => {
  if (!scan?.filename) return;
  try {
    await fs.promises.unlink(path.join(passportUploads, scan.filename));
  } catch (error) {
    if (error.code !== 'ENOENT') console.error('Could not remove passport scan:', error.message);
  }
};
const publicUser = user => ({ id: user._id, fullName: user.fullName, email: user.email, username: user.username, branch: user.branch, role: user.role || 'manager', profileImage: Boolean(user.profileImage), logoImage: Boolean(user.logoImage), createdAt: user.createdAt });
const publicDeleted = item => { const data = item.toObject ? item.toObject() : item; if (data.recordType === 'user' && data.record) { const { passwordHash, ...safeRecord } = data.record; data.record = safeRecord; } return data; };
const tokenFor = user => jwt.sign({ id: user._id.toString(), branch: user.branch, username: user.username }, JWT_SECRET, { expiresIn: '8h' });
const requireAuth = async (req, res, next) => { try { const header = req.headers.authorization || ''; if (!header.startsWith('Bearer ')) return res.status(401).json({ message: 'Authentication required.' }); const payload = jwt.verify(header.slice(7), JWT_SECRET); const user = await User.findById(payload.id); if (!user) return res.status(401).json({ message: 'Session is no longer valid.' }); req.user = user; next(); } catch { res.status(401).json({ message: 'Authentication required.' }); } };
const requireBranch = branch => (req, res, next) => { if (req.user.branch !== branch) return res.status(403).json({ message: `This account cannot access the ${branch} dashboard.` }); next(); };
const requireSuperadmin = (req, res, next) => { if (req.user.role !== 'superadmin') return res.status(403).json({ message: 'Only the superadmin can manage user accounts.' }); next(); };

let databaseReady = false;
app.get('/api/health', (_, res) => { const connected = mongoose.connection.readyState === 1 && databaseReady; res.status(connected ? 200 : 503).json({ status: connected ? 'ok' : 'unavailable', database: connected ? 'connected' : 'disconnected' }); });
app.use('/api', (req, res, next) => { if (mongoose.connection.readyState !== 1) return res.status(503).json({ message: 'Database is unavailable. The server will retry its connection.' }); if (!databaseReady) return res.status(503).json({ message: 'Database is initializing. Please try again shortly.' }); next(); });

app.post('/api/auth/login', async (req, res, next) => { try { const username = String(req.body.username || '').trim().toLowerCase(); const password = String(req.body.password || ''); const user = await User.findOne({ username }); if (!user || !(await bcrypt.compare(password, user.passwordHash))) return res.status(401).json({ message: 'Username or password is incorrect.' }); res.json({ token: tokenFor(user), user: publicUser(user) }); } catch (error) { next(error); } });
app.post('/api/auth/register', requireAuth, requireSuperadmin, async (req, res, next) => { try { const { fullName, email, username, password, confirmPassword, branch } = req.body; if (!fullName || !email || !username || !password || password !== confirmPassword || !['hargeisa', 'jidda'].includes(branch)) return res.status(400).json({ message: 'Complete all fields and select a valid branch.' }); const normalizedEmail = String(email).trim().toLowerCase(); const normalizedUsername = String(username).trim().toLowerCase(); const passwordHash = await bcrypt.hash(password, 12); const user = await User.create({ fullName: String(fullName).trim(), email: normalizedEmail, username: normalizedUsername, passwordHash, branch }); res.status(201).json({ user: publicUser(user), message: 'Account created. You can now log in.' }); } catch (error) { error.status = error.code === 11000 ? 409 : 400; error.message = error.code === 11000 ? 'That username or email is already in use.' : error.message; next(error); } });
app.post('/api/auth/forgot-password', async (req, res, next) => { try { const identifier = String(req.body.identifier || '').trim().toLowerCase(); if (!identifier) return res.status(400).json({ message: 'Enter your username or email.' }); const user = await User.findOne({ $or: [{ username: identifier }, { email: identifier }] }); if (!user) return res.status(404).json({ message: 'No account was found for that username or email.' }); res.json({ message: 'Password reset is not active yet. Please contact the Hargeisa manager to update your password.' }); } catch (error) { next(error); } });
app.get('/api/auth/me', requireAuth, (req, res) => res.json({ user: publicUser(req.user) }));
app.post('/api/auth/logout', requireAuth, (_, res) => res.status(204).end());

const addRegistrationRoutes = type => { const Model = models[type];
  app.post(`/api/${type}`, requireAuth, passportUpload.single('passportScan'), async (req, res, next) => {
    let passportScan;
    try {
      passportScan = await savePassportScan(req.file);
      const payload = cleanPayload(req.body);
      if (passportScan) payload.passportScan = passportScan;
      const registration = new Model(payload);
      await registration.validate();
      const saved = await withRegistrationMutation(async () => {
        registration.registrationNumber = await nextRegistrationNumber();
        try {
          return await registration.save();
        } catch (error) {
          await compactRegistrationNumbers();
          throw error;
        }
      });
      res.status(201).json(saved);
    } catch (error) {
      await removePassportScan(passportScan);
      error.status = error.status || 400;
      next(error);
    }
  });
  app.get(`/api/${type}`, requireAuth, async (_, res, next) => { try { res.json(await Model.find().sort({ createdAt: -1 })); } catch (error) { next(error); } });
  app.get(`/api/${type}/:id`, requireAuth, async (req, res, next) => { try { const data = await Model.findById(req.params.id); if (!data) return res.status(404).json({ message: 'Record not found' }); res.json(data); } catch (error) { next(error); } });
  app.put(`/api/${type}/:id`, requireAuth, passportUpload.single('passportScan'), async (req, res, next) => {
    let passportScan;
    try {
      const existing = await Model.findById(req.params.id);
      if (!existing) return res.status(404).json({ message: 'Record not found' });
      passportScan = await savePassportScan(req.file);
      const payload = cleanPayload(req.body);
      if (passportScan) payload.passportScan = passportScan;
      const unset = Object.fromEntries(optionalRegistrationFields
        .filter(key => Object.prototype.hasOwnProperty.call(req.body, key) && !String(req.body[key]).trim())
        .map(key => [key, 1]));
      const update = Object.keys(unset).length ? { $set: payload, $unset: unset } : payload;
      const data = await Model.findByIdAndUpdate(req.params.id, update, { new: true, runValidators: true });
      if (passportScan) await removePassportScan(existing.passportScan);
      res.json(data);
    } catch (error) {
      await removePassportScan(passportScan);
      error.status = error.status || 400;
      next(error);
    }
  });
  app.get(`/api/${type}/:id/passport-scan`, requireAuth, async (req, res, next) => {
    try {
      const record = await Model.findById(req.params.id).select('passportScan');
      const scan = record?.passportScan;
      if (!scan || !/^[a-zA-Z0-9-]+\.(pdf|jpg|jpeg|png)$/.test(scan.filename)) return res.status(404).json({ message: 'Passport scan not found.' });
      if (req.query.view === 'true') {
        res.type(scan.mimetype);
        res.set('X-Content-Type-Options', 'nosniff');
        res.set('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(scan.originalName)}`);
        return res.sendFile(path.join(passportUploads, scan.filename), error => { if (error) next(error); });
      }
      res.download(path.join(passportUploads, scan.filename), scan.originalName, error => { if (error) next(error); });
    } catch (error) { next(error); }
  });
  app.delete(`/api/${type}/:id`, requireAuth, async (req, res, next) => {
    try {
      const deleted = await withRegistrationMutation(async () => {
        const data = await Model.findById(req.params.id);
        if (!data) return false;
        await DeletedRecord.create({ originalId: data._id, recordType: type, record: data.toObject(), deletedBy: { id: req.user._id, fullName: req.user.fullName, username: req.user.username } });
        await data.deleteOne();
        await compactRegistrationNumbers();
        return true;
      });
      if (!deleted) return res.status(404).json({ message: 'Record not found' });
      res.status(204).end();
    } catch (error) { next(error); }
  });
};
Object.keys(models).forEach(addRegistrationRoutes);
app.get('/api/flights', requireAuth, async (_, res, next) => {
  try {
    const records = await Promise.all(Object.entries(models).map(async ([type, Model]) => {
      const passengers = await Model.find({ goDate: { $exists: true, $ne: '' }, backDate: { $exists: true, $ne: '' } })
        .select('registrationNumber fullName phone passportNumber date goDate backDate hotel places reference moneyAmount paid passportScan')
        .lean();
      return passengers.map(passenger => ({ ...passenger, type }));
    }));
    const grouped = new Map();
    for (const passenger of records.flat()) {
      const key = JSON.stringify([passenger.type, passenger.goDate, passenger.backDate]);
      if (!grouped.has(key)) grouped.set(key, { type: passenger.type, goDate: passenger.goDate, backDate: passenger.backDate, passengers: [] });
      grouped.get(key).passengers.push(passenger);
    }
    const groups = Array.from(grouped.values())
      .map(group => ({ ...group, passengerCount: group.passengers.length }))
      .sort((left, right) => right.goDate.localeCompare(left.goDate) || right.backDate.localeCompare(left.backDate));
    res.json({ groups });
  } catch (error) { next(error); }
});
app.patch('/api/:type/:id/payment', requireAuth, async (req, res, next) => { try { const Model = models[req.params.type]; if (!Model) return res.status(404).json({ message: 'Registration type not found' }); const data = await Model.findByIdAndUpdate(req.params.id, { paid: Boolean(req.body.paid) }, { new: true, runValidators: true }); if (!data) return res.status(404).json({ message: 'Record not found' }); res.json(data); } catch (error) { next(error); } });
app.get('/api/overview', requireAuth, async (_, res, next) => { try { const grouped = await Promise.all(Object.entries(models).map(async ([type, Model]) => { const [summary] = await Model.aggregate([{ $group: { _id: null, count: { $sum: 1 }, money: { $sum: '$moneyAmount' }, paid: { $sum: { $cond: ['$paid', '$moneyAmount', 0] } } } }]); return { type, count: summary?.count || 0, money: summary?.money || 0, paid: summary?.paid || 0 }; })); const totals = grouped.reduce((result, item) => ({ count: result.count + item.count, money: result.money + item.money, paid: result.paid + item.paid }), { count: 0, money: 0, paid: 0 }); res.json({ byType: grouped, total: totals.count, totalMoney: totals.money, totalPaid: totals.paid, totalUnpaid: totals.money - totals.paid }); } catch (error) { next(error); } });
app.get('/api/users', requireAuth, requireSuperadmin, async (_, res, next) => { try { const users = await User.find().select('-passwordHash').sort({ createdAt: -1 }); res.json(users.map(publicUser)); } catch (error) { next(error); } });
app.put('/api/users/:id', requireAuth, requireSuperadmin, async (req, res, next) => { try { if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid user ID.' }); const fullName = String(req.body.fullName || '').trim(); const username = String(req.body.username || '').trim().toLowerCase(); const email = String(req.body.email || '').trim().toLowerCase(); const password = String(req.body.password || ''); const confirmPassword = String(req.body.confirmPassword || ''); if (!fullName || !email || username.length < 3) return res.status(400).json({ message: 'Full name, email, and a valid username are required.' }); if ((password || confirmPassword) && (password.length < 6 || password !== confirmPassword)) return res.status(400).json({ message: 'Passwords must match and contain at least 6 characters.' }); const existing = await User.findById(req.params.id); if (!existing) return res.status(404).json({ message: 'User not found' }); if (existing.role === 'superadmin' && req.user._id.toString() !== existing._id.toString()) return res.status(403).json({ message: 'You cannot update another superadmin account.' }); const changes = { fullName, email, username }; if (password) changes.passwordHash = await bcrypt.hash(password, 12); const data = await User.findByIdAndUpdate(req.params.id, changes, { new: true, runValidators: true }).select('-passwordHash'); res.json(publicUser(data)); } catch (error) { error.status = error.code === 11000 ? 409 : 400; error.message = error.code === 11000 ? 'That username or email is already in use.' : error.message; next(error); } });
app.patch('/api/users/:id/password', requireAuth, requireSuperadmin, async (req, res, next) => { try { if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid user ID.' }); const password = String(req.body.password || ''); if (password.length < 6 || password !== req.body.confirmPassword) return res.status(400).json({ message: 'Passwords must match and contain at least 6 characters.' }); const existing = await User.findById(req.params.id); if (!existing) return res.status(404).json({ message: 'User not found' }); if (existing.role === 'superadmin' && req.user._id.toString() !== existing._id.toString()) return res.status(403).json({ message: 'You cannot change another superadmin account password.' }); const data = await User.findByIdAndUpdate(req.params.id, { passwordHash: await bcrypt.hash(password, 12) }, { new: true }).select('-passwordHash'); res.json(publicUser(data)); } catch (error) { next(error); } });
app.delete('/api/users/:id', requireAuth, requireSuperadmin, async (req, res, next) => { try { if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid user ID.' }); if (req.params.id === req.user._id.toString()) return res.status(400).json({ message: 'You cannot delete your own account.' }); const data = await User.findById(req.params.id); if (!data) return res.status(404).json({ message: 'User not found' }); if (data.role === 'superadmin') return res.status(400).json({ message: 'Superadmin accounts cannot be deleted here.' }); await DeletedRecord.create({ originalId: data._id, recordType: 'user', record: data.toObject(), deletedBy: { id: req.user._id, fullName: req.user.fullName, username: req.user.username } }); await data.deleteOne(); res.status(204).end(); } catch (error) { next(error); } });
app.get('/api/recycle-bin', requireAuth, async (req, res, next) => { try { const records = (await DeletedRecord.find().sort({ deletedAt: -1 })).map(publicDeleted); res.json(req.user.role === 'superadmin' ? records : records.filter(record => record.recordType !== 'user')); } catch (error) { next(error); } });
app.get('/api/recycle-bin/:id', requireAuth, async (req, res, next) => { try { const record = await DeletedRecord.findById(req.params.id); if (!record) return res.status(404).json({ message: 'Deleted record not found' }); if (record.recordType === 'user' && req.user.role !== 'superadmin') return res.status(404).json({ message: 'Deleted record not found' }); res.json(publicDeleted(record)); } catch (error) { next(error); } });
app.post('/api/recycle-bin/:id/restore', requireAuth, requireBranch('hargeisa'), async (req, res, next) => {
  try {
    const result = await withRegistrationMutation(async () => {
      const deleted = await DeletedRecord.findById(req.params.id);
      if (!deleted) return { status: 404, message: 'Deleted record not found' };
      if (deleted.recordType === 'user' && req.user.role !== 'superadmin') return { status: 403, message: 'Only the superadmin can restore user accounts.' };
      if (deleted.recordType === 'user') {
        const restoredUser = await User.create({ ...deleted.record, _id: deleted.originalId });
        await deleted.deleteOne();
        return { data: publicUser(restoredUser) };
      }

      const Model = models[deleted.recordType];
      const { _id, __v, ...record } = deleted.record;
      const restored = new Model({ ...record, _id: deleted.originalId });
      await restored.validate();
      restored.registrationNumber = await nextRegistrationNumber();
      try {
        await restored.save();
        await deleted.deleteOne();
        return { data: restored };
      } catch (error) {
        await compactRegistrationNumbers();
        throw error;
      }
    });
    if (result.status) return res.status(result.status).json({ message: result.message });
    res.json(result.data);
  } catch (error) { error.status = 400; next(error); }
});
app.delete('/api/recycle-bin/:id', requireAuth, async (req, res, next) => { try { const deleted = await DeletedRecord.findById(req.params.id); if (!deleted) return res.status(404).json({ message: 'Deleted record not found' }); if (deleted.recordType === 'user' && req.user.role !== 'superadmin') return res.status(403).json({ message: 'Only the superadmin can permanently delete user accounts.' }); await deleted.deleteOne(); await removePassportScan(deleted.record?.passportScan); res.status(204).end(); } catch (error) { next(error); } });

app.get('/api/manager/profile', requireAuth, async (req, res, next) => { try { if (!req.user.profileImage) return res.status(404).end(); res.sendFile(req.user.profileImage); } catch (error) { next(error); } });
app.put('/api/manager/profile', requireAuth, upload.single('profile'), async (req, res, next) => { try { if (!req.file) return res.status(400).json({ message: 'A valid image is required' }); await User.findByIdAndUpdate(req.user._id, { profileImage: req.file.path }); res.json({ message: 'Profile image updated.' }); } catch (error) { next(error); } });
app.patch('/api/manager/account', requireAuth, async (req, res, next) => { try { const fullName = String(req.body.fullName || '').trim(); const username = String(req.body.username || '').trim().toLowerCase(); const email = String(req.body.email || '').trim().toLowerCase(); if (!fullName || !email || username.length < 3) return res.status(400).json({ message: 'Full name, email, and a valid username are required.' }); const user = await User.findByIdAndUpdate(req.user._id, { fullName, username, email }, { new: true, runValidators: true }).select('-passwordHash'); res.json(publicUser(user)); } catch (error) { error.status = error.code === 11000 ? 409 : 400; error.message = error.code === 11000 ? 'That username or email is already in use.' : error.message; next(error); } });
app.get('/api/manager/logo', requireAuth, requireBranch('hargeisa'), async (req, res, next) => { try { if (!req.user.logoImage) return res.status(404).end(); res.sendFile(req.user.logoImage); } catch (error) { next(error); } });
app.put('/api/manager/logo', requireAuth, requireBranch('hargeisa'), upload.single('logo'), async (req, res, next) => { try { if (!req.file) return res.status(400).json({ message: 'A valid image is required' }); await User.findByIdAndUpdate(req.user._id, { logoImage: req.file.path }); res.json({ message: 'Dashboard logo updated.' }); } catch (error) { next(error); } });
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
  const status = error.status || (error instanceof multer.MulterError ? error.code === 'LIMIT_FILE_SIZE' ? 413 : 400 : 500);
  const validationLabels = { fullName: 'Full name', phone: 'Phone number', passportNumber: 'Passport number', date: 'Registration date', goDate: 'Go date', backDate: 'Back date', places: 'Places to visit', moneyAmount: 'Money amount' };
  const invalidFields = error.name === 'ValidationError' ? Object.keys(error.errors || {}).map(field => validationLabels[field] || field) : [];
  const message = error.name === 'ValidationError'
    ? invalidFields.length ? `Please check these fields: ${invalidFields.join(', ')}.` : 'Please complete all required fields. Phone number is optional and may be left blank.'
    : error.message || 'Server error';
  res.status(status).json({ message });
});

async function seedManagers() {
  const defaults = [
    { fullName: 'Yasiin Mohamed', email: process.env.HARGEISA_EMAIL || 'hargeisa.manager@cabiir.local', username: process.env.HARGEISA_USERNAME || 'yasiin', password: process.env.HARGEISA_PASSWORD || 'yasiin123', branch: 'hargeisa' },
    { fullName: 'Jidda Manager', email: process.env.JIDDA_EMAIL || 'jidda.manager@cabiir.local', username: process.env.JIDDA_USERNAME || 'jidda', password: process.env.JIDDA_PASSWORD || 'jidda123', branch: 'jidda' }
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
  if (process.env.NODE_ENV === 'production' && (!process.env.HARGEISA_PASSWORD || !process.env.JIDDA_PASSWORD || !process.env.SUPERADMIN_PASSWORD)) {
    console.error('HARGEISA_PASSWORD, JIDDA_PASSWORD, and SUPERADMIN_PASSWORD are required in production.');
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
app.listen(PORT, () => { console.log(`SAFA Travel Agency API running on ${PORT}`); connectDatabase(); });
