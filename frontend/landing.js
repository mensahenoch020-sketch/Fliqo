const appRoutes = new Set([
  '#guest', '#wallet', '#market', '#calculator', '#sell', '#activity', '#more',
  '#settings', '#profile', '#security', '#identity', '#display', '#notifications',
  '#crypto', '#rewards', '#help', '#admin', '#banking'
]);

const params = new URLSearchParams(location.search);
if (appRoutes.has(location.hash) || params.has('ref')) {
  location.replace('/app' + location.search + location.hash);
} else {
  initPublicQuote();
  const motion = document.querySelector('.motion-control');
  motion.addEventListener('click', () => {
    const paused = motion.getAttribute('aria-pressed') !== 'true';
    motion.setAttribute('aria-pressed', String(paused));
    document.querySelector('.ribbon').classList.toggle('paused',paused);
    motion.textContent=paused?'Resume animation':'Pause animation';
    motion.parentElement.classList.toggle('motion-paused', paused);
  });
}

async function initPublicQuote() {
  const form = document.getElementById('public-quote');
  const status = document.getElementById('public-quote-status');
  const submit = document.getElementById('public-quote-submit');
  const continueTrade = document.getElementById('continue-trade');
  const { cardType, region, denomination } = form.elements;
  let countryNames;
  const amount = new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN' });
  let generation = 0;
  let catalog;

  function clearQuote() {
    generation++;
    continueTrade.hidden = true;
    status.textContent = 'Choose a card, format, and amount to check the rate.';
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
    countryNames = catalog.countries || {};
    cardType.replaceChildren(...catalog.cards.map(card => new Option(card.displayName, card.cardType)));
    cardType.disabled = region.disabled = false;
    if (catalog.cards.some(card => card.cardType === 'iTunes')) cardType.value = 'iTunes';
    updateCard();

    function brandLink(card) {
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.href = '#card-rates';
      if (card.photo) {
        const image = document.createElement('img');
        image.src = card.photo;
        image.alt = '';
        image.loading = 'lazy';
        link.append(image);
      }
      const label = document.createElement('span');
      label.textContent = card.displayName === 'Amazon US' ? 'Amazon' : card.displayName;
      link.append(label);
      link.addEventListener('click', () => {
        cardType.value = card.cardType;
        updateCard();
      });
      item.append(link);
      return item;
    }

    const featured = catalog.cards.slice(0, 10);
    const other = catalog.cards.slice(10);
    document.getElementById('public-brands').replaceChildren(...featured.map(brandLink));
    document.getElementById('secondary-brands').replaceChildren(...other.map(brandLink));
    document.getElementById('other-brands').hidden = !other.length;
    const countries = document.getElementById('public-countries');
    countries.replaceChildren(...Object.entries(countryNames).map(([code, name]) => {
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.href = '#card-rates';
      link.textContent = name + ' · ' + catalog.currencies[code];
      link.addEventListener('click', () => {
        const card = catalog.cards.find(item => item.cardType === cardType.value && item.regions.includes(code)) ||
          catalog.cards.find(item => item.regions.includes(code));
        if (!card) return;
        cardType.value = card.cardType;
        updateCard();
        region.value = code;
        updateCountry();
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
    status.textContent = 'Checking rates…';
    try {
      const lookup = async endpoint => {
        try {
          const response = await fetch('/api/rates/' + endpoint + '?' + fields, {
            signal: AbortSignal.timeout(4500)
          });
          return { code: response.status, data: response.ok ? await response.json() : null };
        } catch {
          return { code: 0, data: null };
        }
      };
      const [payout, benchmark] = await Promise.all([lookup('calculate'), lookup('benchmark')]);
      if (request !== generation) return;
      if (payout.data?.success) {
        status.textContent = 'Estimated Fliqo wallet credit · ' + amount.format(payout.data.nairaAmount);
        continueTrade.href = '/app?' + fields + '#sell';
        continueTrade.hidden = false;
      } else if (benchmark.data?.status === 'quoted') {
        status.textContent = 'Market estimate · ' +
          amount.format(benchmark.data.quote.nairaAmount) + '. Fliqo payout unavailable.';
      } else if ([400, 404].includes(payout.code) && benchmark.data?.status === 'no_match') {
        status.textContent = 'No rate for this selection.';
      } else {
        status.textContent = 'No quote available right now. Try a different card or check again later.';
      }
    } catch {
      if (request === generation) status.textContent = 'Could not check the rate. Try again.';
    } finally {
      if (request === generation) submit.disabled = false;
    }
  });
}
