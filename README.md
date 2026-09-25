# Counterfolio

Counterfolio is a local-first, open-source CS2 inventory tracker and read-only trading suite for Windows. It combines multiple Steam accounts, Storage Units, immutable acquisition history, provider-aware valuations, overlapping portfolios, charts, a trade planner, review workflows, and Excel export in one desktop app.

![Counterfolio dashboard](./counterfolio-preview.png)

> **Beta and unofficial:** Counterfolio is not affiliated with Valve. Public inventory support uses Steam Community data. Private history and CS2 Game Coordinator features are experimental, opt-in, rate-limited, and can break when Steam changes. Counterfolio never buys, sells, lists, or sends a trade.

## Features

- Windows desktop app with encrypted local secrets, SQLite/WAL, tray mode, and no telemetry.
- Public watch accounts by SteamID64 and own accounts through Steam QR login.
- Paginated CS2 inventory sync with two-snapshot departure confirmation and a review queue.
- Experimental read-only Steam market/inventory history and Storage Unit connector.
- Steam, CSFloat, and PriceEmpire price providers with source, age, currency, FX, and quality attached to every quote.
- Integer-minor-unit accounting, FIFO stack lots, separate cost basis and acquisition fair value, and immutable corrections.
- Rule-based and manual portfolios with explicit overlap semantics.
- Portfolio charts, P&L, allocation, top positions, local data-quality state, and read-only trade planning.
- XLSX, JSON, CSV/XLSX import, and complete SQLite backup/restore. Secrets are excluded from exports.
- German and English UI foundation.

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

## Data and security model

- Main process owns all network, filesystem, database, export, and credential operations.
- Renderer is sandboxed with context isolation and no Node integration.
- The preload exposes a minimal typed IPC API; main-process handlers validate boundary data with Zod.
- Steam refresh tokens and provider keys are encrypted with Electron `safeStorage`/Windows DPAPI in the app data directory.
- Steam passwords and Steam Guard codes are never requested, intercepted, stored, or logged.
- CS2 Game Coordinator sync pauses while `cs2.exe` is running.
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

The database keeps local UUIDs as durable identities. Steam asset IDs are provider identifiers, not ownership-history identities. Public snapshot reconciliation distinguishes additions, updates, Storage Unit moves, first misses, and confirmed departures. Provider events use source IDs or deterministic hashes so rerunning a backfill is idempotent.

## Provider configuration

Steam Community Market is the default provider. CSFloat and PriceEmpire are optional bring-your-own-key providers configured from Settings. API keys never enter SQLite or exported files.

The current provider adapters intentionally cap work per cycle and back off on errors. Do not raise these limits aggressively. Counterfolio does not bypass CAPTCHAs, authentication controls, or rate limits.

## Project status

The repository implements the complete beta foundation, but live Steam behavior cannot be guaranteed without using a real account and is intentionally isolated behind experimental connectors. Fixture tests protect parsing behavior; maintainers should add new fixtures before adjusting a parser after a Steam markup change.

## License

GPL-3.0-only. See [LICENSE](./LICENSE).
