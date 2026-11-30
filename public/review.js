// Human review: alt text and manual tests. Uses the helpers in report.js, which loads after this file.
const ALT_CHOICES = { good: 'Good', fix: 'Needs work', decorative: 'Decorative' };
const TEST_RESULTS = { todo: 'Not tested', pass: 'Passed', problem: 'Problem found', na: "Doesn't apply" };

const MANUAL_TESTS = [
  {
    id: 'keyboard', title: 'Use the page with only a keyboard', time: '5 minutes',
    wcag: '2.1.1 Keyboard, 2.1.2 No Keyboard Trap, 2.4.3 Focus Order, 2.4.7 Focus Visible',
    steps: ['Put your mouse aside and reload the page.',
      'Press Tab to move forward and Shift+Tab to move back. In Safari, you may need to turn on Tab for links in Settings first.',
      'Use Enter or Space on buttons, links, menus and pop-ups.'],
    look: 'You can reach and use everything, always see where you are, move in a sensible order, and never get stuck.'
  },
  {
    id: 'zoom', title: 'Zoom in to 200% and 400%', time: '3 minutes',
    wcag: '1.4.4 Resize Text, 1.4.10 Reflow',
    steps: ['Make the browser window about 1280 pixels wide.',
      'Press Command and + (Ctrl and + on Windows) until you reach 200%, then 400%.',
      'Scroll through the whole page at each size.'],
    look: 'Nothing is cut off or overlapping. At 400%, you should not have to scroll sideways to read text.'
  },
  {
    id: 'screenreader', title: 'Listen with a screen reader', time: '10 minutes',
    wcag: '1.3.1 Info and Relationships, 2.4.4 Link Purpose, 4.1.2 Name, Role, Value',
    steps: ['On a Mac, press Command+F5 to start VoiceOver. On Windows, use NVDA, which is free.',
      'Read from the top of the page. Then move by headings and by links.',
      'Try the main task, such as a search or sign-up, without looking at the screen.'],
    look: 'Headings, links, buttons and images make sense when you only hear them.'
  },
  {
    id: 'headings', title: 'Check headings and labels', time: '3 minutes',
    wcag: '1.3.1 Info and Relationships, 2.4.6 Headings and Labels',
    steps: ['Read only the headings, from top to bottom.',
      'Check that text that looks like a heading is marked up as one.',
      'Read the labels on buttons, links and form fields.'],
    look: 'The headings work like an outline, and each label says what it is for.'
  },
  {
    id: 'color', title: 'Check that color is not the only clue', time: '3 minutes',
    wcag: '1.4.1 Use of Color, 1.4.3 Contrast (Minimum)',
    steps: ['View the page in grayscale. On a Mac, use Color Filters in Accessibility settings.',
      'Look at links, errors, charts, required fields and selected items.',
      'Check text placed over photos or gradients, which automated tools often cannot measure.'],
    look: 'You can still tell things apart, and all text is easy to read.'
  },
  {
    id: 'media', title: 'Check video and audio', time: '5 minutes',
    wcag: '1.2.2 Captions (Prerecorded), 1.2.5 Audio Description (Prerecorded)',
    steps: ['Play each video with the sound off and the captions on.',
      'Listen without watching.'],
    look: 'Captions are accurate, and important visual information is also spoken.'
  },
  {
    id: 'motion', title: 'Check movement and flashing', time: '2 minutes',
    wcag: '2.2.2 Pause, Stop, Hide, 2.3.1 Three Flashes or Below Threshold',
    steps: ['Look for carousels, autoplay video and animation that lasts longer than 5 seconds.',
      'Try to pause, stop or hide each one using the keyboard.'],
    look: 'Moving content can be paused, and nothing flashes more than three times in a second.'
  },
  {
    id: 'forms', title: 'Make a mistake in a form', time: '5 minutes',
    wcag: '3.3.1 Error Identification, 3.3.2 Labels or Instructions, 3.3.3 Error Suggestion',
    steps: ['Find a form you can safely test. Do not submit real personal information.',
      'Leave a required field empty or enter something invalid.',
      'Try to find and fix the error using the keyboard.'],
    look: 'Each field has a label, and errors say in text what went wrong and how to fix it.'
  }
];

let review = { images: {}, tests: {} };
let reviewKey;
const reviewChanged = [];

function loadReview(id, previousId) {
  reviewKey = `betterweb-review-${id}`;
  const saved = readState(reviewKey);
  const earlier = previousId ? readState(`betterweb-review-${previousId}`) : {};
  for (const image of reviewImages()) {
    // The id changes when the image or its alt text changes, so only unchanged images keep their review.
    review.images[image.id] = { choice: '', better: '', ...(saved.images?.[image.id] || earlier.images?.[image.id]) };
  }
  for (const test of MANUAL_TESTS) {
    const old = earlier.tests?.[test.id];
    // After a rescan the page may have changed, so tests start over but keep their notes.
    review.tests[test.id] = saved.tests?.[test.id]
      || { result: 'todo', notes: old?.notes || '', last: old ? (old.result === 'todo' ? old.last || '' : old.result) : '' };
  }
}

function saveReview() {
  try { sessionStorage.setItem(reviewKey, JSON.stringify(review)); } catch { /* storage is optional */ }
  if (csvBox) csvBox.textContent = buildCsv();
  reviewChanged.forEach(f => f());
}

const reviewImages = () => report.images?.items || [];
const imagesReviewed = () => reviewImages().filter(i => review.images[i.id].choice).length;
const testsDone = () => MANUAL_TESTS.filter(t => review.tests[t.id].result !== 'todo').length;

// Simple, predictable hints. They never decide whether alt text is good.
function altHint(image, siblings) {
  const text = image.text.trim();
  if (image.state !== 'text') return '';
  if (/\.(jpe?g|png|gif|svg|webp|avif)$/i.test(text) || /^(img|dsc|image)[-_ ]?\d+$/i.test(text)) return 'This looks like a file name.';
  if (/^(image|photo|picture|graphic|icon|logo|banner|alt|alt text|untitled|placeholder)$/i.test(text)) return 'This is too general to describe the image.';
  if (/^(an? )?(image|photo|picture|graphic) of /i.test(text)) return 'Screen readers already say it is an image, so "image of" is usually not needed.';
  if (text.length > 150) return 'This is long. Consider shorter alt text with details in the page text.';
  if (siblings.some(other => other.id !== image.id && other.text.trim().toLowerCase() === text.toLowerCase())) return 'Another image has the same alt text.';
  return '';
}

function altAdvice(image, s) {
  if (s.choice === 'decorative') {
    if (image.linked) return 'This image is in a link or button, which still needs a readable name from its text or this alt text.';
    if (image.state !== 'empty') return 'Use alt="" so screen readers skip it. For an SVG, use aria-hidden="true".';
    return 'Already set up as decorative. No change needed.';
  }
  if (s.choice === 'fix' && !s.better.trim()) return 'Write better alt text below so you have it ready.';
  return '';
}

function buildImageCard(image, index, siblings) {
  const id = `image-${index}`;
  const s = review.images[image.id];
  const thumb = typeof image.thumb === 'string' && image.thumb.startsWith('data:image/jpeg;base64,')
    ? el('img', { src: image.thumb, alt: `Image to review: ${image.name}` })
    : el('p', {}, 'No preview available');
  const current = {
    text: () => el('p', { class: 'alt-text' }, `“${image.text}”`),
    empty: () => el('p', { class: 'alt-text' }, 'Empty. Screen readers skip this image.'),
    missing: () => el('p', { class: 'alt-text' }, 'Missing. Screen readers may skip it or read the file name.')
  }[image.state]();
  const hint = altHint(image, siblings);

  // Missing or empty alt text can't be marked Good: it is either decorative or needs work.
  const choices = Object.entries(ALT_CHOICES).filter(([key]) => key !== 'good' || image.state === 'text');
  const advice = el('p', { class: 'alt-advice', id: `${id}-advice` });
  const better = el('textarea', { id: `${id}-better`, rows: '2' });
  better.value = s.better;
  const field = el('div', { class: 'field' },
    el('label', { for: `${id}-better` }, 'Better alt text', hidden(` for image ${index + 1}`)), better);
  better.addEventListener('input', () => { s.better = better.value; refresh(); saveReview(); });

  const fieldset = el('fieldset', {}, el('legend', {}, 'Your review', hidden(` of image ${index + 1}, ${image.name}`)),
    el('div', { class: 'choices' }, ...choices.map(([key, label]) => {
      const radio = el('input', { type: 'radio', name: `${id}-choice`, value: key, checked: s.choice === key });
      radio.addEventListener('change', () => {
        s.choice = key;
        refresh();
        saveReview();
        announce(`${label}. ${imagesReviewed()} of ${plural(siblings.length, 'image')} reviewed.`);
      });
      return el('label', { class: 'choice' }, radio, el('span', {}, label));
    })));
  const meta = [image.linked ? 'In a link or button' : '', image.count > 1 ? `Used ${image.count} times` : ''].filter(Boolean).join(', ');

  const node = el('li', { class: 'image-card' },
    el('div', { class: 'thumb' }, thumb),
    el('h3', {}, `${index + 1}. ${image.name}`),
    meta ? el('p', { class: 'image-meta' }, meta) : null,
    el('p', { class: 'label' }, 'Current alt text'), current,
    hint ? el('p', { class: 'change' }, hint) : null,
    fieldset, advice, field);
  function refresh() {
    node.classList.toggle('closed', Boolean(s.choice));
    advice.textContent = altAdvice(image, s);
    field.hidden = s.choice !== 'fix';
  }
  refresh();
  return { node, image };
}

function buildAltReview() {
  const images = reviewImages();
  const total = report.images?.total || 0;
  const section = [el('h2', {}, 'Alt text review')];
  if (!report.images) {
    section.push(el('p', { class: 'notice' }, 'This report has no image data because the server was running an older version of BetterWeb. Download any CSV you need, restart the server, then scan the page again.'));
    return section;
  }
  if (report.images.failed && !images.length) {
    section.push(el('p', { class: 'notice' }, 'The images on this page could not be listed. Rescan the page to try again.'));
    return section;
  }
  if (!images.length) {
    section.push(el('p', {}, 'No visible images were found. Images added with CSS are not listed here.'));
    return section;
  }
  const cards = images.map((image, i) => buildImageCard(image, i, images));
  const shown = el('p', { class: 'shown', role: 'status' });
  const select = el('select', { id: 'filter-images' },
    ...[['all', 'All images'], ['todo', 'Not reviewed'], ['missing', 'Missing alt text'], ...Object.entries(ALT_CHOICES)]
      .map(([value, text]) => el('option', { value }, text)));
  const apply = () => {
    let count = 0;
    for (const { node, image } of cards) {
      const { choice } = review.images[image.id];
      const match = select.value === 'all' || (select.value === 'todo' && !choice)
        || (select.value === 'missing' && image.state === 'missing') || select.value === choice;
      node.hidden = !match;
      if (match) count++;
    }
    shown.textContent = count ? `Showing ${count} of ${plural(images.length, 'image')}` : 'No images match this filter.';
  };
  select.addEventListener('change', apply);
  apply();
  section.push(
    el('p', {}, 'axe can tell when alt text is missing, but only a person can tell if it is right. Say the alt text out loud: would it make sense to someone who cannot see the image?'),
    total > images.length ? el('p', { class: 'notice' }, `Showing the first ${images.length} of ${total} different images.`) : '',
    el('div', { class: 'filters' },
      el('div', { class: 'filter' }, el('label', { for: 'filter-images' }, 'Show'), select),
      el('div', { class: 'filter-result' }, shown)),
    el('ol', { class: 'image-grid', role: 'list' }, ...cards.map(c => c.node)),
    el('p', {}, 'Hidden images and images added with CSS are not listed.'));
  return section;
}

function buildTest(test, index) {
  const id = `test-${index}`;
  const s = review.tests[test.id];
  const toggle = el('button', { type: 'button', class: 'task-toggle', 'aria-expanded': 'false', 'aria-controls': `${id}-body` },
    el('span', {}, test.title), icon('chevron', 'M6 9l6 6 6-6'));
  const select = el('select', { id: `${id}-result`, 'aria-describedby': `${id}-hint` },
    ...Object.entries(TEST_RESULTS).map(([value, label]) => el('option', { value }, label)));
  const notes = el('textarea', { id: `${id}-notes`, rows: '3' });
  notes.value = s.notes;
  const hint = el('p', { class: 'task-hint', id: `${id}-hint` });
  const number = el('span', { class: 'task-number', 'aria-hidden': 'true' });
  const body = el('div', { class: 'task-body', id: `${id}-body`, hidden: true },
    el('p', { class: 'label' }, 'What to do'),
    el('ol', { class: 'test-steps' }, ...test.steps.map(step => el('li', {}, step))),
    el('p', {}, el('span', { class: 'label' }, 'What to look for: '), test.look),
    el('p', {}, el('span', { class: 'label' }, 'Related WCAG criteria: '), test.wcag),
    el('div', { class: 'field' }, el('label', { for: `${id}-notes` }, 'Notes', hidden(` for ${test.title}`)), notes));
  const open = show => { toggle.setAttribute('aria-expanded', String(show)); body.hidden = !show; };
  toggle.addEventListener('click', () => open(body.hidden));

  const node = el('li', { class: 'task' },
    el('div', { class: 'task-head' }, number,
      el('div', { class: 'task-title' }, el('h3', {}, toggle),
        el('p', { class: 'task-meta' }, el('span', {}, `About ${test.time}`),
          s.last ? el('span', { class: 'change' }, `Last scan: ${TEST_RESULTS[s.last]}`) : null)),
      el('div', { class: 'task-status' },
        el('label', { for: `${id}-result` }, 'Result', hidden(` for ${test.title}`)), select)),
    hint, body);
  function refresh() {
    const done = s.result !== 'todo';
    select.value = s.result;
    node.classList.toggle('closed', done);
    number.replaceChildren(done && s.result !== 'problem' ? icon('check', 'M5 12.5l4.5 4.5L19 7.5')
      : s.result === 'problem' ? '!' : String(index + 1).padStart(2, '0'));
    hint.textContent = s.result === 'problem' && !s.notes.trim() ? 'Add notes about what went wrong and where.' : '';
  }
  select.addEventListener('change', () => {
    s.result = select.value;
    if (s.result === 'problem' && !s.notes.trim()) open(true);
    refresh();
    saveReview();
    announce(`${test.title}: ${TEST_RESULTS[s.result]}. ${testsDone()} of ${MANUAL_TESTS.length} tests done.`);
  });
  notes.addEventListener('input', () => { s.notes = notes.value; refresh(); saveReview(); });
  refresh();
  return node;
}

function buildManualTests() {
  const link = el('a', { href: report.finalUrl, target: '_blank', rel: 'noopener noreferrer', class: 'button quiet' }, 'Open the page', hidden(' (opens in a new tab)'));
  return [
    el('h2', {}, 'Manual tests'),
    el('p', {}, 'These take about 35 minutes in total and find problems that automated checks miss. Passing them does not mean the page is accessible to everyone.'),
    /^https?:\/\//.test(report.finalUrl) ? el('p', {}, link) : '',
    el('ol', { class: 'tasks', role: 'list' }, ...MANUAL_TESTS.map(buildTest))
  ];
}

// Extra CSV rows, in the same column order as the task rows.
function reviewRows() {
  const images = reviewImages().map(image => {
    const s = review.images[image.id];
    const now = { text: image.text, empty: '(empty)', missing: '(missing)' }[image.state];
    return [`Image: ${image.name}. Current alt text: ${now}`, '', ALT_CHOICES[s.choice] || '', s.choice === 'fix' ? s.better : '',
      'Review alt text', 'Designer + developer', '', s.choice ? 'Reviewed' : 'Not reviewed', '', 'Alt text'];
  });
  const tests = MANUAL_TESTS.map(test => {
    const s = review.tests[test.id];
    return [test.title, '', '', s.notes, 'Manual test', 'Designer + developer', '', TEST_RESULTS[s.result], '', 'Manual test'];
  });
  return [...images, ...tests];
}
