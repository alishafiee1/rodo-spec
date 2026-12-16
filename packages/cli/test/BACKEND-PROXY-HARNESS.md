# Backend forwarder / proxy harness — root cause (CLI 2.7.0)

Symptom reported from **RODO** E2E harness (PR #2): parent `fetch(proxy, /v1/sync/time|/meta)` → 200, but subprocess `rodo sync` with `RODO_SERVER=proxy` → `OFFLINE` ~31s and **zero** proxy requests on `/v1/sync/*`.

## Verdict (independent review)

| Question | Answer |
|----------|--------|
| CLI 2.7.0 regression? | **No.** |
| VM / “no network”? | **No** — misleading for this failure. |
| Verified primary cause (RODO harness) | **Synchronous `execFileSync` (or blocking spawn) in the parent Node process** running an **in-process** HTTP forwarder: the parent’s event loop cannot accept connections while the child CLI blocks, so the subprocess sees timeouts/`OFFLINE` and the proxy logs **no** `/v1/sync/*` traffic. |
| Verified fix (backend) | **Async `spawn`** + real **Nest/Postgres** stack (not in-parent stub); harness reports **23 passing** E2E tests after the change. |

This repo documents the **CLI contract** (discovery, `project.json` `serverUrl`, retries) in `sync-proxy-subprocess.test.ts` — useful so a forwarder is wired correctly, but those traps are **not** the historical root cause of the RODO `execFileSync` deadlock.

## CLI contract (still required for a correct forwarder)

1. **`rodo sync` ignores `RODO_SERVER`** — uses `project.json` → `serverUrl` and `getToken(serverUrl)` (`sync-proxy-subprocess.test.ts`).

2. **Discovery `apiBaseUrl`** — after `/.well-known/rodo.json`, API calls use `apiBaseUrl`. If well-known advertises upstream while tests manually hit `proxy/v1/…`, the CLI may never log sync traffic on the forwarder (`sync-proxy-subprocess.test.ts` trap case).

3. **Credentials key** must match `project.json` `serverUrl`.

4. Init/bind must use explicit **`--server <forwarder>`** so `project.json` and credentials align (RODO PR #2 copied-command fix).

## Green tests in this repo (isolated, no prod)

| Suite | What it proves |
|-------|----------------|
| `sync-proxy-subprocess.test.ts` | Forwarder wiring + `RODO_SERVER` non-effect |
| `sync-network-retry.test.ts` | 503 + `opId` idempotency (in-process) |
| `connection-audit.test.ts` S19 | 503 retry |
| `token-store.test.ts` | Http 5xx retry policy |

## npm 2.6.0 pinned tarball

Unchanged consumer artifact; `npm-2.6.0-blackbox.test.ts`.
