# RODO connection audit — CLI test report (rodo-spec-v2 @ 2.7.0)

**Source of truth for safety:** git `packages/cli` @ **2.7.0** (this repo).  
**Published black-box artifact:** npm `rodo-spec@2.6.0` (integrity-pinned in `helpers/npm-cli-260.ts`) — audit reference only; do not conflate with source version.

**Run (2026-11-08):**

```bash
pnpm build && pnpm --filter rodo-spec test
```

**Counts (this run):**

| Scope | Passed | Failed | Skipped |
|-------|--------|--------|---------|
| All `packages/cli` tests | **241** | 0 | 0 |
| Connection audit layer (new vs prior) | see below | 0 | 0 |

### New vs existing (connection focus)

| Suite | Tests | Role |
|-------|-------|------|
| `connection-audit.test.ts` | 26 | Plan scenarios S01–S28 (minus S05–S07/S11 covered in safety suite) + `RODO_TOKEN` precedence |
| `connection-safety-source.test.ts` | 4 | S05, S06, S07, S11 on **source 2.7.0** (real safeguards, no `it.fails`) |
| `npm-2.6.0-blackbox.test.ts` | 6 | Pinned tarball subprocess + local HTTP mock (S05–S07, S11 + login redaction) |
| `connection-audit-cli.test.ts` | 1 | Built `dist` subprocess smoke (async `spawn`) |
| `board-connect.test.ts` (existing) | 21 | Overlapping bind/sync edge cases (complements audit) |

**28-scenario matrix (abbreviated):**

| # | Scenario | Source 2.7.0 (mock) | npm 2.6.0 black-box |
|---|----------|---------------------|---------------------|
| 1 | Connect code | PASS (`connection-audit`) | PASS (login subprocess) |
| 2 | Code reuse | PASS | — |
| 3 | Expired code | PASS | — |
| 4 | Wrong server / env scoping | PASS | — |
| 5 | No rebind | PASS (`connection-safety-source`) | PASS |
| 6 | `--rebind` | PASS (behavioral: `connection-safety-source`, `board-connect`) | PASS |
| 7 | Two folders one board | PASS (`connection-safety-source`) | PASS |
| 8 | Two projects two boards | PASS | — |
| 9 | cwd project (`rodo status` cwd vs repo root) | PASS | — |
| 10 | Logout / no unbind | PASS (needs `--rebind` to move) | — |
| 11 | Manual `boardId` | PASS (`connection-safety-source`) | PASS |
| 17 | Archived board | PASS (`BOARD_ARCHIVED`, exit 1, no push) | — |
| 12–16, 18 | Collab / idempotency | PASS | — |
| 19 | 5xx retry / opId | PASS | — |
| 20 | Offline | PASS | — |
| 21 | Repo mismatch | PASS | — |
| 22 | Cross-board card id (v1) | PASS (`BOARD_MISMATCH`) | — |
| 23 | Revoked token | PASS | — |
| 24 | Rotate | PASS | — |
| 25 | Read-only push | PASS | — |
| 26 | Token redaction | PASS | PASS (login) |
| 27 | Secret scanner | PASS | — |
| 28 | Shallow clone | PASS (`REPO_SHALLOW`) | — |

### Evidence vs old public `rodo-spec` main @ 2.3.0

| Topic | 2.3.0 (public PR characterization) | 2.7.0 source (this repo) |
|-------|--------------------------------------|---------------------------|
| S05 `ALREADY_BOUND` | unsafe overwrite (`it.fails`) | enforced (`init-connect.ts`) |
| S07 `BOARD_ALREADY_USED` | unsafe double bind | enforced |
| S06 `--rebind` | missing in source | behavioral (`init-connect.ts`, tests above) |
| S11 `BOARD_CHANGED` | absent | `sync/run.ts` |

npm **2.6.0** tarball black-box rows remain the pinned consumer regression check; source **2.7.0** now matches that safety bar in-process.

### Priority 2 — proxy / sync OFFLINE (2026-11-08)

**RODO harness:** verified cause = parent **`execFileSync` / blocking parent + in-parent proxy** (event-loop deadlock). Backend fix = **async spawn** + Nest/Postgres (**23** E2E pass). **Not** a CLI bug or VM network denial.

**CLI contract traps** (forwarder `apiBaseUrl`, `project.json` `serverUrl`, not `RODO_SERVER` on sync): `BACKEND-PROXY-HARNESS.md`, `sync-proxy-subprocess.test.ts`, `sync-network-retry.test.ts`.

### Review blockers closed (same PR)

| Issue | Fix |
|-------|-----|
| `pnpm typecheck` (7 errors) | `LocalMock.clearRequestLog`, `DeviceScope` in `mock-board`, S09 `runStatus` args |
| S17 weak archive | `BOARD_ARCHIVED`, exit `1`, `pushAttempts` unchanged |
| S06 regex | Behavioral `--rebind` clears `.rodo/base` |
| S09 fake `--project` filter | Repo-root lists all projects; subfolder scopes via `selectProjects(..., defaultToCwd)` |
| Proxy narrative | `BACKEND-PROXY-HARNESS.md` updated per review |

### Remaining gaps (not falsely green)

- Live connect-code issuance/expiry on a real deployment (browser + accounts).
- Device-code OAuth, `boards:create` checkbox, viewer role on shared board (browser).
- Server-side `opId` dedup under real 5xx — **RODO** server repo (separate PR: `alishafiee1/RODO#2`).
- Cross-repo duplicate bind if **server** does not enforce — two real repos.
- Production E2E; no credentials or prod traffic in these suites.
