const root = document.getElementById('report');
const statusText = document.getElementById('report-status');
const errorText = document.getElementById('report-error');
const announcer = document.getElementById('report-announce');
const COLUMNS = ['Issue', 'AI recommendation', 'My decision', 'Reason', 'Task', 'For', 'Severity', 'Status', 'Rescan result', 'Type'];
const STATUSES = { todo: 'To do', progress: 'In progress', fixed: 'Fixed', verified: 'Verified', wontfix: "Won't fix" };
// What the progress panel and filter show. Rejecting a suggestion also closes its task.
const OUTCOMES = { ...STATUSES, rejected: 'Rejected' };
const ROLES = { designer: 'Designer', developer: 'Developer', both: 'Designer + developer' };
const SEVERITIES = ['critical', 'serious', 'moderate', 'minor', 'unrated'];
const CHANGES = { new: 'New', still: 'Still found', again: 'Found again', gone: 'No longer detected' };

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
function svg(attrs, ...children) {
  const make = (tag, a, kids = []) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(a)) node.setAttribute(k, v);
    node.append(...kids);
    return node;
  };
  return make('svg', { 'aria-hidden': 'true', focusable: 'false', ...attrs }, children.map(([tag, a]) => make(tag, a)));
}
const icon = (className, d) => svg({ class: className, viewBox: '0 0 24 24' },
  ['path', { d, fill: 'none', stroke: 'currentColor', 'stroke-width': '2.5', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }]);
const hidden = text => el('span', { class: 'visually-hidden' }, text);
const capital = s => (s ? s[0].toUpperCase() + s.slice(1) : 'Not given');
const oneLine = s => s.replace(/\s+/g, ' ').trim();
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

let report;
let tasks = [];
let state = {};
let storageKey;
let csvBox;
const views = new Map(); // rule -> functions that update that task on the page

const severityOf = v => v.impact || 'unrated';
const roleOf = v => v.ai?.role || 'both';
const titleOf = v => v.ai?.taskTitle || v.description;
const checksOf = v => (v.ai?.humanChecks?.length ? v.ai.humanChecks : ['Check this issue on the real page with a keyboard and a screen reader.']);
const allChecked = v => checksOf(v).every(text => state[v.rule].checks[text]);
// "Won't fix" only counts as closed once there is a reason.
const outcome = v => {
  const s = state[v.rule];
  if (s.status === 'verified' || (s.status === 'wontfix' && s.reason.trim())) return s.status;
  return s.decision === 'Reject' ? 'rejected' : s.status;
};
const isClosed = v => {
  const kind = outcome(v);
  return kind === 'verified' || kind === 'rejected' || (kind === 'wontfix' && state[v.rule].reason.trim() !== '');
};

function readState(key) {
  try { return JSON.parse(sessionStorage.getItem(key)) || {}; } catch { return {}; }
}

function save() {
  try { sessionStorage.setItem(storageKey, JSON.stringify(state)); } catch { /* storage is optional */ }
  if (csvBox) csvBox.textContent = buildCsv();
}

function update(v) {
  save();
  views.get(v.rule)?.();
  updateSummary();
}

// Carry progress over from the report this rescan started from. A rescan never marks a task Verified.
function startingState(v, carried) {
  const s = { status: 'todo', decision: '', reason: '', checks: {}, note: '', ...carried };
  if (Array.isArray(s.checks)) s.checks = {};
  s.note = '';
  if (!carried || (s.decision === 'Reject' && s.status !== 'verified')) return s;
  if ((v.change === 'still' || v.change === 'again') && (s.status === 'fixed' || s.status === 'verified')) {
    s.note = `This was marked ${STATUSES[s.status]}, but the rescan still found it, so it moved back to In progress.`;
    s.status = 'progress';
    s.checks = {};
    if (s.decision === 'Reject') s.decision = ''; // otherwise the task would stay closed
  } else if (v.change === 'gone' && (s.status === 'todo' || s.status === 'progress')) {
    s.status = 'fixed';
    s.note = 'The rescan no longer detects this, so it moved to Fixed. A person still needs to verify it.';
  }
  return s;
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
  const rows = tasks.map(v => {
    const s = state[v.rule];
    return [v.description, recommendation(v), s.decision, s.reason, titleOf(v), ROLES[roleOf(v)],
      capital(severityOf(v)), OUTCOMES[outcome(v)], CHANGES[v.change] || '', 'Task'];
  });
  return [COLUMNS, ...rows, ...reviewRows()].map(row => row.map(csvCell).join(',')).join('\r\n');
}

// Markdown for a GitHub issue. Escaping stops site or AI text from adding HTML, links or @mentions.
const md = text => oneLine(text).replace(/[\\`*_[\]<>#|]/g, '\\$&').replace(/@/g, '@\u200b');
function fence(text, language = '') {
  const longest = Math.max(2, ...(text.match(/`+/g) || []).map(run => run.length));
  const ticks = '`'.repeat(longest + 1);
  return `${ticks}${language}\n${text}\n${ticks}`;
}
function githubIssue(v) {
  const s = state[v.rule];
  const lines = [`# ${md(titleOf(v))}`, '',
    `**Page:** ${md(report.finalUrl)}`,
    `**axe rule:** ${md(v.rule)} (${severityOf(v)})`,
    `**WCAG:** ${md(v.ai ? v.ai.wcagCriterion : v.wcag.join(', ') || 'None (best practice)')}`,
    `**For:** ${ROLES[roleOf(v)]}`,
    `**Elements affected:** ${v.elementCount}`, ''];
  if (v.ai) {
    lines.push('## What is wrong', md(v.ai.explanation), '', `**Who is affected:** ${md(v.ai.whoIsAffected)}`, '', '## Design fix', md(v.ai.designFix), '');
    if (v.ai.brandConflict) lines.push(`**Possible brand or design conflict:** ${md(v.ai.brandConflict)}`, '');
    if (v.ai.codeFix) lines.push('## Code fix (AI draft, review before use)', fence(v.ai.codeFix, v.ai.codeLanguage), '');
  }
  lines.push('## Affected elements', fence(v.selectors.join('\n')));
  if (v.elementCount > v.selectors.length) lines.push('', `Showing ${v.selectors.length} of ${v.elementCount}.`);
  lines.push('', '## A human must verify', ...checksOf(v).map(text => `- [${s.checks[text] ? 'x' : ' '}] ${md(text)}`));
  if (s.decision || s.reason) lines.push('', `**Decision:** ${s.decision || 'Not decided'}${s.reason ? `. ${md(s.reason)}` : ''}`);
  lines.push('', 'Drafted with AI by BetterWeb. Automated checks do not replace manual testing.');
  return lines.join('\n');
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

function buildTabs(id, label, panels) {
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
  return { select, tabs, nodes: [el('div', { role: 'tablist', 'aria-label': label }, ...tabs), ...bodies] };
}

function fact(term, value) {
  return el('div', {}, el('dt', {}, term), el('dd', {}, value));
}

function badge(severity) {
  return el('span', { class: `badge badge-${severity}` }, capital(severity));
}

function details(v, id) {
  const ai = v.ai;
  const title = titleOf(v);
  const s = state[v.rule];
  const main = el('div', { class: 'task-main' });
  const side = el('div', { class: 'task-side' });
  let tabs;

  if (s.note) main.append(el('p', { class: 'notice' }, s.note));
  if (ai) {
    main.append(el('p', {}, ai.explanation));
    main.append(el('dl', { class: 'facts' },
      fact('Severity', `${capital(ai.severity)} (axe rates it ${severityOf(v)})`),
      fact('WCAG criterion', ai.wcagCriterion),
      fact('Who is affected', ai.whoIsAffected),
      fact('AI confidence', capital(ai.confidence))));
    const design = [el('p', {}, ai.designFix)];
    if (ai.brandConflict) {
      design.push(el('p', { class: 'notice' }, el('span', { class: 'label' }, 'Possible brand or design conflict: '), ai.brandConflict));
    }
    const code = ai.codeFix
      ? [el('p', {}, `${ai.codeLanguage.toUpperCase()} draft. Review it before use.`),
         el('pre', {}, el('code', {}, ai.codeFix)),
         copyButton('Copy code', `for ${title}`, () => ai.codeFix)]
      : [el('p', {}, 'The AI did not suggest a code fix for this issue.')];
    tabs = buildTabs(id, `Fixes for ${title}`, [
      { label: 'Design fix', content: design },
      { label: 'Code fix', content: code }
    ]);
    main.append(...tabs.nodes);
  } else {
    main.append(el('dl', { class: 'facts' },
      fact('Severity', `${capital(severityOf(v))} (from axe)`),
      fact('WCAG tags from axe', v.wcag.join(', ') || 'None (best practice)')));
    main.append(el('p', {}, 'AI advice is not available for this issue.'));
  }

  const more = v.elementCount > v.selectors.length ? `, showing ${v.selectors.length}` : '';
  main.append(el('details', {},
    el('summary', {}, `Where to find it (${plural(v.elementCount, 'element')}${more})`, hidden(` for ${title}`)),
    el('pre', {}, el('code', {}, v.selectors.join('\n'))),
    copyButton('Copy selectors', `for ${title}`, () => v.selectors.join('\n')),
    el('p', { class: 'label' }, 'HTML sample'),
    ...v.elements.map(e => el('pre', {}, el('code', {}, e.html)))));

  if (typeof v.shot === 'string' && v.shot.startsWith('data:image/jpeg;base64,')) {
    side.append(el('figure', { class: 'shot' },
      el('img', { src: v.shot, alt: `Screenshot of one affected element for: ${title}` }),
      el('figcaption', {}, 'One affected element, outlined in pink at scan time')));
  }
  side.append(el('fieldset', {}, el('legend', {}, 'A human must verify', hidden(`: ${title}`)),
    ...checksOf(v).map(text => {
      const box = el('input', { type: 'checkbox', checked: Boolean(s.checks[text]) });
      box.addEventListener('change', () => {
        s.checks[text] = box.checked;
        if (s.status === 'verified' && !allChecked(v)) {
          s.status = 'fixed';
          announce(`${title} moved back to Fixed because a check is not done.`);
        }
        update(v);
      });
      return el('label', { class: 'choice' }, box, el('span', {}, text));
    })));

  const decision = el('fieldset', {}, el('legend', {}, 'My decision', hidden(`: ${title}`)),
    el('div', { class: 'choices' }, ...['Accept', 'Modify', 'Reject'].map(option => {
      const radio = el('input', { type: 'radio', name: `${id}-decision`, value: option, checked: s.decision === option });
      radio.addEventListener('change', () => {
        s.decision = option;
        update(v);
        announce(`${title}: ${option}. ${progressText()}`);
      });
      return el('label', { class: 'choice' }, radio, el('span', {}, option));
    })));
  const reason = el('textarea', { id: `${id}-reason`, rows: '3', 'aria-describedby': `${id}-hint` });
  reason.value = s.reason;
  reason.addEventListener('input', () => { s.reason = reason.value; update(v); });
  side.append(decision, el('div', { class: 'field' },
    el('label', { for: `${id}-reason` }, 'Reason', hidden(` for ${title}`)), reason));

  const body = el('div', { class: 'task-body', id: `${id}-body`, hidden: true },
    el('div', { class: 'task-columns' }, main, side),
    copyButton('Copy as GitHub issue', `for ${title}`, () => githubIssue(v)));
  return { body, tabs };
}

function buildTask(v, index) {
  const id = `task-${index}`;
  const s = state[v.rule];
  const title = titleOf(v);
  const { body, tabs } = details(v, id);

  const toggle = el('button', { type: 'button', class: 'task-toggle', 'aria-expanded': 'false', 'aria-controls': `${id}-body` },
    el('span', {}, title), icon('chevron', 'M6 9l6 6 6-6'));
  const open = (show, focus) => {
    toggle.setAttribute('aria-expanded', String(show));
    body.hidden = !show;
    if (focus) { toggle.focus(); toggle.scrollIntoView({ block: 'start' }); }
  };
  toggle.addEventListener('click', () => open(body.hidden));

  const select = el('select', { id: `${id}-status`, 'aria-describedby': `${id}-hint` },
    ...Object.entries(STATUSES).map(([value, label]) => el('option', { value }, label)));
  const hint = el('p', { class: 'task-hint', id: `${id}-hint` });
  select.addEventListener('change', () => {
    s.status = select.value;
    if (s.status === 'wontfix' && !s.reason.trim()) open(true);
    update(v);
    announce(`${title}: ${STATUSES[s.status]}. ${progressText()}`);
  });

  const number = el('span', { class: 'task-number', 'aria-hidden': 'true' });
  const rejected = el('span', { class: 'change', hidden: true }, 'Rejected');
  const meta = el('p', { class: 'task-meta' },
    badge(severityOf(v)),
    el('span', {}, ROLES[roleOf(v)]),
    el('span', {}, plural(v.elementCount, 'element')), rejected);
  if (v.change) {
    const count = v.change === 'still' && v.previousCount !== v.elementCount ? ` (was ${v.previousCount})` : '';
    meta.append(el('span', { class: `change change-${v.change}` }, CHANGES[v.change] + count));
  }

  const node = el('li', { class: 'task', id },
    el('div', { class: 'task-head' }, number,
      el('div', { class: 'task-title' }, el('h3', {}, toggle), meta),
      el('div', { class: 'task-status' },
        el('label', { for: `${id}-status` }, 'Status', hidden(` for ${title}`)), select)),
    hint, body);

  const refresh = () => {
    const ready = allChecked(v);
    select.querySelector('[value="verified"]').disabled = !ready;
    select.value = s.status;
    node.dataset.status = s.status;
    node.classList.toggle('closed', isClosed(v));
    number.replaceChildren(isClosed(v) ? icon('check', 'M5 12.5l4.5 4.5L19 7.5') : String(index + 1).padStart(2, '0'));
    rejected.hidden = outcome(v) !== 'rejected';
    let text = '';
    if (s.status === 'fixed' && !ready) text = 'Finish "A human must verify" to unlock Verified.';
    if (s.status === 'fixed' && ready) text = 'All checks are done. You can mark this Verified.';
    if (s.status === 'wontfix' && !s.reason.trim()) text = "Add a reason below to close this as Won't fix.";
    if (outcome(v) === 'rejected') text = 'Rejected, so this counts as closed. The issue may still be on the page. Choose Accept or Modify to reopen it.';
    hint.textContent = text;
  };
  refresh();
  views.set(v.rule, refresh);
  return { node, v, open, showTab: i => tabs?.select(i) };
}

const closedCount = () => tasks.filter(isClosed).length;
const statusCount = kind => tasks.filter(v => outcome(v) === kind).length;
const progressText = () => `${closedCount()} of ${plural(tasks.length, 'task')} closed.`;
function announce(text) { announcer.textContent = text; }

let updateSummary = () => {};
let sections; // the Tasks, Alt text and Manual tests tabs
function buildSummary(rows) {
  const number = el('span', { class: 'ring-number' });
  const arc = className => ['circle', { class: `progress-arc ${className}`, cx: 82, cy: 82, r: 75, pathLength: 100 }];
  const ring = svg({ viewBox: '0 0 164 164' },
    ['circle', { class: 'progress-track', cx: 82, cy: 82, r: 75 }], arc('arc-verified'), arc('arc-unfixed'));
  const draw = (className, from, count) => {
    const circle = ring.querySelector(`.${className}`);
    const part = n => (n / tasks.length) * 100;
    circle.setAttribute('stroke-dasharray', `${part(count)} ${100 - part(count)}`);
    circle.setAttribute('stroke-dashoffset', String(-part(from)));
    circle.style.visibility = count ? 'visible' : 'hidden';
  };
  const counts = el('ul', { class: 'status-counts', role: 'list' });
  const heading = el('h2', { id: 'progress-title' }, 'Progress');
  const next = el('p', { class: 'next-title' });
  const nextLabel = el('p', { class: 'label' });
  const nextMeta = el('p', { class: 'task-meta' });
  const button = el('button', { type: 'button', class: 'button' }, 'Open task', icon('arrow', 'M4 12h15M13 6l6 6-6 6'));
  let target;
  button.addEventListener('click', () => {
    if (!target) return;
    sections.select(0);
    if (target.node.hidden) clearFilters();
    target.open(true, true);
  });
  const startHere = el('div', { class: 'start-here' }, nextLabel, next, nextMeta, button);

  updateSummary = () => {
    const verified = statusCount('verified');
    const closed = closedCount();
    number.textContent = `${closed}/${tasks.length}`;
    draw('arc-verified', 0, verified);
    draw('arc-unfixed', verified, closed - verified); // closed without a fix
    const colors = { verified: 'arc-verified', wontfix: 'arc-unfixed', rejected: 'arc-unfixed' };
    counts.replaceChildren(...Object.entries(OUTCOMES).map(([key, label]) =>
      el('li', {}, el('span', { class: 'count' }, String(statusCount(key))), ` ${label}`,
        colors[key] ? el('span', { class: `swatch ${colors[key]}`, 'aria-hidden': 'true' }) : null)));
    // Unstarted and in-progress work comes first, then fixes waiting for a person to verify them.
    const openRows = rows.filter(r => !isClosed(r.v));
    target = openRows.find(r => state[r.v.rule].status !== 'fixed') || openRows[0];
    button.hidden = !target;
    nextMeta.hidden = !target;
    if (!target) {
      nextLabel.textContent = 'All tasks are closed';
      next.textContent = 'Rescan the page and keep testing it with real people.';
      return;
    }
    nextLabel.textContent = closedCount() || statusCount('progress') || statusCount('fixed') ? 'Up next' : 'Start here';
    next.textContent = titleOf(target.v);
    nextMeta.replaceChildren(badge(severityOf(target.v)), el('span', {}, ROLES[roleOf(target.v)]));
  };
  updateSummary();
  return el('section', { class: 'summary', 'aria-labelledby': 'progress-title' },
    el('div', { class: 'ring-chart' }, ring, el('p', {}, number, ' ', el('span', {}, 'closed'))),
    el('div', { class: 'summary-counts' }, heading, counts),
    startHere);
}

let clearFilters = () => {};
function buildFilters(rows) {
  const roleInputs = [['all', 'Everyone'], ['designer', 'Designer'], ['developer', 'Developer']].map(([value, label]) => {
    const input = el('input', { type: 'radio', name: 'role', value, checked: value === 'all' });
    return { input, node: el('label', { class: 'segment' }, input, el('span', {}, label)) };
  });
  const pick = (id, label, options) => {
    const select = el('select', { id }, ...options.map(([value, text]) => el('option', { value }, text)));
    return { select, node: el('div', { class: 'filter' }, el('label', { for: id }, label), select) };
  };
  const present = new Set(tasks.map(severityOf));
  const severity = pick('filter-severity', 'Severity',
    [['all', 'All severities'], ...SEVERITIES.filter(s => present.has(s)).map(s => [s, capital(s)])]);
  const status = pick('filter-status', 'Status', [['all', 'All statuses'], ...Object.entries(OUTCOMES)]);
  const shown = el('p', { class: 'shown', role: 'status' });
  const clear = el('button', { type: 'button', class: 'button quiet' }, 'Clear filters');

  const apply = () => {
    const role = roleInputs.find(r => r.input.checked).input.value;
    let count = 0;
    for (const row of rows) {
      const match = (role === 'all' || roleOf(row.v) === role || roleOf(row.v) === 'both')
        && (severity.select.value === 'all' || severityOf(row.v) === severity.select.value)
        && (status.select.value === 'all' || outcome(row.v) === status.select.value);
      row.node.hidden = !match;
      if (match) count++;
    }
    shown.textContent = count ? `Showing ${count} of ${plural(tasks.length, 'task')}` : 'No tasks match these filters.';
    const filtered = role !== 'all' || severity.select.value !== 'all' || status.select.value !== 'all';
    if (!filtered && document.activeElement === clear) roleInputs[0].input.focus();
    clear.hidden = !filtered;
  };
  roleInputs.forEach(({ input }) => input.addEventListener('change', () => {
    rows.forEach(row => row.showTab(input.value === 'developer' ? 1 : 0));
    apply();
  }));
  [severity, status].forEach(f => f.select.addEventListener('change', apply));
  clearFilters = () => {
    roleInputs[0].input.checked = true;
    severity.select.value = 'all';
    status.select.value = 'all';
    apply();
  };
  clear.addEventListener('click', clearFilters);
  apply();
  return el('div', { class: 'filters' },
    el('fieldset', {}, el('legend', {}, 'Show tasks for'), el('div', { class: 'segments' }, ...roleInputs.map(r => r.node))),
    severity.node, status.node, el('div', { class: 'filter-result' }, shown, clear));
}

function buildRescan() {
  const button = el('button', { type: 'button', class: 'button' }, 'Rescan page');
  const message = el('div', { class: 'message status', role: 'status' });
  const error = el('div', { class: 'message error', role: 'alert' });
  let busy = false;
  button.addEventListener('click', async () => {
    if (busy) return;
    busy = true;
    button.setAttribute('aria-disabled', 'true');
    error.textContent = '';
    message.textContent = 'Rescanning the page. This usually takes 10 to 30 seconds.';
    save();
    try {
      const response = await fetch('/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: report.url, previousId: report.id })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      message.textContent = 'Rescan complete. Opening the new report.';
      location.href = `/report?id=${encodeURIComponent(data.id)}`;
    } catch (err) {
      message.textContent = '';
      const unreachable = err instanceof TypeError || err instanceof SyntaxError;
      error.textContent = unreachable ? "BetterWeb's server couldn't be reached. Please try again." : err.message;
    } finally {
      busy = false;
      button.removeAttribute('aria-disabled');
    }
  });
  window.addEventListener('pageshow', event => { if (event.persisted) message.textContent = ''; });
  return { button, messages: [message, error] };
}

function buildComparison() {
  const c = report.comparison;
  if (!c) return null;
  if (c.skipped) {
    return el('p', { class: 'notice' }, 'This rescan ended on a different address, so it was not compared with the earlier report and progress did not carry over.');
  }
  const count = change => tasks.filter(v => v.change === change).length;
  const date = new Date(c.previousScannedAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
  return el('section', { class: 'comparison', 'aria-labelledby': 'comparison-title' },
    el('h2', { id: 'comparison-title' }, 'Since the last scan'),
    el('ul', { class: 'status-counts', role: 'list' },
      ...Object.entries({ gone: 'no longer detected', still: 'still found', again: 'found again', new: 'new' })
        .filter(([key]) => key !== 'again' || count('again'))
        .map(([key, label]) => el('li', {}, el('span', { class: 'count' }, String(count(key))), ` ${label}`))),
    el('p', {}, `Compared with ${date}. "No longer detected" means axe didn't find it this time. A person still needs to verify the fix.`));
}

function buildExport() {
  csvBox = el('pre', { id: 'csv' }, buildCsv());
  const download = el('button', { type: 'button', class: 'button' }, 'Download CSV');
  download.addEventListener('click', () => {
    // The byte-order mark helps Excel read accented characters.
    const url = URL.createObjectURL(new Blob(['\ufeff', buildCsv()], { type: 'text/csv;charset=utf-8' }));
    const link = el('a', { href: url, download: `betterweb-${new URL(report.finalUrl).hostname}.csv` });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  return el('section', { class: 'export', 'aria-labelledby': 'log-title' },
    el('h2', { id: 'log-title' }, 'Decision log'),
    el('p', {}, 'Take your tasks, decisions, alt text reviews and test results with you.'),
    el('div', { class: 'actions' },
      copyButton('Copy log as CSV', '', buildCsv), download,
      tasks.length ? copyButton('Copy open tasks for GitHub', '', () =>
        tasks.filter(v => !isClosed(v)).map(githubIssue).join('\n\n---\n\n') || 'No open tasks.') : ''),
    el('details', {}, el('summary', {}, 'View the live log'), csvBox));
}

function render() {
  const heading = document.getElementById('report-title');
  heading.textContent = `Accessibility report for ${report.siteName}`;
  document.title = `${heading.textContent} | BetterWeb`;
  const date = new Date(report.scannedAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
  const counts = report.severities.map(s => `${s.count} ${s.severity}`).join(', ');
  statusText.textContent = `${plural(report.issueCount, 'issue type')} found${counts ? ` (axe severity: ${counts})` : ''}.`;
  const rescan = buildRescan();
  root.append(el('div', { class: 'report-bar' }, el('p', {}, `${report.finalUrl}, scanned ${date}`), rescan.button), ...rescan.messages);

  if (report.aiError) root.append(el('p', { class: 'notice' }, report.aiError));
  if (report.violations.length > report.aiLimit) {
    root.append(el('p', { class: 'notice' }, `AI advice covers the ${report.aiLimit} most severe issues.`));
  }
  if (!report.violations.length) {
    root.append(el('p', {}, 'The automated checks found no issues on this page. That does not mean the page is accessible, so test it manually too.'));
  }
  const comparison = buildComparison();
  const rows = tasks.map(buildTask);
  if (tasks.length) root.append(buildSummary(rows));
  if (comparison) root.append(comparison);
  const taskPanel = [el('h2', {}, 'Tasks'), ...(tasks.length
    ? [buildFilters(rows), el('ol', { class: 'tasks', role: 'list' }, ...rows.map(r => r.node))]
    : [el('p', {}, 'There are no tasks from the automated checks. Continue with the alt text review and manual tests.')])];
  sections = buildTabs('section', 'Report sections', [
    { label: 'Tasks', content: taskPanel },
    { label: 'Alt text review', content: buildAltReview() },
    { label: 'Manual tests', content: buildManualTests() }
  ]);
  const updateCounts = () => [
    ['Tasks', closedCount(), tasks.length, 'closed'],
    ['Alt text review', imagesReviewed(), reviewImages().length, 'reviewed'],
    ['Manual tests', testsDone(), MANUAL_TESTS.length, 'done']
  ].forEach(([label, done, total, word], i) =>
    sections.tabs[i].replaceChildren(`${label} `, el('span', { class: 'tab-count' }, `${done}/${total}`, hidden(` ${word}`))));
  reviewChanged.push(updateCounts);
  const summary = updateSummary;
  updateSummary = () => { summary(); updateCounts(); };
  updateCounts();
  root.append(el('div', { class: 'sections' }, ...sections.nodes), buildExport());
  save();
}

async function load() {
  try {
    const id = new URLSearchParams(location.search).get('id');
    if (!id) throw new Error('No report selected. Open one from Your Reports.');
    const response = await fetch(`/api/reports/${encodeURIComponent(id)}`);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    report = data;
    tasks = [...report.violations, ...(report.resolved || [])];
    storageKey = `betterweb-${id}`;
    const saved = readState(storageKey);
    const earlier = report.comparison?.previousId ? readState(`betterweb-${report.comparison.previousId}`) : {};
    for (const v of tasks) {
      state[v.rule] = saved[v.rule]?.status
        ? saved[v.rule]
        : startingState(v, saved[v.rule] || earlier[v.rule]);
    }
    loadReview(id, report.comparison?.previousId);
    render();
  } catch (err) {
    statusText.textContent = '';
    errorText.textContent = err instanceof TypeError ? "The report couldn't be loaded. Please try again." : err.message;
  }
}
load();
