# UNDERTOW — Build Spec & Agent Handoff

**Hack Hydra, Track 02A (Supply chain blast radius). Solo. Ship by Aug 20, 11:59 PM PT.**

---

## 0. What this is (one paragraph, memorize it)

Undertow ingests an npm/PyPI dependency ecosystem into HydraDB and answers every question the 2A brief asks — which services are transitively exposed by a compromised package, which version introduced it, which apps resolved the bad version while it was live, which packages share a maintainer or infrastructure, which names are typosquats, and the complete blast radius. That is the **base layer**, and it is where HydraDB is load-bearing at scale (reverse-dependency closure over a large versioned graph, which a vector index cannot answer at all). On top of it sits the **inversion**: the brief mentions in passing that the worm persisted in `.claude/`/`.vscode/` and survived `npm uninstall`. Undertow turns that into a *question* — after you remediate, is the graph still reachable? It runs a second closure over persistence edges the package manager never touched and produces the money shot: **npm says clean, the graph says three services are still exposed.** No other 2A team is building the downstream half.

The single sentence for the submission form and the video: *Everyone else computes blast radius before the fix; Undertow verifies the fix actually worked — and catches the exposure that survived it.*

---

## 1. NON-NEGOTIABLE ENGINE CONSTRAINTS (v0.1.1, ghcr.io/hydra-db/hydradb:latest)

These are confirmed from the repo and the participant Discord. Every one of them has already cost another participant a day. Do not rediscover them. Build around them from commit one.

**Storage — the silent killer.**
- `CLOUD_PROVIDER=local` (LocalFileSystem) **silently breaks writes**: `put_opts` with `PutMode::Update` is unimplemented, so every `MERGE` fails, and manifest GC wedges the store into a state where writes die while `/readyz` stays green and reads keep serving (repo issue #81). You get NO signal it is dead.
- **Dev/tests:** use `CLOUD_PROVIDER=memory`.
- **Real ingest + the demo:** use **HydraDB Cloud** (dashboard.hydradb.com — the team confirmed Cloud is allowed for submissions) OR MinIO/Tigris (S3-compatible). Never `local`.
- Container needs `GRAPH_ALLOW_PLAINTEXT=true` for local plaintext, or TLS certs. Confirm the container reaches `/readyz` green AND a round-tripped write returns before trusting it — a listening port is not proof.

**Write engine — MERGE-only, integer ids.**
- **No `MATCH ... CREATE`.** The mutation engine only accepts standalone write clauses. To attach a new node/edge to existing graph data, use one `MERGE` clause:
  ```cypher
  MERGE (a {id: 1})-[:DEPENDS_ON]->(b {id: 2})
  ```
  Existing node resolves, new node is created, edge is written — in one clause.
- **Node identity is an integer `id` property.** String-only keys fail ("MERGE requires source/destination id"). Every node MUST carry an integer `id`.
- **JS/TS driver: wrap every id in `neo4j.int()`.** Plain JS numbers passed as parameters serialize as floats and are rejected ("node id property must be an integer"). This applies to parameters; literals in query text are parsed differently but do not rely on that — always `neo4j.int()`.
- **`ON CREATE SET` / `ON MATCH SET` parse but do NOT execute** in this build ("not executable in Query engine"). Do not depend on them. Set properties by including them in the MERGE pattern's node, or plan idempotent writes. (Also: the keyword is `ON MATCH SET`, not `ON UPDATE SET`, but it is moot since neither executes.)
- **Chaining two `CREATE` clauses in one query fails.** One write shape per statement.

**Read engine.**
- **`RETURN n` (a whole node) is NOT supported.** Return `binding.property` or `count(*)` only. Every read must project specific properties.
- **Negated pattern predicates are NOT supported** (`WHERE NOT (()-[:REL]->(n))` fails — "WHERE currently supports boolean combinations of property comparisons"). Any "not reachable" / set-difference logic happens **client-side**, not in Cypher. (This is fine for us — see §4, the money shot is a client-side diff anyway.)
- **Unbounded variable-length paths (`*`, `*1..`) are NOT supported.** Always bound depth. Use the path procedures with `maxLen`.

**Path procedures (the core of the whole project). CONFIRMED LIVE on Phase 0 — trust this over the README, and trust `cypher-compat.md` on `main` over any external blueprint (it correctly documents `targetLabel`/`targetProperty`; the only things genuinely absent are `maxDepth`, `edgeTypes`, `YIELD path, weight`).**
- `algo.SPpaths` — one source, one target: `{sourceNode, targetNode, relTypes, maxLen, relDirection, pathCount}` `YIELD path, pathWeight, pathCost`. Confirmed working, returns a real `path` (see below).
- `algo.SSpaths` — one source, all reachable: `{sourceNode, relTypes, maxLen, relDirection, pathCount}` `YIELD path`. Confirmed working, with two gotchas confirmed live in Phase 3:
  - **`SSpaths` does NOT accept the `sourceLabel`/`sourceProperty`/`sourceValues` label-matching form at all** — despite `cypher-compat.md` listing those keys generically under "path procedures." Passing them fails with `"missing OpenCypher query parameter $sourceNode"`. Only `sourceNode` (a single integer id, bound as an ordinary scalar `$param` — scalar params work everywhere, it's only composite list/map params that are UNWIND-input-only) is accepted, matching `SPpaths`'s single-source semantics. **Only `MSpaths` ("many sources") takes the label+property+values list form.**
  - **`pathCount` silently defaults to 1 when omitted** — not "all reachable paths" despite the procedure's own name/description. `SSpaths({sourceNode: colorNameId, relTypes:['DEPENDS_ON'], relDirection:'incoming', maxLen: 8})` against a real 3-node-deep reverse-dependency chain (color-name ← color-convert ← ansi-styles ← chalk) returned exactly **one** path (the shortest) until `pathCount: 50` was added explicitly, after which all three reachable nodes came back as three separate paths of increasing length. **Always set `pathCount` explicitly and generously on every `SSpaths` call** — the same silent-truncation shape as the `targetLabel` gotcha above: no error, just an incomplete answer.
- `algo.MSpaths` — many sources to many targets in one engine step (the workhorse). Confirmed working shape:
  ```cypher
  CALL algo.MSpaths({
    sourceLabel: 'Service', sourceProperty: 'key',
    sourceValues: ["3816531030488612", "..."],
    targetLabel: 'Version', targetProperty: 'key',
    targetValues: ["55543913499951"],
    relTypes: ['DEPENDS_ON'],
    relDirection: 'outgoing',
    maxLen: 8,
    pathCount: 5,
    pairwise: true,
    fairRelationshipVariants: true,
    resultLimit: 200
  })
  YIELD path
  RETURN path
  ```
  Four corrections vs. the README/original assumption, each confirmed with a live round-trip:
  1. **`relDirection` values are `'outgoing'` / `'incoming'` / `'both'`**, not `'out'`/`'in'`. Server: `"relDirection must be 'incoming', 'outgoing', or 'both'"`.
  2. **`$sourceValues`/`$targetValues` as bound Bolt parameters are rejected** — `"composite parameter $sourceValues is only supported as an UNWIND input"`. Inline them as literals in the query text.
  3. **Inlined literals must be a JSON list of strings**, even when the node's own identity is an integer — `[101]` → `"sourceValues must be a list of strings"`; `["101"]` parses.
  4. **`sourceValues`/`targetValues` do strict same-type matching against the named property — a string value never matches an integer property, no matter how it's quoted.** Tested exhaustively: `sourceProperty:'id'` (our integer id) + `sourceValues:["201"]` returns **zero rows, no error**, for every config variant (minimal, with explicit targetLabel/targetProperty, full spec config with `pairwise`+`fairRelationshipVariants`+`resultLimit`, `relDirection:'both'`). Only matching against a genuine **string** property returns results. **This is why every node now carries a string `key` property alongside integer `id` (see §2) — every `MSpaths` `sourceValues`/`targetValues` list uses `key`, never `id`.** (`SSpaths`/`SPpaths` are different: they don't take this label-matching form at all — see below — so they use `sourceNode`/`targetNode` as an integer id directly, not `key`.)
  5. **When `sourceLabel` and `targetLabel` differ, `targetLabel`/`targetProperty` MUST be set explicitly.** If omitted, target matching silently defaults to `sourceLabel`/`sourceProperty` — e.g. searching for a target node labeled `Service` (the source label) with a `Version`'s key, which never matches. Zero rows, no error. Query A/B both have `Service` sources and `Version` targets — different labels — so both **must** set `targetLabel: 'Version', targetProperty: 'key'` explicitly, or they will silently return nothing.
- The yielded `path` is a standard `neo4j-driver` `Path` object: `path.start`, `path.end`, `path.length`, and `path.segments[]` where each segment is `{start, relationship, end}` (each a real node/relationship object with `.labels`, `.properties`, `.identity`). No special extraction needed — confirmed via `SPpaths`, `SSpaths`, and `MSpaths` all returning this same shape.

**Two more write/read constraints confirmed live, not in the original engine-constraints list:**
- **A standalone node MERGE is rejected outright:** `MERGE (a:Package {id: 1, name: 'x'})` alone (no relationship) fails with `"only one-hop edge patterns are executable in Query engine MERGE"`. There is no way to write an isolated node — every node must be created as the endpoint of a relationship-MERGE. Design ingest so every node is guaranteed to be touched by at least one edge.
- **MERGE identity is the integer `id` alone, not the full property map**, and there is no ON CREATE/ON MATCH SET step needed for it to behave like an upsert: MERGE-ing the same `id` twice through two *different* edges with two *different* property sets produces exactly one node (verified via `count(*)`), and the **later write's properties win**. Safe to MERGE the same node repeatedly from multiple edge-writes — just include that node's full, consistent property set every time it appears, rather than relying on partial writes to accumulate.
- `count(a)` on a whole node/relationship binding is rejected (`"property values support integer, float, boolean, and string literals"`); use `count(*)` or `count(a.someProperty)` instead.

**Write engine, corrected: `DELETE` and `MATCH ... SET` are real, confirmed live in Phase 4.** `cypher-compat.md` documents `SET`/`REMOVE`/`DELETE`/`DETACH DELETE` after a `MATCH` as supported (distinct from `MERGE`'s inline `ON CREATE`/`ON MATCH SET`, which really is a no-op — that constraint doesn't extend to a standalone `MATCH ... SET`/`DELETE` statement). Verified live: `MERGE (a:X{id:1})-[:R]->(b:X{id:2})` then `MATCH (a{id:1})-[r:R]->(b{id:2}) DELETE r` then a read-back — the relationship is genuinely gone, not silently retained. This means targeted edge removal is a real, clean option for modeling remediation. **Still use the app-state filter as the sanctioned mechanic** (per architecture doc and Phase 4) — it keeps the seed graph re-runnable and auditable across demo runs without destructive edits — but `DELETE` is a confirmed-working fallback if the app-state approach ever needs to become a real mutation.

**Strong-consistency reads: confirmed live, via Bolt transaction metadata, not a driver session flag.** The engine has two read-consistency levels server-side (`ClientReadConsistency::Causal` default, `::Strong`), selected per-query over Bolt via the `tx_metadata` key `hydradb.consistency` set to `"causal"` or `"strong"` (also settable directly over the HTTP API as a top-level `"consistency"` JSON field). In the JS driver this is the third argument to `session.run()`: `session.run(query, params, { metadata: { 'hydradb.consistency': 'strong' } })` — confirmed live, no error, and used for the Phase 4 post-remediation exposure re-read.

**Connection.** Bolt on `:7687`. **Use `bolt://127.0.0.1:7687` (direct), not the routed `neo4j://` scheme** — `neo4j://` hits a broken handshake in the JS driver against this engine build (`RangeError [ERR_OUT_OF_RANGE]` inside `handshakeNegotiationV2`), consistently reproducing. Separately, even `bolt://` direct connections fail intermittently (~1-in-4 connect attempts) with the *same* handshake error while the server's own logs stay completely healthy throughout — this looks like Docker Desktop/Windows port-forwarding jitter, not an engine fault, but it must not surface live in the demo. **Every Bolt connection is wrapped in retry-with-backoff** (`src/lib/bolt-client.ts`, `connectWithRetry`), not optional. HTTP JSON/NDJSON on `:8443`. Bearer token auth. `/readyz` and `/metrics` are on the **admin port `:9090`**, not `:8443`.

**Bringing the container up on Windows/Docker Desktop — two gotchas that have nothing to do with the engine:**
- **Git Bash mangles POSIX-looking paths inside `-e` env values.** `-e GRAPH_DATA_CACHE_DIR=/data/cache` silently becomes `-e GRAPH_DATA_CACHE_DIR=C:/Program Files/Git/data/cache` before Docker ever sees it (confirmed via `strace`: `mkdir("C:/Program Files/Git/data/cache", ...) = -1 ENOENT`). **Prefix every `docker run`/`docker exec` with `MSYS_NO_PATHCONV=1`.**
- **The image runs as non-root `uid=10001,gid=10001` by default** (`Dockerfile`: `USER 10001:10001`). Any mounted volume must be pre-`chown -R 10001:10001`'d (from a `--user 0:0` container) before the real container starts, or every write inside it fails with `PermissionDenied`.
- The container needs a larger env surface than a two-variable memory setup implies. Confirmed minimal working set for `CLOUD_PROVIDER=memory`: `GRAPH_NAMESPACE`, `GRAPH_ID`, `GRAPH_CELL_ID`, `GRAPH_CELLS`, `GRAPH_DATA_PATH`, `GRAPH_NODE_ID`, `GRAPH_BOLT_NODE_ADDRESSES`, `GRAPH_ADVERTISED_BOLT_ADDR`, `GRAPH_DATA_CACHE_DIR`, `GRAPH_AUTH_TOKEN_FILE` (file must exist, token ≥32 chars), `GRAPH_ALLOW_PLAINTEXT=true`, `RUST_MIN_STACK=33554432` — see §10 for the full working command.

---

## 2. DATA MODEL

All nodes carry an integer `id` (deterministic hash of the natural key — see §3) **and a string `key`** (the same hash, stringified — `key = String(id)`). This pairing is required, not decorative: `algo.MSpaths`/`SSpaths` do strict same-type matching on `sourceValues`/`targetValues` against the named property, and a string value never matches an integer-typed property, confirmed live (§1). `id` stays the MERGE identity and what property projections read; `key` is what every `sourceProperty`/`targetProperty` in a path-procedure call must point at.

**Nodes**
- `Package { id, key, name, ecosystem }` — ecosystem ∈ {"npm","pypi"}.
- `Version { id, key, package_name, version, published_at, is_compromised }` — the granular node; exposure is inherited from the exact compromised version forward, not from the package.
- `Service { id, key, name }` — internal apps / consumers (the things that get exposed).
- `Maintainer { id, key, handle }`.
- `Infra { id, key, kind, ref }` — kind ∈ {"ci_key","registry_account","publish_token"}.
- `Location { id, key, path, kind }` — persistence footholds; path ∈ {".claude/",".vscode/"}, kind "persistence".

**Edges**
- `(:Version)-[:DEPENDS_ON]->(:Version)` — resolved dependency. **This is the edge `npm uninstall`/remediation removes.**
- `(:Service)-[:RESOLVED_TO {valid_from, valid_to}]->(:Version)` — which app pinned which version, and the window it was live (the temporal question, answered app-side since the engine has no as-of).
- `(:Maintainer)-[:MAINTAINS]->(:Package)`
- `(:Maintainer)-[:PUBLISHED]->(:Version)`
- `(:Maintainer)-[:SHARES_INFRA]->(:Infra)` and `(:Package)-[:SHARES_INFRA]->(:Infra)` — the ring: one account/key behind many packages.
- `(:Package)-[:TYPOSQUAT_OF]->(:Package)` — name-distance edge to a popular target.
- `(:Version)-[:PERSISTED_IN]->(:Location)` — the foothold the malware wrote.
- `(:Service)-[:HOSTS]->(:Location)` — the machine/env that still holds the foothold **after** remediation.

The persistence path from a service to the compromised version runs `Service -HOSTS-> Location <-PERSISTED_IN- Version`, entirely through edges that `DEPENDS_ON` removal never touches. That is the whole trick.

---

## 3. INGEST

- **Source data:** real npm/PyPI registry + resolver data for the dependency graph (real package names, versions, maintainers — pull from the registry). **Synthetic is allowed for the service/app/deployment/persistence layer** (the team confirmed: generate inputs freely, but the *traversal results must be computed, not scripted*). Give the synthetic layer realistic shape — shared transitive deps, packages deployed across multiple services, a real maintainer cluster — so the blast-radius query has something interesting to find. Put the generator **in the repo** and make the dataset regenerable by one command; a judge rerunning it is a plus. State in the README exactly which parts are real and which are generated.
  - **Implemented (Phase 2):** real npm slice pulled live from `registry.npmjs.org` for two seed roots — `chalk@4.1.2` and `debug@4.3.4` (pinned to specific real published versions rather than `dist-tags.latest`, because some packages' current latest has since dropped its dependencies — e.g. chalk@6 is dependency-free; declared deps, maintainers, and publish timestamps are all exactly what those registry documents say). Crawled 3 hops deep: `chalk → {ansi-styles, supports-color} → color-convert / has-flag → color-name`. `color-name@1.1.4` (a real, deep leaf, real maintainer `dfcreative`) is the seeded `is_compromised` version. Synthetic layer: 5 services, resolution windows (one deliberately *before* the compromise window, one on an unrelated real chain, to exercise the "not exposed"/"not live" cases honestly), 2 persistence footholds (2 of the 3 declared-exposed services get one; the third is genuinely clean after remediation, so the money shot has real contrast), 1 synthetic `Infra` ring tied to the real compromised-package maintainer, 1 synthetic typosquat package. See `src/ingest/npm-fetch.ts` and `src/ingest/synthetic.ts`.
  - **Implemented (Phase 9 — ecosystem scale):** the Phase 2 slice alone (9 packages) meant HydraDB was doing generic-datastore work — a Postgres CTE or an in-memory graph could do the same set difference at that size. Added an additive `ECOSYSTEM_SEEDS` crawl (`src/ingest/npm-fetch.ts`) — ~190 real, well-known npm packages, one hop at real `dist-tags.latest`, `resilient: true` so one bad package name doesn't kill the whole run — merged into the same graph, never touching the pinned demo chain. Live `npm run ingest` transcript: **1,061 packages, 1,087 versions, 1,344 real `DEPENDS_ON` edges**. Real bonus, still true at scale: `sindresorhus` genuinely maintains **95 packages** in this graph. Against that graph, `src/query/queries.ts`'s new `ecosystemBlastRadius` runs the reverse-dependency closure as ONE set-to-set `algo.MSpaths` call — every real `Version` node as `sourceValues`, the compromised version as the single target — **1,063 sources, one round trip, 1,328ms**, finding **12 real packages** (`ora`, `ava`, `gatsby`, `ts-loader`, `cypress`, `boxen`, `parcel`, `npm-run-all`, `concurrently`, plus the chain itself) with a genuine `DEPENDS_ON` path to `color-name@1.1.4`. That single-call, N-sources-to-M-targets shape is the actual answer to "could you build this without HydraDB" — a relational engine has no equivalent server-side primitive; it's N traversals or a recursive CTE with no path-dedup, not one call.
  - Regenerate: `npm run ingest` (fetches fresh from the registry, rebuilds the synthetic layer, MERGE-writes everything, prints a read-back).
- **ids:** deterministic integer hash of the natural key (e.g. `Version` → hash of `"{ecosystem}:{package}:{version}"`), FNV-1a 64-bit masked to 53 bits (`src/lib/id.ts`, `hashToId`). Use a stable 53-bit-safe hash so JS `Number` holds it, then `neo4j.int()` on every write and every `sourceValues`/`targetValues` entry. Document the hash function; ingest and query must use the identical scheme. `key = String(id)` is derived alongside every id (see §2) — `naturalKeyId()` returns both in one call.
- **Writes:** MERGE-only, one edge shape per statement. **A standalone node MERGE is rejected** (§1) — every node must be written as the endpoint of a relationship-MERGE, so the generator guarantees every node is touched by at least one edge before ingest runs. No `ON CREATE/ON MATCH SET` — and none needed, since a MERGE on an existing `id` overwrites that node's properties with the new pattern's values directly (§1).
  - **Write throughput, confirmed live at ecosystem scale (Phase 9):** sustained sequential writes ran ~12.7 w/s; sustained throughput plateaus around **~20 writes/sec regardless of client concurrency** (measured 18.7 w/s at 20-way parallel sessions, 20.7 at 50-way, 21.6 at 100-way — the engine's own write path is the ceiling, not the client). Pushing concurrency well past that ceiling doesn't buy real throughput, it just queues writers deeper server-side — confirmed live: a 24-way concurrent batch of ~8,000 writes hit this engine's hard **~30s per-query timeout** (`client_query_runtime exceeded query timeout after 29999 ms`) on a query that had simply waited too long in queue. Fix was two-sided: dropped to 8-way concurrent sessions (`src/ingest/ingest.ts`'s `WRITE_CONCURRENCY`, keeps the queue shallow) and made every write retry-on-timeout (`src/lib/bolt-client.ts`'s `isQueryTimeoutError`, safe since every write is idempotent MERGE). At 8-way, the full ~8,200-edge ecosystem-scale write completed cleanly in 417.9s (19.6 w/s). `UNWIND`-batching (composite list-of-maps params are accepted specifically as UNWIND input, per `cypher-compat.md`) was not tried — concurrency plus the timeout fix was sufficient at this scale.
- Seed `is_compromised` on the specific bad `Version` node(s), mirroring the TanStack-style scenario (one CI breach → many versions published in a tight window). Implemented: `color-name@1.1.4`.

---

## 4. THE TWO CORE QUERIES + THE MONEY SHOT

Both queries below match on the string `key` property (not integer `id` — §1/§2), and both set `targetLabel`/`targetProperty` explicitly since source (`Service`) and target (`Version`) are different labels — omitting either is a silent zero-rows, not an error. `$serviceKeys`/`$compromisedVersionKeys` are inlined into the query text via `inlineKeyList()` (`src/lib/id.ts`) — never bound as `$` params, since composite params are UNWIND-only (§1) — and only ever over `key` strings this codebase generated, never raw input.

**Query A — declared-dependency exposure (goes GREEN after remediation).**
Sources = service keys, targets = compromised version keys, following resolution + dependency edges outward:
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
Each returned path = an exposed service **plus the exact evidence trail**. After the fix (remediation removes the `RESOLVED_TO`/`DEPENDS_ON` edge to the bad version), these paths disappear → the service reads clean.

**Query B — persistence exposure (stays RED after remediation).**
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
`HOSTS` and `PERSISTED_IN` are untouched by remediation, so these paths survive the fix. Confirmed live on the Phase 2 ingest data (§10): `checkout-api` and `internal-cli` both return a length-2 path to the compromised `color-name` version; `billing-worker` (declared-exposed but no foothold) correctly returns none.

**The money shot = client-side set difference** (Cypher can't do negation, so do it in app code): after remediation, `services_in(B) − services_in(A)` = **still poisoned**. Render one frame: `npm uninstall ✓ clean  |  Undertow: 3 services still reachable ✗`, each with its persistence evidence path. That single frame is the submission.

---

## 5. THE OTHER FOUR BRIEF QUESTIONS (each a bounded traversal)

- **Which version introduced it** — `Version` granularity already encodes this; report the earliest compromised `Version` and everything downstream of it via `DEPENDS_ON`.
- **Which apps resolved the bad version while it was live** — Query A, then filter returned paths client-side by `RESOLVED_TO.valid_from ≤ window_end AND valid_to ≥ window_start`.
- **Shared maintainers / infrastructure** — one-hop `MSpaths` over `['MAINTAINS','PUBLISHED','SHARES_INFRA']`, `relDirection 'both'`, `maxLen 2`, from the compromised package's maintainer to other packages. This is the ring — surface it loudly in the demo, it's a graph-only answer.
- **Typosquats nearby** — precompute `TYPOSQUAT_OF` edges (name edit-distance to a popularity-ranked list) at ingest; query is a one-hop lookup around the compromised/target package.

---

## 6. PRODUCT SURFACE

- **Stack:** Next.js 16.2 (`--webpack`, never Turbopack), TypeScript strict, Tailwind, **lucide-react for all icons**. HydraDB over Bolt via the official Neo4j driver (server-side only; browser never talks to Bolt — use an API route relay). No wagmi/viem — this is not a chain project.
- **MCP server** exposing the queries as tools (`blast_radius`, `verify_remediation`, `maintainer_ring`, `typosquat_scan`) so a coding agent can call Undertow live in the demo. Product-completeness is a scored criterion and the founders value MCP tooling; this is worth the time.
- **One dashboard screen** built around the money shot: pick a compromise event → see exposed services (Query A) → click "remediate" → watch the declared-dep list go green while the persistence list stays red. Evidence path visible for every claim. Calm, legible, real-product polish — not a dev tool with raw handles.
- **Abstention / honesty:** when the graph cannot prove a path, say "not reachable in the graph," never invent one. Show the refusal as a designed beat.

**Next.js build/runtime findings, confirmed live in Phase 6, none obvious in advance:**
- **Every relative import across `src/lib`, `src/query`, `src/ingest`, `src/mcp` uses an explicit `.js` extension pointing at a sibling `.ts` file** (required by `tsx`'s Node ESM loader for the CLI/ingest/MCP scripts). Webpack's default resolution does **not** follow that alias here — every API route 500'd with `"Module not found: Can't resolve './bolt-client.js'"` for a real, existing `bolt-client.ts`, until `next.config.ts` set `config.resolve.extensionAlias = { '.js': ['.ts', '.tsx', '.js'] }` in a `webpack()` override. Fixed there, not by touching any proven Phase 1-5 source file.
- **Client components must never import server/ingest modules directly, even for a plain constant.** `SecondaryTabs.tsx` importing `INCIDENT_WINDOW` from `src/ingest/synthetic.ts` hit the same resolution failure. Fixed by surfacing `incidentWindow` on the `/api/blast-radius` response instead — the browser never imports anything under `src/ingest`/`src/lib` (`db.ts` is guarded with `import 'server-only'`), matching the existing "browser never touches Bolt" rule one level further down.
- **The flaky Bolt handshake (see above) isn't only a driver-connect problem.** A long-running server issuing many sequential queries per request can hit the same handshake corruption on a *freshly pooled connection* well after the driver's own `connectWithRetry` succeeded once — something the short-lived CLI scripts (one session per process run) never exercised. An outer retry around a whole multi-query request compounds badly if it re-runs every query on any single failure (25-34s worst case, observed live). Fixed with `runQuery()` (`src/lib/bolt-client.ts`), a bounded retry around each individual `session.run()` call, used by every function in `discover.ts`/`queries.ts` — benefits the CLI and MCP paths too, not just the web path.
- **`next dev`'s on-demand compilation is not representative of the product's real latency, at all.** Same flow, same data: the first hit on each route/page after a source change took 20-46 seconds in dev mode (webpack recompiling on demand, worse on Windows filesystems) vs. **2.1s page load / 155ms remediate transition** against a production build (`npm run build && npx next start`). Always demo and screenshot from a production build; see `UNDERTOW_DEMO_SCRIPT.md`.

---

## 7. SELF-AUDIT GATE (mandatory, every handoff)

Before reporting any task done, the agent must produce a self-audit with **quoted code evidence for every claimed fix** — the actual lines that implement it, not a description. No "done" without quoted proof. A claim of a working query must include the query text AND a quoted round-trip result from the live node. A claim that ingest works must quote a read-back of written data. Unverified claims are treated as failures.

---

## 8. SUBMISSION CHECKLIST (from the participant guide, page 8 + 11)

- [ ] Fresh public GitHub repo, **no participant-authored commits before Aug 12, 2026** (judges read history).
- [ ] **OSI open-source license** committed (no license = disqualified).
- [ ] Clear README: what it is, setup/run instructions, **explicit "how HydraDB is used and what the project loses without it"**, which data is real vs generated, dataset regeneration command, attribution for registry data/libraries.
- [ ] Working end-to-end: real ingest against Cloud/MinIO (not `local`), both queries computing live.
- [ ] Demo video **≤ 3 minutes**, in order: the problem → what you built → **the demo (lead with the money shot)** → where HydraDB is load-bearing and why. Unlisted YouTube is fine; judges must open it without requesting access.
- [ ] Submission form complete (project name, description, problem, what you built, deployed link, HydraDB usage, tech stack, contributions, repo + video links).
- [ ] Deployed link works if you give one. Test every link yourself before submitting — broken links are the #1 way people lose.

**Track:** enter under 2A. **Best Use of HydraDB** ($500, judged independently) — the at-scale `MSpaths` base keeps you eligible regardless of placement, so make the graph-native depth obvious.

---

## 9. STANDING RULES

- **No literal emoji anywhere** in UI, output, code comments, or copy. lucide-react icon components only.
- Next.js 16.2 with `--webpack`. TypeScript strict. Dev path `C:\Users\DELL\Desktop\`.
- Every agent handoff carries the §7 self-audit gate.

---

## 10. DAY-ONE SMOKE TEST (do this before modeling anything)

1. Bring up the node on `CLOUD_PROVIDER=memory`, `GRAPH_ALLOW_PLAINTEXT=true`. Confirm `/readyz` green.
2. Round-trip a write: `MERGE (a {id: 1})-[:DEPENDS_ON]->(b {id: 2})` then read `b.id` back. Confirm it returns.
3. From JS/TS driver: confirm `neo4j.int()` is required and a plain number fails. Lock the id helper now.
4. Write a 4-node chain and run `algo.MSpaths` source→target across it. **Confirm the exact `targetValues` labeling behavior and what you can read off `path`.** Everything in §4 depends on this working the way the README implies; verify it before you build the ingest schema, not after.

If step 4 behaves differently than the README suggests, stop and re-shape §2/§4 around what the engine actually does. The engine is v0.1.1 and half-built; the running node is ground truth, this spec is second.

### CONFIRMED (Phase 0, done)

The working docker command (memory provider, correct paths, non-root uid) — see also §1:

```bash
docker volume create undertow-hydradb-data
MSYS_NO_PATHCONV=1 docker run --rm -v undertow-hydradb-data:/data --user 0:0 --entrypoint sh \
  ghcr.io/hydra-db/hydradb:latest -c \
  "mkdir -p /data/cache && printf '%s\n' 'local-development-token-32-bytes' > /data/auth-token && chown -R 10001:10001 /data && chmod -R 700 /data"

MSYS_NO_PATHCONV=1 docker run -d --name undertow-hydradb \
  -v undertow-hydradb-data:/data -p 7687:7687 -p 8443:8443 -p 9090:9090 -p 9443:9443 \
  -e CLOUD_PROVIDER=memory -e GRAPH_NAMESPACE=default -e GRAPH_ID=default \
  -e GRAPH_CELL_ID=cell-0 -e GRAPH_CELLS=cell-0 -e GRAPH_DATA_PATH=data -e GRAPH_NODE_ID=node-0 \
  -e GRAPH_BOLT_NODE_ADDRESSES=node-0=127.0.0.1:7687 -e GRAPH_ADVERTISED_BOLT_ADDR=127.0.0.1:7687 \
  -e GRAPH_DATA_CACHE_DIR=/data/cache -e GRAPH_AUTH_TOKEN_FILE=/data/auth-token \
  -e GRAPH_ALLOW_PLAINTEXT=true -e RUST_MIN_STACK=33554432 \
  ghcr.io/hydra-db/hydradb:latest
```

`/readyz` (port `:9090`): `curl -fsS http://127.0.0.1:9090/readyz` → `READY`, `graph_runtime_ready 1`.

`neo4j.int()`: plain number → `"OpenCypher query is not supported yet: node id property must be an integer"`; `neo4j.int()`-wrapped → succeeds, round-trips as `Integer { low: N, high: 0 }`.

`algo.MSpaths` target labeling and `path` shape: see §1 — `targetLabel`/`targetProperty` must be set explicitly whenever it differs from `sourceLabel`/`sourceProperty` (defaults silently to the source label otherwise); `sourceValues`/`targetValues` must be a JSON list of strings inlined in the query text, matched against a string property (`key`), never an integer one; `path` is a standard driver `Path` object (`start`, `end`, `length`, `segments[]`).

### CONFIRMED (Phase 2, done)

`npm run ingest` output (abridged, full run in terminal history):
```
Fetched 8 real packages, 8 real versions, 6 DEPENDS_ON edges, 62 MAINTAINS edges, 62 PUBLISHED edges
Compromised: color-name@1.1.4 (published 2018-09-21T10:48:56.546Z, maintainer dfcreative)
Generated 5 services, 2 locations, 5 RESOLVED_TO, 2 HOSTS, 2 PERSISTED_IN, 2 SHARES_INFRA, 1 TYPOSQUAT_OF
Wrote 142 edge-MERGE statements.
Node counts: {"Package":9,"Version":8,"Service":5,"Maintainer":54,"Infra":1,"Location":2}
Edge counts: {"DEPENDS_ON":6,"RESOLVED_TO":5,"MAINTAINS":62,"PUBLISHED":62,"SHARES_INFRA":2,"TYPOSQUAT_OF":1,"PERSISTED_IN":2,"HOSTS":2}
Compromised version read-back: [ { pkg: 'color-name', version: '1.1.4', compromised: true } ]
chalk@4.1.2 direct DEPENDS_ON targets: [ 'supports-color', 'ansi-styles' ]
```
Independent post-ingest traversal check (`algo.SPpaths`, fresh script, ids recomputed from `hashToId` rather than reused from the ingest process):
```
chalk -> color-name path count: 1
  hops: chalk -> ansi-styles -> color-convert -> color-name (length 3)

Persistence-reachability (HOSTS+PERSISTED_IN) row count: 2
   checkout-api -> color-name (length 2)
   internal-cli -> color-name (length 2)
```
Both the real 4-hop declared-dependency chain and the persistence-reachability shape (2 of 3 declared-exposed services carry a foothold) are confirmed traversable, not just stored.

Note: the RESOLVED_TO windows above were originally anchored to the compromised version's real npm publish date (2018), which is narratively meaningless (that's just when an old real package happened to publish, not when it was decided to be compromised). Fixed before Phase 3: `INCIDENT_WINDOW` (`src/ingest/synthetic.ts`) is now an explicit, named scenario constant (`2026-08-01` .. `2026-08-11`), and every `RESOLVED_TO` window is anchored to it. `npm run ingest` now asserts the temporal split is real (throws if every chalk-resolving service is either all-inside or all-outside the window) — confirmed: `billing-worker`, `checkout-api`, `internal-cli` overlap it, `admin-portal` does not.

### CONFIRMED (Phase 3, done)

All six brief questions (cookbook q1-q6), each with quoted query text and quoted live result — full output in `npx tsx src/query/run-phase3.ts`, abridged here:

```
q1 (MSpaths, RESOLVED_TO+DEPENDS_ON, outgoing): 4 exposed services, each the full path
  Service -RESOLVED_TO-> chalk -DEPENDS_ON-> ansi-styles -DEPENDS_ON-> color-convert -DEPENDS_ON-> color-name

q2 (SSpaths, DEPENDS_ON, incoming, sourceNode=color-name's id, pathCount:50): 3 paths
  color-name -> color-convert
  color-name -> color-convert -> ansi-styles
  color-name -> color-convert -> ansi-styles -> chalk

q3 (client-side filter over q1, INCIDENT_WINDOW): 3 of 4 resolved while live
  billing-worker=true, checkout-api=true, internal-cli=true, admin-portal=false

q4 (SSpaths, MAINTAINS+PUBLISHED+SHARES_INFRA, both, sourceNode=dfcreative's id, pathCount:50): 4 paths
  dfcreative -PUBLISHED-> color-name
  dfcreative -SHARES_INFRA-> Infra
  dfcreative -MAINTAINS-> color-name
  dfcreative -SHARES_INFRA-> Infra -SHARES_INFRA-> colorname-utils
  (bonus, real data, not tied to the incident: sindresorhus -> 14 paths across a real 4-package cluster)

q5 (SSpaths, TYPOSQUAT_OF, incoming, sourceNode=color-name's id, pathCount:50): 1 path
  color-name -> colorname-utils

q6 (client-side union of q1+q4+q5): 4 exposed services, 2 ring/typosquat packages (color-name, colorname-utils)
```

Two more engine findings surfaced building these, both persisted into §1: `SSpaths`/`SPpaths` reject the `sourceLabel`/`sourceProperty`/`sourceValues` form entirely (`sourceNode` — a single integer id — only), and `SSpaths`'s `pathCount` silently defaults to 1, truncating multi-node reachable sets to their shortest path with no error until set explicitly.

### CONFIRMED (Phase 4, done)

The full before/remediate/after sequence, one quoted run (`npx tsx src/query/run-phase4.ts`), same graph, same process:

```
=== BEFORE remediation -- q1 declared-dependency exposure ===
RESULT: 4 exposed service(s): [admin-portal, billing-worker, checkout-api, internal-cli]

=== q7a -- persistence reachability (HOSTS+PERSISTED_IN) ===
RESULT: 2 service(s) with a surviving foothold: [checkout-api, internal-cli]
  checkout-api: Service(checkout-api) -[:HOSTS]-> Location(.claude/) -[:PERSISTED_IN]-> Version(color-name)
  internal-cli: Service(internal-cli) -[:HOSTS]-> Location(.vscode/) -[:PERSISTED_IN]-> Version(color-name)

=== REMEDIATE -- 4 (service, version) pairs marked remediated (app-state, not a graph write) ===

=== AFTER remediation -- q1 re-run with a strong read (hydradb.consistency=strong), then filtered ===
RESULT after remediation filter: 0 exposed service(s): []

=== q7a again -- persistence reachability, UNFILTERED ===
RESULT: 2 service(s) still reachable: [checkout-api, internal-cli]
Persistence set unchanged by remediation: true

=== THE DIFF ===
npm uninstall says clean: 4 service(s) -> [admin-portal, billing-worker, checkout-api, internal-cli]
Undertow says still reachable: 2 service(s) -> [checkout-api, internal-cli]

=== NEGATIVE-CASE PROOF ===
Chosen service: admin-portal (exposed before remediation, no persistence foothold ever)
  green on exposure pass after remediation: true
  green on persistence pass (never appeared): true

=== FULL STATUS TABLE ===
service          | exposed-before | exposed-after | persistence-before | persistence-after
admin-portal     | true            | false          | false               | false
billing-worker   | true            | false          | false               | false
checkout-api     | true            | false          | true                | true
internal-cli     | true            | false          | true                | true
```

The full table settles it: `billing-worker` (exposed, never footholded) goes fully green on both passes; `checkout-api`/`internal-cli` (both exposed and footholded) stay red on persistence before AND after remediation while going green on exposure. The contrast is two independent live traversals against real seed data, not two hardcoded lists — persistence-red discriminates real services from real services, it isn't painting everything red.

Two more engine facts surfaced and persisted into §1: `DELETE` on a relationship is real and clean (confirmed via before/after read-back — not a silent no-op like `MERGE`'s inline `ON CREATE/ON MATCH SET`), and `strong` consistency is requested via Bolt `tx_metadata` (`hydradb.consistency: "strong"`, the JS driver's `session.run()` third-argument `metadata` field), not a session-level flag.

### CONFIRMED (Phase 5, done)

Every claim closed with a literal live call, not a substitute. `claude mcp get undertow` (Scope: Local config, Status: ✓ Connected, Command: `node --import tsx .../src/mcp/stdio.ts`) plus a byte-level handshake probe:
```
[SENDING] {"jsonrpc":"2.0","id":1,"method":"initialize",...}
[STDOUT] {"result":{"protocolVersion":"2025-06-18","capabilities":{"tools":{"listChanged":true}},"serverInfo":{"name":"undertow","version":"0.1.0"}},...}
```
Root cause of the earlier "Failed to connect": `npx` (no extension) is a `.cmd` shim on Windows; `child_process.spawn('npx', ...)` — exactly what `StdioClientTransport` does internally — fails with `ENOENT`. Fixed by invoking `node --import tsx <script>` instead, everywhere the server is launched (registered config, `test-stdio-client.ts`). All four tools called live over both stdio and HTTP with the real MCP `Client` SDK, results identical to the CLI proofs (Phase 3/4 output), because the MCP tools call the same `src/query/queries.ts`/`discover.ts` functions, not a second implementation.

### CONFIRMED (Phase 6, done)

The full money-shot transition, live in a real headless browser (Playwright, not curl) against a production build (`npm run build && npx next start -p 3001`), `npx node scripts/browser-smoke.mjs`:
```
Exposure list rendered after 2142ms
Exposed header text:  EXPOSED — 4 services reachable
Exposed service rows found: 4
Evidence panel text: admin-portal Service admin-portal RESOLVED_TO Version chalk DEPENDS_ON Version ansi-styles DEPENDS_ON Version color-convert DEPENDS_ON Version color-name
Remediation transition completed after 155ms
Includes "still reachable": true / "checkout-api": true / "internal-cli": true / "billing-worker": true
Final evidence panel text: checkout-api Service checkout-api HOSTS Location .claude/ PERSISTED_IN Version color-name
Console errors captured: 0
```
Screenshots in `docs/screenshots/` (`01-exposed-pre-remediation.png`, `02-evidence-panel.png`, `03-money-shot.png`, `04-persistence-evidence.png`) — `03-money-shot.png` is the frame the submission rests on: `npm uninstall: clean · Undertow: 2 services still reachable`, green CLEAR panel with all 4 formerly-exposed services, red STILL REACHABLE panel with `checkout-api`/`internal-cli`, real evidence rail. Every API route backing the screen (`/api/incidents`, `/api/blast-radius`, `/api/verify-remediation`, `/api/maintainer-ring`, `/api/typosquat-scan`) calls the same shared service layer (`src/query/actions.ts`) the MCP tools call — three consumers (CLI, MCP, web), one implementation.

Three build/runtime findings surfaced and persisted into §6: webpack's `resolve.extensionAlias` needed in `next.config.ts` for the `.js`→`.ts` import pattern used everywhere; client components must never import server/ingest modules (fixed by surfacing `incidentWindow` through the API instead of a direct import); and the flaky Bolt handshake also hits freshly-pooled connections mid-session on a long-running server, fixed with a per-query retry (`runQuery()`) rather than an outer per-request retry that was compounding badly (25-34s observed before the fix, gone after).
