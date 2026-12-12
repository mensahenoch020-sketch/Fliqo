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
      const password = crypto.randomUUID();
      const user = await User.create({
        role,
        fullName: 'Test',
        phone: crypto.randomUUID(),
        password,
        isVerified: true,
      });
      return {
        id: user.id, password,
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
      url.startsWith('https://api.coinbase.com/') ? Promise.resolve(Response.json({ data:{ base:url.split('/').at(-2).split('-')[0], currency:'USD',amount:'50000' } })) :
      url.startsWith('https://api.luno.com/')
        ? Promise.resolve(
            Response.json({
              pair: new URL(url).searchParams.get('pair'),
              timestamp: Date.now() - (url.includes('ETHNGN') ? 360000 : 0),
              status: 'ACTIVE',
              bid: url.includes('XBTNGN') ? '70000000' : '1500',
            }),
          )
        : nativeFetch(url, options),
    );
    const client = await account('user');
    const close = (who,password=who.password) => fetch('http://127.0.0.1:'+server.address().port+'/api/auth/me',{
      method:'DELETE',headers:{Authorization:'Bearer '+who.token,'Content-Type':'application/json'},
      body:JSON.stringify({password,confirmation:'DELETE'})
    });
    assert.equal((await close(admin)).status,403);
    assert.equal((await close(client,'wrong')).status,400);
    assert.equal((await request(client,'',{symbol:'ETH',amount:'0.01'})).status,503);
    const bitcoin = await (await request(client,'',{symbol:'BTC',amount:'0.00050000'})).json();
    assert.ok(bitcoin.credit > 0);
    assert.equal((await close(client)).status,409);
    const cancel = '/' + bitcoin._id + '/cancel';
    assert.equal((await request(owner,cancel,{unpaid:true})).status,409);
    assert.equal((await request(client,cancel,{unpaid:true})).status,200);
    assert.equal((await request(client,'/'+bitcoin._id+'/qr')).status,404);
    assert.equal((await request(client,'/'+bitcoin._id+'/proof',{hash:'b'.repeat(64)})).status,409);
    assert.equal((await close(client)).status,200);
    assert.equal((await request(client,'')).status,401);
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
    assert.equal((await request(owner,path+'/cancel',{unpaid:true})).status,409);
    const credit = (user) =>
      request(user, path + '/credit', { confirmed: true });
    assert.equal((await credit(owner)).status, 403);
    const results = await Promise.all([credit(admin), credit(admin)]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
    assert.equal((await close(owner)).status,409);
    assert.equal((await User.findById(owner.id)).walletBalance, order.credit);
    assert.equal(await require('../models/Transaction').countDocuments(), 1);
  },
);
