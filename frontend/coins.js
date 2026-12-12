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
      : 'No quotes yet. Choose Receive to get one.';
  for (const order of orders) {
    const row = document.createElement('form');
    if (!review && order.status === 'cancelled') {
      row.textContent = order.symbol + ' · Cancelled · ' + new Date(order.createdAt).toLocaleDateString();
      box.append(row);
      continue;
    }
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
      return control;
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
      const cancel = button('Cancel unpaid quote', async () => {
        if (!confirm('Only cancel if you have NOT sent funds. This cannot reverse a blockchain transfer. Cancel this quote?')) return;
        await api(path + '/cancel', {unpaid:true}, true);
        await showOrders();
      });
      cancel.className = 'cancel-quote';
      if (Date.parse(order.expires) > Date.now()) {
        const timer = document.createElement('span');
        timer.setAttribute('role','timer');
        timer.dataset.expires = Date.parse(order.expires);
        row.insertBefore(timer, cancel);
        tick(timer);
        const details = document.createElement('div');
        row.append(details);
        const reveal = document.createElement('button');
        reveal.className = 'reveal-address';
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
function tick(timer) {
  const left = Math.max(0, Math.ceil((Number(timer.dataset.expires) - Date.now()) / 1000));
  timer.textContent = left ? 'Time left · ' + Math.floor(left / 60) + ':' + String(left % 60).padStart(2,'0') : 'Expired · Do not send';
  if (!left) {
    timer.parentElement.querySelector('.reveal-address')?.remove();
    timer.parentElement.querySelector('div')?.replaceChildren('Only submit payments already sent.');
    delete timer.dataset.expires;
  }
}
const tickAll = () => document.querySelectorAll('#coin-orders [data-expires]').forEach(tick);
setInterval(tickAll,1000);
document.addEventListener('visibilitychange',tickAll);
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
for (const button of $('coin-tabs').children) button.onclick = () => {
  selectCoinTab(button.value);
  if (button.value === 'sale') loadBids();
};
function pricePreview() {
  const {symbol:{value:symbol},unit,amount} = sale.elements;
  const rate = bids?.prices[symbol];
  const usd = bids?.usd?.[symbol];
  const time = bids?.timestamps?.[symbol] || bids?.asOf;
  const precision = symbol === 'USDT' ? 6 : 8;
  unit.options[1].textContent = symbol;
  const dollars = unit.value === 'USD';
  const raw = amount.value.trim().replace(',', '.');
  const valid = /^(?:[0-9]+(?:[.][0-9]*)?|[.][0-9]+)$/.test(raw) &&
    (raw.split('.')[1]?.length || 0) <= (dollars ? 2 : precision);
  const coins = valid && raw ? Number(raw) / (dollars ? usd : 1) : 0;
  const rounded = Number.isFinite(coins) ? coins.toFixed(precision) : '0';
  const value = Number(rounded) * rate;
  $('network').textContent = {BTC:'Bitcoin',ETH:'Ethereum mainnet',USDT:'TRON · TRC20'}[symbol];
  $('coin-prices').textContent = rate ? '1 ' + symbol + ' = ' + money.format(rate) : 'No fresh ' + symbol + ' bid';
  $('bid-time').textContent = rate ? 'Luno · ' + new Date(time).toLocaleTimeString() : 'Refresh or choose another coin.';
  $('coin-estimate').textContent = Number.isFinite(value) && (!dollars || usd) ? money.format(Math.floor(value)) : '—';
  let hint = '';
  if (dollars && !usd) hint = 'USD estimate unavailable. Select ' + symbol + ' to enter coins.';
  else if (raw && !valid) hint = 'Use up to ' + (dollars ? 2 : precision) + ' decimal places.';
  else if (raw && rate && (value < 1000 || value > 500000)) hint = 'Enter the equivalent of ₦1,000 to ₦500,000.';
  else if (raw && usd) hint = '≈ ' + (dollars ? rounded + ' ' + symbol : '$' + (coins * usd).toFixed(2)) + ' · Coinbase spot';
  $('coin-equivalent').textContent = hint;
  const ok = rate && valid && value >= 1000 && value <= 500000;
  sale.querySelector('button').disabled = !ok || submitting;
  return ok ? { symbol, amount:rounded } : null;
}
let submitting = false;
sale.oninput = event => {
  if (event.target.name === 'unit' || (event.target.name === 'symbol' && sale.elements.unit.value === 'coin'))
    sale.elements.amount.value = '';
  pricePreview();
};
async function loadBids() {
  $('bid-time').textContent = 'Updating…';
  try { bids = await api('/rates/crypto'); }
  catch { bids = null; }
  pricePreview();
}
action($('refresh-bids'), 'click', loadBids);
sale.addEventListener('submit', async event => {
  event.preventDefault();
  const quote = pricePreview();
  if (!quote || submitting) return;
  submitting = true;
  pricePreview();
  try {
    const session = token;
    const order = await api('/crypto', quote, true);
    if (session !== token) return;
    sale.elements.amount.value = '';
    pricePreview();
    selectCoinTab('orders');
    $('coin-orders').textContent = 'Quote created. Loading deposit instructions…';
    try {
      await showOrders(false, order._id);
    } catch (error) {
      $('coin-orders').textContent = 'Quote saved. Reopen Crypto to reload your deposits before sending.';
      throw error;
    }
    window.scrollTo(0, 0);
  } catch (error) {
    $('notice').textContent = error.message;
    $('coin-equivalent').textContent = error.message;
  } finally {
    submitting = false;
    sale.querySelector('button').disabled = !sale.elements.amount.value;
  }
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
