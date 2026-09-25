# Security policy

## Reporting

Please report vulnerabilities privately to the repository owner before opening a public issue. Do not include Steam tokens, cookies, API keys, personal trade history, or database backups in a report.

## Security boundaries

- The renderer is untrusted and cannot access Node.js, the filesystem, SQLite, or secrets directly.
- Secrets are encrypted with the operating-system credential facility and never exported.
- Counterfolio does not execute financial or trade actions.
- External URLs are opened in the system browser and navigation inside the app window is denied.
- Imports are treated as untrusted data and converted into validated ledger inputs.

Run `npm audit --omit=dev`, `npm test`, and `npm run typecheck` before every release. Dependency overrides in `package.json` intentionally replace vulnerable transitive versions used by Steam and Excel libraries; do not remove them without a clean production audit.
