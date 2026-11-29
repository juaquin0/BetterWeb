const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env'), quiet: true });
const express = require('express');
const { scan } = require('./scan');
const { addAdvice } = require('./ai');
const { UserError, validateUrl } = require('./url-safety');

const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || '127.0.0.1'; // only reachable from this computer by default
const SCAN_INTERVAL = 10_000;

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '10kb' }));

// One scan every 10 seconds per visitor, identified by IP address.
const lastScan = new Map();
function checkRateLimit(ip) {
  const now = Date.now();
  for (const [key, time] of lastScan) {
    if (now - time >= SCAN_INTERVAL) lastScan.delete(key);
  }
  if (lastScan.has(ip)) {
    const wait = Math.ceil((SCAN_INTERVAL - (now - lastScan.get(ip))) / 1000);
    const err = new UserError(`Please wait ${wait} more second${wait === 1 ? '' : 's'} before scanning again.`, 429);
    err.retryAfter = wait;
    throw err;
  }
  lastScan.set(ip, now);
}

app.post('/scan', async (req, res) => {
  const url = await validateUrl(req.body?.url); // typos don't use up the visitor's turn
  checkRateLimit(req.ip);
  res.json(await addAdvice(await scan(url)));
});

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err instanceof UserError) {
    if (err.retryAfter) res.set('Retry-After', String(err.retryAfter));
    return res.status(err.status).json({ error: err.message });
  }
  if (err.status >= 400 && err.status < 500) {
    return res.status(err.status).json({ error: 'The request was not valid.' });
  }
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on our side. Please try again.' });
});

app.listen(PORT, HOST, err => {
  if (err) throw err;
  console.log(`BetterWeb is running at http://localhost:${PORT}`);
});
