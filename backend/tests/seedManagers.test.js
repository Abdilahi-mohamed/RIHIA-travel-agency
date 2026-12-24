const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const bcrypt = require('bcryptjs');
const seedManagers = require('../services/seedManagers');
const User = require('../models/user');

test('branch manager bootstrap on a disposable local database', async t => {
  // Keep Mongoose validation and hashing, substitute only the collection I/O.
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec('CREATE TABLE users (username TEXT UNIQUE, email TEXT UNIQUE, doc TEXT)');
  t.mock.method(User.collection, 'findOne', async filter => {
    const row = db.prepare('SELECT doc FROM users WHERE username = ? OR email = ?')
      .get(filter.username ?? null, filter.email ?? null);
    return row ? JSON.parse(row.doc) : null;
  });
  t.mock.method(User.collection, 'insertOne', async doc => {
    db.prepare('INSERT INTO users VALUES (?, ?, ?)').run(doc.username, doc.email, JSON.stringify(doc));
    return { acknowledged: true, insertedId: doc._id };
  });
  const rows = () => db.prepare('SELECT doc FROM users ORDER BY username').all()
    .map(row => JSON.parse(row.doc));

  const h = randomUUID();
  const j = randomUUID();
  await seedManagers({});
  await seedManagers({ HARGEISA_PASSWORD: '   ', JIDDA_PASSWORD: 'x'.repeat(73) });
  await seedManagers({ HARGEISA_PASSWORD: h, JIDDA_PASSWORD: h });
  assert.equal(rows().length, 0);

  await seedManagers({ HARGEISA_PASSWORD: h });
  assert.equal(rows().length, 1);
  await seedManagers({ JIDDA_PASSWORD: j });
  const before = rows();
  assert.equal(before.length, 2);
  for (const user of before) {
    assert.equal(user.role, 'manager');
    assert.ok(!Object.hasOwn(user, 'password'));
    assert.equal(bcrypt.getRounds(user.passwordHash), 12);
    assert.ok(await bcrypt.compare(user.branch === 'hargeisa' ? h : j, user.passwordHash));
  }
  await seedManagers({ HARGEISA_PASSWORD: randomUUID(), JIDDA_PASSWORD: randomUUID() });
  assert.ok(JSON.stringify(before) === JSON.stringify(rows()));
});
