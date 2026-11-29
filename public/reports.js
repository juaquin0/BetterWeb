const statusText = document.getElementById('reports-status');
const errorText = document.getElementById('reports-error');
const list = document.getElementById('reports-list');

function add(parent, tag, text, props = {}) {
  const node = Object.assign(document.createElement(tag), props);
  if (text) node.textContent = text;
  parent.append(node);
  return node;
}

async function load() {
  try {
    const response = await fetch('/api/reports');
    if (!response.ok) throw new Error();
    const reports = await response.json();
    if (!reports.length) {
      statusText.textContent = 'No reports yet. Check a website to create your first one.';
      return;
    }
    statusText.textContent = `${reports.length} report${reports.length === 1 ? '' : 's'}`;
    const names = reports.map(r => r.siteName);
    const used = new Set();
    for (const r of reports) {
      const date = new Date(r.scannedAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'medium' });
      const item = add(list, 'li', '', { className: 'card' });
      const info = add(item, 'div');
      add(info, 'h2', r.siteName);
      add(info, 'p', r.url);
      const meta = add(info, 'p', 'Scanned ');
      add(meta, 'time', date, { dateTime: r.scannedAt });
      add(info, 'p', `${r.issueCount} issue${r.issueCount === 1 ? '' : 's'}`);
      const link = add(item, 'a', 'View Report', { className: 'button', href: `/report?id=${encodeURIComponent(r.id)}` });
      // Keep the name unique when the same site was scanned more than once.
      let name = `View report for ${r.siteName}`;
      if (names.filter(n => n === r.siteName).length > 1) name += `, scanned ${date}`;
      for (let n = 2, base = name; used.has(name); n++) name = `${base} (${n})`;
      used.add(name);
      link.setAttribute('aria-label', name);
    }
  } catch {
    statusText.textContent = '';
    errorText.textContent = "Your reports couldn't be loaded. Please try again.";
  }
}
load();
