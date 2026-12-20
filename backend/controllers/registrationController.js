const path = require('path');
const { models, DeletedRecord } = require('../models/registrations');
const {
  cleanPayload,
  nextRegistrationNumber,
  getFlightNumber,
  withRegistrationMutation,
  compactRegistrationNumbers,
  saveRegistrationFile,
  removeRegistrationFile,
  optionalRegistrationFields,
  passportUploads
} = require('../services/registrationService');

const createRegistrationHandlers = type => {
  const Model = models[type];
  if (!Model) throw new Error(`Unknown registration type: ${type}`);

  const create = async (req, res, next) => {
    let passportScan, photo;
    try {
      passportScan = await saveRegistrationFile(req.files?.passportScan?.[0]);
      photo = await saveRegistrationFile(req.files?.photo?.[0]);
      const payload = cleanPayload(req.body);
      if (photo) payload.photo = photo;
      if (passportScan) payload.passportScan = passportScan;
      const registration = new Model(payload);
      await registration.validate();
      const saved = await withRegistrationMutation(async () => {
        registration.registrationNumber = await nextRegistrationNumber(type);
        try {
          return await registration.save();
        } catch (error) {
          await compactRegistrationNumbers(type);
          throw error;
        }
      });
      res.status(201).json(saved);
    } catch (error) {
      await removeRegistrationFile(photo);
      await removeRegistrationFile(passportScan);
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
    let passportScan, photo;
    try {
      const existing = await Model.findById(req.params.id);
      if (!existing) return res.status(404).json({ message: 'Record not found' });
      passportScan = await saveRegistrationFile(req.files?.passportScan?.[0]);
      photo = await saveRegistrationFile(req.files?.photo?.[0]);
      const payload = cleanPayload(req.body);
      if (photo) payload.photo = photo;
      if (passportScan) payload.passportScan = passportScan;
      const unset = Object.fromEntries(optionalRegistrationFields
        .filter(key => Object.prototype.hasOwnProperty.call(req.body, key) && !String(req.body[key]).trim())
        .map(key => [key, 1]));
      const updateData = Object.keys(unset).length ? { $set: payload, $unset: unset } : payload;
      const data = await Model.findByIdAndUpdate(req.params.id, updateData, { new: true, runValidators: true });
      if (!data) throw Object.assign(new Error('Record not found'), { status: 404 });
      if (photo) await removeRegistrationFile(existing.photo);
      if (passportScan) await removeRegistrationFile(existing.passportScan);
      res.json(data);
    } catch (error) {
      await removeRegistrationFile(photo);
      await removeRegistrationFile(passportScan);
      error.status = error.status || 400;
      next(error);
    }
  };

  const attachment = field => async (req, res, next) => {
    try {
      const record = await Model.findById(req.params.id).select(field);
      const scan = record?.[field];
      if (!scan || !/^[a-zA-Z0-9-]+\.(pdf|jpg|jpeg|png)$/.test(scan.filename)) {
        return res.status(404).json({ message: 'Attachment not found.' });
      }
      const filePath = path.join(passportUploads, scan.filename);
      res.set('Cache-Control', 'private, no-store');
      if (field === 'photo' || req.query.view === 'true') {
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
        await compactRegistrationNumbers(type);
        return true;
      });
      if (!deleted) return res.status(404).json({ message: 'Record not found' });
      res.status(204).end();
    } catch (error) {
      next(error);
    }
  };

  return { create, list, get, update, passportScan: attachment('passportScan'), photo: attachment('photo'), remove };
};

const flights = async (_, res, next) => {
  try {
    const records = await Promise.all(Object.entries(models).map(async ([type, Model]) => {
      const passengers = await Model.find({ goDate: { $exists: true, $ne: '' }, backDate: { $exists: true, $ne: '' } })
        .select('registrationNumber fullName phone passportNumber date goDate backDate hotel places reference moneyAmount paid passportScan photo')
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
    const groups = (await Promise.all(Array.from(grouped, async ([key, group]) => ({
      ...group,
      flightNumber: await getFlightNumber(key),
      passengerCount: group.passengers.length
    }))))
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

const paymentRegistrations = async (req, res, next) => {
  try {
    const { status, type } = req.query;
    if (!['paid', 'unpaid'].includes(status) ||
        (type !== undefined && !Object.keys(models).includes(type))) {
      return res.status(400).json({ message: 'Invalid payment filter.' });
    }
    const services = type ? [type] : Object.keys(models);
    const filter = status === 'paid' ? { paid: true } : { paid: { $ne: true } };
    const groups = await Promise.all(services.map(async service => {
      const rows = await models[service].find(filter)
        .select('registrationNumber fullName phone date moneyAmount').lean();
      return rows.map(row => ({ ...row, type: service }));
    }));
    res.set('Cache-Control', 'private, no-store');
    res.json(groups.flat().sort((a, b) => (b.registrationNumber || 0) - (a.registrationNumber || 0)));
  } catch (error) {
    next(error);
  }
};

const overview = async (req, res, next) => {
  try {
    const period = req.query.month;
    if (period !== undefined && (typeof period !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(period))) {
      return res.status(400).json({ message: 'Use YYYY-MM for the report month.' });
    }
    const duration = req.query.months ?? '1';
    if (!['1', '6', '12'].includes(duration) || (req.query.months !== undefined && !period) ||
        (duration === '12' && !period.endsWith('-01'))) {
      return res.status(400).json({ message: 'Select one month, six months or a calendar year.' });
    }
    const months = Number(duration);
    const match = [];
    if (period) {
      const end = new Date(period + '-01T00:00:00Z');
      end.setUTCMonth(end.getUTCMonth() + months);
      const until = end.getUTCFullYear() > 9999 ? '9999-12-32' : end.toISOString().slice(0, 10);
      match.push({ $match: { date: { $gte: period + '-01', $lt: until } } });
    }
    const monthly = new Map();
    const grouped = await Promise.all(Object.entries(models).map(async ([type, Model]) => {
      const rows = await Model.aggregate([...match, {
        $group: {
          _id: { $substrCP: ['$date', 0, 7] },
          paidCount: { $sum: { $cond: ['$paid', 1, 0] } },
          count: { $sum: 1 },
          money: { $sum: '$moneyAmount' },
          paid: { $sum: { $cond: ['$paid', '$moneyAmount', 0] } }
        }
      }]);
      const summary = { type, count: 0, paidCount: 0, money: 0, paid: 0 };
      for (const row of rows) {
        summary.count += row.count;
        summary.paidCount += row.paidCount;
        summary.money += row.money;
        summary.paid += row.paid;
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(row._id)) continue;
        const month = monthly.get(row._id) || { month: row._id, count: 0, paidCount: 0, money: 0, paid: 0 };
        month.count += row.count;
        month.paidCount += row.paidCount;
        month.money += row.money;
        month.paid += row.paid;
        monthly.set(row._id, month);
      }
      return summary;
    }));
    const totals = grouped.reduce((result, item) => ({
      count: result.count + item.count,
      money: result.money + item.money,
      paid: result.paid + item.paid
    }), { count: 0, money: 0, paid: 0 });
    res.json({
      period,
      months: period ? months : undefined,
      monthly: Array.from(monthly.values()),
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

module.exports = { createRegistrationHandlers, flights, payment, overview, paymentRegistrations };
