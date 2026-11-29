const { chromium } = require('playwright');
const AxeBuilder = require('@axe-core/playwright').default;
const fs = require('fs');

(async () => {
  const url = process.argv[2] || 'https://choose-agency.com';
  const browser = await chromium.launch();
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(url, { waitUntil: 'networkidle' });

  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .analyze();

  fs.writeFileSync('results.json', JSON.stringify(results, null, 2));

  // Trimmed version that's easy to paste into your prompt
  const simplified = results.violations.map(v => ({
    rule: v.id,
    impact: v.impact,
    description: v.help,
    wcag: v.tags.filter(t => t.startsWith('wcag')),
    elements: v.nodes.slice(0, 3).map(n => ({
      selector: n.target.join(' '),
      html: n.html.slice(0, 300)
    }))
  }));
  fs.writeFileSync('violations.json', JSON.stringify(simplified, null, 2));

  console.log(`${results.violations.length} violation types found`);
  simplified.forEach(v => console.log(`- [${v.impact}] ${v.rule}`));
  await browser.close();
})();

