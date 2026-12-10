# Offline-first browser regression suite

From the repository root, using Node 22+:

    npm run build
    npm test
    npm install --prefix e2e --no-save --no-package-lock --no-audit --no-fund playwright@1.56.1
    e2e/node_modules/.bin/playwright install --with-deps chromium webkit
    e2e/node_modules/.bin/playwright test --config e2e/playwright.config.cjs

Each case starts a fresh loopback-only Node adapter for the **built** Sites worker, a new browser context and synthetic fixed-timestamp public market quotes. Server upstream calls cannot reach the network; a second Content Security Policy also prohibits external browser connections and frames. No private lists, API keys, hosted environments, remote uploads or live prices are required. Browser binaries are installed only for development/CI.

Coverage: TXT/CSV multi-file preview, invalid file exclusion, duplicates, active-list selection and reload persistence; upgrade of a previously installed worker, cleanup of the old shell, market-response cache exclusion, and offline relaunch. Chromium tests loss of network transport; WebKit tests an origin-wide 503 outage. The mobile-only test also rotates the viewport and opens/closes the actual watchlist/import UI.

The WebKit device profile is emulation on Linux, not an assertion of testing on a physical iPhone. Traces and screenshots for failures are uploaded to the GitHub Actions run.
