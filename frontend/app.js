const $ = id => document.getElementById(id);
const money = new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN' });
function readPreference(storageName, key) {
  try { return window[storageName].getItem(key); } catch { return null; }
}

function writePreference(storageName, key, value) {
  try {
    const storage = window[storageName];
    if (value === null) storage.removeItem(key);
    else storage.setItem(key, value);
  } catch {
    // Some in-app browsers disable storage. Keep the current page usable.
  }
}

let token = readPreference('sessionStorage', 'fliqo-token');
let authenticated = false;
let balanceText = 'Loading…';
let balanceHidden = false;
let userId;
let signingUp = false;
let selectedFormat = 'physical';
let rates = [];
let marketMessage = 'Loading card rates…';
let selectedCard;
let selectedCountry;
let admin = false;
let browseCards = [];
let currencies = {};
let countryNames = {};
const categoryNames = { gaming: 'Gaming', shopping: 'Shopping', music: 'Music', other: 'Other' };

async function api(path, body, authenticated = false, method = body ? 'POST' : 'GET') {
  const headers = {};
  const requestToken = token;
  if (authenticated) headers.Authorization = 'Bearer ' + requestToken;
  if (body && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(body);
  }
  const response = await fetch('/api' + path, { method, headers, body });
  if (response.status === 401 && authenticated && requestToken === token) showGuest();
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
  $('close-profile').close();
  token = null;
  authenticated = false;
  writePreference('sessionStorage', 'fliqo-token', null);

  $('logout').hidden = true;
  $('settings-nav').hidden = true;
  $('operator').hidden = true;
  $('admin-nav').hidden = true;
  admin = false;

  $('support-tickets').replaceChildren();
  $('support-inbox').replaceChildren();
  document.body.classList.remove('signed-in');
  $('review-queue').replaceChildren();
  $('coin-orders').replaceChildren();
  $('coin-review').replaceChildren();
  $('profile-form').reset();
  $('change-password').reset();
  $('device-form').reset();
  $('trade-pin-form').reset();
  notificationsAsOf = undefined;
  $('notifications').replaceChildren();
  $('read-notifications').disabled = true;
  updateNotificationBadge(0);
  $('coin-orders').replaceChildren();
  $('coin-review').replaceChildren();
  $('coin-sale').reset();
  $('bank-form').reset();
  $('bank-accounts').replaceChildren();
  $('auth').hidden = false;
  $('verify').hidden = true;
  $('trade').reset();
  clearCardPreview();
  balanceText = 'Loading…';
  balanceHidden = false;
  renderBalance();
  $('wallet-recent').replaceChildren();
  $('trades').replaceChildren();
  $('transactions').replaceChildren();
  updateNavigation();
  navigate('guest');
}

async function refreshAccount() {
  const session = token;
  const [balance, trades, activity] = await Promise.allSettled([
    api('/wallet/balance', undefined, true),
    api('/trades/my', undefined, true),
    api('/wallet/transactions', undefined, true)
  ]);
  if (session !== token) return;
  balanceText = balance.status === 'fulfilled' ? money.format(balance.value.wallet.walletBalance) : 'Unavailable';
  renderBalance();
  const tradeRows = trades.status === 'fulfilled' ? trades.value.trades : [];
  const transactions = activity.status === 'fulfilled' ? activity.value.transactions : [];
  list('trades', tradeRows.map(item =>
    item.tradeId + ' · ' + item.cardType + ' · ' + money.format(item.nairaAmount) + ' · ' + item.status),
  trades.status === 'fulfilled' ? 'No trades yet.' : 'Trade history is temporarily unavailable.');
  list('transactions', transactions.map(tx =>
    tx.description + ' · ' + money.format(tx.type === 'debit' ? -tx.amount : tx.amount)),
  activity.status === 'fulfilled' ? 'No transactions yet.' : 'Wallet activity is temporarily unavailable.');
  renderRecent(transactions, activity.status === 'fulfilled');
  updateNavigation();
  void refreshNotifications();
}

let notificationsAsOf;
let notificationsRequest = 0;
const notificationDate = new Intl.DateTimeFormat('en-NG', { dateStyle: 'medium', timeStyle: 'short' });

function updateNotificationBadge(unread) {
  const bell = $('notification-nav');
  bell.dataset.unread = unread ? String(unread) : '';
  bell.setAttribute('aria-label', unread ? 'Notifications, ' + unread + ' unread' : 'Notifications');
}

async function refreshNotifications() {
  if (!authenticated) return;
  const session = token;
  const request = ++notificationsRequest;
  try {
    const { items, asOf } = await api('/notifications', undefined, true);
    if (session !== token || request !== notificationsRequest) return;
    const unread = items.filter(item => item.unread).length;
    notificationsAsOf = asOf;
    updateNotificationBadge(unread);
    $('read-notifications').disabled = !unread;
    if (!items.length) return list('notifications', [], 'No notifications yet.');
    $('notifications').replaceChildren(...items.map(item => {
      const row = document.createElement('li');
      row.classList.toggle('notification-unread', item.unread);
      const link = document.createElement('a');
      const route = item.type === 'support' ? 'help' : 'activity';
      link.href = '#' + route;
      const title = document.createElement('strong');
      title.textContent = (item.unread ? 'New · ' : '') + item.title;
      const description = document.createElement('span');
      description.textContent = item.amount === undefined ? item.text : money.format(item.amount) + ' · ' + item.text;
      const date = document.createElement('time');
      date.dateTime = item.at;
      date.textContent = notificationDate.format(new Date(item.at));
      link.append(title, description, date);
      row.append(link);
      return row;
    }));
  } catch {
    if (session === token && request === notificationsRequest && !notificationsAsOf)
      list('notifications', [], 'Notifications are temporarily unavailable.');
  }
}

function renderBalance() {
  $('balance').textContent = balanceHidden ? '••••••' : balanceText;
  $('bank-balance').textContent = $('balance').textContent;
  $('balance-toggle').setAttribute('aria-pressed', String(balanceHidden));
  $('balance-toggle').setAttribute('aria-label', balanceHidden ? 'Show balance' : 'Hide balance');
  setIcon($('balance-toggle'), balanceHidden ? 'eye-off' : 'eye');
}

function renderRecent(transactions, available) {
  const recent = $('wallet-recent');
  if (!transactions.length) {
    list('wallet-recent', [], available ? 'No transactions yet. Approved trades will appear here.' : 'Recent activity is temporarily unavailable.');
    return;
  }
  recent.replaceChildren(...transactions.slice(0, 3).map(transaction => {
    const item = document.createElement('li');
    const description = document.createElement('strong');
    description.textContent = transaction.description || 'Wallet transaction';
    const amount = document.createElement('span');
    const debit = transaction.type === 'debit';
    amount.className = debit ? 'wallet-debit' : 'wallet-credit';
    amount.textContent = (debit ? '−' : '+') + money.format(transaction.amount);
    item.append(description, amount);
    if (transaction.createdAt) {
      const date = document.createElement('small');
      date.textContent = new Date(transaction.createdAt).toLocaleDateString('en-NG', { day: 'numeric', month: 'short' });
      item.append(date);
    }
    return item;
  }));
}

function openVerification(id, channel) {
  $('verification-title').textContent = channel === 'sms' ? 'Verify your phone' : 'Verify your email';
  userId = id;
  $('auth').hidden = true;
  $('verify').hidden = false;
  $('verify').reset();
  $('verify').elements.otp.focus();
}

async function signIn(result) {
  const requested = location.hash.slice(1);
  token = result.token;
  authenticated = true;
  writePreference('sessionStorage', 'fliqo-token', token);
  $('auth').reset();
  $('auth').elements.password.type = 'password';
  $('auth').elements.confirmPassword.type = 'password';
  $('verify').reset();
  updateNavigation();
  navigate(requested && requested !== 'guest' ? requested : 'wallet');
  await Promise.allSettled([refreshAccount(), refreshSettings()]);
  if (!authenticated) return;
  if (selectedCard) selectCard(selectedCard, selectedCountry, selectedFormat);
  else if (requested === 'admin' && admin) navigate('admin');
}

function setAuthMode(signup) {
  signingUp = signup;
  const fields = $('auth').elements;
  $('signup-fields').hidden = !signup;
  $('confirm-password-field').hidden = !signup;
  $('login-field').hidden = signup;
  fields.identifier.disabled = signup;
  for (const name of ['fullName', 'email', 'phone', 'confirmPassword']) {
    fields[name].disabled = !signup;
    fields[name].required = signup;
  }
  $('auth').elements.password.autocomplete = signup ? 'new-password' : 'current-password';
  $('auth').elements.password.minLength = signup ? 8 : 1;
  $('auth-title').textContent = signup ? 'Create your account' : 'Welcome back';
  $('device-login').hidden=signup||!window.PublicKeyCredential;
  $('auth-submit').textContent = signup ? 'Create account' : 'Log in';
  $('login-mode').setAttribute('aria-pressed', String(!signup));
  $('signup-mode').setAttribute('aria-pressed', String(signup));
}
$('login-mode').addEventListener('click', () => setAuthMode(false));
$('signup-mode').addEventListener('click', () => setAuthMode(true));
const entry = new URLSearchParams(location.search);
setAuthMode(entry.has('ref') || entry.get('mode') === 'signup');
$('show-password').addEventListener('change', event => {
  const type = event.target.checked ? 'text' : 'password';
  $('auth').elements.password.type = type;
  $('auth').elements.confirmPassword.type = type;
});
$('verify-back').addEventListener('click', () => {
  userId = undefined;
  $('verify').hidden = true;
  $('auth').hidden = false;
  $('notice').textContent = '';
  setAuthMode(false);
  $('auth').elements.identifier.focus();
});
action($('auth'), 'submit', async () => {
  const fields = Object.fromEntries(new FormData($('auth')));
  if (signingUp && fields.password !== fields.confirmPassword)
    throw new Error('Your passwords do not match.');
  delete fields.confirmPassword;
  const referral = new URLSearchParams(location.search).get('ref');
  if (signingUp && referral && /^[a-z0-9]{1,24}$/i.test(referral)) fields.referralCode = referral;
  const result = await api(signingUp ? '/auth/register' : '/auth/login', fields);
  if (result.token) return signIn(result);
  openVerification(result.userId, result.verification);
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
  const chosen = trade.cardType.selectedOptions[0];
  const regionName = countryNames[trade.cardRegion.value];
  $('selected-brand').textContent = chosen?.textContent || 'Select a brand';
  $('selected-variant').textContent = regionName ? regionName + ' · ' + formatLabel(trade.cardSubType.value) : 'Select an option';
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

function formatLabel(format) {
  return format === 'ecode' ? 'E-code' : 'Physical card';
}

function updateEvidence() {
  document.querySelectorAll('[data-trade-format]').forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.tradeFormat === trade.cardSubType.value));
  });
  const physical = trade.cardSubType.value === 'physical';
  $('image-field').hidden = trade.cardImage.disabled = !physical;
  trade.cardImage.required = physical;
  $('code-field').hidden = trade.cardCode.disabled = physical;
  trade.cardCode.required = !physical;
}
trade.cardType.addEventListener('change', () => updateRegions());
trade.cardRegion.addEventListener('change', updateQuote);
trade.denomination.addEventListener('input', updateQuote);
trade.cardSubType.addEventListener('change', () => { updateEvidence(); updateQuote(); });
document.querySelectorAll('[data-trade-format]').forEach(button => button.addEventListener('click', () => {
  trade.cardSubType.value = button.dataset.tradeFormat;
  trade.cardSubType.dispatchEvent(new Event('change'));
}));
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

function selectCard(cardType, region, format) {
  selectedCard = cardType;
  selectedCountry = region;
  selectedFormat = format;
  if (!token) {
    navigate('guest');
    $('guest').focus();
    return;
  }
  trade.cardType.value = cardType;
  trade.cardSubType.value = format;
  updateRegions(region);
  updateEvidence();
  navigate('sell');
  $('trade').focus();
}

const tradePicker = $('trade-picker');
let pickerKind = 'brand';

function renderTradePicker() {
  const query = $('picker-search').value.trim().toLowerCase();
  const selected = trade.cardType.value;
  const format = trade.cardSubType.value;
  const options = pickerKind === 'brand'
    ? [...trade.cardType.options].map(option => ({ value: option.value, title: option.textContent }))
    : [...trade.cardRegion.options].map(option => {
      const rate = unitRate(rates.find(card => card.cardType === selected), option.value, format);
      return {
        value: option.value, title: option.textContent + ' · ' + formatLabel(format),
        detail: rate > 0 ? money.format(rate) + ' per ' + currencies[option.value] : 'No published rate'
      };
    });

  const rows = options.filter(option => option.title.toLowerCase().includes(query)).map(option => {
    const row = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'picker-option';
    const label = document.createElement('strong');
    label.textContent = option.title;
    button.append(label);
    if (option.detail) {
      const detail = document.createElement('small');
      detail.textContent = option.detail;
      button.append(detail);
    }
    button.addEventListener('click', () => {
      const field = pickerKind === 'brand' ? trade.cardType : trade.cardRegion;
      field.value = option.value;
      field.dispatchEvent(new Event('change'));
      tradePicker.close();
      if (pickerKind === 'brand') openTradePicker('variant');
    });
    row.append(button);
    return row;
  });
  $('picker-results').replaceChildren(...rows);
  if (!rows.length) list('picker-results', [], 'No matching options.');
}

function openTradePicker(kind) {
  pickerKind = kind;
  $('picker-title').textContent = kind === 'brand' ? 'Select a gift card' : 'Select a country';
  $('picker-search').value = '';
  renderTradePicker();
  tradePicker.showModal();
}

$('pick-brand').addEventListener('click', () => openTradePicker('brand'));
$('pick-variant').addEventListener('click', () => openTradePicker('variant'));
$('picker-search').addEventListener('input', renderTradePicker);
tradePicker.addEventListener('click', event => {
  if (event.target === tradePicker) {
    const box = tradePicker.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right ||
        event.clientY < box.top || event.clientY > box.bottom) tradePicker.close();
  }
});

$('withdraw-info').onclick = () => {
  const panel = $('withdraw-details');
  panel.hidden = !panel.hidden;
  $('withdraw-info').setAttribute('aria-expanded', String(!panel.hidden));
};
const savedBrands = new Set((readPreference('localStorage','savedBrands') || '').split(',').filter(Boolean));
let listing = '';
const pickedRegions = new Map();
$('listing').onclick = event => {
  if (!event.target.matches('button')) return;
  listing = event.target.value;
  for (const b of $('listing').children) b.setAttribute('aria-pressed', String(b.value === listing));
  renderMarket();
};
function renderMarket() {
  const query = $('card-search').value.trim().toLowerCase();
  const country = $('region-filter').value;
  const category = $('category-filter').value;
  const catalog = new Map(browseCards.map(card => [card.cardType, card]));
  rates.forEach(card => {
    const entry = catalog.get(card.cardType);
    catalog.set(card.cardType, { ...card, ...entry });
  });
  const available = (card, code) => ['physical','ecode'].some(f =>
    unitRate(card,code,f) > 0 || card.estimates?.[code]?.[f]?.rate > 0);
  const matches = [...catalog.values()].filter(card =>
    (listing !== 'star' || savedBrands.has(card.cardType)) &&
    (listing !== 'priced' || (country ? available(card,country) : card.regions.some(code => available(card,code)))) &&
    (!country || card.regions.includes(country)) && (!category || card.category === category) &&
    (card.displayName.toLowerCase().includes(query) || card.cardType.toLowerCase().includes(query)));

  $('market-status').textContent = matches.length || !catalog.size ? marketMessage : listing === 'star' ? 'No saved matches. Tap a star to save a card on this device.' : 'No matches. Try a different country or category.';
  $('rates').replaceChildren(...matches.map(card => {
    const item = document.createElement('li');
    const tile = document.createElement('div');
    tile.className = 'card-tile tactile-card';
    tile.dataset.brand = card.cardType;
    const name = document.createElement('strong');
    name.textContent = card.displayName === 'Amazon US' ? 'Amazon' : card.displayName;
    const region = country || (listing !== "priced" && pickedRegions.get(card.cardType)) || card.regions.find(candidate =>
      ['physical', 'ecode'].some(format => unitRate(card, candidate, format) > 0)) || card.regions.find(code => available(card, code)) || card.regions[0];
    const badge = document.createElement('small');
    badge.textContent = currencies[region] || '';
    tile.append(name, badge);
    if (card.photo || cardImages.has(card.cardType)) {
      const photo = document.createElement('div');
      photo.className = 'card-photo';
      photo.dataset.photo = card.cardType;
      photo.setAttribute('aria-hidden', 'true');
      if (card.photo) {
        const image = document.createElement('img');
        image.src = card.photo;
        image.alt = '';
        image.loading = 'lazy';
        photo.replaceChildren(image);
        photo.classList.add('product-photo');
        photo.removeAttribute('data-photo');
      }
      tile.append(photo);
    }
    const meta = document.createElement('p');
    meta.className = 'card-meta';
    const star = document.createElement('button');
    star.className = 'save-brand';
    star.setAttribute('aria-label', 'Save ' + name.textContent);
    const saved = savedBrands.has(card.cardType);
    star.setAttribute('aria-pressed', String(saved));
    star.textContent = saved ? '★' : '☆';
    star.onclick = () => {
      if (saved) savedBrands.delete(card.cardType);
      else savedBrands.add(card.cardType);
      writePreference('localStorage','savedBrands',[...savedBrands].join(','));
      renderMarket();
    };
    meta.textContent = name.textContent;
    meta.append(star);
    const regionPicker = document.createElement('select');
    regionPicker.setAttribute('aria-label', name.textContent + ' country');
    regionPicker.replaceChildren(...card.regions.map(code => new Option(countryNames[code] || code, code)));
    regionPicker.value = region;
    regionPicker.disabled = Boolean(country);
    regionPicker.addEventListener('change', () => {
      pickedRegions.set(card.cardType,regionPicker.value);
      renderMarket();
    });
    const formats = document.createElement('div');
    formats.className = 'card-formats';

    for (const [format, label] of [['physical', 'Physical card'], ['ecode', 'E-code']]) {
      const rate = unitRate(card, region, format);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'format-option';
      const title = document.createElement('span');
      title.textContent = label;
      const value = document.createElement('strong');
      value.textContent = rate > 0 ? money.format(rate) + '/' + currencies[region] + ' · Sell' : card.estimates?.[region]?.[format]
        ? money.format(card.estimates[region][format].rate) + '/' + currencies[region] + ' est. at ' + card.estimates[region][format].amount + ' ' + currencies[region]
        : 'Check amount →';
      button.append(title, value);
      button.setAttribute('aria-label', name.textContent + ' ' + label + ', ' + value.textContent);
      button.addEventListener('click', () => {
        if (rate > 0) return selectCard(card.cardType, region, format);
        calculator.cardType.value = card.cardType;
        calculator.format.value = format;
        calculator.amount.value = card.estimates?.[region]?.[format]?.amount || 25;
        updateCalculatorRegions(region);
        navigate('calculator');
        calculator.amount.focus();
      });
      formats.append(button);
    }
    item.append(tile, meta, regionPicker, formats);
    return item;
  }));
}

async function refreshMarket() {
  const [catalog, pricing] = await Promise.all([api('/rates/catalog'), api('/rates')]);
  browseCards = catalog.cards;
  currencies = catalog.currencies;
  countryNames = catalog.countries || { US: 'United States', UK: 'United Kingdom', CA: 'Canada' };
  const regionFilter = $('region-filter');
  const previousRegion = regionFilter.value;
  const countryOptions = [...new Set(browseCards.flatMap(card => card.regions))];
  regionFilter.replaceChildren(new Option('All regions', ''), ...countryOptions.map(region =>
    new Option(countryNames[region] || region, region)));
  if (countryOptions.includes(previousRegion)) regionFilter.value = previousRegion;
  rates = pricing.rates;
  marketMessage = rates.some(card => card.regions.some(region =>
    ['physical', 'ecode'].some(format => unitRate(card, region, format) > 0)))
    ? 'Choose a country to see its published rates.'
    : 'Estimates only. Selling opens when Fliqo publishes a payout.';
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

function setAvatar(user) {
  $('greeting').textContent = 'Hello ' + user.fullName.trim().split(/\s+/)[0] + '!';
  for(const id of ['profile-initial','settings-nav']){
    const photo = new Image();
    photo.src = '/assets/portraits/' + (user.avatar || 'initial') + '.png';
    photo.alt = '';
    $(id).replaceChildren(photo);
  }
}

async function refreshSettings(verifiedProfile) {
  const session = token;
  const [profile, banks, saved] = await Promise.all([
    verifiedProfile || api('/auth/me', undefined, true),
    api('/wallet/banks', undefined, true),
    api('/wallet/bank-accounts', undefined, true)
  ]);
  if (session !== token) return;
  const fields = $('profile-form').elements;
  fields.fullName.value = profile.user.fullName || '';
  fields.email.value = profile.user.email || '';
  fields.phone.value = profile.user.phone || '';
  $('profile-name').textContent = profile.user.fullName || 'Your account';
  fields.avatar.value = profile.user.avatar || 'initial';
  setAvatar(profile.user);
  $('profile-phone').textContent = profile.user.phone || '';
  const channel = profile.user.verification === 'email' ? 'Email' : 'Phone';
  $('phone-status').textContent = profile.user.isVerified
    ? channel + ' verification complete.'
    : channel + ' verification pending.';
  admin = profile.user.role === 'admin';
  $('admin-nav').hidden = !authenticated || !admin;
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
  const { fullName, email, avatar } = Object.fromEntries(new FormData($('profile-form')));
  const result = await api('/auth/me', { fullName, email, avatar }, true, 'PATCH');
  $('notice').textContent = 'Profile saved.';
  $('profile-name').textContent = result.user.fullName;
  setAvatar(result.user);
  $('profile-form').elements.fullName.value = result.user.fullName;
  $('profile-form').elements.email.value = result.user.email;
});

action($('crypto-convert'), 'submit', async () => {
  const { amount, from, to } = Object.fromEntries(new FormData($('crypto-convert')));
  $('crypto-result').textContent = '';
  const { prices, asOf } = await api('/rates/crypto');
  if (!prices[from] || !prices[to]) throw new Error('A fresh rate is unavailable for this pair.');
  const value = Number(amount) * prices[from] / prices[to];
  if (!Number.isFinite(value) || value <= 0) throw new Error('Enter a valid amount.');
  $('crypto-result').textContent = value.toLocaleString(undefined, { maximumFractionDigits: to === 'NGN' ? 2 : 8 }) +
    ' ' + to + ' · Estimated at ' + new Date(asOf).toLocaleTimeString();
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

let ratePreviewSources = [];
let ratePreviewRequest = 0;
const previewDeduction = $('rate-preview-deduction');

function showRatePreview() {
  const deduction = previewDeduction.valueAsNumber;
  const validDeduction = previewDeduction.validity.valid && Number.isFinite(deduction);
  $('rate-preview-status').textContent = ratePreviewSources.length
    ? ratePreviewSources.map(source => source.name + ' checked ' +
      new Date(source.checkedAt).toLocaleTimeString()).join(' · ')
    : 'Market rates are temporarily unavailable.';
  const container = $('rate-preview-rows');
  const open = new Set([...container.querySelectorAll('details[open]')].map(group => group.dataset.source));
  container.replaceChildren(...ratePreviewSources.map(source => {
    const group = document.createElement('details');
    group.dataset.source = source.name;
    group.open = open.has(source.name) || !container.children.length;
    const title = document.createElement('summary');
    title.textContent = source.name + ' · ' + source.tiers.length + ' pricing tiers';
    const rows = document.createElement('ul');
    for (const tier of source.tiers) {
      const brand = browseCards.find(card => card.cardType === tier.cardType)?.displayName || tier.cardType;
      const format = { physical: 'Physical card', ecode: 'E-code', any: 'Physical or e-code' }[tier.format];
      const amounts = [...(tier.allowedAmounts || []), ...(tier.amountRanges || [])
        .map(range => range.max == null ? range.min + '+' : range.min + '–' + range.max)].join(', ');
      const exclusions = tier.exceptAmounts?.length ? ' except ' + tier.exceptAmounts.join(', ') : '';
      const price = validDeduction
        ? money.format(Math.floor(tier.rate * (100 - deduction)) / 100) + ' draft per unit'
        : money.format(tier.rate) + ' market rate per unit';
      const row = document.createElement('li');
      row.textContent = [brand, countryNames[tier.region] || tier.region, format,
        amounts + exclusions + ' ' + currencies[tier.region], price].join(' · ');
      rows.append(row);
    }
    group.append(title, rows);
    return group;
  }));
}

async function refreshRatePreview() {
  const request = ++ratePreviewRequest;
  try {
    const { sources } = await api('/admin/rate-benchmarks', undefined, true);
    if (request !== ratePreviewRequest) return;
    ratePreviewSources = sources;
  } catch {
    if (request !== ratePreviewRequest) return;
    ratePreviewSources = [];
  }
  showRatePreview();
}

previewDeduction.addEventListener('input', showRatePreview);
setInterval(() => {
  if (admin && !document.hidden && !$('operator').hidden) void refreshRatePreview();
}, 60000);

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

action($('bulk-rate-editor'), 'submit', async () => {
  const form = $('bulk-rate-editor');
  const result = await api('/rates/catalog/bulk', { csv: form.elements.csv.value }, true);
  form.reset();
  $('notice').textContent = result.count + ' approved rate rows published.';
  await refreshMarket();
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
let benchmarkTimer;
let benchmarkRequest;

function scheduleBenchmark(delay = 0) {
  clearTimeout(benchmarkTimer);
  benchmarkRequest?.abort();
  const output = $('calculator-benchmark');
  const amount = calculator.amount.valueAsNumber;
  if ($('calculator').hidden || document.hidden || !calculator.region.value || !(amount > 0)) {
    output.hidden = true;
    return;
  }
  const fields = new URLSearchParams({
    cardType: calculator.cardType.value, region: calculator.region.value,
    subType: calculator.format.value, denomination: amount
  });
  benchmarkTimer = setTimeout(async () => {
    const request = new AbortController();
    benchmarkRequest = request;
    let label = 'Market estimate temporarily unavailable.';
    try {
      const response = await fetch('/api/rates/benchmark?' + fields, { signal: request.signal });
      if (response.ok) {
        const data = await response.json();
        if (data.status === 'quoted') {
          label = data.source + ' market estimate · ' + money.format(data.quote.nairaAmount) +
            ' · Checked ' + new Date(data.checkedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
        } else if (data.status === 'no_match') {
          label = 'No matching market estimate for this card.';
        }
      }
    } catch {
      if (request.signal.aborted) return;
    }
    if (request.signal.aborted || $('calculator').hidden) return;
    if (output.textContent !== label) output.textContent = label;
    output.hidden = false;
  }, delay);
}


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
    Number.isSafeInteger(total) && total > 0 ? 'Estimated Fliqo wallet credit · ' + money.format(total) :
    'Enter a valid card amount to see your estimate.';
  $('calculator-benchmark').hidden = true;
  scheduleBenchmark(300);
}

document.addEventListener('visibilitychange', () => scheduleBenchmark());
setInterval(() => scheduleBenchmark(), 60000);

$('calculator-form').addEventListener('submit', event => event.preventDefault());
calculator.cardType.addEventListener('change', () => updateCalculatorRegions());
calculator.region.addEventListener('change', updateCalculator);
calculator.format.addEventListener('change', updateCalculator);
calculator.amount.addEventListener('input', updateCalculator);

const suggestedAmounts = [10, 25, 50, 100, 250, 500, 1000];
const amountLabel = new Intl.NumberFormat('en-NG');
for (const [id, field] of [
  ['trade-amount-options', trade.denomination],
  ['calculator-amount-options', calculator.amount]
]) {
  $(id).replaceChildren(...suggestedAmounts.map(amount => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = amountLabel.format(amount);
    button.addEventListener('click', () => {
      field.value = amount;
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    return button;
  }));
}

const panels = [...document.querySelectorAll('[data-panel]')];
const screens = [...document.querySelectorAll('[data-screen]')];
const navLinks = [...document.querySelectorAll('.app-nav [data-route]')];
const titles = {
  wallet: 'Wallet', sell: 'Sell a card', activity: 'Activity', settings: 'Settings',
  notifications: 'Notifications', rewards: 'Rewards', help: 'Support', admin: 'Admin',
  crypto: 'Crypto', banking: 'Withdraw to bank', more: 'More tools', profile: 'Profile', security: 'Security',
  identity: 'Identity verification', display: 'Display & accessibility'
};

function updateNavigation() {
  document.querySelector('.app-nav').hidden = !authenticated;
  for (const id of ['sell-nav', 'activity-nav', 'more-nav', 'settings-nav', 'notification-nav', 'logout']) {
    $(id).hidden = !authenticated;
  }
  $('notification-nav').hidden = !authenticated;
  $('admin-nav').hidden = !authenticated || !admin;
  document.body.classList.toggle('signed-in', authenticated);
}

function showScreen() {
  const requested = location.hash.slice(1);
  const publicScreen = ['market', 'calculator', 'guest'].includes(requested);
  let route = publicScreen || Object.prototype.hasOwnProperty.call(titles, requested) ? requested : token ? 'wallet' : 'guest';
  $('account-gate').hidden = authenticated || !requested || requested === 'guest';
  if (!authenticated) route = 'guest';
  if (authenticated && route === 'guest') route = 'wallet';
  if (route === 'admin' && !admin) route = 'more';

  const accountScreen = Object.prototype.hasOwnProperty.call(titles, route);
  $('account').hidden = !accountScreen;
  screens.forEach(screen => { screen.hidden = screen.dataset.screen !== route; });
  panels.forEach(panel => { panel.hidden = panel.dataset.panel !== route; });
  if (accountScreen) $('view-title').textContent = titles[route];
  document.body.dataset.view = route;
  const active = ['help','admin','rewards'].includes(route) ? 'more' : ['calculator','banking','crypto'].includes(route) ? 'wallet' : route;
  navLinks.forEach(link => {
    if (link.dataset.route === active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  if (route === 'calculator') updateCalculator();
  else {
    clearTimeout(benchmarkTimer);
    benchmarkRequest?.abort();
  }
  return route;
}

async function refreshScreen(route) {
  try {
    if(route==='banking') await refreshAccount();
    if(route==='crypto') await cryptoPage();
    if(route==='admin' && admin) await showOrders(true);
    if (route === 'notifications') await refreshNotifications();
    if (route === 'help') await refreshTickets();
    if (route === 'admin' && admin) await Promise.all([refreshReviews(), refreshInbox(), refreshRatePreview()]);
    if (route === 'identity') {
      const status = await api('/cards/kyc', undefined, true);
      $('identity-status').textContent = status.status === 'verified' ? 'Identity verified' : 'Identity status · ' + status.status;
    }
    if (route === 'rewards') {
      const rewards = await api('/referrals/my', undefined, true);
      $('reward-total').textContent = money.format(rewards.earnings) + ' earned · ' + rewards.count + ' verified referrals';
      $('referral-link').value = new URL(rewards.referralPath, location.origin).href;
    }
  } catch (error) {
    $('notice').textContent = error.message;
  }
}

function navigate(route) {
  if (location.hash !== '#' + route) history.pushState(null, '', '#' + route);
  refreshScreen(showScreen());
  window.scrollTo(0, 0);
}

document.querySelectorAll('[data-route]').forEach(link => link.addEventListener('click', event => {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  navigate(link.dataset.route);
}));
window.addEventListener('hashchange', () => refreshScreen(showScreen()));

const iconPaths = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  calculator: '<rect x="5" y="2.5" width="14" height="19" rx="3"/><path d="M8 7h8M8 12h1m6 0h1m-8 5h1m6 0h1"/>',
  person: '<circle cx="12" cy="8" r="3.5"/><path d="M4.5 21v-2a5 5 0 0 1 5-5h5a5 5 0 0 1 5 5v2"/>',
  wallet: '<path d="M20 8V6a2 2 0 0 0-2-2H6a3 3 0 0 0 0 6h14a1 1 0 0 1 1 1v7a2 2 0 0 1-2 2H6a3 3 0 0 1-3-3V7"/><path d="M21 13h-5a2 2 0 1 0 0 4h5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  activity: '<path d="M6 7h14m-14 5h14m-14 5h14M3 7h.1M3 12h.1M3 17h.1"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M4 9l2 1v4l-2 1 2 3 2-1 3 2v2h3v-2l3-2 2 1 2-3-2-1v-4l2-1-2-3-2 1-3-2V3h-3v2L8 7 6 6z"/>',
  gift: '<rect x="4" y="11" width="16" height="10" rx="1"/><path d="M12 21V7M3 7h18v4H3zM12 7H8.5a2 2 0 1 1 2-2zm0 0h3.5a2 2 0 1 0-2-2z"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0"/>',
  help: '<path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l1.5-4A8.5 8.5 0 1 1 21 11.5Z"/><path d="M9 11h6m-6 4h4"/>',
  shield: '<path d="m12 3 8 3v6c0 5-4 8-8 10-4-2-8-5-8-10V6z"/><path d="m8 12 3 3 5-6"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5"/>',
  logout: '<path d="M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5m4-13 5 5-5 5m-6-5h11"/>',
  eye: '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z"/><circle cx="12" cy="12" r="2.5"/>',
  'eye-off': '<path d="m3 3 18 18M10 6a12 12 0 0 1 12 6 13 13 0 0 1-3 3m-3 2a12 12 0 0 1-14-5 13 13 0 0 1 4-4"/>',
  moon: '<path d="M20.8 14A9 9 0 0 1 10 3.2 9 9 0 1 0 20.8 14Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
  bank: '<path d="m3 9 9-5 9 5H3zm2 2v7m5-7v7m4-7v7m5-7v7M3 20h18"/>',
  card: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 10h18m-14 5h3"/>'
};

function setIcon(element, name) {
  element.querySelector('.app-icon')?.remove();
  element.insertAdjacentHTML('afterbegin',
    '<svg class="app-icon" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    iconPaths[name] + '</svg>');
}

document.querySelectorAll('[data-icon]').forEach(element => setIcon(element, element.dataset.icon));

const systemTheme = matchMedia('(prefers-color-scheme: dark)');
const appearance = $('appearance');
appearance.value = readPreference('localStorage', 'fliqo-theme') || 'system';

function applyTheme() {
  const dark = appearance.value === 'dark' || (appearance.value === 'system' && systemTheme.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('theme-toggle').setAttribute('aria-pressed', String(dark));
  $('theme-toggle').setAttribute('aria-label', dark ? 'Light mode' : 'Dark mode');
  setIcon($('theme-toggle'), dark ? 'sun' : 'moon');
}
function saveTheme(theme) {
  appearance.value = theme;
  writePreference('localStorage', 'fliqo-theme', theme);
  applyTheme();
}
applyTheme();
systemTheme.addEventListener?.('change', applyTheme);
appearance.addEventListener('change', () => saveTheme(appearance.value));
$('theme-toggle').addEventListener('click', () => {
  saveTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
});
$('settings-logout').addEventListener('click', showGuest);
$('security-logout').addEventListener('click', showGuest);
action($('trade-pin-form'), 'submit', async () => {
  const form = $('trade-pin-form');
  const result = await api('/auth/trade-pin', Object.fromEntries(new FormData(form)), true);
  form.reset();
  $('notice').textContent = result.message;
});
action($('change-password'), 'submit', async () => {
  const form = $('change-password');
  const { currentPassword, newPassword, confirmation } = Object.fromEntries(new FormData(form));
  if (newPassword !== confirmation) throw new Error('Your new passwords do not match.');
  const session = token;
  const result = await api('/auth/password', { currentPassword, newPassword }, true);
  if (session !== token) return;
  token = result.token;
  writePreference('sessionStorage', 'fliqo-token', token);
  form.reset();
  $('notice').textContent = result.message;
});
$('refresh-notifications').addEventListener('click', () => void refreshNotifications());
$('read-notifications').addEventListener('click', async () => {
  const session = token;
  const button = $('read-notifications');
  button.disabled = true;
  try {
    await api('/notifications/read', { asOf: notificationsAsOf }, true);
    if (session === token) await refreshNotifications();
  } catch (error) {
    if (session !== token) return;
    button.disabled = false;
    $('notice').textContent = error.message;
  }
});
setInterval(() => {
  if (!document.hidden && authenticated)
    void refreshNotifications();
}, 90000);

const closeProfile = $('close-profile');
$('request-deletion').onclick = () => {
  $('delete-error').textContent = '';
  closeProfile.showModal();
};
$('keep-profile').onclick = () => closeProfile.close();
closeProfile.onclose = () => $('delete-form').reset();
action($('delete-form'), 'submit', async () => {
  try {
    await api('/auth/me', Object.fromEntries(new FormData($('delete-form'))), true, 'DELETE');
    closeProfile.close();
    showGuest();
    $('notice').textContent = 'Your profile has been deleted.';
  } catch (error) {
    $('delete-error').textContent = error.message;
  }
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
refreshMarket().then(() => {
  if (location.hash !== '#sell') return;
  const card = browseCards.find(item => item.cardType === entry.get('cardType'));
  const region = entry.get('region');
  const format = entry.get('subType');
  const amount = Number(entry.get('denomination'));
  if (!card?.regions.includes(region) || !['physical', 'ecode'].includes(format) ||
      !Number.isFinite(amount) || amount <= 0) return;

  trade.cardType.value = card.cardType;
  trade.cardSubType.value = format;
  trade.denomination.value = amount;
  updateRegions(region);
  updateEvidence();
  const cleanUrl = new URL(location.href);
  for (const field of ['cardType', 'region', 'subType', 'denomination']) cleanUrl.searchParams.delete(field);
  history.replaceState(null, '', cleanUrl);
}).catch(() => {
  marketMessage = 'The card market is temporarily unavailable.';
  renderMarket();
});
$('balance-toggle').addEventListener('click', () => {
  balanceHidden = !balanceHidden;
  renderBalance();
});
updateNavigation();
showScreen();
if (token) {
  api('/auth/me', undefined, true).then(async profile => {
    authenticated = true;
    updateNavigation();
    showScreen();
    await Promise.all([refreshAccount(), refreshSettings(profile)]);
    await refreshScreen(showScreen());
  }).catch(error => {
    $('notice').textContent = error.message;
  });
}
