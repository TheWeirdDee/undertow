# 02 · Undertow — Technical Architecture

Reference the engine-constraints section of the build spec alongside this. The running HydraDB node is ground truth above both.

---

## System flow

```
Registry data (real npm/PyPI)  +  Synthetic layer generator (services, deploys, footholds)
                 │
                 ▼
        Ingest worker (Node/TS)
        MERGE-only, neo4j.int() ids, batched
                 │  Bolt (bolt:// direct URI, not neo4j:// routed)
                 ▼
            ┌─────────────┐
            │  HydraDB     │  Cloud or MinIO/Tigris  (NEVER CLOUD_PROVIDER=local)
            │  graph-node  │  algo.MSpaths over CSC + WAL, pinned snapshot reads
            └─────────────┘
                 ▲
                 │  Bolt (server-side only)
        ┌────────┴─────────┐
        │  Query layer     │  the six brief questions + the two-pass diff
        └────────┬─────────┘
          ┌──────┴───────┐
          ▼              ▼
   Next.js API routes   MCP server (stdio + HTTP)
   (relay; browser      tools: blast_radius,
   never touches Bolt)  verify_remediation,
          │             maintainer_ring, typosquat_scan
          ▼
   Next.js dashboard (webpack, Tailwind, lucide-react)
```

Browser never speaks Bolt. All graph access is server-side; the frontend calls Next.js API routes that call the query layer.

## Data model

All nodes carry an **integer `id`** = deterministic hash of the natural key, **and a string `key`** = `String(id)`. Both are required: `algo.MSpaths`/`SSpaths` do strict same-type matching on `sourceValues`/`targetValues` against the named property, confirmed live — a string value never matches an integer property. `id` is MERGE identity and what plain property reads use; `key` is what every path-procedure `sourceProperty`/`targetProperty` points at. See `UNDERTOW_BUILD_SPEC.md` §1/§2 for the confirming round-trip.

**Nodes**
| Label | Properties | id natural key |
|---|---|---|
| `Package` | key, name, ecosystem | `{ecosystem}:{name}` |
| `Version` | key, package_name, version, published_at, is_compromised | `{ecosystem}:{name}:{version}` |
| `Service` | key, name | `svc:{name}` |
| `Maintainer` | key, handle | `mnt:{handle}` |
| `Infra` | key, kind, ref | `inf:{kind}:{ref}` |
| `Location` | key, path, kind | `loc:{service}:{path}` |

**Edges**
| Edge | From → To | Properties | Meaning |
|---|---|---|---|
| `DEPENDS_ON` | Version → Version | — | resolved dependency; **removed by remediation** |
| `RESOLVED_TO` | Service → Version | valid_from, valid_to | app pinned this version, and the live window |
| `MAINTAINS` | Maintainer → Package | — | ownership |
| `PUBLISHED` | Maintainer → Version | — | who pushed the artifact |
| `SHARES_INFRA` | Maintainer/Package → Infra | — | the ring: shared CI key / registry account |
| `TYPOSQUAT_OF` | Package → Package | distance | name close to a popular target |
| `PERSISTED_IN` | Version → Location | — | foothold written by the malware |
| `HOSTS` | Service → Location | — | env still holding the foothold **after** remediation |

**Exposure path:** `Service -RESOLVED_TO-> Version -DEPENDS_ON-> … -> CompromisedVersion` (all outward).
**Persistence path:** `Service -HOSTS-> Location <-PERSISTED_IN- CompromisedVersion` (mixed direction, bounded at 2 hops).

## id scheme
- Hash natural key → 53-bit-safe integer (so JS `Number` holds it exactly) via FNV-1a 64-bit masked to 53 bits — `src/lib/id.ts`, `hashToId()`. `key = String(id)`, derived in the same call (`naturalKeyId()`). Document the exact function; ingest and query MUST use the identical scheme or lookups silently miss. Stability proven by self-test (`npm run verify:id`): 5000 distinct natural keys, 0 collisions.
- Every write id and every MERGE property that's an id passes through `neo4j.int()`. Every `sourceValues`/`targetValues` entry is a `key` (string), inlined as a JSON string-list literal in the query text — never bound as `$param` (composite params are UNWIND-input-only, confirmed live) and never built from anything but this codebase's own generated keys (`inlineKeyList()` in `src/lib/id.ts` — no injection surface, since it only ever maps over values the hash helper produced).

## Connection & consistency
- Neo4j official driver, **direct URI `bolt://host:7687`** — not the routed `neo4j://` scheme, which hits a broken handshake in the JS driver against this engine build (confirmed live, `UNDERTOW_BUILD_SPEC.md` §1). Bearer token.
- Even direct `bolt://` connects fail intermittently (~1-in-4) with a similar handshake error while the server stays healthy — Docker Desktop/Windows port-forwarding jitter, not the engine. Every connection goes through `connectWithRetry()` (`src/lib/bolt-client.ts`), exponential backoff, never a bare `driver.verifyConnectivity()` call in app code.
- Reads: `causal` (default hot path) is fine for the dashboard. Use `strong` only for the post-remediation verification pass, where you want the freshest snapshot after the remediation write lands. **Requested via Bolt tx metadata, not a session flag** — confirmed live: `session.run(query, params, { metadata: { 'hydradb.consistency': 'strong' } })` (also available as a top-level `"consistency"` field over the HTTP API).
- Bound every traversal (`maxLen`); unbounded `*` paths are unsupported.
- A standalone node MERGE is rejected outright (one-hop edge patterns only) — every node must be written as the endpoint of a relationship. MERGE identity is `id` alone; a later MERGE on the same `id` overwrites that node's properties directly (no ON CREATE/ON MATCH SET needed or available). See `UNDERTOW_BUILD_SPEC.md` §1.

## Remediation model (how the demo mutates state) — implemented, Phase 4

**Confirmed live: targeted edge removal actually works.** `MERGE`'s inline `ON CREATE`/`ON MATCH SET` is a genuine no-op, but that does NOT extend to a standalone `MATCH ... DELETE` — `MATCH (a)-[r:RESOLVED_TO]->(b) DELETE r` really removes the relationship, verified via before/after read-back. So a real graph mutation was available. **Built it as the app-state filter anyway** (`src/query/queries.ts`, `filterRemediated()`) — a `remediated` set of `(serviceKey, versionKey)` pairs; the exposure pass (q1) drops any result whose pair is in the set, the persistence pass (q7a) does not and is re-run unfiltered to prove it's unchanged. This keeps the seed graph re-runnable and auditable across demo runs without destructive edits, while the paths themselves stay real, freshly-traversed graph results — only the filter is app-side. `DELETE` remains a confirmed-working fallback if a real mutation is ever needed.

Full before/remediate/after sequence proven in one run (`src/query/run-phase4.ts`, quoted in `UNDERTOW_BUILD_SPEC.md` §10): 4 exposed → remediate all 4 → exposure goes to 0 (strong read + filter) → persistence re-run unfiltered stays at the same 2 → diff computed → and the negative case proven explicitly: `billing-worker` (exposed, never footholded) goes fully green on *both* passes, so persistence-red is confirmed to discriminate real services, not paint everything red.

## Where each brief question lives
| Brief question | Mechanism |
|---|---|
| Transitively exposed services | Exposure pass (`MSpaths`, RESOLVED_TO+DEPENDS_ON) |
| Which version introduced it | `Version` granularity + downstream `DEPENDS_ON` |
| Apps resolved while live | Exposure pass, client-filter on RESOLVED_TO window |
| Shared maintainers/infra | One-hop `MSpaths` over MAINTAINS/PUBLISHED/SHARES_INFRA |
| Typosquats nearby | Precomputed `TYPOSQUAT_OF`, one-hop lookup |
| Complete blast radius | Union of the above |
| **Remediation still-exposed** (ours) | Persistence pass minus exposure pass (client diff) |

## Failure & honesty
- No path found → "not reachable in the graph," a designed state, never a fabricated answer.
- `strong` verification read after remediation so the money shot reflects true current state.
- Every claim in the UI is backed by a returned path shown on demand (provenance panel).
