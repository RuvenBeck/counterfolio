# Counterfolio

Counterfolio is a local-first, open-source CS2 inventory tracker and read-only trading suite for Windows. It combines multiple Steam accounts, Storage Units, immutable acquisition history, provider-aware valuations, overlapping portfolios, charts, a trade planner, review workflows, and Excel export in one desktop app.

![Counterfolio dashboard](./counterfolio-preview.png)

> **Beta and unofficial:** Counterfolio is not affiliated with Valve. Public inventory support uses Steam Community data. Private history and CS2 Game Coordinator features are experimental, opt-in, rate-limited, and can break when Steam changes. Counterfolio never buys, sells, lists, or sends a trade.

## Features

- Windows desktop app with encrypted local secrets, SQLite/WAL, tray mode, and no telemetry.
- Own accounts through Steam QR login. The session authenticates every inventory read (see Known limitations).
- Paginated CS2 inventory sync with two-snapshot departure confirmation and a review queue.
- Experimental read-only Steam market/inventory history and Storage Unit connector.
- Steam, CSFloat, and PriceEmpire price providers with source, age, currency, FX, and quality attached to every quote.
- Price worklist ranked by staleness, so the whole inventory is covered instead of a fixed first page.
- Integer-minor-unit accounting with a documented cost-basis invariant, separate cost basis and acquisition fair value, and immutable corrections.
- Rule-based and manual portfolios with explicit overlap semantics.
- Portfolio charts, unrealized and realized P&L, 24h/7d change, allocation, top positions, price movers, local data-quality state, and read-only trade planning.
- XLSX, JSON, CSV/XLSX import, and complete SQLite backup/restore. Secrets are excluded from exports.
- Complete German and English interface. The app is dark-only.

## Quick start

Requirements: Windows 10/11 x64, Node.js 22+ and npm.

```powershell
git clone <your-fork-url>
cd cs2-inventory-tracker
npm install
npm run dev
```

Quality checks:

```powershell
npm run typecheck
npm test
npm run build
npm run package:win
```

`package:win` produces an unsigned NSIS installer and portable build in `release/`. Windows SmartScreen can warn until the project has a code-signing certificate.

## Money model

`cost_basis_minor` is the **total** acquisition cost of a whole holding, never the per-unit cost, and
`currentValueMinor` is the price of a **single** unit. P&L is therefore always
`unitPrice * quantity - costBasisMinor`. The aggregation in the dashboard, the portfolio totals and
the inventory table all follow that pairing, and `tests/database.test.ts` pins it.

Realized P&L is sale proceeds minus the cost basis that the sale relieved, filtered to the reporting
currency. Sales whose basis cannot be resolved are excluded from the number and counted separately
(`realizedUnpricedCount`) rather than silently inflating the result.

## Data and security model

- Main process owns all network, filesystem, database, export, and credential operations.
- Renderer is sandboxed with context isolation and no Node integration.
- The preload exposes a minimal typed IPC API; main-process handlers validate boundary data with Zod.
- Steam refresh tokens and provider keys are encrypted with Electron `safeStorage`/Windows DPAPI in the app data directory.
- Steam passwords and Steam Guard codes are never requested, intercepted, stored, or logged.
- CS2 Game Coordinator sync pauses while `cs2.exe` is running.
- Deleting an account also deletes its stored refresh token and session cookies from `secrets.dat`.
- Restoring a backup validates the file is a Counterfolio database first, and only a second instance can start.
- There is no hosted backend, analytics endpoint, remote account, or silent updater.

Application data lives in `%APPDATA%/Counterfolio` (Electron may use the package app name during development). See [PRIVACY.md](./PRIVACY.md) and [SECURITY.md](./SECURITY.md).

## Architecture

```text
React renderer (sandboxed)
        │ typed IPC
Electron preload
        │ validated IPC
Electron main
 ├─ SQLite ledger + snapshots
 ├─ Public/private Steam connectors
 ├─ CS2 Game Coordinator connector
 ├─ Steam/CSFloat/PriceEmpire + FX
 ├─ background scheduler
 └─ import/export/backup
```

The database keeps local UUIDs as durable identities. Steam asset IDs are provider identifiers, not ownership-history identities. Public snapshot reconciliation distinguishes additions, genuine updates, Storage Unit moves, first misses, and confirmed departures; an item that leaves and comes back is revived rather than re-inserted. Provider events use source IDs or deterministic hashes so rerunning a backfill is idempotent.

Schema changes go through `SCHEMA_V1` / `SCHEMA_V2` in `src/main/db/database.ts` and run inside a transaction with the version bump, so a failure part-way cannot leave a half-built database.

## Prices without an API key

The Steam Community Market `priceoverview` endpoint needs **no key** and is the default provider,
verified live: it returns current prices for ordinary items, containers and stickers alike. CSFloat
and PriceEmpire are optional add-ons that are faster and may quote a better order book, but nothing
is required to price a portfolio — leaving both keys empty costs nothing but coverage.

Prices are fetched in batches ranked by staleness, so the whole inventory is covered over a few
cycles rather than a fixed first page.

## Item images

Steam's `icon_url` normally arrives with the inventory description, but that endpoint requires a
session. For items that have no image yet, Counterfolio can read the public market listing page,
which still carries the hash — **no key required**. The page is ~4.5 MB per item, so this runs only
when you press **Settings → Fetch missing images**, one item at a time, and every result is cached,
so an item is fetched at most once. Nothing here circumvents authentication, a CAPTCHA or a rate
limit; the page is public. Items with no market listing, such as manually entered ones, stay
imageless by design.

## Provider configuration

Steam Community Market is the default provider. CSFloat and PriceEmpire are optional bring-your-own-key providers configured from Settings. The order in Settings decides which provider wins when several quote the same item. API keys never enter SQLite or exported files.

Each pricing cycle asks for one batch (`Settings → Items per price batch`, default 25), ranked so that never-quoted items come first and the ones quoted longest ago follow. The adapters back off on errors and stop on a rate limit. Do not raise these limits aggressively. Counterfolio does not bypass CAPTCHAs, authentication controls, or rate limits.

## Known limitations

- **Watch accounts added by SteamID64 can no longer be read.** Verified against live Steam on
  2026-09-25: the `steamcommunity.com/inventory` endpoint answers `401` to unauthenticated
  requests even for profiles whose inventory is public, while other Steam endpoints still respond
  normally. There is no unauthenticated alternative. An account added via QR login has a session
  and works; a watch account does not. Watch-account sync fails with an explicit message saying so
  rather than a bare status code.
- **The private connectors are unverified against a live account.** Storage Units, market history
  and inventory history depend on undocumented Steam behaviour, and this project has only been
  exercised against fixture HTML — never with a real signed-in session. Treat them as
  experimental; the CS2 Game Coordinator path in particular may fail against a current client.
- Steam's public inventory response carries no float or wear value, so those columns are only filled
  for items discovered through the Game Coordinator storage connector.
- Price history is recorded as it arrives, so the 24h/7d change and the movers list stay empty until
  the app has run for at least that long. They are not backfilled from Steam.

## Project status

The suite covers the database, the price providers and FX, the inventory connector, the sync
orchestration and the renderer views. Live Steam behavior still cannot be guaranteed without using a
real account and is intentionally isolated behind the experimental connectors. Fixture tests protect
parsing behavior; maintainers should add new fixtures before adjusting a parser after a Steam markup
change.

## License

GPL-3.0-only. See [LICENSE](./LICENSE).
