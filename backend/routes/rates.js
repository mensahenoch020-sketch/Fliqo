const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const { protect, adminOnly } = require('../middleware/auth');
const Rate = require('../models/Rate');
const defaults = require('../services/card-catalog');
const { currentBenchmark } = require('../services/card-benchmarks');
const { countries, currencies, priceTrade } = require('../services/card-pricing');

let cryptoSnapshot;
let pendingPrices;
async function fetchPrices() {
  const response = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,tether&vs_currencies=ngn&include_last_updated_at=true', { signal: AbortSignal.timeout(6000) });
  if (!response.ok) throw new Error();
  const data = await response.json();
  const prices = { NGN: 1 };
  let asOf = Date.now();
  for (const [symbol, id] of Object.entries({ BTC: 'bitcoin', ETH: 'ethereum', USDT: 'tether' })) {
    const quote = data[id];
    if (!Number.isFinite(quote?.ngn) || quote.ngn <= 0 || !Number.isFinite(quote.last_updated_at)) throw new Error();
    prices[symbol] = quote.ngn;
    asOf = Math.min(asOf, quote.last_updated_at * 1000);
  }
  if (Date.now() - asOf > 300000) throw new Error();
  return { prices, asOf, fetched: Date.now() };
}
router.get('/crypto', async (req, res) => {
  try {
    if (!cryptoSnapshot || Date.now() - cryptoSnapshot.fetched > 60000) {
      pendingPrices ||= fetchPrices().finally(() => { pendingPrices = null; });
      cryptoSnapshot = await pendingPrices;
    }
    res.json(cryptoSnapshot);
  } catch {
    res.status(503).json({ message: 'Crypto prices are temporarily unavailable.' });
  }
});

router.get('/catalog', (req, res) => {
  res.json({ cards: defaults.map(({ cardType, displayName, category, regions, photo }) => ({
    cardType, displayName, category, regions, photo,
    estimates: Object.fromEntries(regions.map(region => [region, Object.fromEntries(
      ['physical', 'ecode'].map(format => [format, currentBenchmark(cardType, region, format, 25).quote?.ratePerUnit || null])
    )]))
  })), countries, currencies });
});

// GET /api/rates  (public)
router.get('/', async (req, res) => {
  try {
    const rates = await Rate.find({ isActive: true }).sort({ isFeatured: -1, sortOrder: 1 }).select('-lastUpdatedBy');
    res.json({ success: true, rates, updatedAt: new Date() });
  } catch (e) { res.status(500).json({ success: false, message: 'Server error.' }); }
});

router.get('/benchmark', (req, res) => {
  const { cardType, region, subType, denomination } = req.query;
  const card = defaults.find(item => item.cardType === cardType);
  const amount = typeof denomination === 'string' ? Number(denomination) : NaN;
  if (!card?.regions.includes(region) || !['physical', 'ecode'].includes(subType) ||
      !Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({ status: 'invalid' });
  }
  res.json(currentBenchmark(cardType, region, subType, amount));
});

// GET /api/rates/calculate?cardType=Amazon&denomination=100&subType=physical
router.get('/calculate', async (req, res) => {
  try {
    const { cardType, denomination, subType = 'physical', region = 'US' } = req.query;
    if (typeof cardType !== 'string')
      return res.status(400).json({ success: false, message: 'Choose a card.' });
    const rate = await Rate.findOne({ cardType, isActive: true });
    if (!rate) return res.status(404).json({ success: false, message: 'Card not found.' });
    const quote = priceTrade(rate, region, subType, denomination);
    if (!quote) return res.status(400).json({ success: false, message: 'No quote is available for that region, format or amount.' });
    res.json({ success: true, cardType, ...quote, ratePerDollar: quote.ratePerUnit });
  } catch (e) { res.status(500).json({ success: false, message: 'Server error.' }); }
});

function validRateEntry(card, region, physical, ecode) {
  return card?.regions.includes(region) &&
    [physical, ecode].every(rate => Number.isFinite(rate) && rate >= 0 && rate <= 100000);
}

function catalogRateUpdate(card, region, physical, ecode, adminId) {
  const { cardType, displayName, category, regions, isFeatured, sortOrder } = card;
  const fields = { isActive: true, lastUpdatedBy: adminId };
  const prices = { physical, ecode };
  if (region === 'US') fields.rates = prices;
  else fields['regionalRates.' + region] = prices;

  return {
    $set: fields,
    $addToSet: { regions: { $each: regions } },
    $setOnInsert: { cardType, displayName, category, isFeatured, sortOrder }
  };
}

router.post('/catalog/bulk', protect, adminOnly, async (req, res, next) => {
  const { csv } = req.body;
  if (typeof csv !== 'string' || csv.length > 12000) {
    return res.status(400).json({ message: 'Paste a CSV with up to 100 rate rows.' });
  }
  const lines = csv.trim().split(/\r?\n/);
  if (lines.shift() !== 'cardType,region,physical,ecode' || !lines.length || lines.length > 100) {
    return res.status(400).json({ message: 'Use the header cardType,region,physical,ecode followed by 1 to 100 rate rows.' });
  }

  const seen = new Set();
  const operations = [];
  for (const [index, line] of lines.entries()) {
    const columns = line.split(',').map(value => value.trim());
    const [type, region, physical, ecode] = columns;
    const card = defaults.find(item => item.cardType === type);
    const key = type + ':' + region;
    if (columns.length !== 4 || ![physical, ecode].every(value => /^\d+(?:\.\d{1,2})?$/.test(value)) ||
        !validRateEntry(card, region, Number(physical), Number(ecode)) || seen.has(key)) {
      return res.status(400).json({ message: 'Check the card, region, rates and duplicates on CSV line ' + (index + 2) + '.' });
    }
    seen.add(key);
    operations.push({ updateOne: {
      filter: { cardType: type },
      update: catalogRateUpdate(card, region, Number(physical), Number(ecode), req.user._id),
      upsert: true
    } });
  }

  try {
    await mongoose.connection.transaction(session => Rate.bulkWrite(operations, { session, ordered: true }));
    res.json({ success: true, count: operations.length });
  } catch (error) {
    next(error);
  }
});

router.put('/catalog/:cardType', protect, adminOnly, async (req, res) => {
  const card = defaults.find(item => item.cardType === req.params.cardType);
  const { region, physical, ecode } = req.body;
  if (!validRateEntry(card, region, physical, ecode)) {
    return res.status(400).json({ success: false, message: 'Choose a valid card and region and enter two valid rates.' });
  }
  try {
    const rate = await Rate.findOneAndUpdate({ cardType: card.cardType },
      catalogRateUpdate(card, region, physical, ecode, req.user._id),
      { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: false });
    res.json({ success: true, rate });
  } catch {
    res.status(500).json({ success: false, message: 'Rate could not be saved.' });
  }
});

// PUT /api/rates/:id  (admin only)
router.put('/:id', protect, adminOnly, async (req, res) => {
  try {
    const rate = await Rate.findByIdAndUpdate(req.params.id, { ...req.body, lastUpdatedBy: req.user._id }, { new: true });
    if (!rate) return res.status(404).json({ success: false, message: 'Rate not found.' });
    res.json({ success: true, rate });
  } catch (e) { res.status(500).json({ success: false, message: 'Server error.' }); }
});

// POST /api/rates/seed  (admin only — run once to populate rates)
router.post('/seed', protect, adminOnly, async (req, res) => {
  try {
    await Rate.bulkWrite(defaults.map(rate => ({
      updateOne: {
        filter: { cardType: rate.cardType },
        update: { $setOnInsert: rate },
        upsert: true
      }
    })));
    res.json({ success: true, message: `${defaults.length} default rates checked.` });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

module.exports = router;
