# Nix Cache contributor guidance

This repository implements a read-only Nix binary cache on Cloudflare Workers and private R2 using Effect HTTP and Alchemy. Publishers upload signed artifacts directly through the R2 S3 API; do not add a Worker S3 gateway or SigV4 verification without an explicit requirement.

## Scope and commands

- Use `vp env install`, `vp install --frozen-lockfile`, `vp run dev`, `vp run check`, `vp run test`, and `vp run ci` as the single task runner entry points defined in `vite.config.ts`.
- Use the Nix development shell (`nix develop` / `nix develop .#ci`) for Nix tooling and formatting only; do not provision Vite+, Node.js, or pnpm through Nix.
- Keep Alchemy resource declarations in `alchemy.run.ts` and `src/entry.workers.ts`, HTTP cache policy and routing in `src/http-policy.ts` and `src/cache.ts`, and workerd + real Nix tests in `tests/`.
- Build the Worker through the Alchemy source provider (`vp run build`) and keep `vp run test` exercising the compiled artifact in `workerd` with local bindings.
- Keep CI to one `check` job on `ubuntu-latest` using the shared Nix and TypeScript setup actions.

## Effect-first and lint policy

- Follow `@totto2727/oxlint/preset/application` across `src/` and `tests/`.
- Write Effect programs (`Effect`, `Schema`, `Option`, `Match`, Effect HTTP) and confine native `Request`, `Response`, `Promise`, `URL`, stream, `crypto`, and Cloudflare binding interop to minimal adapters.
- Do not validate URLs with regular expressions, and do not branch on deployment stages in request authorization or feature logic.

## Security and specifications

- The HTTP authorization, route allowlist, caching, and status-code contract is formally specified in [specs/http-cache-policy.fsl](specs/http-cache-policy.fsl).
- Authenticate before every cache lookup (including warm-cache hits), keep R2 write credentials, Nix signing keys, and HTTP reader credentials separate, and preserve `Cache-Control: private, no-store` on all client responses.
- Treat Alchemy state (`.alchemy/` and `Cloudflare.state()`) and credential files as secrets; never deploy or modify remote Cloudflare resources without explicit operator approval.
