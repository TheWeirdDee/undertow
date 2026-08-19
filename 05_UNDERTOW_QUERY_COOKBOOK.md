# 05 · Undertow — Query Cookbook

Every query the product needs, with exact param shapes and the client-side logic. **Phase 0/2/3 confirmed all of this live against real ingested data** (`UNDERTOW_BUILD_SPEC.md` §1/§10, quoted query + quoted result for every one of q1-q6) — this revision matches the live node, not the README, and matches `src/query/queries.ts`, not just this doc.

Conventions, all confirmed live:
- All node ids pass through `neo4j.int()` on write.
- **`MSpaths` takes many sources via `sourceLabel`/`sourceProperty`/`sourceValues`, matched against a string `key` property, never integer `id`** (strict same-type matching — a string value never matches an integer property, confirmed exhaustively).
- **`SPpaths`/`SSpaths` do NOT accept that label-matching form at all.** They take a single `sourceNode` (an integer id, bound as an ordinary scalar `$param` — that's fine, only composite list/map params are UNWIND-input-only) — confirmed live: the label form fails with `"missing OpenCypher query parameter $sourceNode"`.
- **`SSpaths`'s `pathCount` silently defaults to 1** — not "all reachable paths" despite the procedure's name. Always set it explicitly and generously (`pathCount: 50` below is a safe ceiling, not tuned to this dataset) or the result silently truncates to the single shortest path with no error.
- `relDirection` is `'outgoing'` / `'incoming'` / `'both'`, never `'out'`/`'in'`.
- `MSpaths`'s `sourceValues`/`targetValues` are **inlined as JSON string-list literals in the query text** (`inlineKeyList()`, `src/lib/id.ts`) — bound `$param` composite values are rejected (UNWIND-input only). Only ever inline values this codebase generated (already-hashed keys), never raw/user input.
- **Whenever `MSpaths`'s `targetLabel` differs from `sourceLabel`, set both `targetLabel` and `targetProperty` explicitly** — omitted, target matching silently defaults to the source label and returns zero rows with no error.
- `DEPENDS_ON` points dependent → dependency. Bound every traversal. `RETURN n` (whole node) is unsupported — project properties or `RETURN path` from the procedure only. `count(a)` on a whole node binding is also unsupported — use `count(*)` or `count(a.property)`.

---

## 0. Reusable inputs
- `serviceKeys` — all `Service` `key`s (or a scoped subset), for `MSpaths` — inlined via `inlineKeyList()`.
- `compromisedVersionKeys` — `Version` `key`s where `is_compromised = true` for the selected incident (discovered live, `src/query/discover.ts`), for `MSpaths` — inlined.
- `introducingVersionKey` / `maintainerKey` / `targetPackageKey` — single `key`s for `SSpaths` calls; converted to an integer id (`Number(key)`, since `key = String(id)` always) and bound as `$sourceNode`, since `SSpaths` doesn't take the label-matching form.

---

## 1. Transitively exposed services (base — blast radius)
```cypher
CALL algo.MSpaths({
  sourceLabel: 'Service', sourceProperty: 'key',
  sourceValues: [ ...serviceKeys ],
  targetLabel: 'Version', targetProperty: 'key',
  targetValues: [ ...compromisedVersionKeys ],
  relTypes: ['RESOLVED_TO','DEPENDS_ON'],
  relDirection: 'outgoing',
  maxLen: 8, pathCount: 3, resultLimit: 500
}) YIELD path RETURN path
```
Each returned path = an exposed service + its evidence trail. `path.start`/`path.end`/`path.segments[]` (each `{start, relationship, end}`) give the ordered hops directly — confirmed live, standard `neo4j-driver` `Path` shape, no special extraction needed. **Confirmed live (Phase 3):** 4 of 5 seeded services (all but `notifications-svc`, which resolves the unrelated `debug` chain) return the 4-hop path `Service -RESOLVED_TO-> chalk -DEPENDS_ON-> ansi-styles -DEPENDS_ON-> color-convert -DEPENDS_ON-> color-name`.

## 2. Which version introduced the vulnerability
No traversal needed to name it — `Version` granularity encodes it (`is_compromised = true`, discovered live, not hardcoded — `src/query/discover.ts`). For the downstream reverse-dependency set:
```cypher
CALL algo.SSpaths({
  sourceNode: $sourceNode,
  relTypes: ['DEPENDS_ON'], relDirection: 'incoming',
  maxLen: 8, pathCount: 50, resultLimit: 1000
}) YIELD path RETURN path
```
`$sourceNode` = `neo4j.int(id)` (the introducing version's integer id, recovered from its `key` via `Number(key)` since `key = String(id)` always) — **not** the label-matching form, `SSpaths` doesn't accept it (see Conventions). `relDirection: 'incoming'` walks reverse-dependency = who depends on the introducing version. **Confirmed live:** with `pathCount: 50`, returns all 3 real reachable nodes at increasing depth — `color-convert` (1 hop), `color-convert → ansi-styles` (2 hops), `color-convert → ansi-styles → chalk` (3 hops).

## 3. Apps that resolved the bad version while it was live
Run query 1, then **filter client-side** on the `RESOLVED_TO` edge window (negation/temporal predicates aren't in Cypher here) — no second query needed, `RESOLVED_TO`'s `valid_from`/`valid_to` already ride on query 1's path as its first relationship:
```
exposed_live = [ p for p in exposureResults
                 if p.resolvedTo.valid_from <= incidentWindow.end
                 and p.resolvedTo.valid_to   >= incidentWindow.start ]
```
`incidentWindow` is a named scenario constant (`INCIDENT_WINDOW`, `src/ingest/synthetic.ts`), not derived from the compromised version's real npm publish date — that date is unrelated narrative color (a real old package can be the vector; the *incident* is a separate, explicit window layered on top, matching the brief's TanStack-style premise). The seed data is built so this split is real, not decorative: 3 of the 4 exposed services' `RESOLVED_TO` windows genuinely overlap `INCIDENT_WINDOW`, one (`admin-portal`) genuinely ends 30+ days before it starts. **Confirmed live (Phase 3):** `billing-worker`, `checkout-api`, `internal-cli` → resolved while live; `admin-portal` → exposed but not live, correctly excluded.

## 4. Shared maintainers / infrastructure (the ring — graph-only)
```cypher
CALL algo.SSpaths({
  sourceNode: $sourceNode,
  relTypes: ['MAINTAINS','PUBLISHED','SHARES_INFRA'],
  relDirection: 'both', maxLen: 2, pathCount: 50, resultLimit: 200
}) YIELD path RETURN path
```
`$sourceNode` = the compromised package's maintainer, as an integer id (same `sourceNode`-not-label-form note as query 2). Render the shared `Infra` node as the ring's hub. **Confirmed live (Phase 3):** the compromised package's real maintainer (`dfcreative`) returns 4 paths — `MAINTAINS`/`PUBLISHED` to the compromised package itself, `SHARES_INFRA` to the synthetic CI-key `Infra` node, and the full 2-hop ring to the synthetic typosquat package `colorname-utils` through that same `Infra` node. Bonus, no synthesis involved: the same query against `sindresorhus` (a genuinely different, real 4-package maintainer cluster found in the fetched npm data — chalk, ansi-styles, supports-color, has-flag) returns 14 paths, including 2-hop reach to co-maintainer `qix` through every shared package.

## 5. Typosquats nearby
Precompute `TYPOSQUAT_OF` edges at ingest (edit distance to popularity-ranked names). Query is a one-hop lookup:
```cypher
CALL algo.SSpaths({
  sourceNode: $sourceNode,
  relTypes: ['TYPOSQUAT_OF'], relDirection: 'incoming',
  maxLen: 1, pathCount: 50, resultLimit: 100
}) YIELD path RETURN path
```
**Confirmed live:** the compromised package (`color-name`) returns 1 path to the seeded typosquat `colorname-utils`.

## 6. Complete blast radius
Union of the sets from queries 1 (services), 4 (ring), 5 (typosquats), plus the downstream version set from 2. Compose client-side; present as the full picture. **Confirmed live:** 4 exposed services, 2 ring/typosquat packages (`color-name`, `colorname-utils` — the same node reached two different ways, a useful cross-check that both queries agree).

---

## 7. THE INVERSION — remediation verification (the money shot)

**7a. Persistence reachability (stays red after remediation):**
```cypher
CALL algo.MSpaths({
  sourceLabel: 'Service', sourceProperty: 'key',
  sourceValues: [ ...serviceKeys ],
  targetLabel: 'Version', targetProperty: 'key',
  targetValues: [ ...compromisedVersionKeys ],
  relTypes: ['HOSTS','PERSISTED_IN'],
  relDirection: 'both',
  maxLen: 2, pathCount: 3, resultLimit: 500
}) YIELD path RETURN path
```
Confirmed live on the Phase 2/4 ingest data: `checkout-api` and `internal-cli` return a length-2 path to the compromised `color-name` version; `billing-worker`/`admin-portal` (declared-exposed via query 1, no persistence foothold) correctly return none — the money-shot gap is real, computed, not scripted.

**7b. Exposure after remediation.** Re-run query 1 fresh with a `strong` read, then apply the remediation filter client-side (`filterRemediated()`, `src/query/queries.ts` — app-state `remediated` set of `(service, version)` pairs; the exposure set drops any path whose `(serviceKey, targetVersionKey)` was remediated). The persistence pass (7a) is **not** filtered — same query, same call, unfiltered, run again to prove it's unchanged.

`strong` is requested via Bolt transaction metadata, not a driver session flag — confirmed live:
```ts
session.run(query, params, { metadata: { 'hydradb.consistency': 'strong' } })
```
Note on the remediation mechanic itself: `DELETE` on a matched relationship is confirmed live and clean on this engine (`MATCH (a)-[r:RESOLVED_TO]->(b) DELETE r` genuinely removes it — this engine's `MERGE`-only `ON CREATE`/`ON MATCH SET` no-op does **not** extend to a standalone `MATCH ... DELETE`). The app-state filter is still the sanctioned mechanic (keeps the seed graph re-runnable across demo runs without destructive edits) — `DELETE` is a confirmed-working fallback, not the default.

**7c. The diff (client-side — Cypher can't negate):**
```
exposedAfter   = services_in( exposureAfterRemediation )   // green: should be empty/reduced
stillReachable = services_in( 7a persistence results, re-run unfiltered )  // red: survives

stillPoisoned  = stillReachable            // these are the money shot
cleared        = wasExposed − exposedAfter // these went green
```
Render: `npm uninstall: clean (cleared) · Undertow: |stillPoisoned| services still reachable`, each still-poisoned service with its `HOSTS → PERSISTED_IN` path from 7a.

**Confirmed live, full before/remediate/after sequence** (`npx tsx src/query/run-phase4.ts`, quoted in full in `UNDERTOW_BUILD_SPEC.md` §10): before = 4 exposed (`admin-portal`, `billing-worker`, `checkout-api`, `internal-cli`); persistence = 2 footholded (`checkout-api`, `internal-cli`); after remediating all 4, exposure → 0 (fully green), persistence re-run unfiltered → still the same 2 (unchanged); diff → `cleared: 4`, `stillPoisoned: 2`. **Negative-case proof:** `billing-worker` (exposed, never footholded) goes fully green on *both* passes — proving persistence-red discriminates real services from real services rather than painting every service red.

---

## Guardrails
- Every `sourceValues`/`targetValues` entry is a `key` string, inlined via `inlineKeyList()` — never `neo4j.int()` (that's for node-id write params only) and never a bound `$param` (composite params are UNWIND-only).
- Every traversal bounded (`maxLen`). No `*` / `*1..`.
- All set logic (windows, diffs, unions, "not reachable") is **client-side** — the engine has no negation and no whole-node return.
- Post-remediation verification requests `strong` consistency via Bolt tx metadata (`{ metadata: { 'hydradb.consistency': 'strong' } }` as `session.run()`'s third argument) so the money shot reflects true current state.
- If any query returns nothing, the UI says "not reachable in the graph" — never fabricate a path.
- Provenance: keep the raw returned `path` for every claim so the evidence panel can show the exact hops.
