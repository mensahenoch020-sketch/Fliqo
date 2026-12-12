const router = require('express').Router();
const mongoose = require('mongoose');
const wa = require('@simplewebauthn/server');
const User = require('../models/User');
const { protect } = require('../middleware/auth');
const jwt = require('jsonwebtoken');
const Ticket = mongoose.model(
  'PasskeyTicket',
  new mongoose.Schema({
    challenge: String,
    user: String,
    expires: { type: Date, expires: 0 },
  }),
);
const Key = mongoose.model(
  'DeviceKey',
  new mongoose.Schema({
    user: String,
    credential: { type: String, unique: true },
    publicKey: Buffer,
    counter: Number,
  }),
);
const expectedOrigin = 'https://fliqo-production-23e3b3e9.up.railway.app';
const rpID = new URL(expectedOrigin).hostname;
const wrap = (fn) => (req, res) =>
  fn(req, res).catch(() =>
    res.status(400).json({ message: 'Device verification failed. Try again.' }),
  );
async function issue(res, options, user) {
  const ticket = await Ticket.create({
    user,
    challenge: options.challenge,
    expires: new Date(Date.now() + 180000),
  });
  res.json({ ticket: ticket._id, options });
}
router.post(
  '/register',
  protect,
  wrap(async (req, res) => {
    const user = await User.findById(req.user._id);
    if (
      typeof req.body.password !== 'string' ||
      !(await user.comparePassword(req.body.password))
    )
      return res.status(403).json({ message: 'Check your password.' });
    const options = await wa.generateRegistrationOptions({
      rpID,
      rpName: 'Fliqo',
      userName: user.phone,
      userID: Buffer.from(String(user._id)),
      authenticatorSelection: {
        residentKey: 'required',
        userVerification: 'required',
        authenticatorAttachment: 'platform',
      },
    });
    await issue(res, options, String(user._id));
  }),
);
router.post(
  '/login',
  wrap(async (req, res) =>
    issue(
      res,
      await wa.generateAuthenticationOptions({
        rpID,
        userVerification: 'required',
      }),
      'login',
    ),
  ),
);
async function consume(req, user) {
  if (!mongoose.isObjectIdOrHexString(req.body.ticket)) throw Error();
  const ticket = await Ticket.findOneAndDelete({
    _id: req.body.ticket,
    user,
    expires: { $gt: new Date() },
  });
  return {
    expectedChallenge: ticket.challenge,
    expectedOrigin,
    expectedRPID: rpID,
    response: req.body.response,
    requireUserVerification: true,
  };
}
router.post(
  '/register/verify',
  protect,
  wrap(async (req, res) => {
    const user = String(req.user._id);
    const result = await wa.verifyRegistrationResponse(
      await consume(req, user),
    );
    if (!result.verified) throw Error();
    const { id, publicKey, counter } = result.registrationInfo.credential;
    await Key.create({
      user,
      credential: id,
      publicKey: Buffer.from(publicKey),
      counter,
    });
    res.json({ success: true });
  }),
);
router.post(
  '/login/verify',
  wrap(async (req, res) => {
    const options = await consume(req, 'login');
    if (typeof options.response.id !== 'string') throw Error();
    const key = await Key.findOne({ credential: options.response.id });
    const result = await wa.verifyAuthenticationResponse({
      ...options,
      credential: {
        id: key.credential,
        publicKey: key.publicKey,
        counter: key.counter,
      },
    });
    if (!result.verified) throw Error();
    const user = await User.findOne({
      _id: key.user,
      isActive: true,
      isVerified: true,
    });
    const write = await Key.updateOne(
      { _id: key._id, counter: key.counter },
      { $set: { counter: result.authenticationInfo.newCounter } },
    );
    if (!write.matchedCount || !user) throw Error();
    res.json({
      token: jwt.sign(
        { id: user._id, version: user.sessionVersion || 0 },
        process.env.JWT_SECRET,
        { expiresIn: process.env.JWT_EXPIRES_IN || '30d' },
      ),
    });
  }),
);
module.exports = router;
