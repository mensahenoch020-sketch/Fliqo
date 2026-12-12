const test = require('node:test');
const assert = require('node:assert/strict');
const {template,sendVerificationEmail} = require('../services/verification-email');
test('Resend sandbox only addresses the owner and includes accessible alternatives',async t=>{
  process.env.RESEND_API_KEY='dummy';
  process.env.VERIFICATION_FROM_EMAIL='onboarding@resend.dev';
  process.env.RESEND_TEST_TO='owner@example.invalid';
  const fetch = t.mock.method(global,'fetch',async()=>Response.json({id:'example'}));
  assert.equal(await sendVerificationEmail('other@example.invalid','000321'),false);
  assert.equal(await sendVerificationEmail(process.env.RESEND_TEST_TO,'000321'),true);
  assert.equal(fetch.mock.callCount(),1);
  const mail=JSON.parse(fetch.mock.calls[0].arguments[1].body);
  for(const key of ['html','text']) assert.match(mail[key],/000321/);
  for(const type of ['welcome','credit','password']) assert.match(template(type,1234).html,/Open Fliqo/);
});
