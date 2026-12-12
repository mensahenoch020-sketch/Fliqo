const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const crypto = require('node:crypto');
test(
  'isolated deposit review and concurrent credit',
  { skip: !process.env.FLIQO_LOCAL_REPLICA },
  async (t) => {
    const uri = process.env.FLIQO_LOCAL_REPLICA;
    assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:\d+\//);
    process.env.JWT_SECRET = crypto.randomUUID();
    const app = require('../server');
    const User = require('../models/User');
    await mongoose.connect(uri, {
      dbName: 'test_' + crypto.randomBytes(8).toString('hex'),
    });
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    t.after(async () => {
      server.close();
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    });
    async function account(role) {
      const user = await User.create({
        role,
        fullName: 'Test',
        phone: crypto.randomUUID(),
        password: crypto.randomUUID(),
        isVerified: true,
      });
      return {
        id: user.id,
        token: jwt.sign({ id: user.id }, process.env.JWT_SECRET),
      };
    }
    const owner = await account('user'),
      admin = await account('admin');
    async function request(user, path, body) {
      return fetch(
        'http://127.0.0.1:' + server.address().port + '/api/crypto' + path,
        {
          method: body ? 'POST' : 'GET',
          headers: {
            Authorization: 'Bearer ' + user.token,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(body),
        },
      );
    }
    const nativeFetch = global.fetch;
    t.mock.method(global, 'fetch', (url, options) =>
      url.startsWith('https://api.luno.com/')
        ? Promise.resolve(
            Response.json({
              pair: new URL(url).searchParams.get('pair'),
              timestamp: Date.now(),
              status: 'ACTIVE',
              bid: '1500',
            }),
          )
        : nativeFetch(url, options),
    );
    const order = await (
      await request(owner, '', { symbol: 'USDT', amount: '10' })
    ).json();
    assert.ok(order.credit > 0);
    const path = '/' + order._id;
    assert.equal((await request(admin, path + '/qr')).status, 404);
    assert.match(
      (await (await request(owner, path + '/qr')).json()).qr,
      /^data:image\/png/,
    );
    assert.equal(
      (await request(owner, path + '/proof', { hash: 'a'.repeat(64) })).status,
      200,
    );
    const credit = (user) =>
      request(user, path + '/credit', { confirmed: true });
    assert.equal((await credit(owner)).status, 403);
    const results = await Promise.all([credit(admin), credit(admin)]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
    assert.equal((await User.findById(owner.id)).walletBalance, order.credit);
    assert.equal(await require('../models/Transaction').countDocuments(), 1);
  },
);
