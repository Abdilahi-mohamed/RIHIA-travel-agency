const path = require('path');
const { models, DeletedRecord } = require('../models/registrations');
const {
  cleanPayload,
  nextRegistrationNumber,
  withRegistrationMutation,
  compactRegistrationNumbers,
  savePassportScan,
  removePassportScan,
  optionalRegistrationFields,
  passportUploads
} = require('../services/registrationService');

const createRegistrationHandlers = type => {
  const Model = models[type];
  if (!Model) throw new Error(`Unknown registration type: ${type}`);

  const create = async (req, res, next) => {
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
  };

  const list = async (_, res, next) => {
    try {
      res.json(await Model.find().sort({ createdAt: -1 }));
    } catch (error) {
      next(error);
    }
  };

  const get = async (req, res, next) => {
    try {
      const data = await Model.findById(req.params.id);
      if (!data) return res.status(404).json({ message: 'Record not found' });
      res.json(data);
    } catch (error) {
      next(error);
    }
  };

  const update = async (req, res, next) => {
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
      const updateData = Object.keys(unset).length ? { $set: payload, $unset: unset } : payload;
      const data = await Model.findByIdAndUpdate(req.params.id, updateData, { new: true, runValidators: true });
      if (passportScan) await removePassportScan(existing.passportScan);
      res.json(data);
    } catch (error) {
      await removePassportScan(passportScan);
      error.status = error.status || 400;
      next(error);
    }
  };

  const passportScan = async (req, res, next) => {
    try {
      const record = await Model.findById(req.params.id).select('passportScan');
      const scan = record && record.passportScan;
      if (!scan || !/^[a-zA-Z0-9-]+\.(pdf|jpg|jpeg|png)$/.test(scan.filename)) {
        return res.status(404).json({ message: 'Passport scan not found.' });
      }
      const filePath = path.join(passportUploads, scan.filename);
      if (req.query.view === 'true') {
        res.type(scan.mimetype);
        res.set('X-Content-Type-Options', 'nosniff');
        res.set('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(scan.originalName)}`);
        return res.sendFile(filePath, error => { if (error) next(error); });
      }
      res.download(filePath, scan.originalName, error => { if (error) next(error); });
    } catch (error) {
      next(error);
    }
  };

  const remove = async (req, res, next) => {
    try {
      const deleted = await withRegistrationMutation(async () => {
        const data = await Model.findById(req.params.id);
        if (!data) return false;
        await DeletedRecord.create({
          originalId: data._id,
          recordType: type,
          record: data.toObject(),
          deletedBy: { id: req.user._id, fullName: req.user.fullName, username: req.user.username }
        });
        await data.deleteOne();
        await compactRegistrationNumbers();
        return true;
      });
      if (!deleted) return res.status(404).json({ message: 'Record not found' });
      res.status(204).end();
    } catch (error) {
      next(error);
    }
  };

  return { create, list, get, update, passportScan, remove };
};

const flights = async (_, res, next) => {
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
      if (!grouped.has(key)) {
        grouped.set(key, {
          type: passenger.type,
          goDate: passenger.goDate,
          backDate: passenger.backDate,
          passengers: []
        });
      }
      grouped.get(key).passengers.push(passenger);
    }
    const groups = Array.from(grouped.values())
      .map(group => ({ ...group, passengerCount: group.passengers.length }))
      .sort((left, right) => right.goDate.localeCompare(left.goDate) || right.backDate.localeCompare(left.backDate));
    res.json({ groups });
  } catch (error) {
    next(error);
  }
};

const payment = async (req, res, next) => {
  try {
    const Model = models[req.params.type];
    if (!Model) return res.status(404).json({ message: 'Registration type not found' });
    const data = await Model.findByIdAndUpdate(
      req.params.id,
      { paid: Boolean(req.body.paid) },
      { new: true, runValidators: true }
    );
    if (!data) return res.status(404).json({ message: 'Record not found' });
    res.json(data);
  } catch (error) {
    next(error);
  }
};

const overview = async (_, res, next) => {
  try {
    const grouped = await Promise.all(Object.entries(models).map(async ([type, Model]) => {
      const [summary] = await Model.aggregate([{
        $group: {
          _id: null,
          count: { $sum: 1 },
          money: { $sum: '$moneyAmount' },
          paid: { $sum: { $cond: ['$paid', '$moneyAmount', 0] } }
        }
      }]);
      return {
        type,
        count: summary && summary.count || 0,
        money: summary && summary.money || 0,
        paid: summary && summary.paid || 0
      };
    }));
    const totals = grouped.reduce((result, item) => ({
      count: result.count + item.count,
      money: result.money + item.money,
      paid: result.paid + item.paid
    }), { count: 0, money: 0, paid: 0 });
    res.json({
      byType: grouped,
      total: totals.count,
      totalMoney: totals.money,
      totalPaid: totals.paid,
      totalUnpaid: totals.money - totals.paid
    });
  } catch (error) {
    next(error);
  }
};

module.exports = { createRegistrationHandlers, flights, payment, overview };
