# BetterWeb

BetterWeb checks a web page for accessibility problems. It runs axe-core in a real browser, then uses Claude to explain each problem in plain language and suggest a fix for designers and developers.

## How to run

You need [Node.js](https://nodejs.org) (version 24 was used to build this), Git, and an Anthropic API key.

### 1. Set up (first time only)

Download the project and go into its folder:

```bash
git clone https://github.com/juaquin0/BetterWeb.git
cd BetterWeb
```

Install the packages and the browser BetterWeb uses to scan pages:

```bash
npm install
npx playwright install chromium
```

Make your settings file:

```bash
cp .env.example .env
```

Open `.env` in a text editor and replace `your-api-key-here` with your Anthropic API key. Git ignores this file, so your key stays private.

### 2. Start the server

From the project folder, run:

```bash
npm start
```

When the server is ready, Terminal shows:

```
BetterWeb is running at http://localhost:3000
```

### 3. Use BetterWeb

Open http://localhost:3000 in your browser. Paste a web address that starts with `http://` or `https://`, then select **Check**.

Keep Terminal open while you use the site.

### 4. Stop the server

Download the CSV from any report you want to keep, then press **Ctrl+C** in Terminal. Reports are kept only in memory, so they disappear when the server stops.

### Restart after changes

After you change `.env` or pull new code, press **Ctrl+C**, then run:

```bash
npm start
```

## If something goes wrong

| Message | What it means | What to do |
| --- | --- | --- |
| `EADDRINUSE` | BetterWeb is already running. | Open http://localhost:3000, or press **Ctrl+C** in the other Terminal window to stop that copy. |
| "ANTHROPIC_API_KEY is not set" | `.env` is missing or has no key. | Run `cp .env.example .env`, add your key, then restart. |
| "The AI service rejected the API key" | The key in `.env` is wrong or expired. | Put a working key in `.env`, then restart. |
| `Executable doesn't exist` | The scanning browser isn't installed. | Run `npx playwright install chromium`. |
| "Please wait ... before scanning again" | You can scan only once every 10 seconds. | Wait a few seconds and try again. |

## Limits

- It checks one page at a time, not a whole site.
- Automated checks find only some accessibility problems. The manual tests in each report cover the rest, and no result guarantees compliance.
- It doesn't scan `localhost` or private network addresses.
