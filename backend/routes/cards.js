const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/auth');
const User = require('../models/User');

// POST /api/cards/rate-alert
router.post('/rate-alert', protect, async (req, res) => {
  try {
    const { cardType, targetRate } = req.body;
    if (!cardType || !targetRate)
      return res.status(400).json({ success: false, message: 'cardType and targetRate required.' });
    const user = await User.findById(req.user._id);
    if (user.rateAlerts.filter(a => a.isActive).length >= 10)
      return res.status(400).json({ success: false, message: 'Maximum 10 active alerts allowed.' });
    user.rateAlerts.push({ cardType, targetRate: parseInt(targetRate) });
    await user.save();
    res.json({ success: true, message: `Alert set for ${cardType} at ₦${parseInt(targetRate).toLocaleString()}` });
  } catch (e) { res.status(500).json({ success: false, message: 'Server error.' }); }
});

// DELETE /api/cards/rate-alert/:alertId
router.delete('/rate-alert/:alertId', protect, async (req, res) => {
  try {
    const user = await User.findById(req.user._id);
    user.rateAlerts = user.rateAlerts.filter(a => a._id.toString() !== req.params.alertId);
    await user.save();
    res.json({ success: true, message: 'Alert removed.' });
  } catch (e) { res.status(500).json({ success: false, message: 'Server error.' }); }
});

router.get('/kyc', protect, (req, res) => {
  res.json({ status: req.user.kyc?.status || 'pending', available: false });
});

router.post('/kyc', protect, (req, res) => {
  res.status(503).json({ message: 'Identity submissions are unavailable until a verification provider is connected.' });
});

module.exports = router;
