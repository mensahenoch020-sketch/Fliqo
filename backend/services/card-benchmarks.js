const catalog = require('./card-catalog');
const { currencies } = require('./card-pricing');

const { parsePrestmitPage } = require('./prestmit-benchmarks');

const sources = [
  { name: 'Carder', url: 'https://carder.ng/rates/gift-cards', parse: parseCarderPage },
  { name: 'Prestmit', url: 'https://prestmit.io/rates', parse: parsePrestmitPage }
];
const refreshInterval = 5 * 60 * 1000;
const maxAge = 15 * 60 * 1000;
const aliases = {
  'Apple / iTunes': 'iTunes', 'American Express': 'Amex',
  'Google Play': 'GooglePlay', 'Best Buy': 'BestBuy', 'Foot Locker': 'FootLocker',
  'Razer Gold': 'RazerGold', Vanilla: 'VanillaVisa'
};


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

async function refresh(source) {
  try {
    const response = await fetch(source.url, {
      headers: { Accept: 'text/html' },
      signal: AbortSignal.timeout(12000)
    });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    source.snapshot = { quotes: source.parse(await response.text()), checkedAt: Date.now() };
  } catch (error) {
    console.warn(source.name + ' benchmark refresh failed:', error.message);
  }
}

function startBenchmarks() {
  const poll = () => Promise.all(sources.map(refresh));
  void poll();
  setInterval(poll, refreshInterval).unref();
}

function freshBenchmarks() {
  return sources.filter(({ snapshot }) => snapshot && Date.now() - snapshot.checkedAt <= maxAge);
}

function benchmarkSources() {
  return freshBenchmarks().map(({ name, snapshot }) => ({
    name, checkedAt: new Date(snapshot.checkedAt), tiers: snapshot.quotes
  }));
}

function currentBenchmark(cardType, region, format, amount) {
  const fresh = freshBenchmarks();
  for (const { name, snapshot } of fresh) {
    const quote = findBenchmark(snapshot.quotes, cardType, region, format, amount);
    if (quote) return { status: 'quoted', source: name, quote, checkedAt: new Date(snapshot.checkedAt) };
  }
  return { status: fresh.length ? 'no_match' : 'unavailable' };
}

module.exports = { startBenchmarks, currentBenchmark, parseCarderPage, findBenchmark, benchmarkSources };
