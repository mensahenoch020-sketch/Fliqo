const router = require('express').Router();
const mongoose = require('mongoose');
const QR = require('qrcode');
const { randomInt } = require('node:crypto');
const { protect, adminOnly } = require('../middleware/auth');
const User = require('../models/User');
const Transaction = require('../models/Transaction');
const coins = {
  BTC: ['XBTNGN', 'Bitcoin', 'bc1q6ahngvwq2f4lkfd9yr02672axd2cn8skv0g5np', 8],
  ETH: [
    'ETHNGN',
    'Ethereum mainnet',
    '0x156bE12c46990dc2f9991cb45Fa1EB33A8e0861F',
    8,
  ],
  USDT: ['USDTNGN', 'TRON TRC20', 'TXwfURFz2Z6X6UMP5cP3ayVfjxR72FSFRo', 6],
};
const schema = new mongoose.Schema(
  {
    user: mongoose.Schema.Types.ObjectId,
    symbol: String,
    amount: String,
    address: String,
    rate: Number,
    credit: Number,
    expires: Date,
    hash: String,
    status: { type: String, default: 'open' },
  },
  { timestamps: true },
);
schema.index({ symbol: 1, amount: 1 }, { unique: true });
schema.index(
  { symbol: 1, hash: 1 },
  { unique: true, partialFilterExpression: { status: 'credited' } },
);
const Order = mongoose.model('CryptoOrder', schema);
let cached, pending;
async function load() {
  const prices = { NGN: 1 };
  const times = await Promise.all(
    Object.entries(coins).map(async ([symbol, [pair]]) => {
      const response = await fetch(
        'https://api.luno.com/api/1/ticker?pair=' + pair,
        { signal: AbortSignal.timeout(7000) },
      );
      const q = await response.json();
      if (
        !response.ok ||
        q.status !== 'ACTIVE' ||
        q.pair !== pair ||
        !Number.isFinite(+q.bid) ||
        +q.bid <= 0 ||
        !Number.isFinite(q.timestamp) ||
        Math.abs(Date.now() - q.timestamp) > 300000
      )
        throw Error();
      prices[symbol] = +q.bid;
      return q.timestamp;
    }),
  );
  cached = { prices, asOf: Math.min(...times) };
  return cached;
}
async function market() {
  if (cached && Date.now() - cached.asOf < 60000) return cached;
  pending ||= load().finally(() => {
    pending = null;
  });
  try {
    return await pending;
  } catch {
    throw Object.assign(Error('Fresh naira bids unavailable.'), {
      status: 503,
    });
  }
}
const route = (fn) => (req, res, next) =>
  fn(req, res).catch((e) =>
    e.code === 11000
      ? res
          .status(409)
          .json({ message: 'Duplicate order or previously credited transfer.' })
      : next(e),
  );
router.market = route(async (req, res) => res.json(await market()));
router.use(protect);
router.get(
  '/',
  route(async (req, res) =>
    res.json(
      await Order.find({ user: req.user._id })
        .sort({ createdAt: -1 })
        .limit(50),
    ),
  ),
);
router.post(
  '/',
  route(async (req, res) => {
    const { symbol, amount } = req.body;
    if (
      typeof symbol !== 'string' ||
      !Object.hasOwn(coins, symbol) ||
      typeof amount !== 'string' ||
      !/^\d{1,8}(\.\d{1,8})?$/.test(amount)
    )
      return res.status(400).json({ message: 'Check the coin and amount.' });
    const rate = (await market()).prices[symbol];
    const [, , address, places] = coins[symbol];
    const scale = 10 ** places;
    const units = Math.floor(Number(amount) * scale);
    if (
      units < 1000 ||
      Number(amount) * rate < 1000 ||
      Number(amount) * rate > 500000
    )
      return res
        .status(400)
        .json({ message: 'Enter a value between ₦1,000 and ₦500,000.' });
    await Order.init();
    // Reserve distinct amounts for the shared address. Never reuse a past order amount.
    const exact = (
      (units - randomInt(1, Math.min(1000, Math.floor(units / 100)))) /
      scale
    ).toFixed(places);
    const order = await Order.create({
      user: req.user._id,
      symbol,
      address,
      amount: exact,
      rate,
      credit: Math.floor(Number(exact) * rate),
      expires: new Date(Date.now() + 900000),
    });
    res.json(order);
  }),
);
router.get(
  '/review',
  adminOnly,
  route(async (req, res) =>
    res.json(
      await Order.find({ status: 'review' }).sort({ updatedAt: 1 }).limit(100),
    ),
  ),
);
router.param('id', (req, res, next, id) =>
  mongoose.isObjectIdOrHexString(id) ? next() : res.sendStatus(400),
);
router.get(
  '/:id/qr',
  route(async (req, res) => {
    const order = await Order.findOne({
      _id: req.params.id,
      user: req.user._id,
      status: 'open',
      expires: { $gt: new Date() },
    });
    if (!order) return res.sendStatus(404);
    res.json({
      qr: await QR.toDataURL(order.address),
      network: coins[order.symbol][1],
    });
  }),
);
router.post(
  '/:id/proof',
  route(async (req, res) => {
    const { hash } = req.body;
    if (typeof hash !== 'string' || !/^(0x)?[a-fA-F0-9]{64}$/.test(hash))
      return res
        .status(400)
        .json({ message: 'Enter the full transaction hash.' });
    const order = await Order.findOneAndUpdate(
      { _id: req.params.id, user: req.user._id, status: 'open' },
      {
        $set: { hash: hash.replace(/^0x/, '').toLowerCase(), status: 'review' },
      },
      { new: true },
    );
    if (!order) return res.sendStatus(409);
    res.json(order);
  }),
);
router.post(
  '/:id/credit',
  adminOnly,
  route(async (req, res) => {
    if (req.body.confirmed !== true) return res.sendStatus(400);
    await Order.init();
    await mongoose.connection.transaction(async (session) => {
      const order = await Order.findOneAndUpdate(
        { _id: req.params.id, status: 'review', user: { $ne: req.user._id } },
        { $set: { status: 'credited' } },
        { session, new: true },
      );
      if (!order)
        throw Object.assign(
          Error(
            'Another admin must review your own order, or this order was already processed.',
          ),
          { status: 409 },
        );
      const user = await User.findByIdAndUpdate(
        order.user,
        { $inc: { walletBalance: order.credit } },
        { session, new: true },
      );
      await Transaction.create(
        [
          {
            user: user._id,
            type: 'credit',
            category: 'trade',
            amount: order.credit,
            balanceBefore: user.walletBalance - order.credit,
            balanceAfter: user.walletBalance,
            description: order.symbol + ' sale',
            reference: String(order._id),
            meta: { hash: order.hash, reviewer: req.user._id },
          },
        ],
        { session },
      );
    });
    res.json({ success: true });
  }),
);
module.exports = router;
