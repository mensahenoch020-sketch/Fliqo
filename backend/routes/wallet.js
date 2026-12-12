const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/auth');
const User = require('../models/User');
const Transaction = require('../models/Transaction');

const banks = [
    { name: 'GTBank',        code: '058' }, { name: 'Access Bank',  code: '044' },
    { name: 'First Bank',    code: '011' }, { name: 'UBA',          code: '033' },
    { name: 'Zenith Bank',   code: '057' }, { name: 'Fidelity Bank', code: '070' },
    { name: 'Opay',          code: '999992'}, { name: 'Palmpay',    code: '999991'},
    { name: 'Kuda Bank',     code: '090267'}, { name: 'Moniepoint',  code: '090405'},
    { name: 'Wema Bank',     code: '035' }, { name: 'Union Bank',   code: '032' },
    { name: 'Polaris Bank',  code: '076' }, { name: 'Sterling Bank', code: '232' },
  ];

router.get('/bank-accounts', protect, (req, res) => {
  res.json({ success: true, bankAccounts: publicBanks(req.user.bankAccounts), withdrawalsEnabled: false });
});

function publicBanks(accounts) {
  return accounts.map(({ _id, bankName, accountNumber, isPrimary }) => ({
    _id, bankName, lastFour: accountNumber?.slice(-4), isPrimary
  }));
}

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
  res.json({ success: true, banks });
});

// POST /api/wallet/add-bank
router.post('/add-bank', protect, async (req, res) => {
  try {
    const { bankCode, accountNumber, accountName, isPrimary } = req.body;
    const bankName = banks.find(bank => bank.code === bankCode)?.name;
    if (!bankName || typeof accountNumber !== 'string' || !/^\d{10}$/.test(accountNumber) ||
        typeof accountName !== 'string' || !accountName.trim() || accountName.length > 100)
      return res.status(400).json({ success: false, message: 'Choose a bank and enter a valid account name and ten-digit number.' });
    const user = await User.findById(req.user._id);
    if (user.bankAccounts.length >= 10) return res.status(400).json({ success: false, message: 'You can save up to 10 bank accounts.' });
    if (user.bankAccounts.some(bank => bank.bankCode === bankCode && bank.accountNumber === accountNumber))
      return res.status(409).json({ success: false, message: 'This account is already saved.' });
    if (isPrimary === true) user.bankAccounts.forEach(b => b.isPrimary = false);
    user.bankAccounts.push({
      bankName, bankCode, accountNumber, accountName,
      isPrimary: isPrimary === true || user.bankAccounts.length === 0
    });
    user.$where = {isActive:true};
    await user.save();
    res.json({ success: true, message: 'Bank account added.', bankAccounts: publicBanks(user.bankAccounts) });
  } catch (e) { res.status(500).json({ success: false, message: 'Server error.' }); }
});

// DELETE /api/wallet/bank/:id
router.delete('/bank/:id', protect, async (req, res) => {
  try {
    const user = await User.findById(req.user._id);
    user.bankAccounts = user.bankAccounts.filter(b => b._id.toString() !== req.params.id);
    if (user.bankAccounts.length && !user.bankAccounts.some(bank => bank.isPrimary)) user.bankAccounts[0].isPrimary = true;
    user.$where = {isActive:true};
    await user.save();
    res.json({ success: true, message: 'Bank account removed.' });
  } catch (e) { res.status(500).json({ success: false, message: 'Server error.' }); }
});

// Keep wallet balances intact until provider payouts can be reconciled.
router.post('/withdraw', protect, (req, res) => {
  res.status(503).json({ success: false, message: 'Bank withdrawals are currently unavailable.' });
});

module.exports = router;
