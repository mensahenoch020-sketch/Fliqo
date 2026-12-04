const { randomInt } = require('node:crypto');
const mongoose = require('mongoose');
const Transaction = require('../models/Transaction');
const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { protect } = require('../middleware/auth');

function normalizePhone(value) {
  if (typeof value !== 'string') return null;
  const phone = value.replace(/[\s()-]/g, '').replace(/^0(?=\d{10}$)/, '+234');
  return /^\+[1-9]\d{7,14}$/.test(phone) ? phone : null;
}

function phoneVariants(phone, original) {
  return phone.startsWith('+234') ? [phone, original.trim(), '0' + phone.slice(4)] : [phone, original.trim()];
}

const signToken = id => jwt.sign({ id }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '30d' });

const sendOTP = async (phone, otp) => {
  if (process.env.NODE_ENV !== 'production') {
    console.log(`Development OTP: ${otp}`);
    return true;
  }
  try {
    const twilio = require('twilio')(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);
    await twilio.messages.create({
      body: `Your Fliqo verification code: ${otp}. Valid for 10 minutes. Do not share.`,
      from: process.env.TWILIO_PHONE_NUMBER,
      to: phone
    });
    return true;
  } catch (e) { console.error('SMS delivery failed:', e.code || e.name); return false; }
};

// POST /api/auth/register
router.post('/register', async (req, res) => {
  try {
    const { fullName, password, referralCode } = req.body;
    const phone = normalizePhone(req.body.phone);
    if (typeof fullName !== 'string' || !fullName.trim() || !phone || typeof password !== 'string')
      return res.status(400).json({ success: false, message: 'All fields required.' });
    if (password.length < 8)
      return res.status(400).json({ success: false, message: 'Password must be at least 8 characters.' });
    if (await User.exists({ phone: { $in: phoneVariants(phone, req.body.phone) } }))
      return res.status(409).json({ success: false, message: 'Phone number already registered.' });

    let referredBy = null;
    if (typeof referralCode === 'string' && referralCode) {
      const ref = await User.findOne({ referralCode: referralCode.toUpperCase() });
      if (ref) referredBy = ref._id;
    }

    const otp = randomInt(100000, 1000000).toString();
    const otpExpires = new Date(Date.now() + 10 * 60 * 1000);
    const user = await User.create({ fullName, phone, password, otp, otpExpires, isVerified: false, referredBy });
    const sent = await sendOTP(phone, otp);
    res.status(201).json({
      success: true, userId: user._id,
      message: sent ? 'Account created. Check your phone for OTP.' : 'Account created. SMS delivery failed. Use Resend code to retry.'
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ success: false, message: 'Server error.' });
  }
});

// POST /api/auth/verify-otp
router.post('/verify-otp', async (req, res) => {
  try {
    const { userId, otp } = req.body;
    if (!mongoose.isObjectIdOrHexString(userId) || typeof otp !== 'string' || !/^\d{6}$/.test(otp))
      return res.status(400).json({ success: false, message: 'Enter a valid six-digit code.' });

    const user = await mongoose.connection.transaction(async session => {
      const verified = await User.findOneAndUpdate({
        _id: userId, isVerified: false, isActive: true, otp, otpExpires: { $gt: new Date() }
      }, {
        $set: { isVerified: true }, $unset: { otp: 1, otpExpires: 1 }
      }, { new: true, session });

      if (verified?.referredBy) {
        const referrer = await User.findByIdAndUpdate(verified.referredBy, {
          $inc: { referralEarnings: 500, walletBalance: 500, referralCount: 1 }
        }, { new: true, session });
        if (referrer) {
          await Transaction.create([{
            user: referrer._id, type: 'credit', category: 'referral', amount: 500,
            balanceBefore: referrer.walletBalance - 500, balanceAfter: referrer.walletBalance,
            description: 'Referral reward', reference: verified._id.toString()
          }], { session });
        }
      }
      return verified;
    });

    if (!user) return res.status(400).json({ success: false, message: 'Code invalid or expired.' });
    res.json({ success: true, token: signToken(user._id), user });
  } catch (e) {
    res.status(500).json({ success: false, message: 'Server error.' });
  }
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
  try {
    const { password } = req.body;
    const phone = normalizePhone(req.body.phone);
    if (!phone || typeof password !== 'string') return res.status(400).json({ success: false, message: 'Phone and password required.' });
    const user = await User.findOne({ phone: { $in: phoneVariants(phone, req.body.phone) } }).select('+password');
    if (!user || !(await user.comparePassword(password)))
      return res.status(401).json({ success: false, message: 'Invalid phone or password.' });
    if (!user.isActive) return res.status(403).json({ success: false, message: 'Account inactive.' });
    if (!user.isVerified) {
      return res.json({ success: true, userId: user._id, message: 'Verify your phone. Use Resend code if needed.' });
    }
    user.lastLogin = new Date();
    await user.save();
    res.json({ success: true, token: signToken(user._id), user });
  } catch (e) {
    res.status(500).json({ success: false, message: 'Server error.' });
  }
});

// POST /api/auth/resend-otp
router.post('/resend-otp', async (req, res) => {
  try {
    const { userId } = req.body;
    if (!mongoose.isObjectIdOrHexString(userId))
      return res.status(400).json({ success: false, message: 'Invalid verification request.' });
    const user = await User.findOne({ _id: userId, isVerified: false, isActive: true });
    if (!user) return res.status(404).json({ success: false, message: 'User not found.' });
    const otp = randomInt(100000, 1000000).toString();
    user.otp = otp;
    user.otpExpires = new Date(Date.now() + 10 * 60 * 1000);
    await user.save();
    if (!await sendOTP(normalizePhone(user.phone), otp)) {
      return res.status(503).json({ success: false, message: 'SMS delivery failed. Please try again.' });
    }
    res.json({ success: true, message: 'OTP resent.' });
  } catch (e) {
    res.status(500).json({ success: false, message: 'Server error.' });
  }
});

// GET /api/auth/me
router.get('/me', protect, (req, res) => res.json({ success: true, user: { fullName: req.user.fullName, email: req.user.email, phone: req.user.phone, isVerified: req.user.isVerified, role: req.user.role } }));

router.patch('/me', protect, async (req, res) => {
  const { fullName, email } = req.body;
  if (typeof fullName !== 'string' || !fullName.trim() || fullName.trim().length > 100 ||
      typeof email !== 'string' || email.length > 254 || (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    return res.status(400).json({ success: false, message: 'Enter a name and a valid email address or leave email blank.' });
  }
  try {
    const user = await User.findByIdAndUpdate(req.user._id,
      { $set: { fullName: fullName.trim(), email: email.trim().toLowerCase() } },
      { new: true, runValidators: true }).select('fullName email phone isVerified');
    res.json({ success: true, user });
  } catch {
    res.status(500).json({ success: false, message: 'Profile could not be saved.' });
  }
});

module.exports = router;
