const mongoose = require('mongoose');

const registrationSchema = new mongoose.Schema({
  registrationNumber: { type: Number, min: 1, unique: true, sparse: true },
  fullName: { type: String, required: true, trim: true, maxlength: 100 },
  phone: { type: String, required: false, trim: true, maxlength: 30 },
  passportNumber: { type: String, required: true, trim: true, maxlength: 40 },
  date: { type: String, required: true },
  goDate: { type: String, required: true },
  backDate: { type: String, required: true },
  hotel: { type: String, trim: true, maxlength: 120 },
  places: { type: String, trim: true, maxlength: 500 },
  reference: { type: String, default: '—', trim: true, maxlength: 80 },
  moneyAmount: { type: Number, default: 0, min: 0 },
  paid: { type: Boolean, default: false },
  photo: { filename: String, originalName: String, mimetype: String },
  passportScan: { filename: String, originalName: String, mimetype: String }
}, { timestamps: true });

const registrationCounterSchema = new mongoose.Schema(
  { _id: String, sequence: { type: Number, required: true } },
  { versionKey: false }
);
const deletedSchema = new mongoose.Schema({
  originalId: { type: mongoose.Schema.Types.ObjectId, required: true },
  recordType: { type: String, enum: ['cumrah', 'hajj', 'visitors', 'user'], required: true },
  record: { type: mongoose.Schema.Types.Mixed, required: true },
  deletedBy: { id: mongoose.Schema.Types.ObjectId, fullName: String, username: String },
  deletedAt: { type: Date, default: Date.now }
}, { timestamps: true });

const RegistrationCounter = mongoose.models.RegistrationCounter ||
  mongoose.model('RegistrationCounter', registrationCounterSchema, 'registrationCounters');
const FlightGroupId = mongoose.models.FlightGroupId ||
  mongoose.model('FlightGroupId', new mongoose.Schema(
    { _id: String, flightNumber: { type: Number, required: true, unique: true } },
    { versionKey: false }
  ), 'flightGroupIds');
const DeletedRecord = mongoose.models.DeletedRecord ||
  mongoose.model('DeletedRecord', deletedSchema, 'deletedRecords');
const models = {
  cumrah: mongoose.models.CumrahRegistration ||
    mongoose.model('CumrahRegistration', registrationSchema, 'cumrahRegistrations'),
  hajj: mongoose.models.HajjRegistration ||
    mongoose.model('HajjRegistration', registrationSchema, 'hajjRegistrations'),
  visitors: mongoose.models.VisitorRegistration ||
    mongoose.model('VisitorRegistration', registrationSchema, 'visitorRegistrations')
};

module.exports = { models, RegistrationCounter, FlightGroupId, DeletedRecord };
