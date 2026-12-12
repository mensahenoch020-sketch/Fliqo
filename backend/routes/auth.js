const { createHmac, randomInt } = require('node:crypto');
const mongoose = require('mongoose');
const Transaction = require('../models/Transaction');
const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const { protect } = require('../middleware/auth');
const { emailConfigured, sendEmail, sendVerificationEmail } = require('../services/verification-email');

function normalizeEmail(value) {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

function otpDigest(userId, code) {
  return 'hmac:' + createHmac('sha256', process.env.JWT_SECRET)
    .update(String(userId) + ':' + code).digest('hex');
}

function normalizePhone(value) {
  if (typeof value !== 'string') return null;
  const phone = value.replace(/[\s()-]/g, '').replace(/^0(?=\d{10}$)/, '+234');
  return /^\+[1-9]\d{7,14}$/.test(phone) ? phone : null;
}

function phoneVariants(phone, original) {
  return phone.startsWith('+234') ? [phone, original.trim(), '0' + phone.slice(4)] : [phone, original.trim()];
}

const signToken = (id, version = 0) =>
  jwt.sign({ id, version }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '30d' });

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
    const email = normalizeEmail(req.body.email);
    if (typeof fullName !== 'string' || !fullName.trim() || fullName.trim().length > 100 ||
        !phone || !email || typeof password !== 'string')
      return res.status(400).json({ success: false, message: 'Enter your name, email, phone number and password.' });
    if (password.length < 8 || Buffer.byteLength(password) > 72)
      return res.status(400).json({ success: false, message: 'Choose a password with at least 8 characters and no more than 72 bytes.' });
    if (!emailConfigured(email))
      return res.status(503).json({ success: false, message: 'Signup email delivery is temporarily unavailable.' });
    if (await User.exists({ $or: [{ phone: { $in: phoneVariants(phone, req.body.phone) } }, { signupEmail: email }] }))
      return res.status(409).json({ success: false, message: 'That phone or email is already registered. Log in to continue.' });

    let referredBy = null;
    if (typeof referralCode === 'string' && referralCode) {
      const ref = await User.findOne({ referralCode: referralCode.toUpperCase() });
      if (ref) referredBy = ref._id;
    }

    const code = randomInt(100000, 1000000).toString();
    const id = new mongoose.Types.ObjectId();
    const user = await User.create({
      _id: id, fullName, phone, email, signupEmail: email, password, referredBy,
      otp: otpDigest(id, code), otpExpires: new Date(Date.now() + 600000), otpSentAt: new Date(), otpAttempts: 0
    });
    const sent = await sendVerificationEmail(email, code);
    res.status(201).json({
      success: true, userId: user._id, verification: 'email',
      message: sent ? 'Check your email for a six-digit code.' : 'Account created. Email delivery failed. Use Resend code to retry.'
    });
  } catch (e) {
    if (e.code === 11000)
      return res.status(409).json({ success: false, message: 'That phone or email is already registered. Log in to continue.' });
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

    const pending = {
      _id: userId, isVerified: false, isActive: true,
      otpExpires: { $gt: new Date() },
      $or: [{ otpAttempts: { $lt: 5 } }, { otpAttempts: { $exists: false } }]
    };
    const match = [{ otp: otpDigest(userId, otp) }, { signupEmail: { $exists: false }, otp }];
    const user = await mongoose.connection.transaction(async session => {
      const verified = await User.findOneAndUpdate({
        ...pending, $and: [{ $or: match }]
      }, {
        $set: { isVerified: true }, $unset: { otp: 1, otpExpires: 1, otpSentAt: 1, otpAttempts: 1 }
      }, { new: true, session }).select('+signupEmail');

      if (!verified) {
        await User.updateOne({ ...pending, $nor: match }, { $inc: { otpAttempts: 1 } }, { session });
        return null;
      }
      if (verified.referredBy) {
        const referrer = await User.findOneAndUpdate({_id:verified.referredBy,isActive:true}, {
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

    if (!user) return res.status(400).json({ success: false, message: 'Code invalid or expired. Request a new code if needed.' });
    if (user.signupEmail) void sendEmail(user.signupEmail, 'welcome');
    res.json({ success: true, token: signToken(user._id, user.sessionVersion), user });
  } catch (e) {
    res.status(500).json({ success: false, message: 'Server error.' });
  }
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
  try {
    const { password } = req.body;
    const identifier = req.body.identifier ?? req.body.phone;
    const email = normalizeEmail(identifier);
    const phone = normalizePhone(identifier);
    if ((!email && !phone) || typeof password !== 'string')
      return res.status(400).json({ success: false, message: 'Enter your email or phone number and password.' });
    const user = await User.findOne(email
      ? { signupEmail: email }
      : { phone: { $in: phoneVariants(phone, identifier) } }).select('+password +signupEmail');
    if (!user || !(await user.comparePassword(password)))
      return res.status(401).json({ success: false, message: 'Invalid login or password.' });
    if (!user.isActive) return res.status(403).json({ success: false, message: 'Account inactive.' });
    if (!user.isVerified) {
      const verification = user.signupEmail ? 'email' : 'sms';
      return res.json({ success: true, userId: user._id, verification,
        message: 'Enter your verification code or use Resend code.' });
    }
    user.lastLogin = new Date();
    await user.save();
    res.json({ success: true, token: signToken(user._id, user.sessionVersion), user });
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
    const target = { _id: userId, isVerified: false, isActive: true };
    const user = await User.findOne(target).select('+signupEmail');
    if (!user) return res.status(404).json({ success: false, message: 'Verification request not found.' });
    if (user.signupEmail && !emailConfigured(user.signupEmail))
      return res.status(503).json({ success: false, message: 'Signup email delivery is temporarily unavailable.' });
    const now = new Date();
    const code = randomInt(100000, 1000000).toString();
    const result = await User.updateOne({
      ...target, $or: [{ otpSentAt: { $exists: false } }, { otpSentAt: { $lte: new Date(now - 60000) } }]
    }, { $set: { otp: otpDigest(userId, code), otpSentAt: now, otpAttempts: 0, otpExpires: new Date(+now + 600000) } });
    if (!result.modifiedCount)
      return res.status(429).json({ success: false, message: 'Wait one minute before requesting another code.' });
    const sent = user.signupEmail
      ? await sendVerificationEmail(user.signupEmail, code)
      : await sendOTP(normalizePhone(user.phone), code);
    if (!sent)
      return res.status(503).json({ success: false, message: 'Code delivery failed. Please try again in one minute.' });
    res.json({ success: true, message: 'OTP resent.' });
  } catch (e) {
    res.status(500).json({ success: false, message: 'Server error.' });
  }
});

// GET /api/auth/me
router.get('/me', protect, (req, res) => {
  const { fullName, email, phone, isVerified, role, signupEmail } = req.user;
  res.json({
    success: true,
    user: { fullName, email, phone, isVerified, role, avatar: req.user.avatar || 'initial', verification: signupEmail ? 'email' : 'sms' }
  });
});

router.post('/trade-pin', protect, async (req, res, next) => {
  try {
    const { password, pin } = req.body;
    if (typeof password !== 'string' || typeof pin !== 'string' || !/^\d{6}$/.test(pin))
      return res.status(400).json({ message: 'Enter your password and a six-digit PIN.' });
    const user = await User.findById(req.user._id);
    if (!user?.isActive || !(await user.comparePassword(password)))
      return res.status(400).json({ message: 'Check your current password.' });
    const result = await User.updateOne({ _id: user._id, password: user.password, isActive: true },
      { $set: { tradePinHash: await bcrypt.hash(pin, 12) } });
    if (!result.matchedCount) return res.status(409).json({ message: 'Sign in again and retry.' });
    res.json({ message: 'Trade PIN saved.' });
  } catch (error) { next(error); }
});

router.post('/password', protect, async (req, res, next) => {
  const { currentPassword, newPassword } = req.body;
  if (typeof currentPassword !== 'string' || !currentPassword || typeof newPassword !== 'string' ||
      newPassword.length < 8 || Buffer.byteLength(newPassword) > 72 || currentPassword === newPassword)
    return res.status(400).json({ message: 'Enter your current password and choose a different password with at least 8 characters and no more than 72 bytes.' });

  try {
    const user = await User.findById(req.user._id).select('+password');
    if (!user?.isActive || !(await user.comparePassword(currentPassword)))
      return res.status(400).json({ message: 'Current password is incorrect.' });

    const hash = await bcrypt.hash(newPassword, 12);
    const updated = await User.findOneAndUpdate(
      { _id: user._id, password: user.password, isActive: true },
      { $set: { password: hash }, $inc: { sessionVersion: 1 } },
      { new: true, projection: { sessionVersion: 1 } }
    );
    if (!updated)
      return res.status(409).json({ message: 'Your account changed. Sign in again to retry.' });
    if (req.user.signupEmail) void sendEmail(req.user.signupEmail, 'password');
    res.json({ token: signToken(updated._id, updated.sessionVersion), message: 'Password changed. Other sessions were signed out.' });
  } catch (error) {
    next(error);
  }
});

router.patch('/me', protect, async (req, res) => {
  const { fullName, email, avatar } = req.body;
  if (avatar !== undefined && !['initial', 'panda', 'fox', 'cat', 'joy', 'toni'].includes(avatar))
    return res.status(400).json({ message: 'Choose an available avatar.' });
  if (typeof fullName !== 'string' || !fullName.trim() || fullName.trim().length > 100 ||
      typeof email !== 'string' || email.length > 254 || (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    return res.status(400).json({ success: false, message: 'Enter a name and a valid email address or leave email blank.' });
  }
  try {
    const user = await User.findOneAndUpdate({_id:req.user._id,isActive:true},
      { $set: { fullName: fullName.trim(), email: email.trim().toLowerCase(), ...(avatar === undefined ? {} : { avatar }) } },
      { new: true, runValidators: true }).select('fullName email phone isVerified avatar');
    if (!user) return res.status(401).json({message:'Account closed.'});
    res.json({ success: true, user });
  } catch {
    res.status(500).json({ success: false, message: 'Profile could not be saved.' });
  }
});

// Retain ledger references, remove profile data and revoke every session.
router.delete('/me', protect, async (req, res, next) => {
  const id = req.user._id;
  const { password, confirmation } = req.body;
  if (req.user.role !== 'user') return res.status(403).json({message:'Transfer admin responsibilities before closing this profile.'});
  if (confirmation !== 'DELETE' || typeof password !== 'string' || !password)
    return res.status(400).json({message:'Enter your password and type DELETE.'});
  try {
    const user = await User.findById(id);
    if (!user || !(await user.comparePassword(password)))
      return res.status(400).json({message:'Check your password.'});
    await mongoose.connection.transaction(async session => {
      const pending = await mongoose.model('Trade').exists({
        user:id, status:{$in:['pending','verifying','disputed']}
      }).session(session);
      const deposits = await mongoose.model('CryptoOrder').exists({
        user:id, status:{$in:['open','review']}
      }).session(session);
      if (pending || deposits) throw Object.assign(new Error('Resolve active trades and cancel unpaid quotes first.'),{status:409});
      const result = await User.updateOne(
        {_id:id, isActive:true, role:'user', walletBalance:0, password:user.password},
        {
          $set:{isActive:false,isVerified:false,fullName:'Deleted profile',phone:'closed-'+id,
            avatar:'initial',bankAccounts:[],rateAlerts:[],password:require('node:crypto').randomUUID()},
          $unset:{email:1,signupEmail:1,kyc:1,otp:1,otpExpires:1,otpSentAt:1,otpAttempts:1,tradePinHash:1,lastLogin:1},
          $inc:{sessionVersion:1}
        }, {session});
      if (!result.modifiedCount) throw Object.assign(new Error('Clear your wallet balance or contact support before closing your profile.'),{status:409});
      for (const name of ['DeviceKey','PasskeyTicket'])
        await mongoose.model(name).deleteMany({user:String(id)},{session});
    });
    res.json({success:true});
  } catch (error) { next(error); }
});
module.exports = router;
