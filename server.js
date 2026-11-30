const crypto = require('crypto');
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
app.use((req, res, next) => {
  res.set({
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin'
  });
  next();
});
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

// Reports live in memory only. They disappear when the server restarts.
const MAX_REPORTS = 100;
const reports = new Map();

app.post('/scan', async (req, res) => {
  const url = await validateUrl(req.body?.url); // typos don't use up the visitor's turn
  checkRateLimit(req.ip);
  const previous = reports.get(req.body.previousId);
  const result = await addAdvice(await scan(url), previous?.violations);
  const report = {
    id: crypto.randomUUID(), ...result,
    severities: severityCounts(result.violations),
    ...(previous && compare(previous, result))
  };
  reports.set(report.id, report);
  if (reports.size > MAX_REPORTS) reports.delete(reports.keys().next().value);
  res.json(report);
});

// After a rescan, say what changed for each issue. A different final address can't be compared.
function compare(previous, result) {
  if (previous.finalUrl !== result.finalUrl) return { comparison: { skipped: true } };
  const now = new Set(result.violations.map(v => v.rule));
  const before = new Map(previous.violations.map(v => [v.rule, v]));
  const gone = previous.resolved || [];
  return {
    comparison: { previousId: previous.id, previousScannedAt: previous.scannedAt },
    violations: result.violations.map(v => ({
      ...v,
      change: before.has(v.rule) ? 'still' : gone.some(g => g.rule === v.rule) ? 'again' : 'new',
      previousCount: before.get(v.rule)?.elementCount
    })),
    resolved: [...previous.violations, ...gone].filter(v => !now.has(v.rule)).map(v => ({ ...v, change: 'gone' }))
  };
}

// Issue types per axe severity, for example [{ severity: 'critical', count: 2 }].
function severityCounts(violations) {
  const counts = new Map();
  for (const v of violations) {
    const severity = v.impact || 'unrated';
    counts.set(severity, (counts.get(severity) || 0) + 1);
  }
  return [...counts].map(([severity, count]) => ({ severity, count })); // violations are already sorted
}

app.get('/api/reports', (req, res) => {
  const list = [...reports.values()].reverse()
    .map(({ id, siteName, finalUrl, scannedAt, issueCount, severities }) =>
      ({ id, siteName, url: finalUrl, scannedAt, issueCount, severities }));
  res.set('Cache-Control', 'no-store').json(list);
});

app.get('/api/reports/:id', (req, res) => {
  const report = reports.get(req.params.id);
  if (!report) throw new UserError('That report is no longer available. Reports are cleared when the server restarts.', 404);
  res.set('Cache-Control', 'no-store').json(report);
});

app.use('/fonts', express.static(path.join(__dirname, 'node_modules/@fontsource-variable/space-grotesk/files')));
app.use('/fonts', express.static(path.join(__dirname, 'node_modules/@fontsource-variable/work-sans/files')));
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));
app.use((req, res) => res.status(404).type('text').send('Page not found.'));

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
