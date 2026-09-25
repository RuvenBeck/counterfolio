# Privacy

Counterfolio is local-only. It has no telemetry, hosted backend, advertising SDK, or Counterfolio account.

The app stores Steam IDs, inventory metadata, transaction history, valuations, portfolios, settings, and reconciliation state in a local SQLite database. Steam refresh tokens and optional provider API keys are stored separately using Windows encryption. Passwords and Steam Guard codes are never collected.

Data leaves the computer only when a user-enabled connector requests information directly from Steam, CSFloat, PriceEmpire, or the Frankfurter FX service. Excel/JSON exports and backups are created only after an explicit user action. Secrets are excluded.

Removing an account deletes its local holdings and history through SQLite foreign-key cleanup, and
also deletes the Steam refresh token and session cookies that belong to it. Those secrets live in
`secrets.dat` outside the database, so they are removed explicitly rather than by cascade. Complete
removal is possible by uninstalling Counterfolio and deleting its app-data directory.

Restoring a backup replaces the database file, and the WAL sidecars belonging to the previous file
are removed with it. The chosen file is opened and checked for the Counterfolio schema first, so a
wrong or truncated file is rejected before it can replace existing data.
