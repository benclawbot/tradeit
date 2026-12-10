![TradeIt: a mobile-first market charting workspace](docs/tradeit-banner.webp)

# TradeIt

**[Open TradeIt](https://tradeit.benclawbot.chatgpt.site/)**

A charting workspace for stocks, ETFs, crypto and foreign exchange. Search a symbol, mark up its chart, and keep it in a watchlist you organize yourself. No sign-in or brokerage account required. TradeIt is for analysis; it does not place orders.

## Screenshots

**Desktop:** two charts, the drawing guide, and a grouped watchlist.

![TradeIt desktop with BTC candles, EUR/CHF reference rates, and the drawing tools](docs/screenshots/desktop-workspace.jpg)

**Mobile:** the chart and the expanded Draw guide.

<img src="docs/screenshots/mobile-chart.jpg" width="298" alt="TradeIt mobile chart with the navigation tabs">
<img src="docs/screenshots/mobile-drawing-guide.jpg" width="298" alt="TradeIt mobile Draw panel with left-aligned tool labels and tap counts">

## Start charting

Open the app and search for a ticker, company name or currency pair such as **EUR/CHF**. On a phone, pinch a native chart to zoom around your fingers, or use the bottom tabs to switch between **Chart**, **Watchlist**, **Draw** and **Settings**. The chart price shows the source and provider period/date when available. The indicator chevron collapses labels to one line without turning off the plots. Each drawing tool shows what it does and how many taps it needs. Selecting a tool on a phone dismisses the drawer so your next tap lands on the chart. On iPad and desktop, open a second chart pane or drag the Watchlist and Draw panels by their dotted handles. Their positions are saved on that device.

| Market | What the chart shows |
| --- | --- |
| Stocks & ETFs | Native charts are tried first, whether or not you have an API key. For supported daily, weekly and monthly symbols, you can add your own Alpha Vantage key in **Settings** as a fallback. If native data is unavailable, a supported symbol can open in an embedded TradingView chart; TradeIt’s native drawings and indicators do not apply to that view. |
| Crypto | Price candles for supported exchange pairs. The app preserves explicit venues and never substitutes a different quote currency. Available history depends on the exchange feed. |
| FX | ECB reference rates via [Frankfurter](https://frankfurter.dev/), not live bid/ask prices. Daily points show published fixings; weekly and monthly points show the last available fixing in each period. There are no invented intraday ranges or volumes. |

## Bring your watchlists

1. Open **Watchlist → Import lists**. Select one or more [TradingView TXT exports](https://www.tradingview.com/support/solutions/43000487233-how-to-import-or-export-a-watchlist/) or ticker-only CSV files.
2. Review the ticker, duplicate and skipped counts. Pick which list should open, then confirm. Each valid file becomes a separate list; existing lists are not replaced.
3. Hold a ticker row and drag it to reorder it. Hold and release on the same row (or right-click it on a computer) to insert a section above, add a ticker below, move the row, flag it, open its chart or details, or remove it.
4. Choose a flag in that row menu, then tap its color above the list to show only matching tickers. Tap **All** to clear the filter. You can set a one-shot price alert from the same menu. It checks independently while TradeIt is open and visible, even for symbols outside the selected list. Stale or undated quotes cannot trigger. Stocks may use recent closing prices and FX may use dated reference rates; there are no push or background alerts. The TradingView link opens an external chart; TradeIt cannot place orders.

Tap the pencil next to the watchlist selector to rename the current list right there. Use **+ Section** for a new section, the section’s **⋯** menu to rename, move, or delete it, and a ticker’s **Move to section** action to assign it. Deleting a section moves its tickers to **Ungrouped**. Tap **Undo** right after moving or deleting a ticker or section to put it back. **Delete list** asks for confirmation and affects only the selected list, not your chart drawings.

## Install and storage

- **iPhone or iPad:** open TradeIt in Safari, then tap **Share → Add to Home Screen**. Enable **Open as Web App** if shown, then tap **Add**.
- **Android:** open it in Chrome and tap **Install** in the app, or use the browser menu’s **Install app / Add to Home screen**.
- The app shell can reopen offline after it has been cached. Fetching prices and loading embedded charts require a connection.

Watchlist imports are read on your device. The complete lists, chart preferences and drawings do not sync across devices. The app requests quotes for the active watchlist and for symbols you have armed as alerts; these symbols are sent to the relay or the named data provider. Inactive lists without armed alerts are not fetched in the background.

Use **Data settings → Workspace backup → Export workspace** to download the saved workspace as JSON. If another tab changed the same file, TradeIt warns instead of overwriting it, and the export includes your unsaved draft separately. Backups do not include API keys. **Restore from backup…** previews a local merge of watchlists, drawings, and missing settings without replacing existing entries. If TradeIt detects an older on-device copy, **Review earlier local watchlists** offers recovery.

An Alpha Vantage key is session-only by default. Choose **Remember on this device** to keep it in that browser. A key is sent directly to Alpha Vantage when needed, not to TradeIt’s server. Safari and the iPad Home Screen app use separate storage. **Test saved key** verifies the connection without revealing the key.

## Build and test

From the repository root, with Node.js 22+ and npm installed:

```sh
npm run build
npm test
```

The build embeds the browser assets into the Worker; the entry point is `dist/server/index.js`. When deploying to your own ChatGPT Site, supply its own `.openai/hosting.json`. No deployment credentials or account-specific manifest are required to build or run the tests.

| Path | Contents |
| --- | --- |
| `dist/` | Browser source: HTML, CSS, chart modules, PWA manifest and offline worker |
| `dist/indicators/` | Bundled technical indicator scripts |
| `server/` | Build script, Worker entry and read-only market data routes |
| `checks/` | Automated tests for chart interactions, feeds, imports, watchlists and PWA behavior |

No API keys, personal accounts, invitation data or private watchlists are bundled. The searchable stock directory is a discovery aid, not a guarantee of price coverage.


## Testing and hosting

GitHub Actions runs the unit suite and browser smoke tests in desktop Chromium and mobile WebKit with synthetic market data. To run the browser suite locally, see [the browser test instructions](e2e/README.md).

The public relay bounds request budgets and coalesces identical requests. Set a D1 binding named `MARKET_BUDGET` and apply the SQL in `drizzle/` for a shared deployment-wide budget. The database holds only a single anonymous counter; it does not store tickers, IP addresses, or account data. Without the binding, standalone deployments retain the in-memory limits.
