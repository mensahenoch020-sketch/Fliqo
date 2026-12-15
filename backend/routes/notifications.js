const express = require('express');
const { protect } = require('../middleware/auth');
const Trade = require('../models/Trade');
const Transaction = require('../models/Transaction');
const SupportTicket = require('../models/SupportTicket');
const User = require('../models/User');

const router = express.Router();
router.use(protect);

router.get('/', async (req, res, next) => {
  try {
    const asOf = new Date();
    const user = req.user._id;
    const recent = { user, updatedAt: { $lte: asOf } };
    const sort = { updatedAt: -1, _id: -1 };
    const [trades, credits, replies] = await Promise.all([
      Trade.find(recent).sort(sort).limit(25).select('tradeId cardType status updatedAt').lean(),
      Transaction.find(recent).sort(sort).limit(25).select('type amount description status updatedAt').lean(),
      SupportTicket.find({ ...recent, status: 'answered' }).sort(sort).limit(25).select('subject updatedAt').lean()
    ]);
    const items = [
      ...trades.map(trade => ({
        type: 'trade', title: trade.cardType + ' trade', text: trade.tradeId + ' · ' + trade.status, at: trade.updatedAt
      })),
      ...credits.map(transaction => ({
        type: 'wallet', title: transaction.description || 'Wallet update', text: transaction.status,
        amount: transaction.type === 'debit' ? -transaction.amount : transaction.amount, at: transaction.updatedAt
      })),
      ...replies.map(ticket => ({
        type: 'support', title: 'Support replied', text: ticket.subject, at: ticket.updatedAt
      }))
    ].sort((a, b) => b.at - a.at).slice(0, 25).map(item => ({
      ...item, unread: !req.user.notificationsReadAt || item.at > req.user.notificationsReadAt
    }));
    res.json({ items, asOf });
  } catch (error) {
    next(error);
  }
});

router.post('/read', async (req, res, next) => {
  const { asOf } = req.body;
  const date = typeof asOf === 'string' ? new Date(asOf) : new Date(NaN);
  if (!Number.isFinite(+date) || +date > Date.now()) {
    return res.status(400).json({ message: 'Refresh notifications and try again.' });
  }
  try {
    await User.updateOne({ _id: req.user._id }, { $max: { notificationsReadAt: date } });
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
