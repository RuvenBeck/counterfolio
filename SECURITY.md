# Security policy

## Reporting

Please report vulnerabilities privately to the repository owner before opening a public issue. Do not include Steam tokens, cookies, API keys, personal trade history, or database backups in a report.

## Security boundaries

- The renderer is untrusted and cannot access Node.js, the filesystem, SQLite, or secrets directly.
- Secrets are encrypted with the operating-system credential facility and never exported. `secrets.dat` is written through a temporary file and renamed, so an interrupted write cannot leave a truncated store that reads back as empty.
- Deleting an account removes its Steam refresh token and cookies from `secrets.dat`. They are stored outside SQLite and so are not reached by the foreign-key cascade.
- Only one instance may run at a time. Two processes on one SQLite file would race on the write-ahead log and could interleave a pending restore.
- Restoring a backup validates the file against the Counterfolio schema before staging it, and clears the write-ahead-log sidecars that belonged to the replaced file.
- Counterfolio does not execute financial or trade actions.
- External URLs are opened in the system browser and navigation inside the app window is denied.
- Imports are treated as untrusted data and converted into validated ledger inputs.

Run `npm audit --omit=dev`, `npm test`, and `npm run typecheck` before every release. Dependency overrides in `package.json` intentionally replace vulnerable transitive versions used by Steam and Excel libraries; do not remove them without a clean production audit.

### Known advisory

`npm audit --omit=dev` currently reports two `adm-zip` advisories (symlink-following extraction and an
uncontrolled allocation) reached through `steam-user`. The `overrides` block pins `adm-zip` to the
vulnerable range, because that is the version the Steam connector resolves. `npm audit fix --force`
would install a newer `steam-user`, which is a breaking change to the private connector and needs its
own review. This is tracked in the README's known limitations and must be resolved before the project
is described as production-ready.
