function emailConfigured() {
  return process.env.NODE_ENV !== 'production' ||
    Boolean(process.env.RESEND_API_KEY && process.env.VERIFICATION_FROM_EMAIL);
}

async function sendVerificationEmail(email, code) {
  if (process.env.NODE_ENV !== 'production') {
    console.log('Development email verification code:', code);
    return true;
  }
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + process.env.RESEND_API_KEY,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: process.env.VERIFICATION_FROM_EMAIL,
        to: [email],
        subject: 'Your Fliqo verification code',
        text: 'Your Fliqo verification code is ' + code + '. It expires in 10 minutes. If you did not request this code, you can ignore this email.'
      }),
      signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) console.error('Verification email delivery failed:', response.status);
    return response.ok;
  } catch (error) {
    console.error('Verification email delivery failed:', error.name);
    return false;
  }
}

module.exports = { emailConfigured, sendVerificationEmail };
