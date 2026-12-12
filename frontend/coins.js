async function showOrders(review = false, newest) {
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
    if (!review && order.status === 'open' && Date.parse(order.expires) <= Date.now()) {
      title.textContent = order.amount + ' ' + order.symbol + ' · Expired';
    }
    if (!review && order.status === 'review') row.append('Awaiting confirmation. Do not send again.');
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
        const reveal = document.createElement('button');
        reveal.type = 'button';
        reveal.textContent = 'Show address and QR';
        row.append(reveal);
        action(reveal, 'click', async () => {
          const { qr, network } = await api(path + '/qr', undefined, true);
          if (session !== token || Date.parse(order.expires) <= Date.now()) return;
          reveal.hidden = true;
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
          const copyAmount = document.createElement('button');
          copyAmount.type = 'button';
          copyAmount.textContent = 'Copy exact amount';
          details.append(copyAmount);
          action(copyAmount, 'click', async () => {
            if (Date.now() >= Date.parse(order.expires)) return;
            await navigator.clipboard.writeText(order.amount);
            copyAmount.textContent = 'Amount copied';
          });
          const copy = document.createElement('button');
          copy.type = 'button';
          copy.textContent = 'Copy address';
          details.append(copy);
          action(copy, 'click', async () => {
            if (Date.now() >= Date.parse(order.expires)) return;
            await navigator.clipboard.writeText(order.address);
            copy.textContent = 'Address copied';
          });
          setTimeout(
            () => {
              details.textContent = 'Quote expired. Do not send.';
            },
            Math.max(0, Date.parse(order.expires) - Date.now()),
          );
        });
        if (order._id === newest) reveal.click();
      } else row.append('Quote expired. Only submit payments already sent.');
      const hash = document.createElement('input');
      hash.placeholder = 'Transaction hash after sending';
      hash.required = true;
      hash.setAttribute('aria-label','Transaction hash');
      hash.autocomplete = 'off';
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
const sale = $('coin-sale');
let bids;
setInterval(() => {
  if (!document.hidden && document.body.dataset.view === 'crypto' && !$('tab-sale').hidden) loadBids();
}, 60000);
function selectCoinTab(tab) {
  for (const button of $('coin-tabs').children) {
    const selected = button.value === tab;
    button.setAttribute('aria-pressed', String(selected));
    $('tab-' + button.value).hidden = !selected;
  }
}
for (const button of $('coin-tabs').children) button.onclick = () => selectCoinTab(button.value);
function pricePreview() {
  const symbol = sale.elements.symbol.value;
  const rate = bids?.prices[symbol];
  const amount = Number(sale.elements.amount.value);
  const value = amount * rate;
  $('network').textContent = {BTC:'Bitcoin',ETH:'Ethereum mainnet',USDT:'TRON · TRC20'}[symbol];
  $('coin-prices').textContent = rate ? '1 ' + symbol + ' = ' + money.format(rate) : 'Price unavailable';
  $('coin-estimate').textContent = Number.isFinite(value) ? money.format(Math.floor(value)) : '—';
  sale.querySelector('button').disabled = !rate || !(value >= 1000 && value <= 500000);
}
sale.oninput = pricePreview;
async function loadBids() {
  bids = null;
  pricePreview();
  $('bid-time').textContent = 'Updating…';
  try {
    bids = await api('/rates/crypto');
    $('bid-time').textContent = 'Luno bid · ' + new Date(bids.asOf).toLocaleTimeString();
    pricePreview();
  } catch {
    $('bid-time').textContent = 'Refresh prices to retry.';
  }
}
action($('refresh-bids'), 'click', loadBids);
action(sale, 'submit', async () => {
  const session = token;
  const order = await api('/crypto', Object.fromEntries(new FormData(sale)), true);
  if (session !== token) return;
  sale.elements.amount.value = '';
  selectCoinTab('orders');
  $('coin-orders').textContent = 'Quote created. Loading deposit instructions…';
  try {
    await showOrders(false, order._id);
  } catch (error) {
    $('coin-orders').textContent = 'Quote saved. Reopen Crypto to reload your deposits before sending.';
    throw error;
  }
  window.scrollTo(0, 0);
});
async function cryptoPage() {
  selectCoinTab('sale');
  sale.elements.amount.value = '';
  await Promise.all([loadBids(),showOrders()]);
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
