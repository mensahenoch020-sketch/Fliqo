const $ = id => document.getElementById(id);
const money = new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN' });
let token = sessionStorage.getItem('fliqo-token');
let userId;
let signingUp = true;
let rates = [];
let marketMessage = 'Loading card rates…';
let selectedCard;
let selectedCountry;
let admin = false;
let browseCards = [];
let currencies = {};
const countryNames = { US: 'United States', UK: 'United Kingdom', CA: 'Canada' };
const categoryNames = { gaming: 'Gaming', shopping: 'Shopping', music: 'Music', other: 'Other' };

async function api(path, body, authenticated = false, method = body ? 'POST' : 'GET') {
  const headers = {};
  if (authenticated) headers.Authorization = 'Bearer ' + token;
  if (body && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(body);
  }
  const response = await fetch('/api' + path, { method, headers, body });
  if (response.status === 401 && authenticated) showGuest();
  const result = await response.json();
  if (!response.ok) throw new Error(result.message || 'Request failed.');
  return result;
}

function action(element, event, run) {
  element.addEventListener(event, async e => {
    e.preventDefault();
    const button = e.submitter || element;
    const wasDisabled = button.disabled;
    button.disabled = true;
    $('notice').textContent = '';
    try {
      await run();
    } catch (error) {
      $('notice').textContent = error.message;
    } finally {
      button.disabled = wasDisabled;
      if (element === $('trade')) updateQuote();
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
  $('account-nav').hidden = false;
  $('wallet-nav').hidden = true;
  $('settings-nav').hidden = true;
  $('operator').hidden = true;
  $('admin-nav').hidden = true;
  admin = false;
  $('contact-link').href = '#guest';
  $('support-tickets').replaceChildren();
  $('support-inbox').replaceChildren();
  document.body.classList.remove('signed-in');
  $('review-queue').replaceChildren();
  $('profile-form').reset();
  $('bank-form').reset();
  $('bank-accounts').replaceChildren();
  $('auth').hidden = false;
  $('verify').hidden = true;
  $('trade').reset();
  clearCardPreview();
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
  $('account-nav').hidden = true;
  $('wallet-nav').hidden = false;
  $('settings-nav').hidden = false;
  $('contact-link').href = '#support';
  document.body.classList.add('signed-in');
  list('notifications', trades.trades.map(item => item.tradeId + ' · ' + item.cardType + ' · ' + item.status), 'No trade updates yet.');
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
  await Promise.all([refreshAccount(), refreshSettings()]);
  if (selectedCard && !$('account').hidden) {
    selectCard(selectedCard, selectedCountry);
  } else if (!$('account').hidden) {
    showPane('wallet');
    $('account').focus();
  }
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
  const referral = new URLSearchParams(location.search).get('ref');
  if (signingUp && referral && /^[a-z0-9]{1,24}$/i.test(referral)) fields.referralCode = referral;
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
function unitRate(card, region, format) {
  return card?.regionalRates?.[region]?.[format] ?? (region === 'US' ? card?.rates?.[format] : 0);
}

function updateQuote() {
  const card = rates.find(rate => rate.cardType === trade.cardType.value);
  const region = trade.cardRegion.value;
  const amount = trade.denomination.valueAsNumber;
  const price = unitRate(card, region, trade.cardSubType.value);
  const quote = Math.round(amount * price);
  $('amount-label').textContent = region ? 'Card value in ' + currencies[region] : 'Card value';
  $('trade-submit').disabled = !(price > 0 && Number.isSafeInteger(quote) && quote > 0);
  $('quote').textContent = !region ? 'Choose a card and country.' :
    !(price > 0) ? 'No published rate for this country and card format.' :
    Number.isSafeInteger(quote) && quote > 0 ? 'Estimated wallet credit · ' + money.format(quote) :
    'Enter a valid card amount to see your estimate.';
}

function updateRegions(preferred = trade.cardRegion.value) {
  const selected = browseCards.find(card => card.cardType === trade.cardType.value) || rates.find(card => card.cardType === trade.cardType.value);
  trade.cardRegion.replaceChildren(...(selected?.regions || []).filter(region => currencies[region])
    .map(region => new Option(countryNames[region], region)));
  if ([...trade.cardRegion.options].some(option => option.value === preferred)) trade.cardRegion.value = preferred;
  updateQuote();
}

function updateEvidence() {
  const physical = trade.cardSubType.value === 'physical';
  $('image-field').hidden = trade.cardImage.disabled = !physical;
  trade.cardImage.required = physical;
  $('code-field').hidden = trade.cardCode.disabled = physical;
  trade.cardCode.required = !physical;
}
trade.cardType.addEventListener('change', () => updateRegions());
trade.cardRegion.addEventListener('change', updateQuote);
trade.denomination.addEventListener('input', updateQuote);
document.querySelectorAll('[data-amount]').forEach(button => button.addEventListener('click', () => {
  trade.denomination.value = button.dataset.amount;
  updateQuote();
}));
trade.cardSubType.addEventListener('change', () => { updateEvidence(); updateQuote(); });
updateEvidence();
action($('trade'), 'submit', async () => {
  const result = await api('/trades/submit', new FormData($('trade')), true);
  $('trade').reset();
  clearCardPreview();
  updateRegions();
  updateEvidence();
  $('notice').textContent = 'Submitted for review. Reference ' + result.trade.tradeId;
  await refreshAccount();
});

function selectCard(cardType, region = $('region-filter').value) {
  selectedCard = cardType;
  selectedCountry = region;
  if ($('account').hidden) {
    $('guest').focus();
    return;
  }
  trade.cardType.value = cardType;
  updateRegions(region);
  showPane('sell');
  $('trade').focus();
}

function renderMarket() {
  const query = $('card-search').value.trim().toLowerCase();
  const country = $('region-filter').value;
  const category = $('category-filter').value;
  const catalog = new Map(browseCards.map(card => [card.cardType, card]));
  rates.forEach(card => catalog.set(card.cardType, card));
  const matches = [...catalog.values()].filter(card =>
    (!country || card.regions.includes(country)) && (!category || card.category === category) &&
    (card.displayName.toLowerCase().includes(query) || card.cardType.toLowerCase().includes(query)));

  $('market-status').textContent = matches.length || !catalog.size ? marketMessage : 'No cards match your filters.';
  $('rates').replaceChildren(...matches.map(card => {
    const item = document.createElement('li');
    const tile = document.createElement('div');
    tile.className = 'card-tile';
    const artwork = document.createElement('img');
    artwork.src = '/assets/card-' + (categoryNames[card.category] ? card.category : 'other') + '.webp';
    artwork.alt = '';
    if (cardImages.has(card.cardType)) {
      tile.dataset.brand = card.cardType;
      artwork.hidden = true;
    }
    artwork.loading = 'lazy';
    const name = document.createElement('span');
    name.textContent = card.displayName;
    tile.append(artwork, name);
    const meta = document.createElement('p');
    meta.className = 'card-meta';
    meta.textContent = [categoryNames[card.category], ...card.regions.map(region => countryNames[region])].filter(Boolean).join(' · ');
    const rate = document.createElement('p');
    rate.className = 'card-rate';
    const pricedRegions = card.regions.filter(region =>
      (!country || country === region) && ['physical', 'ecode'].some(format => unitRate(card, region, format) > 0));
    const region = pricedRegions[0];
    rate.textContent = region ? ['physical', 'ecode'].filter(format => unitRate(card, region, format) > 0)
      .map(format => money.format(unitRate(card, region, format)) + ' ' + (format === 'physical' ? 'physical' : 'e-code'))
      .join(' / ') + ' per ' + currencies[region] : 'Rate unavailable';
    item.append(tile, meta, rate);
    {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = region ? 'Sell card' : 'Check rate';
      button.setAttribute('aria-label', (region ? 'Sell ' : 'Check rate for ') + card.displayName);
      button.addEventListener('click', () => {
        if (region) return selectCard(card.cardType, region);
        calculator.cardType.value = card.cardType;
        updateCalculatorRegions(country);
        calculator.amount.focus();
      });
      item.append(button);
    }
    return item;
  }));
}

async function refreshMarket() {
  const [catalog, pricing] = await Promise.all([api('/rates/catalog'), api('/rates')]);
  browseCards = catalog.cards;
  currencies = catalog.currencies;
  rates = pricing.rates;
  marketMessage = rates.some(card => card.regions.some(region =>
    ['physical', 'ecode'].some(format => unitRate(card, region, format) > 0)))
    ? 'Choose a country to see its published rates.'
    : 'Trading opens when rates are published.';
  const currentCard = trade.cardType.value;
  const tradableCatalog = new Map(browseCards.map(card => [card.cardType, card]));
  rates.forEach(card => tradableCatalog.set(card.cardType, card));
  trade.cardType.replaceChildren(...[...tradableCatalog.values()].map(card => new Option(card.displayName, card.cardType)));
  if ([...trade.cardType.options].some(option => option.value === currentCard)) trade.cardType.value = currentCard;
  updateRegions();
  renderMarket();
  populateRateEditor();
  const previous = calculator.cardType.value;
  calculator.cardType.replaceChildren(...browseCards.map(card => new Option(card.displayName, card.cardType)));
  if (browseCards.some(card => card.cardType === previous)) calculator.cardType.value = previous;
  updateCalculatorRegions();
}

async function refreshSettings() {
  const session = token;
  const [profile, banks, saved] = await Promise.all([
    api('/auth/me', undefined, true),
    api('/wallet/banks', undefined, true),
    api('/wallet/bank-accounts', undefined, true)
  ]);
  if (session !== token) return;
  const fields = $('profile-form').elements;
  fields.fullName.value = profile.user.fullName || '';
  fields.email.value = profile.user.email || '';
  fields.phone.value = profile.user.phone || '';
  admin = profile.user.role === 'admin';
  $('admin-nav').hidden = !admin;
  if (admin) await refreshReviews();
  $('bank-form').elements.bankCode.replaceChildren(...banks.banks.map(bank => new Option(bank.name, bank.code)));
  renderBanks(saved.bankAccounts);
}

function renderBanks(accounts) {
  if (!accounts.length) return list('bank-accounts', [], 'No saved bank accounts.');
  $('bank-accounts').replaceChildren(...accounts.map(bank => {
    const row = document.createElement('li');
    const label = document.createElement('span');
    label.textContent = bank.bankName + ' · •••• ' + bank.lastFour + (bank.isPrimary ? ' · Primary' : '');
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = 'Remove';
    action(remove, 'click', async () => {
      await api('/wallet/bank/' + encodeURIComponent(bank._id), undefined, true, 'DELETE');
      const saved = await api('/wallet/bank-accounts', undefined, true);
      renderBanks(saved.bankAccounts);
    });
    row.append(label, remove);
    return row;
  }));
}

action($('profile-form'), 'submit', async () => {
  const { fullName, email } = Object.fromEntries(new FormData($('profile-form')));
  const result = await api('/auth/me', { fullName, email }, true, 'PATCH');
  $('notice').textContent = 'Profile saved.';
  $('profile-form').elements.fullName.value = result.user.fullName;
  $('profile-form').elements.email.value = result.user.email;
});

action($('bank-form'), 'submit', async () => {
  const result = await api('/wallet/add-bank', Object.fromEntries(new FormData($('bank-form'))), true);
  $('bank-form').reset();
  renderBanks(result.bankAccounts);
  $('notice').textContent = result.message;
});

const preview = $('card-preview');

function clearCardPreview() {
  preview.hidden = true;
  preview.removeAttribute('src');
}

trade.cardImage.addEventListener('change', () => {
  clearCardPreview();
  const file = trade.cardImage.files[0];
  if (!file) return;
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
    trade.cardImage.value = '';
    $('notice').textContent = 'Choose a JPEG, PNG or WebP image no larger than 5 MB.';
    return;
  }
  const reader = new FileReader();
  reader.addEventListener('load', () => {
    if (trade.cardImage.files[0] !== file) return;
    preview.src = reader.result;
    preview.hidden = false;
  });
  reader.readAsDataURL(file);
});

const editor = $('rate-editor').elements;

function populateRateEditor() {
  const brand = editor.cardType.value;
  editor.cardType.replaceChildren(...browseCards.map(card => new Option(card.displayName, card.cardType)));
  if (browseCards.some(card => card.cardType === brand)) editor.cardType.value = brand;
  updateEditorCountries();
}

function updateEditorCountries() {
  const existing = editor.region.value;
  const card = browseCards.find(item => item.cardType === editor.cardType.value);
  editor.region.replaceChildren(...(card?.regions || []).map(region => new Option(countryNames[region], region)));
  if ([...editor.region.options].some(option => option.value === existing)) editor.region.value = existing;
  loadEditorRates();
}

function loadEditorRates() {
  const rate = rates.find(item => item.cardType === editor.cardType.value);
  editor.physical.value = unitRate(rate, editor.region.value, 'physical') ?? 0;
  editor.ecode.value = unitRate(rate, editor.region.value, 'ecode') ?? 0;
}

editor.cardType.addEventListener('change', updateEditorCountries);
editor.region.addEventListener('change', loadEditorRates);
action($('rate-editor'), 'submit', async () => {
  await api('/rates/catalog/' + encodeURIComponent(editor.cardType.value), {
    region: editor.region.value, physical: editor.physical.valueAsNumber, ecode: editor.ecode.valueAsNumber
  }, true, 'PUT');
  await refreshMarket();
  $('notice').textContent = 'Rate published.';
});

async function refreshReviews() {
  const session = token;
  const result = await api('/admin/trades?status=pending&limit=12', undefined, true);
  if (session !== token) return;
  $('review-queue').replaceChildren();
  if (!result.trades.length) {
    $('review-queue').textContent = 'No trades awaiting review.';
    return;
  }
  for (const item of result.trades) {
    const row = document.createElement('form');
    row.className = 'review-item inline-form';
    const title = document.createElement('strong');
    title.textContent = item.tradeId + ' · ' + item.cardType + ' · ' + item.denomination +
      ' ' + (currencies[item.cardRegion] || item.cardRegion || 'USD') + ' · ' + money.format(item.nairaAmount);
    row.append(title);
    if (/^data:image\/(jpeg|png|webp);base64,/.test(item.cardImageUrl || '')) {
      const photo = document.createElement('img');
      photo.src = item.cardImageUrl;
      photo.alt = 'Submitted gift card';
      row.append(photo);
    }
    if (item.cardCode) {
      const code = document.createElement('p');
      code.textContent = 'Card code · ' + item.cardCode;
      row.append(code);
    }
    const reason = document.createElement('input');
    reason.placeholder = 'Reason for rejection';
    reason.setAttribute('aria-label', 'Reason for rejection');
    const approve = document.createElement('button');
    approve.type = 'button';
    approve.textContent = 'Approve and credit wallet';
    const reject = document.createElement('button');
    reject.type = 'button';
    reject.textContent = 'Reject';
    row.append(reason, approve, reject);
    row.addEventListener('submit', event => event.preventDefault());
    const path = '/admin/trades/' + encodeURIComponent(item._id);
    action(approve, 'click', async () => {
      if (!window.confirm('Credit ' + money.format(item.nairaAmount) + ' for ' + item.tradeId + '?')) return;
      await api(path + '/approve', {}, true, 'PUT');
      await refreshReviews();
      $('notice').textContent = 'Trade approved and wallet credited.';
    });
    action(reject, 'click', async () => {
      if (!reason.value.trim()) {
        reason.focus();
        throw new Error('Enter the reason for rejection.');
      }
      await api(path + '/reject', { reason: reason.value.trim() }, true, 'PUT');
      await refreshReviews();
      $('notice').textContent = 'Trade rejected.';
    });
    $('review-queue').append(row);
  }
}

action($('reload-trades'), 'click', refreshReviews);

const cardImages = new Set(['Amazon', 'GooglePlay', 'Steam', 'Xbox', 'iTunes', 'PlayStation']);

const calculator = $('calculator-form').elements;

function updateCalculatorRegions(preferred = calculator.region.value) {
  const card = browseCards.find(item => item.cardType === calculator.cardType.value);
  calculator.region.replaceChildren(...(card?.regions || []).map(region => new Option(countryNames[region], region)));
  if ([...calculator.region.options].some(option => option.value === preferred)) calculator.region.value = preferred;
  updateCalculator();
}

function updateCalculator() {
  const region = calculator.region.value;
  const card = rates.find(item => item.cardType === calculator.cardType.value);
  const price = unitRate(card, region, calculator.format.value);
  const amount = calculator.amount.valueAsNumber;
  const total = Math.round(amount * price);
  $('calculator-currency').textContent = region ? 'Card amount in ' + currencies[region] : 'Card amount';
  $('calculator-result').textContent = !region ? 'Choose a card and country.' :
    !(price > 0) ? 'Fliqo has no published rate for this country and format.' :
    Number.isSafeInteger(total) && total > 0 ? 'Estimated wallet credit · ' + money.format(total) :
    'Enter a valid card amount to see your estimate.';
}

$('calculator-form').addEventListener('submit', event => event.preventDefault());
calculator.cardType.addEventListener('change', () => updateCalculatorRegions());
calculator.region.addEventListener('change', updateCalculator);
calculator.format.addEventListener('change', updateCalculator);
calculator.amount.addEventListener('input', updateCalculator);

const tabs = [...document.querySelectorAll('[data-pane]')];
const panels = [...document.querySelectorAll('[data-panel]')];

function showPane(pane) {
  if (pane === 'admin' && !admin) return;
  panels.forEach(panel => { panel.hidden = panel.dataset.panel !== pane; });
  tabs.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.pane === pane)));
}

async function openPane(pane) {
  showPane(pane);
  try {
    if (pane === 'help') await refreshTickets();
    if (pane === 'admin' && admin) await Promise.all([refreshReviews(), refreshInbox()]);
    if (pane === 'settings') {
      const status = await api('/cards/kyc', undefined, true);
      $('identity-status').textContent = status.status === 'verified' ? 'Identity verified' : 'Identity status · ' + status.status;
    }
    if (pane === 'rewards') {
      const rewards = await api('/referrals/my', undefined, true);
      $('reward-total').textContent = money.format(rewards.earnings) + ' earned · ' + rewards.count + ' verified referrals';
      $('referral-link').value = new URL(rewards.referralPath, location.origin).href;
    }
  } catch (error) {
    $('notice').textContent = error.message;
  }
}

tabs.forEach(button => button.addEventListener('click', () => openPane(button.dataset.pane)));
[
  ['wallet-nav', 'wallet'], ['settings-nav', 'settings'], ['admin-nav', 'admin']
].forEach(([id, pane]) => $(id).addEventListener('click', () => openPane(pane)));
$('contact-link').addEventListener('click', event => {
  if ($('account').hidden) return;
  event.preventDefault();
  openPane('help');
  $('support-form').elements.subject.focus();
});

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $('theme-toggle').setAttribute('aria-pressed', String(theme === 'dark'));
  $('theme-toggle').textContent = theme === 'dark' ? 'Light mode' : 'Dark mode';
}

applyTheme(localStorage.getItem('fliqo-theme') || 'light');
$('theme-toggle').addEventListener('click', () => {
  const theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  localStorage.setItem('fliqo-theme', theme);
  applyTheme(theme);
});

action($('copy-referral'), 'click', async () => {
  await navigator.clipboard.writeText($('referral-link').value);
  $('notice').textContent = 'Referral link copied.';
});

function ticketRow(ticket) {
  const row = document.createElement('section');
  row.className = 'review-item';
  const subject = document.createElement('strong');
  subject.textContent = ticket.subject;
  const message = document.createElement('p');
  message.textContent = ticket.message;
  const status = document.createElement('p');
  status.textContent = ticket.reply || 'Awaiting a reply.';
  row.append(subject, message, status);
  return row;
}

async function refreshTickets() {
  const session = token;
  const result = await api('/support', undefined, true);
  if (session !== token) return;
  $('support-tickets').replaceChildren(...result.tickets.map(ticketRow));
  if (!result.tickets.length) $('support-tickets').textContent = 'No support messages yet.';
}

action($('support-form'), 'submit', async () => {
  await api('/support', Object.fromEntries(new FormData($('support-form'))), true);
  $('support-form').reset();
  await refreshTickets();
  $('notice').textContent = 'Message sent to Fliqo support.';
});

async function refreshInbox() {
  const session = token;
  const result = await api('/support/inbox', undefined, true);
  if (session !== token) return;
  $('support-inbox').replaceChildren(...result.tickets.map(ticket => {
    const row = ticketRow(ticket);
    const form = document.createElement('form');
    form.className = 'inline-form';
    const reply = document.createElement('textarea');
    reply.required = true;
    reply.maxLength = 2000;
    reply.setAttribute('aria-label', 'Reply to ' + ticket.subject);
    const button = document.createElement('button');
    button.textContent = 'Send reply';
    form.append(reply, button);
    action(form, 'submit', async () => {
      await api('/support/inbox/' + encodeURIComponent(ticket._id), { reply: reply.value }, true, 'PUT');
      await refreshInbox();
      $('notice').textContent = 'Reply sent.';
    });
    row.append(form);
    return row;
  }));
  if (!result.tickets.length) $('support-inbox').textContent = 'No open support messages.';
}

action($('reload-support'), 'click', refreshInbox);

$('card-search').addEventListener('input', renderMarket);
$('category-filter').addEventListener('change', renderMarket);
$('region-filter').addEventListener('change', renderMarket);
refreshMarket().catch(() => {
  marketMessage = 'The card market is temporarily unavailable.';
  renderMarket();
});
if (token) Promise.all([refreshAccount(), refreshSettings()]).catch(error => {
  $('notice').textContent = error.message;
});
