const bcrypt = require('bcryptjs');
const User = require('../models/user');

async function seedManagers(env = process.env) {
  const defaults = [
    {
      fullName: 'Yasiin Mohamed',
      email: env.HARGEISA_EMAIL || 'hargeisa.manager@cabiir.local',
      username: env.HARGEISA_USERNAME || 'yasiin',
      password: env.HARGEISA_PASSWORD,
      branch: 'hargeisa'
    },
    {
      fullName: 'Jidda Manager',
      email: env.JIDDA_EMAIL || 'jidda.manager@cabiir.local',
      username: env.JIDDA_USERNAME || 'jidda',
      password: env.JIDDA_PASSWORD,
      branch: 'jidda'
    }
  ];
  for (const manager of defaults) {
    const { password, ...managerData } = manager;
    if (!password?.trim() || bcrypt.truncates(password) ||
        env.HARGEISA_PASSWORD === env.JIDDA_PASSWORD) continue;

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
    await User.create({ ...managerData, passwordHash: await bcrypt.hash(password, 12) });
  }
}

module.exports = seedManagers;
