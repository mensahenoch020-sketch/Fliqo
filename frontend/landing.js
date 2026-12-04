const appRoutes = new Set([
  '#guest', '#wallet', '#market', '#calculator', '#sell', '#activity', '#more',
  '#settings', '#profile', '#security', '#identity', '#display', '#notifications',
  '#rewards', '#help', '#admin', '#banking'
]);

const params = new URLSearchParams(location.search);
if (appRoutes.has(location.hash) || params.has('ref')) {
  location.replace('/app' + location.search + location.hash);
} else {
  initPublicQuote();
}

async function initPublicQuote() {
  const form = document.getElementById('public-quote');
  const status = document.getElementById('public-quote-status');
  const submit = document.getElementById('public-quote-submit');
  const continueTrade = document.getElementById('continue-trade');
  const { cardType, region, denomination } = form.elements;
  const countryNames = { US: 'United States', UK: 'United Kingdom', CA: 'Canada' };
  const amount = new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN' });
  let generation = 0;
  let catalog;

  function clearQuote() {
    generation++;
    continueTrade.hidden = true;
    status.textContent = '';
    submit.disabled = !region.value;
  }

  function updateCountry() {
    document.getElementById('public-amount-label').textContent = region.value
      ? 'Amount in ' + catalog.currencies[region.value]
      : 'Card amount';
    clearQuote();
  }

  function updateCard() {
    const previous = region.value;
    const card = catalog.cards.find(item => item.cardType === cardType.value);
    region.replaceChildren(...(card?.regions || []).map(code => new Option(countryNames[code] || code, code)));
    if ([...region.options].some(option => option.value === previous)) region.value = previous;
    updateCountry();
  }

  try {
    const response = await fetch('/api/rates/catalog');
    if (!response.ok) throw new Error('Catalog unavailable.');
    catalog = await response.json();
    cardType.replaceChildren(...catalog.cards.map(card => new Option(card.displayName, card.cardType)));
    cardType.disabled = region.disabled = false;
    updateCard();

    const brands = document.getElementById('public-brands');
    brands.replaceChildren(...catalog.cards.map(card => {
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.href = '#card-rates';
      link.textContent = card.displayName;
      link.addEventListener('click', () => {
        cardType.value = card.cardType;
        updateCard();
      });
      item.append(link);
      return item;
    }));
  } catch {
    status.textContent = 'Rates are temporarily unavailable. Try refreshing the page.';
    return;
  }

  cardType.addEventListener('change', updateCard);
  region.addEventListener('change', updateCountry);
  form.elements.subType.addEventListener('change', clearQuote);
  denomination.addEventListener('input', clearQuote);
  form.querySelectorAll('[data-amount]').forEach(button => {
    button.addEventListener('click', () => {
      denomination.value = button.dataset.amount;
      clearQuote();
    });
  });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    clearQuote();
    const request = generation;
    const fields = new URLSearchParams(new FormData(form));
    submit.disabled = true;
    status.textContent = 'Checking Fliqo rates…';
    try {
      const response = await fetch('/api/rates/calculate?' + fields);
      if (request !== generation) return;
      if (response.status === 400 || response.status === 404) {
        status.textContent = 'No published quote for this selection.';
        return;
      }
      if (!response.ok) throw new Error('Quote unavailable.');
      const quote = await response.json();
      if (request !== generation) return;
      status.textContent = 'Estimated wallet credit · ' + amount.format(quote.nairaAmount);
      continueTrade.href = '/app?' + fields + '#sell';
      continueTrade.hidden = false;
    } catch {
      if (request === generation) status.textContent = 'Could not check the rate. Try again.';
    } finally {
      if (request === generation) submit.disabled = false;
    }
  });
}
