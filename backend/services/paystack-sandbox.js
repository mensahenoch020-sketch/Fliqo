const testAccount = { number: '1000000001', bankCode: '057' };
const testAmount = 10000; // ₦100, in kobo.

function createSandboxClient(secret, request = fetch) {
  if (typeof secret !== 'string' || !/^sk_test_[a-zA-Z0-9]+$/.test(secret))
    throw new Error('Set PAYSTACK_TEST_SECRET_KEY to a Paystack test secret key.');

  async function call(path, body) {
    const response = await request('https://api.paystack.co' + path, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10000)
    });
    const result = await response.json();
    if (!response.ok || result.status !== true || !result.data)
      throw new Error('Paystack sandbox rejected ' + path.split('?')[0] + ' (HTTP ' + response.status + ').');
    return result.data;
  }

  function safeReference(reference) {
    if (typeof reference !== 'string' || !/^fliqo-test-[a-z0-9-]{16,39}$/.test(reference))
      throw new Error('Use the reference printed by the sandbox runner.');
    return reference;
  }

  function checkTransfer(data, reference) {
    if (data.domain !== 'test' || data.reference !== reference ||
        data.currency !== 'NGN' || data.amount !== testAmount)
      throw new Error('Paystack returned a transfer that does not match this sandbox request.');
    return { reference, status: data.status, amountKobo: data.amount };
  }

  async function start(reference) {
    safeReference(reference);
    const params = new URLSearchParams({ account_number: testAccount.number, bank_code: testAccount.bankCode });
    const account = await call('/bank/resolve?' + params);
    if (account.account_number !== testAccount.number || !account.account_name)
      throw new Error('Paystack did not resolve the designated test account.');
    const recipient = await call('/transferrecipient', {
      type: 'nuban', currency: 'NGN', account_number: testAccount.number,
      bank_code: testAccount.bankCode, name: account.account_name
    });
    if (recipient.domain !== 'test' || !recipient.recipient_code)
      throw new Error('Paystack did not create a sandbox recipient.');
    const transfer = await call('/transfer', {
      source: 'balance', amount: testAmount, currency: 'NGN',
      recipient: recipient.recipient_code, reference, reason: 'Fliqo sandbox withdrawal'
    });
    return checkTransfer(transfer, reference);
  }

  async function verify(reference) {
    const transfer = await call('/transfer/verify/' + safeReference(reference));
    return checkTransfer(transfer, reference);
  }

  return { start, verify };
}

module.exports = { createSandboxClient };
