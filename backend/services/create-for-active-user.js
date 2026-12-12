const User = require('../models/User');

// Serialize order creation with profile closure on the same user document.
module.exports = (Model, data) => User.db.transaction(async session => {
  const result = await User.updateOne(
    { _id: data.user, isActive: true },
    { $inc: { orderVersion: 1 } },
    { session }
  );
  if (!result.matchedCount) throw Object.assign(Error('Account closed.'), { status: 403 });
  const [record] = await Model.create([data], {session});
  return record;
});
