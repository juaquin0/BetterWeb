const statusText = document.getElementById('reports-status');
const errorText = document.getElementById('reports-error');
const list = document.getElementById('reports-list');

function add(parent, tag, text, props = {}) {
  const node = Object.assign(document.createElement(tag), props);
  if (text) node.textContent = text;
  parent.append(node);
  return node;
}

function arrow() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  const path = document.createElementNS(ns, 'path');
  for (const [k, v] of Object.entries({ class: 'arrow', viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false' })) svg.setAttribute(k, v);
  for (const [k, v] of Object.entries({ d: 'M4 12h15M13 6l6 6-6 6', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) path.setAttribute(k, v);
  svg.append(path);
  return svg;
}

async function load() {
  try {
    const response = await fetch('/api/reports');
    if (!response.ok) throw new Error();
    const reports = await response.json();
    if (!reports.length) {
      statusText.textContent = 'No reports yet. Check a website to create your first one. Reports are cleared when the server restarts.';
      return;
    }
    statusText.textContent = `${reports.length} report${reports.length === 1 ? '' : 's'} listed.`;
    statusText.className = 'visually-hidden';
    list.hidden = false;
    const names = reports.map(r => r.siteName);
    const used = new Set();
    for (const r of reports) {
      const when = new Date(r.scannedAt);
      const date = `${when.toLocaleDateString('en-US', { dateStyle: 'long' })} at ${when.toLocaleTimeString('en-US', { timeStyle: 'short' })}`;
      const item = add(list, 'li', '', { className: 'card' });
      const info = add(item, 'div');
      const title = add(info, 'div', '', { className: 'report-name' });
      add(title, 'h2', r.siteName);
      add(title, 'p', r.url);
      const meta = add(info, 'p', 'Scanned ');
      add(meta, 'time', date, { dateTime: r.scannedAt });
      const counts = r.severities.map(s => `${s.count} ${s.severity}`).join(', ');
      meta.append(` • ${r.issueCount} issue${r.issueCount === 1 ? '' : 's'}${counts ? `: ${counts}` : ''}`);
      try { // progress is kept in this browser tab only
        const saved = Object.values(JSON.parse(sessionStorage.getItem(`betterweb-${r.id}`)) || {});
        const done = saved.filter(s => s.status === 'verified' || s.decision === 'Reject'
          || (s.status === 'wontfix' && s.reason.trim())).length;
        if (saved.length) add(info, 'p', `${done} of ${saved.length} task${saved.length === 1 ? '' : 's'} closed`);
      } catch { /* no saved progress */ }
      const link = add(item, 'a', 'View Report ', { className: 'button', href: `/report?id=${encodeURIComponent(r.id)}` });
      link.append(arrow());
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
