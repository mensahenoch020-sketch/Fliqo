const path = require('node:path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const mongoose = require('mongoose');
const rateLimit = require('express-rate-limit');
require('dotenv').config();

const app = express();

if (process.env.RAILWAY_ENVIRONMENT_ID) app.set('trust proxy', 1);
app.use(helmet({
  contentSecurityPolicy: {
    directives: { imgSrc: ["'self'", 'data:'] }
  }
}));
if (process.env.FRONTEND_URL) app.use(cors({ origin: process.env.FRONTEND_URL }));
app.use(morgan(process.env.NODE_ENV === 'production' ? 'short' : 'dev'));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

const limiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 100 });
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 10 });
app.use('/api/', limiter);
app.use(['/api/auth/register', '/api/auth/login', '/api/auth/verify-otp', '/api/auth/resend-otp', '/api/auth/password', '/api/auth/trade-pin'], authLimiter);
app.use('/api/', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  const independentRate = req.method === 'GET' && /^\/rates\/(catalog|benchmark|crypto)\/?$/i.test(req.path);
  if (!independentRate && mongoose.connection.readyState !== 1) {
    return res.status(503).json({ success: false, message: 'Account and trading services are temporarily unavailable. Please try again shortly.' });
  }
  next();
});

app.delete('/api/auth/me', authLimiter);
app.use('/api/passkeys',authLimiter,require('./routes/passkeys'));
app.get('/device.js',(req,res)=>res.sendFile(path.join(__dirname,'node_modules/@simplewebauthn/browser/dist/bundle/index.umd.min.js')));
app.use('/api/auth',      require('./routes/auth'));
app.use('/api/trades',    require('./routes/trades'));
app.use('/api/crypto',require('./routes/crypto'));
app.use('/api/wallet',    require('./routes/wallet'));
app.use('/api/rates',     require('./routes/rates'));
app.use('/api/cards',     require('./routes/cards'));
app.use('/api/referrals', require('./routes/referrals'));
app.use('/api/support', require('./routes/support'));
app.use('/api/notifications', require('./routes/notifications'));
app.use('/api/admin',     require('./routes/admin'));

app.get('/live', (req, res) => res.json({ status: 'ok' }));
app.get('/health', (req, res) => {
  const ready = mongoose.connection.readyState === 1;
  res.status(ready ? 200 : 503).json({ status: ready ? 'ok' : 'unavailable' });
});
const frontend = path.join(__dirname, '../frontend');
app.get('/app', (req, res) => res.sendFile('app.html', { root: frontend }));
app.use(express.static(frontend));

app.use((req,res,next)=>req.method==='GET'&&!req.path.startsWith('/api/')&&req.accepts('html')?res.status(404).sendFile('404.html',{root:frontend}):next());
app.use((req, res) => res.status(404).json({ success: false, message: 'Route not found' }));
app.use((err, req, res, next) => {
  if (err.name === 'MulterError') return res.status(400).json({ message: 'Upload one card photo of up to 5 MB and check the form fields.' });
  console.error(err.name, err.status || 500);
  res.status(err.status || 500).json({ success: false, message: err.status && err.status < 500 ? err.message : 'Server error.' });
});

let checkedEgress = false;
async function connectDatabase() {
  try {
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
    console.log('Fliqo database connected');
  } catch (error) {
    if (process.env.RAILWAY_ENVIRONMENT_ID && !checkedEgress) {
      checkedEgress = true;
      try {
        const response = await fetch('https://api.ipify.org', {signal: AbortSignal.timeout(4000)});
        const ip = (await response.text()).trim();
        if (require('node:net').isIPv4(ip)) console.log('Railway outbound IPv4 for Atlas', ip);
      } catch { console.warn('Outbound address lookup unavailable'); }
    }
    const servers = [...(error.reason?.servers?.values() || [])];
    const codes = new Set(servers.map(({ error: serverError }) =>
      serverError?.cause?.code || serverError?.code || serverError?.name).filter(Boolean));
    console.error('Fliqo database connection failed:', error.name, error.code || '',
      error.reason?.type || '', [...codes].join(', '));
    setTimeout(connectDatabase, 15000).unref();
  }
}

function start() {
  if (!process.env.MONGODB_URI || !process.env.JWT_SECRET) {
    throw new Error('MONGODB_URI and JWT_SECRET are required.');
  }
  mongoose.connection.on('disconnected', () => console.warn('Fliqo database disconnected'));
  mongoose.connection.on('reconnected', () => console.log('Fliqo database reconnected'));
  void connectDatabase();
  require('./services/card-benchmarks').startBenchmarks();
  const port = process.env.PORT || 5000;
  app.listen(port, '0.0.0.0', () => console.log('Fliqo listening on port', port));
}

if (require.main === module) start();

module.exports = app;
