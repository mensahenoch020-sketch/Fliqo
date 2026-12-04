const catalog = require('./card-catalog');
const { currencies } = require('./card-pricing');

const source = 'https://carder.ng/rates/gift-cards';
const refreshInterval = 5 * 60 * 1000;
const maxAge = 15 * 60 * 1000;
const aliases = {
  'Apple / iTunes': 'iTunes', 'American Express': 'Amex',
  'Google Play': 'GooglePlay', 'Best Buy': 'BestBuy', 'Foot Locker': 'FootLocker',
  'Razer Gold': 'RazerGold', Vanilla: 'VanillaVisa'
};
let snapshot;
let failure;

function parseCarderPage(page) {
  const chunks = [...page.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)];
  const payload = chunks.map(match => JSON.parse(match[1])).join('');
  const line = payload.split('\n').find(row => row.includes('"brands":[{') && row.includes('"variants":[{'));
  if (!line) throw new Error('Carder quote data is missing.');

  const tree = JSON.parse(line.slice(line.indexOf(':') + 1));
  const brandList = tree.find(node => node?.[3]?.children?.[3]?.brands)?.[3].children[3].brands;
  if (!Array.isArray(brandList)) throw new Error('Carder brands are missing.');

  const quotes = [];
  for (const brand of brandList) {
    const card = catalog.find(item => item.cardType === (aliases[brand.name] || brand.name));
    if (!card) continue;
    for (const variant of brand.variants) {
      const region = variant.country === 'GB' ? 'UK' : variant.country;
      const format = { PHYSICAL: 'physical', ECODE: 'ecode', ANY: 'any' }[variant.form];
      // A generic selector cannot identify receipt, card orientation, or BIN variants.
      if (!card.regions.includes(region) || variant.currency !== currencies[region] ||
          !format || variant.kindLabel || !Number.isFinite(variant.rate) || variant.rate <= 0) continue;
      quotes.push({
        cardType: card.cardType, region, format, rate: variant.rate,
        allowedAmounts: variant.allowedAmounts,
        amountRanges: variant.amountRanges,
        exceptAmounts: variant.exceptAmounts
      });
    }
  }
  if (!quotes.length) throw new Error('Carder returned no matching quotes.');
  return quotes;
}

function findBenchmark(quotes, cardType, region, format, amount) {
  if (!['physical', 'ecode'].includes(format) || !Number.isFinite(amount) || amount <= 0) return null;
  const matches = quotes.filter(quote =>
    quote.cardType === cardType && quote.region === region &&
    (quote.format === format || quote.format === 'any') &&
    !quote.exceptAmounts?.includes(amount) &&
    (quote.allowedAmounts?.includes(amount) ||
      quote.amountRanges?.some(range => amount >= range.min && (range.max === null || amount <= range.max))));
  const exact = matches.filter(quote => quote.format === format);
  const rate = new Set((exact.length ? exact : matches).map(quote => quote.rate));
  if (rate.size !== 1) return null;
  const [ratePerUnit] = rate;
  const nairaAmount = Math.round(amount * ratePerUnit);
  return Number.isSafeInteger(nairaAmount) && nairaAmount > 0
    ? { ratePerUnit, nairaAmount, currency: currencies[region] }
    : null;
}

async function refresh() {
  try {
    failure = 'source_unreachable';
    const response = await fetch(source, {
      headers: { Accept: 'text/html' },
      signal: AbortSignal.timeout(12000)
    });
    if (!response.ok) {
      failure = 'source_http_' + response.status;
      throw new Error('Carder HTTP ' + response.status);
    }
    const page = await response.text();
    failure = 'source_data_unavailable';
    const quotes = parseCarderPage(page);
    snapshot = { quotes, checkedAt: Date.now() };
    failure = undefined;
  } catch (error) {
    console.warn('Carder benchmark refresh failed:', failure, error.cause?.code || error.name);
  }
}

function startBenchmarks() {
  void refresh();
  setInterval(refresh, refreshInterval).unref();
}

function currentBenchmark(cardType, region, format, amount) {
  if (!snapshot || Date.now() - snapshot.checkedAt > maxAge) return { status: 'unavailable', reason: failure };
  const quote = findBenchmark(snapshot.quotes, cardType, region, format, amount);
  return { status: quote ? 'quoted' : 'no_match', quote, checkedAt: new Date(snapshot.checkedAt) };
}

module.exports = { startBenchmarks, currentBenchmark, parseCarderPage, findBenchmark };
