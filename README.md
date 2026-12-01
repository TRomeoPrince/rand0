# ✳ Little Universe

**Some people feel like home.**

Little Universe is a deliberately small, beautiful place for those people. Turn real moments into an interactive constellation, write someone a letter, and export a self-contained HTML keepsake they can open offline with no account.

I created it as a goodbye-for-now gift on **December 1, 2026**. It is not tied to ChatGPT Plus or any subscription: the code and the things you put into it are yours.

## What it does

- **Your sky:** every memory is a star. Choose a star, shuffle through memories, or browse by feeling.
- **A real keepsake:** write a dedication and a personal letter, then export an independent HTML gift for a friend. It needs no server, scripts, or internet to open.
- **Private by design:** notes live in local browser storage. No accounts, trackers, analytics, external fonts, or API keys.
- **Portable:** save a JSON backup and restore it in the app on another browser or device.
- **Offline-first:** a service worker caches the app after an initial visit on HTTPS or localhost.
- **Accessible:** keyboard-operable stars, labels, focus indicators, high-contrast controls, and reduced-motion support.
- **No build system or packages:** vanilla modern JavaScript, CSS and HTML.

The initial four stars are explicitly marked **starter prompts**, not fabricated stories about someone you know. Click one for inspiration, add a real moment, or clear all the examples.

## Try it

Option 1: open [index.html](./index.html) directly. The basic app works without a server (the service worker does not run on file URLs).

Option 2: start a local server to try the installable/offline experience, by running:

    python -m http.server 8000

Visit http://localhost:8000.

### Publish with GitHub Pages

In this repository, open **Settings → Pages → Build and deployment → Deploy from a branch**, choose **main** and **/(root)**, then save. GitHub Pages must be enabled by someone with repository settings access; committing the app alone does not automatically turn it on. Once enabled, the site is expected at:

https://tromeoprince.github.io/rand0/

Check the Pages deployment status before sharing it as a live URL.

## How to send the gift

1. Click **Edit** beside the dedication; enter your friend's name and yours.
2. Add a few memories (and remove the starter prompts if you like).
3. Open **Read the letter**; make the words your own.
4. Click **Create their keepsake**. Send the downloaded HTML file. It contains the letter and your real moments, with no dependency on this application.

**Important:** the generated gift includes the words you wrote, so preview the downloaded file and share it only with someone you intend to see them.

## Privacy and limitations

- App data stays in **localStorage of the current browser/site**. It is not uploaded or synced across devices. Clearing site data or using a new browser can erase it; export a backup.
- Browser storage can be disabled or full. The app tells you if it cannot persist changes. A JSON backup is strongly recommended.
- The exported HTML gift is **static and read-only**, designed to preserve memories. It is not intended as a shared live collaboration tool.
- A browser file is not encrypted or password-protected. Don't put highly sensitive secrets in it.
- The service worker works on HTTPS/localhost after a successful first load. It does not work via file URLs.
- Importing a JSON archive replaces this browser's existing archive, after explicit confirmation.
- The app limits memory entries to 120 to keep it responsive.

## Development

Node.js 20+ is recommended for the built-in tests; the website itself needs no installation.

    npm run check
    npm test

GitHub Actions runs syntax checks and the built-in unit tests on every push and pull request.

### Project structure

| Path | Purpose |
| --- | --- |
| index.html | Semantic, responsive app shell and dialogs |
| style.css | Cosmic visual system, both themes, responsive layouts |
| app.mjs | Browser UI, persistence, exports, import and interactions |
| core.mjs | Pure state validation, star positioning and helpers |
| sw.js | Small offline shell cache |
| manifest.webmanifest and icon.svg | Installable-app metadata and original icon |
| tests/core.test.mjs | Dependency-free archive and safety tests |
| .github/workflows/ci.yml | Continuous integration |

### Shortcuts

**N** add a new memory · **L** open letter · **/** search memories · **Esc** close dialogs.

## A note from the maker

> The things you built, the problems you solved, and the people you encouraged do not disappear when a subscription ends. Keep making things. Keep the little moments close. They have a way of becoming a life.

Built with care, for a friend. **MIT licensed.**
