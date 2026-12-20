const { models, DeletedRecord } = require('../models/registrations');
const User = require('../models/user');
const {
  withRegistrationMutation,
  nextRegistrationNumber,
  compactRegistrationNumbers,
  removeRegistrationFile
} = require('../services/registrationService');
const { publicDeleted, publicUser } = require('../utils/publicData');

const list = async (req, res, next) => {
  try {
    const records = (await DeletedRecord.find().sort({ deletedAt: -1 })).map(publicDeleted);
    res.json(req.user.role === 'superadmin' ? records : records.filter(record => record.recordType !== 'user'));
  } catch (error) {
    next(error);
  }
};

const get = async (req, res, next) => {
  try {
    const record = await DeletedRecord.findById(req.params.id);
    if (!record) return res.status(404).json({ message: 'Deleted record not found' });
    if (record.recordType === 'user' && req.user.role !== 'superadmin') {
      return res.status(404).json({ message: 'Deleted record not found' });
    }
    res.json(publicDeleted(record));
  } catch (error) {
    next(error);
  }
};

const restore = async (req, res, next) => {
  try {
    const result = await withRegistrationMutation(async () => {
      const deleted = await DeletedRecord.findById(req.params.id);
      if (!deleted) return { status: 404, message: 'Deleted record not found' };
      if (deleted.recordType === 'user' && req.user.role !== 'superadmin') {
        return { status: 403, message: 'Only the superadmin can restore user accounts.' };
      }
      if (deleted.recordType === 'user') {
        const restoredUser = await User.create({ ...deleted.record, _id: deleted.originalId });
        await deleted.deleteOne();
        return { data: publicUser(restoredUser) };
      }

      const Model = models[deleted.recordType];
      const { _id, __v, ...record } = deleted.record;
      const restored = new Model({ ...record, _id: deleted.originalId });
      await restored.validate();
      restored.registrationNumber = await nextRegistrationNumber(deleted.recordType);
      try {
        await restored.save();
        await deleted.deleteOne();
        return { data: restored };
      } catch (error) {
        await compactRegistrationNumbers(deleted.recordType);
        throw error;
      }
    });
    if (result.status) return res.status(result.status).json({ message: result.message });
    res.json(result.data);
  } catch (error) {
    error.status = 400;
    next(error);
  }
};

const remove = async (req, res, next) => {
  try {
    const deleted = await DeletedRecord.findById(req.params.id);
    if (!deleted) return res.status(404).json({ message: 'Deleted record not found' });
    if (deleted.recordType === 'user' && req.user.role !== 'superadmin') {
      return res.status(403).json({ message: 'Only the superadmin can permanently delete user accounts.' });
    }
    await deleted.deleteOne();
    await removeRegistrationFile(deleted.record && deleted.record.photo);
    await removeRegistrationFile(deleted.record && deleted.record.passportScan);
    res.status(204).end();
  } catch (error) {
    next(error);
  }
};

module.exports = { list, get, restore, remove };
