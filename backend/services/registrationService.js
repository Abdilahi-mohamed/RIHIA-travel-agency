const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { models, RegistrationCounter } = require('../models/registrations');

const passportUploads = process.env.PASSPORT_UPLOAD_DIR ||
  path.join(__dirname, '..', 'private', 'passport-scans');
const optionalRegistrationFields = ['phone', 'hotel'];

const cleanPayload = body => {
  const allowed = ['fullName', 'phone', 'passportNumber', 'date', 'goDate', 'backDate', 'hotel', 'places', 'reference'];
  const payload = Object.fromEntries(allowed
    .filter(key => body[key] !== undefined &&
      !(optionalRegistrationFields.includes(key) && !String(body[key]).trim()))
    .map(key => [key, String(body[key]).trim()]));
  if (body.moneyAmount !== undefined) payload.moneyAmount = Number(body.moneyAmount);
  if (body.paid !== undefined) payload.paid = body.paid === true || body.paid === 'true';
  return payload;
};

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
    await models[record.type].updateOne({ _id: record._id }, { $set: { registrationNumber } });
  }
  await RegistrationCounter.findOneAndUpdate(
    { _id: 'registrations' },
    { $set: { sequence: records.length } },
    { upsert: true }
  );
};

const saveRegistrationFile = async file => {
  if (!file) return undefined;
  const extension = path.extname(file.originalname).toLowerCase();
  const validSignature = extension === '.pdf' ? file.buffer.subarray(0, 5).toString() === '%PDF-' :
    extension === '.png' ? file.buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) :
      extension === '.jpg' || extension === '.jpeg' ? file.buffer.subarray(0, 3).equals(Buffer.from([255, 216, 255])) : false;
  if (!validSignature) {
    const error = new Error(file.fieldname === 'photo' ? 'Invalid photo. Choose a JPG or PNG.' : 'The uploaded passport scan is not a valid PDF, JPG, JPEG, or PNG file.');
    error.status = 400;
    throw error;
  }
  const filename = `${file.fieldname === 'photo' ? 'photo' : 'passport'}-${crypto.randomUUID()}${extension}`;
  await fs.promises.writeFile(path.join(passportUploads, filename), file.buffer, { flag: 'wx', mode: 0o600 });
  return {
    filename,
    originalName: path.basename(file.originalname).replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 120),
    mimetype: file.mimetype
  };
};

const removeRegistrationFile = async scan => {
  if (!scan || !scan.filename) return;
  try {
    await fs.promises.unlink(path.join(passportUploads, scan.filename));
  } catch (error) {
    if (error.code !== 'ENOENT') console.error('Could not remove registration file:', error.message);
  }
};

module.exports = {
  cleanPayload,
  nextRegistrationNumber,
  withRegistrationMutation,
  initializeRegistrationNumbers,
  compactRegistrationNumbers,
  saveRegistrationFile,
  removeRegistrationFile,
  optionalRegistrationFields,
  passportUploads
};
