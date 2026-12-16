# Failed `init --connect` — diagnosis & contract (P6)

**Live ~10min code expiry:** not covered here (browser/manual pending). Mock uses instant `EXPIRED_TOKEN`.

## Observed pipeline (`runInit` @ 2.7.0)

1. Kit install (unless `--no-kit-update`)
2. Legacy migrate (if applicable)
3. **`scaffoldProject`** — creates **only missing** template paths (R2: never overwrites existing `project.json` content)
4. **`.gitignore`** — state/inbox lines only in step 5; **`rodo/**/*.rodo.md` after successful bind** in `connectProject`
5. **`connectProject`** — login/bind; failures throw `CliError` exit **4** (invalid/expired connect)

On connect failure, steps 1–4 effects **remain** (no automatic rollback in code today).

## Safety properties (tested)

| Property | Result |
|----------|--------|
| Invalid / expired / replayed code | Exit **4**; **no** `saveToken` |
| Existing `boardId` / user `project.json` | **Not** overwritten (R2 + bind never reached) |
| Pre-existing credentials file | **Byte-identical** after failed connect on bound project |
| Failed new slug (`audit-replay`) | **Unbound scaffold kept** (`boardId: null`) — same practical outcome as `--method-only` + failed server step |

## Product decision: scaffold on failure

| Option | Pros | Cons |
|--------|------|------|
| **Keep unbound scaffold** (current + recommended default) | User can fix code and `rodo init --connect` again without re-scaffolding; matches partial-init UX | Leftover `rodo/<slug>/` if user abandons (like method-only) |
| **Rollback only `data.created` paths** | Cleaner tree on total failure | Must prove bytes unchanged; kit/AGENTS updates still remain; ambiguous for edited template mid-flight |

**Recommendation:** document **keep scaffold**; add rollback only if product explicitly wants “all-or-nothing init” (requires tracking created paths + content hashes per run).

## Defect fixed (minimal)

**Before:** step 5 could add `rodo/**/*.rodo.md` to `.gitignore` **before** connect succeeded → failed init left cards gitignored while **unbound**.

**After:** card line only via `connectProject` after successful bind (`init.ts` + existing `init-connect.ts`).

## Tests

`init-failed-connect.test.ts` — 5 cases (invalid, expired, replay, pre-bound, pre-unbound).
