# Contributing

Contributions are welcome under GPL-3.0-only.

1. Create a focused branch.
2. Keep Steam integrations read-only and preserve the explicit experimental opt-in.
3. Add sanitized fixtures for connector parsing changes; never commit cookies, tokens, Steam Guard material, or real private history.
4. Preserve integer minor-unit money values, immutable ledger corrections, and idempotent source keys.
5. Run `npm run typecheck`, `npm test`, `npm run build`, and `npm audit --omit=dev`.

Do not add transaction execution, CAPTCHA bypasses, aggressive polling, telemetry, or a cloud dependency without a separate public design and security review.
