const createForActiveUser = require('../services/create-for-active-user');
const mongoose = require('mongoose');
const express = require('express');
const router = express.Router();
const { matchesCardImage } = require('../services/card-image');
const multer = require('multer');
const { protect } = require('../middleware/auth');
const Trade = require('../models/Trade');
const { priceTrade } = require('../services/card-pricing');
const Rate = require('../models/Rate');

const User = require('../models/User');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const tradeLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 10, skipSuccessfulRequests: true,
  keyGenerator: req => String(req.user._id), message: { message: 'Too many attempts. Try again in 15 minutes.' } });

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { files: 1, fields: 8, fieldSize: 4096, fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) cb(null, true);
    else cb(Object.assign(new Error('Use a JPEG, PNG or WebP image.'), { status: 400 }), false);
  }
});

// POST /api/trades/submit
router.post('/submit', protect, tradeLimiter, upload.single('cardImage'), async (req, res) => {
  try {
    const { cardType, cardSubType = 'physical', cardRegion = 'US', cardCode } = req.body;
    const denomination = Number(req.body.denomination);
    if (typeof cardType !== 'string' || !Number.isFinite(denomination) || denomination <= 0)
      return res.status(400).json({ success: false, message: 'cardType and denomination required.' });

    const owner = await User.findById(req.user._id).select('+tradePinHash');
    if (!owner?.isActive) return res.sendStatus(403);
    if (owner.tradePinHash && (typeof req.body.pin !== 'string' || !/^\d{6}$/.test(req.body.pin) ||
        !(await bcrypt.compare(req.body.pin, owner.tradePinHash))))
      return res.status(403).json({ message: 'Enter your six-digit trade PIN.' });

    const rateDoc = await Rate.findOne({ cardType, isActive: true });
    if (!rateDoc)
      return res.status(400).json({ success: false, message: 'Card type not supported.' });

    if (!rateDoc.regions.includes(cardRegion) || !['physical', 'ecode'].includes(cardSubType))
      return res.status(400).json({ success: false, message: 'Card region or format is unsupported.' });
    if (cardSubType === 'physical' ? !req.file : typeof cardCode !== 'string' || !cardCode.trim())
      return res.status(400).json({ success: false, message: 'Provide a card image or e-code for the selected format.' });

    if (req.file && (cardSubType !== 'physical' || !matchesCardImage(req.file.buffer, req.file.mimetype)))
      return res.status(400).json({ message: 'Upload a JPEG, PNG or WebP photo for a physical card.' });

    const quote = priceTrade(rateDoc, cardRegion, cardSubType, denomination);
    if (!quote)
      return res.status(400).json({ success: false, message: 'No quote is available for that region, format or amount.' });
    const { nairaAmount, ratePerUnit: ratePerDollar } = quote;

    let cardImageUrl = null;
    if (req.file) {
      cardImageUrl = `data:${req.file.mimetype};base64,${req.file.buffer.toString('base64')}`;
    }

    const trade = await createForActiveUser(Trade, {
      user: req.user._id, cardType,
      cardSubType: cardSubType || 'physical',
      cardRegion: cardRegion || 'US',
      denomination: denomination,
      cardCode, cardImageUrl, ratePerDollar, nairaAmount, status: 'pending'
    });

    res.status(201).json({
      success: true,
      message: 'Trade submitted. Verifying your card now.',
      trade: { tradeId: trade.tradeId, cardType: trade.cardType, denomination: trade.denomination, nairaAmount: trade.nairaAmount, status: trade.status }
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ success: false, message: 'Server error.' });
  }
});

// GET /api/trades/my
router.get('/my', protect, async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20;
    const trades = await Trade.find({ user: req.user._id })
      .sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit)
      .select('-cardCode -cardImageUrl');
    const total = await Trade.countDocuments({ user: req.user._id });
    res.json({ success: true, trades, total, page, pages: Math.ceil(total / limit) });
  } catch (e) {
    res.status(500).json({ success: false, message: 'Server error.' });
  }
});

// GET /api/trades/:id
router.get('/:id', protect, async (req, res) => {
  try {
    const trade = await Trade.findOne({
      ...(mongoose.isObjectIdOrHexString(req.params.id)
        ? { _id: req.params.id } : { tradeId: req.params.id }),
      user: req.user._id
    });
    if (!trade) return res.status(404).json({ success: false, message: 'Trade not found.' });
    res.json({ success: true, trade });
  } catch (e) {
    res.status(500).json({ success: false, message: 'Server error.' });
  }
});

// POST /api/trades/:id/dispute
router.post('/:id/dispute', protect, async (req, res) => {
  try {
    const { reason } = req.body;
    const trade = await Trade.findOne({ tradeId: req.params.id, user: req.user._id });
    if (!trade) return res.status(404).json({ success: false, message: 'Trade not found.' });
    if (trade.status !== 'paid') return res.status(400).json({ success: false, message: 'Only paid trades can be disputed.' });
    trade.status = 'disputed';
    trade.adminNote = `User dispute: ${reason}`;
    await trade.save();
    res.json({ success: true, message: 'Dispute submitted. Team will review within 24 hours.' });
  } catch (e) {
    res.status(500).json({ success: false, message: 'Server error.' });
  }
});

module.exports = router;
