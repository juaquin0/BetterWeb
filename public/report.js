const root = document.getElementById('report');
const statusText = document.getElementById('report-status');
const errorText = document.getElementById('report-error');
const COLUMNS = ['Issue', 'AI recommendation', 'My decision', 'Reason', 'Also flagged by Silktide'];

// All page content is added as text, never as HTML, because it comes from scanned sites and AI.
function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === true) node.setAttribute(key, '');
    else if (value !== false && value != null) node.setAttribute(key, value);
  }
  node.append(...children.filter(c => c != null));
  return node;
}
const hidden = text => el('span', { class: 'visually-hidden' }, text);
const capital = s => (s ? s[0].toUpperCase() + s.slice(1) : 'Not given');
const oneLine = s => s.replace(/\s+/g, ' ').trim();

let report;
let state = {};
let storageKey;
let csvBox;

function save() {
  try { sessionStorage.setItem(storageKey, JSON.stringify(state)); } catch { /* storage is optional */ }
  csvBox.textContent = buildCsv();
}

function recommendation(v) {
  if (!v.ai) return 'No AI advice';
  return `Design: ${oneLine(v.ai.designFix)}${v.ai.codeFix ? ` Code: ${oneLine(v.ai.codeFix)}` : ''}`;
}

function csvCell(value) {
  // Stop spreadsheets from running cells that look like formulas.
  const text = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${text.replace(/"/g, '""')}"`;
}

function buildCsv() {
  const rows = report.violations.map(v => {
    const s = state[v.rule];
    return [v.description, recommendation(v), s.decision, s.reason, s.silktide];
  });
  return [COLUMNS, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n');
}

async function copyText(text) {
  if (navigator.clipboard) {
    try { await navigator.clipboard.writeText(text); return true; } catch { /* use the fallback */ }
  }
  const previous = document.activeElement;
  const area = el('textarea', { class: 'visually-hidden', 'aria-hidden': 'true' });
  area.value = text;
  document.body.append(area);
  area.select();
  const ok = document.execCommand('copy');
  area.remove();
  previous?.focus();
  return ok;
}

function copyButton(label, context, getText) {
  const button = el('button', { type: 'button', class: 'button' }, label, context ? hidden(` ${context}`) : null);
  const message = el('span', { role: 'status' });
  button.addEventListener('click', async () => {
    message.textContent = '';
    const ok = await copyText(getText());
    message.textContent = ok ? 'Copied.' : "Couldn't copy. Select the text and copy it yourself.";
  });
  return el('div', { class: 'actions' }, button, message);
}

function buildTabs(id, title, panels) {
  const tabs = panels.map((p, i) => el('button', {
    type: 'button', role: 'tab', id: `${id}-tab-${i}`, 'aria-controls': `${id}-panel-${i}`
  }, p.label));
  const bodies = panels.map((p, i) => el('div', {
    role: 'tabpanel', id: `${id}-panel-${i}`, 'aria-labelledby': `${id}-tab-${i}`, tabindex: '0'
  }, ...p.content));
  const select = (index, focus) => {
    tabs.forEach((tab, i) => {
      tab.setAttribute('aria-selected', String(i === index));
      tab.tabIndex = i === index ? 0 : -1;
      bodies[i].hidden = i !== index;
    });
    if (focus) tabs[index].focus();
  };
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => select(i));
    tab.addEventListener('keydown', event => {
      const last = tabs.length - 1;
      const next = {
        ArrowRight: i === last ? 0 : i + 1,
        ArrowLeft: i === 0 ? last : i - 1,
        Home: 0,
        End: last
      }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      select(next, true);
    });
  });
  select(0);
  return [el('div', { role: 'tablist', 'aria-label': `Fixes for ${title}` }, ...tabs), ...bodies];
}

function fact(term, value) {
  return el('div', {}, el('dt', {}, term), el('dd', {}, value));
}

function buildCard(v, index) {
  const id = `issue-${index}`;
  const s = state[v.rule];
  const ai = v.ai;
  const card = el('article', { class: 'card', 'aria-labelledby': `${id}-title` });
  card.append(el('h3', { id: `${id}-title` }, v.description));

  if (ai) {
    card.append(el('p', {}, ai.explanation));
    card.append(el('dl', { class: 'facts' },
      fact('Severity', `${capital(ai.severity)} (axe rates it ${v.impact || 'unrated'})`),
      fact('WCAG criterion', ai.wcagCriterion),
      fact('Who is affected', ai.whoIsAffected),
      fact('AI confidence', capital(ai.confidence)),
      fact('Elements affected', String(v.elementCount))));
    const design = [el('p', {}, ai.designFix)];
    if (ai.brandConflict) {
      design.push(el('p', {}, el('span', { class: 'label' }, 'Possible brand or design conflict: '), ai.brandConflict));
    }
    const code = ai.codeFix
      ? [el('p', {}, `${ai.codeLanguage.toUpperCase()} draft. Review it before use.`),
         el('pre', {}, el('code', {}, ai.codeFix)),
         copyButton('Copy code', `for ${v.description}`, () => ai.codeFix)]
      : [el('p', {}, 'The AI did not suggest a code fix for this issue.')];
    card.append(...buildTabs(id, v.description, [
      { label: 'Design fix', content: design },
      { label: 'Code fix', content: code }
    ]));
  } else {
    card.append(el('dl', { class: 'facts' },
      fact('Severity', `${capital(v.impact)} (from axe)`),
      fact('WCAG tags from axe', v.wcag.join(', ') || 'None (best practice)'),
      fact('Elements affected', String(v.elementCount))));
    card.append(el('p', {}, 'AI advice is not available for this issue.'));
  }

  card.append(el('details', {},
    el('summary', {}, 'Sample of affected elements', hidden(` for ${v.description}`)),
    ...v.elements.map(e => el('pre', {}, el('code', {}, `${e.selector}\n${e.html}`)))));

  const checks = ai?.humanChecks?.length ? ai.humanChecks : ['Check this issue on the real page with a keyboard and a screen reader.'];
  card.append(el('fieldset', {}, el('legend', {}, 'A human must verify', hidden(`: ${v.description}`)),
    ...checks.map((text, i) => {
      const box = el('input', { type: 'checkbox', checked: Boolean(s.checks[i]) });
      box.addEventListener('change', () => { s.checks[i] = box.checked; save(); });
      return el('label', { class: 'choice' }, box, el('span', {}, text));
    })));

  card.append(el('fieldset', {}, el('legend', {}, 'My decision', hidden(`: ${v.description}`)),
    el('div', { class: 'choices' }, ...['Accept', 'Modify', 'Reject'].map(option => {
      const radio = el('input', { type: 'radio', name: `${id}-decision`, value: option, checked: s.decision === option });
      radio.addEventListener('change', () => { s.decision = option; save(); });
      return el('label', { class: 'choice' }, radio, el('span', {}, option));
    }))));

  const reason = el('textarea', { id: `${id}-reason`, rows: '3' });
  reason.value = s.reason;
  reason.addEventListener('input', () => { s.reason = reason.value; save(); });
  card.append(el('div', { class: 'field' },
    el('label', { for: `${id}-reason` }, 'Reason', hidden(` for ${v.description}`)), reason));

  const silktide = el('select', { id: `${id}-silktide` },
    ...['Not checked', 'Yes', 'No'].map(o => el('option', { value: o, selected: s.silktide === o }, o)));
  silktide.addEventListener('change', () => { s.silktide = silktide.value; save(); });
  card.append(el('div', { class: 'field' },
    el('label', { for: `${id}-silktide` }, 'Also flagged by Silktide?', hidden(` ${v.description}`)), silktide));
  return card;
}

function render() {
  const heading = document.getElementById('report-title');
  heading.textContent = `Accessibility report for ${report.siteName}`;
  document.title = `${heading.textContent} | BetterWeb`;
  const date = new Date(report.scannedAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
  root.append(el('p', {}, `${report.finalUrl}, scanned ${date}`));
  const counts = report.severities.map(s => `${s.count} ${s.severity}`).join(', ');
  statusText.textContent = `${report.issueCount} issue type${report.issueCount === 1 ? '' : 's'} found${counts ? ` (axe severity: ${counts})` : ''}.`;

  if (report.aiError) root.append(el('p', { class: 'notice' }, report.aiError));
  if (report.violations.length > report.aiLimit) {
    root.append(el('p', { class: 'notice' }, `AI advice covers the ${report.aiLimit} most severe issues.`));
  }
  if (!report.violations.length) {
    root.append(el('p', {}, 'The automated checks found no issues on this page. That does not mean the page is accessible, so test it manually too.'));
    return;
  }

  root.append(el('h2', {}, 'Issues'), ...report.violations.map(buildCard));

  csvBox = el('pre', { id: 'csv' }, buildCsv());
  const download = el('button', { type: 'button', class: 'button' }, 'Download CSV');
  download.addEventListener('click', () => {
    // The byte-order mark helps Excel read accented characters.
    const url = URL.createObjectURL(new Blob(['﻿', buildCsv()], { type: 'text/csv;charset=utf-8' }));
    const link = el('a', { href: url, download: `betterweb-${new URL(report.finalUrl).hostname}.csv` });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  const copy = copyButton('Copy log as CSV', '', buildCsv);
  copy.prepend(download);
  copy.prepend(copy.querySelector('button:not(:first-child)'));
  root.append(el('section', { 'aria-labelledby': 'log-title' },
    el('h2', { id: 'log-title' }, 'Decision log'), csvBox, copy));
}

async function load() {
  try {
    const id = new URLSearchParams(location.search).get('id');
    if (!id) throw new Error('No report selected. Open one from Your Reports.');
    const response = await fetch(`/api/reports/${encodeURIComponent(id)}`);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    report = data;
    storageKey = `betterweb-${id}`;
    let saved = {};
    try { saved = JSON.parse(sessionStorage.getItem(storageKey)) || {}; } catch { /* start fresh */ }
    for (const v of report.violations) {
      state[v.rule] = { decision: '', reason: '', silktide: 'Not checked', checks: [], ...saved[v.rule] };
    }
    render();
  } catch (err) {
    statusText.textContent = '';
    errorText.textContent = err instanceof TypeError ? "The report couldn't be loaded. Please try again." : err.message;
  }
}
load();
