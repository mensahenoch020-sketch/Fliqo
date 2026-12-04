const $ = id => document.getElementById(id);
const money = new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN' });
let token = sessionStorage.getItem('fliqo-token');
let userId;
let signingUp = true;
let rates = [];

async function api(path, body, authenticated = false) {
  const headers = {};
  if (authenticated) headers.Authorization = 'Bearer ' + token;
  if (body && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(body);
  }
  const response = await fetch('/api' + path, { method: body ? 'POST' : 'GET', headers, body });
  if (response.status === 401 && authenticated) showGuest();
  const result = await response.json();
  if (!response.ok) throw new Error(result.message || 'Request failed.');
  return result;
}

function action(element, event, run) {
  element.addEventListener(event, async e => {
    e.preventDefault();
    const button = e.submitter || element;
    button.disabled = true;
    $('notice').textContent = '';
    try {
      await run();
    } catch (error) {
      $('notice').textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });
}

function list(id, rows, empty) {
  $(id).replaceChildren(...(rows.length ? rows : [empty]).map(row => {
    const item = document.createElement('li');
    item.textContent = row;
    return item;
  }));
}

function showGuest() {
  token = null;
  sessionStorage.removeItem('fliqo-token');
  $('guest').hidden = false;
  $('account').hidden = true;
  $('logout').hidden = true;
  $('auth').hidden = false;
  $('verify').hidden = true;
  $('trade').reset();
  $('balance').textContent = 'Loading…';
  $('trades').replaceChildren();
  $('transactions').replaceChildren();
}

async function refreshAccount() {
  const session = token;
  const [balance, trades, activity] = await Promise.all([
    api('/wallet/balance', undefined, true),
    api('/trades/my', undefined, true),
    api('/wallet/transactions', undefined, true)
  ]);
  if (session !== token) return;
  $('balance').textContent = money.format(balance.wallet.walletBalance);
  list('trades', trades.trades.map(trade =>
    trade.tradeId + ' · ' + trade.cardType + ' · ' + money.format(trade.nairaAmount) + ' · ' + trade.status),
  'No trades yet.');
  list('transactions', activity.transactions.map(tx =>
    tx.description + ' · ' + money.format(tx.type === 'debit' ? -tx.amount : tx.amount)),
  'No transactions yet.');
  $('guest').hidden = true;
  $('account').hidden = false;
  $('logout').hidden = false;
}

function openVerification(id) {
  userId = id;
  $('auth').hidden = true;
  $('verify').hidden = false;
  $('verify').reset();
  $('verify').elements.otp.focus();
}

async function signIn(result) {
  token = result.token;
  sessionStorage.setItem('fliqo-token', token);
  $('auth').reset();
  $('verify').reset();
  await refreshAccount();
}

$('auth-switch').addEventListener('click', () => {
  signingUp = !signingUp;
  $('name-field').hidden = !signingUp;
  $('auth').elements.fullName.required = signingUp;
  $('auth').elements.password.autocomplete = signingUp ? 'new-password' : 'current-password';
  $('auth').elements.password.minLength = signingUp ? 8 : 1;
  $('auth-title').textContent = $('auth-submit').textContent = signingUp ? 'Create account' : 'Log in';
  $('auth-switch').textContent = signingUp ? 'Switch to log in' : 'Switch to create account';
});
action($('auth'), 'submit', async () => {
  const fields = Object.fromEntries(new FormData($('auth')));
  const result = await api(signingUp ? '/auth/register' : '/auth/login', fields);
  if (result.token) return signIn(result);
  openVerification(result.userId);
  $('notice').textContent = result.message;
});
action($('verify'), 'submit', async () => {
  await signIn(await api('/auth/verify-otp', { userId, otp: $('verify').elements.otp.value }));
});
action($('resend'), 'click', async () => {
  const result = await api('/auth/resend-otp', { userId });
  $('notice').textContent = result.message;
});
$('logout').addEventListener('click', showGuest);

const trade = $('trade').elements;
function updateRegions() {
  const selected = rates.find(rate => rate.cardType === trade.cardType.value);
  trade.cardRegion.replaceChildren(...(selected?.regions || []).filter(region => region === 'US')
    .map(region => new Option(region, region)));
  $('trade-submit').disabled = !trade.cardRegion.options.length;
}
function updateEvidence() {
  const physical = trade.cardSubType.value === 'physical';
  $('image-field').hidden = trade.cardImage.disabled = !physical;
  trade.cardImage.required = physical;
  $('code-field').hidden = trade.cardCode.disabled = physical;
  trade.cardCode.required = !physical;
}
trade.cardType.addEventListener('change', updateRegions);
trade.cardSubType.addEventListener('change', updateEvidence);
updateEvidence();
action($('trade'), 'submit', async () => {
  const result = await api('/trades/submit', new FormData($('trade')), true);
  $('trade').reset();
  updateRegions();
  updateEvidence();
  $('notice').textContent = 'Submitted for review. Reference ' + result.trade.tradeId;
  await refreshAccount();
});

api('/rates').then(result => {
  rates = result.rates.filter(rate => rate.regions.includes('US'));
  list('rates', rates.map(rate => rate.displayName + ' · ' +
    money.format(rate.rates.physical) + ' physical / ' + money.format(rate.rates.ecode) + ' e-code per USD'),
  'Rates are being set up.');
  trade.cardType.replaceChildren(...rates.map(rate => new Option(rate.displayName, rate.cardType)));
  updateRegions();
}).catch(() => list('rates', [], 'Rates are temporarily unavailable.'));
if (token) refreshAccount().catch(error => { $('notice').textContent = error.message; });
