const express = require('express');
const router = express.Router();
const { protect, adminOnly } = require('../middleware/auth');
const Rate = require('../models/Rate');
const defaults = require('../services/card-catalog');
const { currentBenchmark } = require('../services/card-benchmarks');
const { countries, currencies, priceTrade } = require('../services/card-pricing');

router.get('/catalog', (req, res) => {
  res.json({ cards: defaults.map(({ cardType, displayName, category, regions, photo }) => ({
    cardType, displayName, category, regions, photo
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

router.put('/catalog/:cardType', protect, adminOnly, async (req, res) => {
  const card = defaults.find(item => item.cardType === req.params.cardType);
  const { region, physical, ecode } = req.body;
  if (!card || !card.regions.includes(region) ||
      ![physical, ecode].every(rate => Number.isFinite(rate) && rate >= 0 && rate <= 100000)) {
    return res.status(400).json({ success: false, message: 'Choose a valid card and region and enter two valid rates.' });
  }
  try {
    const { cardType, displayName, category, regions, isFeatured, sortOrder } = card;
    const fields = { isActive: true };
    if (region === 'US') fields.rates = { physical, ecode };
    else fields['regionalRates.' + region] = { physical, ecode };
    const rate = await Rate.findOneAndUpdate({ cardType }, {
      $set: fields,
      $addToSet: { regions: { $each: regions } },
      $setOnInsert: { cardType, displayName, category, isFeatured, sortOrder }
    }, { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: false });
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
