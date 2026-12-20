![TradeIt: a mobile-first market charting workspace](assets/project-house-research-hero.webp)

# TradeIt

**[Open TradeIt](https://tradeit.benclawbot.chatgpt.site/)**

A charting workspace for stocks, ETFs, crypto and foreign exchange. Search a symbol, mark up its chart, and keep it in a watchlist you organize yourself. No sign-in or brokerage account required. TradeIt is for analysis; it does not place orders.

## Screenshots

**Desktop:** two charts, the drawing guide, and a grouped watchlist.

![TradeIt desktop with BTC candles, EUR/CHF reference rates, and the drawing tools](docs/screenshots/desktop-workspace.jpg)

**Mobile:** the chart and the expanded Draw guide.

<img src="docs/screenshots/mobile-chart-polished.jpg" width="298" alt="TradeIt mobile chart with the navigation tabs">
<img src="docs/screenshots/mobile-drawing-guide.jpg" width="298" alt="TradeIt mobile Draw panel with left-aligned tool labels and tap counts">

**Portfolio** (synthetic demo data):

<img src="docs/screenshots/mobile-portfolio.jpg" width="265" alt="Phone Portfolio with balances and an equity curve labeled by date and currency">

<img src="docs/screenshots/mobile-asset-ledger.jpg" width="265" alt="Filtered asset ledger with edit actions on phone">

<img src="docs/screenshots/mobile-transaction-ticket.jpg" width="265" alt="Mobile Buy form prefilled with an editable USD quote">

![TradeIt desktop comparing a stock with its benchmark using normalized returns](docs/screenshots/desktop-comparison.jpg)

## Start charting

Open the app and search for a ticker, company name or currency pair such as **EUR/CHF**. On a phone, pinch a native chart to zoom around your fingers, or use the bottom tabs to switch between **Chart**, **Watchlist**, **Draw** and **Settings**. The chart price shows the source and provider period/date when available. The indicator chevron collapses labels to one line without turning off the plots. Each drawing tool shows what it does and how many taps it needs. On phones, pull down from a sheet header to dismiss it; editing and confirmation dialogs are protected. Selecting a tool on a phone dismisses the drawer so your next tap lands on the chart. On iPad and desktop, open a second chart pane or drag the Watchlist and Draw panels by their dotted handles. Their positions are saved on that device.

| Market | What the chart shows |
| --- | --- |
| Stocks & ETFs | Native charts are tried first. During an outage, open the interactive Yahoo Finance chart, add a free personal Alpha Vantage key for supported daily/weekly/monthly history, or import a daily OHLC CSV. Previously loaded history may be shown as saved, not live. TradeIt drawings need a native chart. |
| Crypto | Price candles for supported exchange pairs. The app preserves explicit venues and never substitutes a different quote currency. Available history depends on the exchange feed. |
| FX | Daily, weekly and monthly charts show labeled ECB reference observations via [Frankfurter](https://frankfurter.dev/). 1H and 4H use genuine OHLC from Yahoo Finance or the exact fiat pair on [Kraken](https://docs.kraken.com/api-reference/market-data/get-ohlc-data) where available. Unsupported intervals offer the daily view or the external Yahoo chart, not fabricated bars. |

## Bring your watchlists

1. Open **Watchlist → Import lists**. Select one or more [TradingView TXT exports](https://www.tradingview.com/support/solutions/43000487233-how-to-import-or-export-a-watchlist/) or ticker-only CSV files.
2. Review the ticker, duplicate and skipped counts. Pick which list should open, then confirm. Each valid file becomes a separate list; existing lists are not replaced.
3. Hold a ticker row and drag it to reorder it. Hold and release on the same row (or right-click it on a computer) to insert a section above, add a ticker below, move the row, flag it, open its chart or details, or remove it.
4. Choose a flag in that row menu, then tap its color above the list to show only matching tickers. Tap **All** to clear the filter. You can set a one-shot price alert from the same menu. It checks independently while TradeIt is open and visible, even for symbols outside the selected list. Stale or undated quotes cannot trigger. Stocks may use recent closing prices and FX may use dated reference rates; there are no push or background alerts. The Yahoo Finance link opens an external chart; TradeIt cannot place orders.

Tap the pencil next to the watchlist selector to rename the current list right there. Use **+ Section** for a new section, the section’s **⋯** menu to rename, move, or delete it, and a ticker’s **Move to section** action to assign it. Deleting a section moves its tickers to **Ungrouped**. Tap **Undo** right after moving or deleting a ticker or section to put it back. **Delete list** asks for confirmation and affects only the selected list, not your chart drawings.

## Install and storage

- **iPhone or iPad:** open TradeIt in Safari, then tap **Share → Add to Home Screen**. Enable **Open as Web App** if shown, then tap **Add**.
- **Android:** open it in Chrome and tap **Install** in the app, or use the browser menu’s **Install app / Add to Home screen**.
- The app shell can reopen offline after it has been cached. Fetching prices and loading embedded charts require a connection.

Watchlist imports are read on your device. The complete lists, chart preferences and drawings do not sync across devices. The app requests quotes for the active watchlist and for symbols you have armed as alerts; these symbols are sent to the relay or the named data provider. Inactive lists without armed alerts are not fetched in the background.

Use **Data settings → Workspace backup → Export workspace** to download the saved workspace as JSON. If another tab changed the same file, TradeIt warns instead of overwriting it, and the export includes your unsaved draft separately. Backups do not include API keys. **Restore from backup…** previews a local merge of watchlists, drawings, and missing settings without replacing existing entries. If TradeIt detects an older on-device copy, **Review earlier local watchlists** offers recovery.

An Alpha Vantage key is session-only by default. Choose **Remember on this device** to keep it in that browser. A key is sent directly to Alpha Vantage when needed, not to TradeIt’s server. Safari and the iPad Home Screen app use separate storage. **Test saved key** verifies the connection without revealing the key.

## Chart tools and workspace exports

- **Replay**: tap a historical candle or use the start slider, then play, pause, step and return to the latest bars without opening another chart.
- **Studies → Strategy Tester**: run a test and review the report’s metrics and fills. The same menu holds comparison, chart studies, alerts and the local indicator editor.
- **Data settings → Workspace export & transfer** (under **⋯** on mobile): local watchlist and candle export, plus selective workspace transfer.

| Area | What you can do |
| --- | --- |
| Workspace exports | Export the selected watchlist as TXT or native candle data as CSV; transfer selected workspace categories in a local backup. |
| Chart tools | Compare performance on a common base, calculate ratios or spreads, and pin a normalized comparison to the native chart. Save a named two-pane layout, reuse its studies, mark risk/reward, and organize chart objects. Heikin Ashi uses synthetic candle values; the price-volume view is estimated from OHLCV, not bid/ask footprint data. |
| Replay and backtesting | Step through historical bars and test an included strategy with next-open fills and configurable fees. |
| Alerts | Combine up to three price, moving average, RSI, or trendline conditions. Fire once or on re-entry when TradeIt is open and visible. Closed-app delivery is not enabled. |
| Indicator editor | Save small on-device Pine-style indicators using OHLC, volume, SMA, EMA or RSI. This is not a full Pine compiler or access to the TradingView community library. |

## Portfolio

On phones, tap **Portfolio** in the bottom bar. On desktop, use the toolbar. Choose a base currency and record deposits, withdrawals, purchases, sales, dividends, fees and valuation marks. A new transaction defaults to Buy. Search by ticker or company name and select a listing to prefill its latest available, editable unit price in the quote currency. For foreign positions, the original amounts stay in that currency; portfolio totals use a dated reference rate or the actual rate you enter. Sell all fills the quantity available on the selected date, and the ledger rejects oversells. Estimated equity, net deposits, gains and average-cost realized/unrealized amounts are shown separately. The equity curve uses date and base-currency axes and distinguishes total equity from net deposits. It is built from recorded entries and marks, not assumed daily live prices. Tap an asset to open its transactions and edit an entry. For a held stock or ETF, the native chart shows a green average-entry line in the chart’s quote units when the original cost is known. Buy fees are included; editing a ticket updates the line and closing the position removes it. The line is not a drawing and does not change chart autoscale. Available same-currency chart closes can be added locally; stale valuations are labeled.

Under **Portfolio → Backup**, download a JSON backup for restoration or CSV for a spreadsheet. Import JSON to preview the entries first. Merging preserves existing records, skips identical entries and refuses conflicting IDs or incompatible currencies. Both the ledger and the backups are local; no account, automatic cloud sync, or broker execution.

This release does not provide licensed streaming stock/FX coverage, global options or order-flow feeds, background push, a full Pine runtime, or live broker connectivity.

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

## Reliability update

- **Portfolio:** Buying and selling still use editable units and native-currency unit prices. A quote can no longer become a dividend or cash deposit, and switching listings invalidates a leftover quote or exchange rate. The ledger uses consistent fractional quantities; it checks sell limits and surfaces ambiguous backup ordering rather than quietly changing results.
- **Local work:** Drawings save when you finish dragging, including when two panes show the same symbol. Workspace exports check that their JSON can be restored. Restore previews let you choose the layout, the restored watchlist to open, or unsaved drafts from the backup. Portfolio data still has a separate backup. Workspace JSON excludes credentials, alerts, named layouts and custom studies; downloaded files are unencrypted.
- **Phone and tablet:** A fresh landscape launch opens directly to a usable chart instead of two drawers. On narrow screens TradeIt temporarily shows one pane and restores the selected split when space permits. Menus are keyboard accessible and leaving an unfinished portfolio ticket is guarded.
- **Feeds, replay and alerts:** Quotes carry the available provider timestamp; FX stays labeled as reference data. Native drawing controls explain when you open an external Yahoo Finance chart. Compare, Heikin Ashi and CSV respect revealed replay candles. Technical alerts poll keyless feeds with backoff; watchlist price alerts pause when their symbols belong to no list. Alerts still require an open app. No paid feed, broker integration, or cloud sync was added.
- **Updates and keys:** The PWA matches the new app shell to its own assets without clearing local data. Data settings confirm whether the optional key is remembered on this device or active only until reload. If you previously lost a list, review any earlier local copy or restore a backup; an update does not recreate deleted browser storage.

![TradeIt chart after a fresh phone-landscape launch, with synthetic test candles](docs/screenshots/mobile-landscape.jpg)

### Market-feed regression coverage

Tests cover a stock feed outage, labeled saved/CSV history, exact-pair and interval validation for 1H/4H FX, the daily ECB fallback, and ticker-currency asset details with base-currency portfolio totals. The browser test scenarios include recovering a native chart from a local, synthetic CSV and preserving it across reload. Import a daily comma-separated Date, Open, High, Low, Close CSV (Volume optional) under **Add free chart data**. It stays on this device and never represents a live quote.

**LVMH 1H / 4H:** If native history is unavailable for MC.PA, download the latest Paris Equities ZIP from Euronext using the chart’s **Load free LVMH intraday data** panel. Choose that ZIP (or its extracted CSV) on the same device. TradeIt matches FR0000121014, XPAR, EUR and central-order-book trades, then builds UTC candles locally. Its coverage is only the trades in the file, not a continuous feed or long-term intraday history. No exchange trades are uploaded, bundled or relayed by TradeIt.
