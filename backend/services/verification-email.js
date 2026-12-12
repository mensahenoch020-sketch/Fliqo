const testSender = 'onboarding@resend.dev';
function emailConfigured(email) {
  const {RESEND_API_KEY:key, VERIFICATION_FROM_EMAIL:from, RESEND_TEST_TO:to} = process.env;
  if (!key) return process.env.NODE_ENV !== 'production';
  if (!from || /[\r\n]/.test(from)) return false;
  if (/resend\.dev/i.test(from) || to) {
    return Boolean(to && email && email.toLowerCase() === to.trim().toLowerCase() &&
      (!/resend\.dev/i.test(from) || from === testSender));
  }
  return true;
}

function template(type, value) {
  const messages = {
    verify: ['Verify your email', 'Use this code in Fliqo within 10 minutes.', 'Never share your code, even with support. If you did not sign up, ignore this email.'],
    welcome: ['Welcome to Fliqo', 'Your email is verified. Start by exploring the gift card market and saving your favourite brands.', 'Check the country, format and published payout before selling.'],
    credit: ['Wallet credited', 'Your crypto payment was reviewed and credited to your naira wallet.', 'Find the transaction in Activity. Bank payouts are currently paused.'],
    password: ['Password changed', 'Your Fliqo password was changed and other sessions were signed out.', 'If this was not you, contact Fliqo support immediately.']
  };
  const [title, copy, foot] = messages[type];
  const detail = type === 'verify' ? String(value) : type === 'credit'
    ? '₦' + Number(value).toLocaleString('en-NG') : '';
  if (type === 'verify' && !/^\d{6}$/.test(detail)) throw Error('Invalid code');
  const url = 'https://fliqo-production-23e3b3e9.up.railway.app/app';
  const link = type === 'verify' ? '' : url + (type === 'credit' ? '#activity' : type === 'password' ? '#help' : '#market');
  return {
    subject: 'Fliqo · ' + title,
    text: [title, copy, detail, foot, link].filter(Boolean).join('\n\n'),
    html: `<!doctype html><html lang="en"><body style="margin:0;background:#f2eff8;padding:25px 10px;font:16px/1.6 Arial,sans-serif;color:#171425">
    <table role="presentation" width="100%" style="max-width:520px;margin:auto;background:#fff;border-radius:24px;border-spacing:0">
    <tr><td style="padding:28px 30px;background:#08263b;border-radius:24px 24px 0 0;color:white;font:bold 30px Arial">fliqo<span style="color:#40e0d3">.</span></td></tr>
    <tr><td style="padding:32px"><h1 style="font-size:27px;margin:0 0 14px">${title}</h1><p>${copy}</p>
    ${detail ? '<div style="text-align:center;background:#efe5fc;color:#592195;border-radius:16px;font:bold 28px monospace;padding:18px 6px;letter-spacing:3px">'+detail+'</div>' : ''}
    <p style="font-size:14px;color:#514a60">${foot}</p>
    ${link ? '<a style="display:inline-block;border-radius:14px;padding:12px 24px;background:#6924a9;color:white;text-decoration:none" href="'+link+'">Open Fliqo →</a>' : ''}
    </td></tr></table></body></html>`
  };
}

async function sendEmail(email,type,value) {
  if (!email || !emailConfigured(email)) return false;
  if (!process.env.RESEND_API_KEY) return process.env.NODE_ENV !== 'production';
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method:'POST',
      headers:{Authorization:'Bearer '+process.env.RESEND_API_KEY,'Content-Type':'application/json'},
      body:JSON.stringify({from:process.env.VERIFICATION_FROM_EMAIL,to:[email],...template(type,value)}),
      signal:AbortSignal.timeout(8000)
    });
    if (!response.ok) console.error('Email failed',type,response.status);
    return response.ok;
  } catch { console.error('Email unavailable',type); return false; }
}

module.exports = {emailConfigured, template, sendEmail, sendVerificationEmail:(email, code)=>sendEmail(email,'verify',code)};
