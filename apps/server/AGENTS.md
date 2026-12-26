# apps/server

Cloudflare Worker + D1 API (Hono): telemetry, the controller database, accounts and profile
sync. Details: README.md here ("Layout (kept portable)", "Adding an endpoint", "Accounts and
profile sync", "Develop", "Deploy").

- Besides the root rules (Cloudflare APIs, plain SQL, no IP addresses): never store full user agents.
- Tests: `apps/server/test/*.test.ts`, run by `pnpm check`.
- Accounts work: ../../docs/todo/accounts.md, ../../docs/DECISIONS.md (Accounts),
  ../../docs/ACCOUNTS.md.
