const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/auth');
const User = require('../models/User');
const Transaction = require('../models/Transaction');

// GET /api/wallet/balance
router.get('/balance', protect, async (req, res) => {
  const user = await User.findById(req.user._id).select('walletBalance totalEarned referralEarnings tradeCount');
  res.json({ success: true, wallet: user });
});

// GET /api/wallet/transactions
router.get('/transactions', protect, async (req, res) => {
  try {
    const { page = 1, limit = 30, category } = req.query;
    const filter = { user: req.user._id };
    if (category) filter.category = category;
    const txs = await Transaction.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(parseInt(limit));
    const total = await Transaction.countDocuments(filter);
    res.json({ success: true, transactions: txs, total });
  } catch (e) { res.status(500).json({ success: false, message: 'Server error.' }); }
});

// GET /api/wallet/banks
router.get('/banks', protect, async (req, res) => {
  const banks = [
    { name: 'GTBank',        code: '058' }, { name: 'Access Bank',  code: '044' },
    { name: 'First Bank',    code: '011' }, { name: 'UBA',          code: '033' },
    { name: 'Zenith Bank',   code: '057' }, { name: 'Fidelity Bank', code: '070' },
    { name: 'Opay',          code: '999992'}, { name: 'Palmpay',    code: '999991'},
    { name: 'Kuda Bank',     code: '090267'}, { name: 'Moniepoint',  code: '090405'},
    { name: 'Wema Bank',     code: '035' }, { name: 'Union Bank',   code: '032' },
    { name: 'Polaris Bank',  code: '076' }, { name: 'Sterling Bank', code: '232' },
  ];
  res.json({ success: true, banks });
});

// POST /api/wallet/add-bank
router.post('/add-bank', protect, async (req, res) => {
  try {
    const { bankName, bankCode, accountNumber, accountName, isPrimary } = req.body;
    if (!bankName || !bankCode || !accountNumber || !accountName)
      return res.status(400).json({ success: false, message: 'All bank fields required.' });
    const user = await User.findById(req.user._id);
    if (isPrimary) user.bankAccounts.forEach(b => b.isPrimary = false);
    user.bankAccounts.push({
      bankName, bankCode, accountNumber, accountName,
      isPrimary: !!isPrimary || user.bankAccounts.length === 0
    });
    await user.save();
    res.json({ success: true, message: 'Bank account added.', bankAccounts: user.bankAccounts });
  } catch (e) { res.status(500).json({ success: false, message: 'Server error.' }); }
});

// DELETE /api/wallet/bank/:id
router.delete('/bank/:id', protect, async (req, res) => {
  try {
    const user = await User.findById(req.user._id);
    user.bankAccounts = user.bankAccounts.filter(b => b._id.toString() !== req.params.id);
    await user.save();
    res.json({ success: true, message: 'Bank account removed.' });
  } catch (e) { res.status(500).json({ success: false, message: 'Server error.' }); }
});

// Keep wallet balances intact until provider payouts can be reconciled.
router.post('/withdraw', protect, (req, res) => {
  res.status(503).json({ success: false, message: 'Bank withdrawals are currently unavailable.' });
});

module.exports = router;
