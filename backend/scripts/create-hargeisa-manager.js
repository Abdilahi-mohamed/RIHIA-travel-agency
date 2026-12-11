const path = require('path');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const User = require('../models/user');

async function createHargeisaManager() {
  const { MONGODB_URI, HARGEISA_USERNAME, HARGEISA_PASSWORD } = process.env;
  if (!MONGODB_URI || !HARGEISA_USERNAME || !HARGEISA_PASSWORD) {
    throw new Error('MONGODB_URI, HARGEISA_USERNAME, and HARGEISA_PASSWORD must be set.');
  }

  const username = HARGEISA_USERNAME.trim().toLowerCase();
  const email = String(process.env.HARGEISA_EMAIL || 'hargeisa.manager@cabiir.local').trim().toLowerCase();
  const fullName = String(process.env.HARGEISA_FULL_NAME || 'Yasiin Mohamed').trim();
  const passwordHash = await bcrypt.hash(HARGEISA_PASSWORD, 12);

  if (!username || !email || !fullName) {
    throw new Error('Hargeisa manager username, email, and full name must not be empty.');
  }

  await mongoose.connect(MONGODB_URI);

  const [usernameOwner, emailOwner] = await Promise.all([
    User.findOne({ username }),
    User.findOne({ email })
  ]);
  if (usernameOwner && usernameOwner.branch !== 'hargeisa') {
    throw new Error('That username already belongs to a non-Hargeisa account.');
  }
  if (emailOwner && emailOwner.branch !== 'hargeisa') {
    throw new Error('That email already belongs to a non-Hargeisa account.');
  }
  if (usernameOwner && emailOwner && !usernameOwner._id.equals(emailOwner._id)) {
    throw new Error('The username and email belong to different accounts.');
  }

  const manager = usernameOwner || emailOwner || new User();
  manager.set({ fullName, email, username, passwordHash, branch: 'hargeisa' });
  await manager.save();

  console.log(`Hargeisa manager "${username}" is ready.`);
}

createHargeisaManager()
  .catch(error => {
    console.error('Could not create Hargeisa manager:', error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
