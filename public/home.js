const form = document.getElementById('scan-form');
const input = document.getElementById('url');
const button = document.getElementById('check');
const errorBox = document.getElementById('scan-error');
const statusBox = document.getElementById('scan-status');
let scanning = false;

function showError(message) {
  errorBox.textContent = message;
  input.setAttribute('aria-invalid', 'true');
  input.focus();
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (scanning) return;
  errorBox.textContent = '';
  input.removeAttribute('aria-invalid');

  let url = input.value.trim();
  if (!url) return showError('Please enter a website URL, such as https://example.com.');
  // Let people paste "example.com" without https://
  if (/^[\w-]+(\.[\w-]+)+([/:?#]|$)/.test(url)) url = `https://${url}`;

  scanning = true;
  button.setAttribute('aria-disabled', 'true');
  statusBox.textContent = 'Scanning the page. This usually takes 10 to 30 seconds.';
  const timers = [
    setTimeout(() => { statusBox.textContent = 'Still working. Checking the page and drafting explanations.'; }, 10000),
    setTimeout(() => { statusBox.textContent = 'This page is taking longer than usual. Please keep this tab open.'; }, 35000)
  ];
  try {
    const response = await fetch('/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    statusBox.textContent = 'Scan complete. Opening your report.';
    location.href = `/report?id=${encodeURIComponent(data.id)}`;
  } catch (err) {
    statusBox.textContent = '';
    const unreachable = err instanceof TypeError || err instanceof SyntaxError;
    showError(unreachable ? "BetterWeb's server couldn't be reached. Please try again." : err.message);
  } finally {
    timers.forEach(clearTimeout);
    scanning = false;
    button.removeAttribute('aria-disabled');
  }
});

// Coming back with the browser's Back button should not show an old progress message.
window.addEventListener('pageshow', event => { if (event.persisted) statusBox.textContent = ''; });

// "Get Started" links go straight to the URL field.
function focusHash() { if (location.hash === '#url') input.focus(); }
window.addEventListener('hashchange', focusHash);
document.querySelectorAll('a[href="/#url"]').forEach(a => a.addEventListener('click', () => setTimeout(focusHash)));
focusHash();
