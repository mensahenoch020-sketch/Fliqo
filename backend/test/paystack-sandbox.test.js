const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createSandboxClient } = require('../services/paystack-sandbox');

const reference = 'fliqo-test-1234567890abcdef';
const transfer = { domain: 'test', currency: 'NGN', amount: 10000, reference, status: 'pending' };
const ok = data => ({ ok: true, status: 200, json: async () => ({ status: true, data }) });

test('refuses to use a live key', () => {
  assert.throws(() => createSandboxClient('sk_live_example'), /test secret key/);
});

test('starts only the designated Nigerian sandbox transfer', async () => {
  const requests = [];
  const replies = [
    ok({ account_number: '1000000001', account_name: 'Test Account' }),
    ok({ domain: 'test', recipient_code: 'RCP_test' }),
    ok(transfer)
  ];
  const client = createSandboxClient('sk_test_example', async (url, options) => {
    requests.push({ url, options });
    return replies.shift();
  });

  assert.deepEqual(await client.start(reference), { reference, status: 'pending', amountKobo: 10000 });
  assert.match(requests[0].url, /account_number=1000000001&bank_code=057$/);
  assert.deepEqual(JSON.parse(requests[2].options.body), {
    source: 'balance', amount: 10000, currency: 'NGN',
    recipient: 'RCP_test', reference, reason: 'Fliqo sandbox withdrawal'
  });
});

test('reports provider outcomes for the same reference, including failure and reversal', async () => {
  for (const status of ['success', 'failed', 'reversed']) {
    const client = createSandboxClient('sk_test_example', async (url, options) => {
      assert.equal(url, 'https://api.paystack.co/transfer/verify/' + reference);
      assert.equal(options.method, 'GET');
      return ok({ ...transfer, status });
    });
    assert.equal((await client.verify(reference)).status, status);
  }
});

test('rejects a result with a different amount or domain', async () => {
  for (const fields of [{ amount: 1 }, { domain: 'live' }, { reference: 'different' }]) {
    const client = createSandboxClient('sk_test_example', async () => ok({ ...transfer, ...fields }));
    await assert.rejects(client.verify(reference), /does not match/);
  }
});
