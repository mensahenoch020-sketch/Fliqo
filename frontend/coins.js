async function showOrders(review = false) {
  const session = token;
  const box = $(review ? 'coin-review' : 'coin-orders');
  const orders = await api(
    review ? '/crypto/review' : '/crypto',
    undefined,
    true,
  );
  if (session !== token) return;
  box.replaceChildren();
  if (!orders.length)
    box.textContent = review
      ? 'No deposits awaiting review.'
      : 'No orders yet.';
  for (const order of orders) {
    const row = document.createElement('form');
    const title = document.createElement('strong');
    title.textContent =
      order.amount +
      ' ' +
      order.symbol +
      ' · ' +
      money.format(order.credit) +
      ' · ' +
      order.status;
    row.append(title);
    const path = '/crypto/' + order._id;
    function button(label, fn) {
      const control = document.createElement('button');
      control.type = 'button';
      control.textContent = label;
      action(control, 'click', fn);
      row.append(control);
    }
    if (review) {
      const note = document.createElement('p');
      note.textContent =
        'Check recipient ' +
        order.address +
        ' and exact amount on the correct network. Confirm final settlement between ' +
        new Date(order.createdAt).toLocaleString() +
        ' and ' +
        new Date(order.expires).toLocaleString() +
        '. Verify the official token contract for TRC20 USDT. Customer ' +
        order.user;
      const link = document.createElement('a');
      link.href =
        {
          BTC: 'https://mempool.space/tx/',
          ETH: 'https://etherscan.io/tx/0x',
          USDT: 'https://tronscan.org/#/transaction/',
        }[order.symbol] + order.hash;
      link.textContent = 'Inspect transfer ' + order.hash;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      row.append(note, link);
      button('Approve and credit wallet', async () => {
        if (
          !confirm(
            'Verified on chain? Credit ' + money.format(order.credit) + '?',
          )
        )
          return;
        await api(path + '/credit', { confirmed: true }, true);
        await showOrders(true);
      });
    } else if (order.status === 'open') {
      if (Date.parse(order.expires) > Date.now()) {
        const details = document.createElement('div');
        row.append(details);
        button('Show address and QR', async () => {
          const { qr, network } = await api(path + '/qr', undefined, true);
          const image = document.createElement('img');
          image.src = qr;
          image.alt = network + ' receiving address';
          details.textContent =
            'Send exactly ' +
            order.amount +
            ' ' +
            order.symbol +
            ' after fees via ' +
            network +
            ' before ' +
            new Date(order.expires).toLocaleTimeString() +
            '. QR contains only the address. ' +
            order.address;
          details.append(image);
          button('Copy address', async () => {
            await navigator.clipboard.writeText(order.address);
            $('notice').textContent = 'Address copied.';
          });
          setTimeout(
            () => {
              details.textContent = 'Quote expired. Do not send.';
            },
            Math.max(0, Date.parse(order.expires) - Date.now()),
          );
        });
      } else row.append('Quote expired. Only submit payments already sent.');
      const hash = document.createElement('input');
      hash.placeholder = 'Transaction hash after sending';
      hash.required = true;
      const submit = document.createElement('button');
      submit.textContent = 'Submit for review';
      row.append(hash, submit);
      action(row, 'submit', async () => {
        await api(path + '/proof', { hash: hash.value.trim() }, true);
        await showOrders();
      });
    }
    box.append(row);
  }
}
action($('coin-sale'), 'submit', async () => {
  await api('/crypto', Object.fromEntries(new FormData($('coin-sale'))), true);
  await showOrders();
});
async function cryptoPage() {
  await showOrders();
  $('coin-prices').textContent = 'Fetching bids…';
  const { prices, asOf } = await api('/rates/crypto');
  $('coin-prices').textContent =
    ['BTC', 'ETH', 'USDT']
      .map((symbol) => symbol + '  ' + money.format(prices[symbol]))
      .join(' · ') +
    ' per coin. Luno bids at ' +
    new Date(asOf).toLocaleTimeString();
}
action($('device-form'), 'submit', async () => {
  const form = $('device-form');
  const { ticket, options } = await api(
    '/passkeys/register',
    { password: form.elements.password.value },
    true,
  );
  form.reset();
  const response = await SimpleWebAuthnBrowser.startRegistration({
    optionsJSON: options,
  });
  await api('/passkeys/register/verify', { ticket, response }, true);
  $('notice').textContent = 'Passkey saved.';
});
action($('device-login'), 'click', async () => {
  const { ticket, options } = await api('/passkeys/login', {});
  const response = await SimpleWebAuthnBrowser.startAuthentication({
    optionsJSON: options,
  });
  await signIn(await api('/passkeys/login/verify', { ticket, response }));
});
