# Undertow

**Supply-chain remediation verification on HydraDB.** Everyone computes blast radius *before* the fix. Undertow verifies the fix actually worked — and finds the exposure that survived it.

Hack Hydra 2026 · Track 02A (Supply chain blast radius)

## The problem

When an npm package is compromised, tools compute your blast radius. Then you remediate and the dashboard goes green. But a worm that persists in `.claude/`/`.vscode/` survives `npm uninstall` — so "clean" can be a lie, and the malware stays reachable. No tool checks whether remediation actually worked.

## What Undertow does

- Builds a real npm dependency ecosystem as a graph in HydraDB.
- Answers the full 2A blast-radius question set: transitively exposed services, which version introduced the vulnerability, which apps resolved the bad version while it was live, shared maintainers/infrastructure, typosquats, complete blast radius.
- **The inversion:** models declared dependencies (`DEPENDS_ON`) and persistence footholds (`PERSISTED_IN`) as separate edge types, and runs two reachability passes. After remediation, declared-dependency exposure clears — persistence exposure does not. The gap is the product.

## The money shot

`npm uninstall` reports clean. Undertow reports which services are still reachable through a persistence foothold, with the exact evidence path for each — proven live, in a real browser, against real data (`docs/screenshots/03-money-shot.png`):

![Money shot](docs/screenshots/03-money-shot.png)

Confirmed reproducible end to end: 4 services declared-exposed, all 4 clear on remediation, **2 stay reachable** (`checkout-api`, `internal-cli`) via `Service -HOSTS-> Location -PERSISTED_IN-> color-name` — a foothold `npm uninstall` never touches. One service (`billing-worker`) was exposed but never footholded, and goes fully green on both passes — proof the persistence check discriminates real services rather than flagging everything red.

## What you'll see

- **`/`** — the landing page: sticky navbar, an animated hero with the money shot as a live before/after banner, a three-step "how to read the console" strip, an "under the hood" technical section, an FAQ preview, and a footer sitemap. This is the whole orientation a stranger needs before clicking through.
- **`/console`** — the verdict console. The CTA lands you here with the seeded incident (`color-name@1.1.4`) and its first exposed service already selected, so the screen is never blank or ambiguous. From here: the left rail picks the incident (shows the *incident window*, not the package's real npm publish date — an old real package can be the vector, the incident is a separate, explicit window); the center stage shows who's exposed and, on remediation, splits into the green "declared dependencies — clear" panel and a visually heavier red "persistence — still reachable" panel (the one nothing else computes); the right rail shows the exact graph traversal behind whichever service is selected.
- **`/docs`** — the technical reference: data model, the two core `MSpaths` queries, the other four brief questions, and the six real engine gotchas found while building against HydraDB v0.1.1, with links out to the full build spec and query cookbook.
- **`/faq`** — ten real questions a judge or a stranger would actually ask (what this is, why remediation alone doesn't fix it, why not a vector index, whether it forks HydraDB, how to run it).

## ★ How HydraDB is used (and what Undertow loses without it)

- **At scale, measured, one command:** `npm run ingest` builds a real npm dependency ecosystem slice — not a toy — and proves the reverse-dependency closure against it as ONE set-to-set `algo.MSpaths` call, not N traversals. Live-quoted output from that command: **1,061 packages, 1,087 versions, 1,344 real `DEPENDS_ON` edges** (plus 3,422 `MAINTAINS`, 3,504 `PUBLISHED`). Against that graph: `algo.MSpaths` with **1,063 source `Version` nodes and 1 target ran in 1,328ms, one round trip**, and found **12 real npm packages** (`ora`, `ava`, `gatsby`, `ts-loader`, `cypress`, `boxen`, `parcel`, `npm-run-all`, `concurrently`, plus the chain itself — `chalk`, `ansi-styles`, `color-convert`) with a genuine dependency path to the compromised version. That is the honest answer to "could you build this without HydraDB": a Postgres recursive CTE or an in-memory graph has no equivalent single-call, server-side set-to-set primitive — this is `N` sources compiled into one traversal, not `N` queries from the client.
- **Core primitive:** `algo.MSpaths` for many-source-to-many-target reachability closure over the dependency graph, at ecosystem scale.
- **Two-layer model:** exposure = `MSpaths` over `['RESOLVED_TO','DEPENDS_ON']`; remediation check = `MSpaths` over `['HOSTS','PERSISTED_IN']`. The money shot is the client-side set difference between the two — Cypher here has no negation, so the diff is computed in app code over two real traversal results.
- **Why not a vector index:** "which services reach this version after the dependency edge is removed" is a path fact, not a similarity fact. Strip HydraDB out and there is no traversal — Undertow collapses to a flat table that misses the maintainer ring and misses the foothold entirely.
- **Critical-path files:** `src/lib/bolt-client.ts` (all graph I/O, connection + per-query retry), `src/lib/id.ts` (the id/key scheme every write and query shares), `src/ingest/cypher-writer.ts` (every MERGE), `src/query/queries.ts` + `src/query/discover.ts` (every traversal), `src/query/actions.ts` (shared service layer — MCP tools and the dashboard's API routes both call this, not two implementations), `src/mcp/*` (MCP server).
- **The engine is v0.1.1 and half-built, and getting the query layer correct meant finding a real number of undocumented behaviors the hard way** — full detail, each with a live-confirmed round-trip, in [`UNDERTOW_BUILD_SPEC.md`](UNDERTOW_BUILD_SPEC.md): `MSpaths`'s `sourceValues`/`targetValues` do strict same-type matching (a string never matches an integer property, which is why every node carries a string `key` alongside its integer `id`); omitting `targetLabel` when it differs from `sourceLabel` silently returns zero rows, not an error; `SSpaths`/`SPpaths` reject the label-matching form entirely and need a bare `sourceNode` id; `SSpaths`'s `pathCount` silently defaults to 1, truncating a real multi-hop reachable set to its shortest path; `DELETE` on a relationship is real and clean, confirmed via before/after read-back, and deliberately not used for remediation anyway. [`02_UNDERTOW_TECHNICAL_ARCHITECTURE.md`](02_UNDERTOW_TECHNICAL_ARCHITECTURE.md) and [`05_UNDERTOW_QUERY_COOKBOOK.md`](05_UNDERTOW_QUERY_COOKBOOK.md) have the data model and every query, exact param shapes, with the same live-confirmed results.
- **Undertow is a client, not a fork.** It talks to a stock, unmodified `ghcr.io/hydra-db/hydradb` container over the standard Bolt protocol — no engine code is vendored, patched, or redistributed. HydraDB itself is AGPL-3.0; Undertow's own code (this repository) is MIT, and that's consistent because nothing here is a modification or a combined work with the engine — it's a network client, the same relationship any Bolt-speaking application has with any Neo4j-compatible database.

## ★ Real vs generated data

- **Real, two layers:** (1) the pinned demo chain — `chalk@4.1.2` and `debug@4.3.4`, crawled 3 hops deep (`chalk → {ansi-styles, supports-color} → color-convert / has-flag → color-name`, plus `debug → ms`), pinned to specific real published versions rather than `dist-tags.latest` since some packages' current latest has since dropped its dependencies (e.g. `chalk@6` is dependency-free); (2) an ecosystem-breadth layer — ~190 real, well-known npm package names (webpack, react, eslint, jest, express, and similar), crawled one hop at their real current `dist-tags.latest`, additive and never touching the pinned chain. Combined, one real graph: **1,061 packages, 1,087 versions, 1,344 `DEPENDS_ON` edges** (exact counts from the live `npm run ingest` transcript, not rounded). Every package name, version, declared dependency, maintainer handle, and publish timestamp is exactly what those registry documents say. The seeded compromise (`color-name@1.1.4`) and its maintainer (`dfcreative`) are real. Bonus, no synthesis: `sindresorhus` genuinely maintains **95 packages** in this graph — the maintainer-ring finding needed no synthetic data at toy scale or real scale.
- **Generated (allowed by the brief for the service/deployment layer):** 5 services and their `RESOLVED_TO` windows, anchored to an explicit named incident window (not the compromised package's real, narratively-irrelevant 2018 publish date) — one service resolves the compromised chain before the window starts, one resolves an unrelated real chain, both exercising the "not exposed"/"not live" cases honestly. 2 persistence footholds (2 of the 4 declared-exposed services get one, so the money shot has real contrast instead of "everything stays red"). 1 synthetic CI-key `Infra` ring anchored on the real compromised-package maintainer. 1 synthetic typosquat package (`colorname-utils`).
- Traversal results are **computed, never scripted** — every number above comes from a live `algo.MSpaths`/`SSpaths`/`SPpaths` call against the ingested graph. See `src/ingest/npm-fetch.ts` (real data) and `src/ingest/synthetic.ts` (generated layer, including the incident-window constant).
- **Regenerate the dataset:** `npm run ingest` — re-fetches from the registry, rebuilds the synthetic layer, MERGE-writes everything, and asserts the temporal exposure split is real (throws if it isn't) before finishing.

## ★ Setup and run

**Prerequisites:** Node 20+, Docker.

**Never run `CLOUD_PROVIDER=local`** — it silently breaks writes while `/readyz` stays green (a known issue in this HydraDB build). Use `memory` for local dev/tests, and MinIO/Tigris/HydraDB Cloud for anything durable.

### 1. Dev / test — in-memory HydraDB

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

`MSYS_NO_PATHCONV=1` is only needed on Windows/Git Bash, which otherwise silently mangles the POSIX-looking paths in `-e` values; the image also runs as non-root `uid 10001`, hence the `chown` step against the mounted volume.

### 2. Durable storage — MinIO (what the money shot actually needs to survive a restart)

```bash
# MinIO itself
docker run -d --name undertow-minio -p 9000:9000 -p 9001:9001 \
  -e MINIO_ROOT_USER=<your-access-key> -e MINIO_ROOT_PASSWORD=<your-secret-32-chars> \
  minio/minio server /data --console-address ":9001"

# Create the bucket
docker run --rm --add-host=host.docker.internal:host-gateway --entrypoint sh minio/mc -c \
  "mc alias set local http://host.docker.internal:9000 <your-access-key> <your-secret-32-chars> && mc mb local/undertow-graph"

# HydraDB, backed by that bucket instead of memory
docker volume create undertow-hydradb-data
MSYS_NO_PATHCONV=1 docker run --rm -v undertow-hydradb-data:/data --user 0:0 --entrypoint sh \
  ghcr.io/hydra-db/hydradb:latest -c \
  "mkdir -p /data/cache && printf '%s\n' 'local-development-token-32-bytes' > /data/auth-token && chown -R 10001:10001 /data && chmod -R 700 /data"

MSYS_NO_PATHCONV=1 docker run -d --name undertow-hydradb \
  --add-host=host.docker.internal:host-gateway \
  -v undertow-hydradb-data:/data -p 7687:7687 -p 8443:8443 -p 9090:9090 -p 9443:9443 \
  -e CLOUD_PROVIDER=aws \
  -e AWS_ACCESS_KEY_ID=<your-access-key> -e AWS_SECRET_ACCESS_KEY=<your-secret-32-chars> \
  -e AWS_BUCKET_NAME=undertow-graph -e AWS_ENDPOINT=http://host.docker.internal:9000 \
  -e AWS_ALLOW_HTTP=true -e AWS_DEFAULT_REGION=us-east-1 \
  -e GRAPH_NAMESPACE=default -e GRAPH_ID=default -e GRAPH_CELL_ID=cell-0 -e GRAPH_CELLS=cell-0 \
  -e GRAPH_DATA_PATH=data -e GRAPH_NODE_ID=node-0 \
  -e GRAPH_BOLT_NODE_ADDRESSES=node-0=127.0.0.1:7687 -e GRAPH_ADVERTISED_BOLT_ADDR=127.0.0.1:7687 \
  -e GRAPH_DATA_CACHE_DIR=/data/cache -e GRAPH_AUTH_TOKEN_FILE=/data/auth-token \
  -e GRAPH_ALLOW_PLAINTEXT=true -e RUST_MIN_STACK=33554432 \
  ghcr.io/hydra-db/hydradb:latest
```

Confirmed live: killing this container and the local volume entirely, then starting a brand-new one against the same MinIO bucket with **no re-ingest**, returns the exact same graph — `color-name@1.1.4` still `is_compromised`, the same 4 exposed services with the same real dependency chains, the same 2 still-reachable services with the same persistence evidence. `HydraDB Cloud` (dashboard.hydradb.com) works the same way if you'd rather not run MinIO yourself — just swap the `CLOUD_PROVIDER`/credential env vars for the ones it gives you; nothing in the app changes, since it only ever speaks Bolt.

### 3. App

```bash
cp .env.example .env   # HYDRADB_BOLT_URI (bolt://, not neo4j://), HYDRADB_TOKEN, HYDRADB_DATABASE
npm install
npm run ingest          # fetches the real npm slice, builds the synthetic layer, MERGE-writes, prints a read-back

npm run build && npm run start   # production build -- npm run dev's on-demand compilation adds real latency
                                   # that has nothing to do with the product (confirmed: 20-46s dev vs 2.1s/155ms prod
                                   # for the identical flow)
```

Open `http://localhost:3000` (or the port `next start` reports).

### MCP server

```bash
npm run mcp:stdio   # stdio transport, for a coding agent's local MCP config
npm run mcp:http     # Streamable HTTP transport, stateless, on :3939/mcp
```

Four tools, all backed by the same query layer the dashboard uses: `blast_radius`, `verify_remediation`, `maintainer_ring`, `typosquat_scan`. On Windows, register the stdio server with `node --import tsx <path-to-src/mcp/stdio.ts>` — `npx tsx` is a `.cmd` shim there and `child_process.spawn('npx', ...)` fails with `ENOENT`, which is exactly what an MCP client's stdio transport does internally.

## Architecture

```
Registry data (real npm)  +  Synthetic layer generator (services, footholds)
                 │
                 ▼
        Ingest worker (Node/TS) -- MERGE-only, neo4j.int() ids
                 │  Bolt (bolt:// direct, not neo4j:// routed)
                 ▼
            ┌─────────────┐
            │  HydraDB     │  MinIO / Tigris / HydraDB Cloud (never CLOUD_PROVIDER=local)
            │  graph-node  │  algo.MSpaths, path procedures
            └─────────────┘
                 ▲
                 │  Bolt (server-side only)
        ┌────────┴─────────┐
        │  Query layer     │  src/query/{queries,discover,actions}.ts
        └────────┬─────────┘
          ┌──────┴───────┐
          ▼              ▼
   Next.js API routes   MCP server (stdio + HTTP)
   (relay; browser      blast_radius, verify_remediation,
   never touches Bolt)  maintainer_ring, typosquat_scan
          │
          ▼
   Next.js dashboard (webpack, Tailwind, lucide-react)
```

**Data model:** every node carries an integer `id` (deterministic 53-bit hash of its natural key) and a string `key` (`String(id)`) — required because `algo.MSpaths`/`SSpaths` do strict same-type matching on `sourceValues`/`targetValues`, and a string value never matches an integer property. `Package`, `Version`, `Service`, `Maintainer`, `Infra`, `Location` nodes; `DEPENDS_ON`, `RESOLVED_TO`, `MAINTAINS`, `PUBLISHED`, `SHARES_INFRA`, `TYPOSQUAT_OF`, `PERSISTED_IN`, `HOSTS` edges. Remediation is modeled as a client-side `(service, version)` filter over live query results, not a graph mutation — it keeps the seed graph a clean, re-runnable audit record (targeted `DELETE` on a relationship is confirmed to work cleanly on this engine and remains an option, deliberately unused here).

## Tech stack

Next.js 16.2 (`--webpack`, not Turbopack), TypeScript (strict), Tailwind v4, lucide-react, HydraDB via the official Neo4j Bolt driver, `@modelcontextprotocol/sdk` for the MCP server.

## Attribution

- Real dependency-graph data: the [npm registry](https://registry.npmjs.org) (`chalk`, `debug`, and their real transitive dependencies/maintainers).
- Graph database: [HydraDB](https://github.com/hydra-db/hydradb).
- MCP server: [`@modelcontextprotocol/sdk`](https://github.com/modelcontextprotocol/typescript-sdk).

## License

MIT — see [LICENSE](LICENSE).

---

*Built entirely during Hack Hydra (Aug 12–20, 2026).*
