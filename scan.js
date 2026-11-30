const { chromium } = require('playwright');
const AxeBuilder = require('@axe-core/playwright').default;
const fs = require('fs');
const { UserError, validateUrl, startSafeProxy } = require('./url-safety');

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];
const SEVERITY = ['critical', 'serious', 'moderate', 'minor'];
const PAGE_TIMEOUT = 30_000;
const TOTAL_TIMEOUT = 60_000; // safety net if a page hangs while axe is running

const rank = impact => {
  const i = SEVERITY.indexOf(impact);
  return i === -1 ? SEVERITY.length : i;
};

// Keep only what the report and the AI need, most severe first.
function simplify(violations) {
  return violations
    .map(v => ({
      rule: v.id,
      impact: v.impact,
      description: v.help,
      wcag: v.tags.filter(t => t.startsWith('wcag')),
      elementCount: v.nodes.length, // total found; only the first 3 are kept below
      elements: v.nodes.slice(0, 3).map(n => ({
        selector: n.target.flat().join(' '),
        html: n.html.slice(0, 300)
      }))
    }))
    .sort((a, b) => rank(a.impact) - rank(b.impact));
}

async function scan(input) {
  const url = await validateUrl(input);
  const proxy = await startSafeProxy();
  let browser;
  let timer;
  let timedOut = false;
  try {
    browser = await chromium.launch({
      chromiumSandbox: true, // Playwright turns this off by default; scanned pages are untrusted
      proxy: { server: proxy.server },
      args: ['--force-webrtc-ip-handling-policy=disable_non_proxied_udp']
    });
    timer = setTimeout(() => {
      timedOut = true;
      browser.close().catch(() => {});
    }, TOTAL_TIMEOUT);

    const context = await browser.newContext();
    const page = await context.newPage();
    const response = await page.goto(url, { waitUntil: 'load', timeout: PAGE_TIMEOUT });
    if (response && response.status() >= 400) {
      throw new UserError(
        `The website returned an error (HTTP ${response.status()}), so the page couldn't be scanned.`, 502);
    }
    const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
    return {
      url,
      finalUrl: page.url(),
      siteName: (await page.title()) || new URL(url).hostname,
      scannedAt: new Date().toISOString(),
      issueCount: results.violations.length,
      violations: simplify(results.violations)
    };
  } catch (err) {
    if (err instanceof UserError) throw err;
    if (timedOut || err.name === 'TimeoutError') {
      throw new UserError('The page took too long to load or scan. Please try again later.', 504);
    }
    console.error('Scan failed:', err.message);
    throw new UserError("The page couldn't be loaded or scanned. Check the URL and try again.", 502);
  } finally {
    clearTimeout(timer);
    if (browser) await browser.close().catch(() => {});
    proxy.close();
  }
}

module.exports = { scan };

// Still works from the command line: node scan.js https://example.com
if (require.main === module) {
  scan(process.argv[2] || 'https://choose-agency.com')
    .then(result => {
      fs.writeFileSync('violations.json', JSON.stringify(result.violations, null, 2));
      console.log(`${result.issueCount} violation types found`);
      result.violations.forEach(v => console.log(`- [${v.impact}] ${v.rule}`));
    })
    .catch(err => {
      console.error(err.message);
      process.exitCode = 1;
    });
}
