const express = require('express');
const mongoose = require('mongoose');
const SupportTicket = require('../models/SupportTicket');
const { protect, adminOnly } = require('../middleware/auth');

const router = express.Router();
router.use(protect);

function validText(value, max) {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max;
}

router.get('/', async (req, res, next) => {
  try {
    const tickets = await SupportTicket.find({ user: req.user._id }).sort({ updatedAt: -1 }).limit(25);
    res.json({ tickets });
  } catch (error) {
    next(error);
  }
});

router.post('/', async (req, res, next) => {
  const { subject, message } = req.body;
  if (!validText(subject, 120) || !validText(message, 2000))
    return res.status(400).json({ message: 'Enter a subject and a message.' });
  try {
    const ticket = await SupportTicket.create({
      user: req.user._id, subject: subject.trim(), message: message.trim()
    });
    res.status(201).json({ ticket });
  } catch (error) {
    next(error);
  }
});

router.get('/inbox', adminOnly, async (req, res, next) => {
  try {
    const tickets = await SupportTicket.find({ status: 'open' }).sort({ createdAt: 1 }).limit(25);
    res.json({ tickets });
  } catch (error) {
    next(error);
  }
});

router.put('/inbox/:id', adminOnly, async (req, res, next) => {
  const { reply } = req.body;
  if (!validText(reply, 2000) || !mongoose.isObjectIdOrHexString(req.params.id))
    return res.status(400).json({ message: 'Enter a reply.' });
  try {
    const ticket = await SupportTicket.findOneAndUpdate(
      { _id: req.params.id, status: 'open' },
      { $set: { reply: reply.trim(), status: 'answered' } },
      { new: true, runValidators: true }
    );
    if (!ticket) return res.status(409).json({ message: 'This ticket is no longer open.' });
    res.json({ ticket });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
