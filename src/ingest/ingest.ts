/**
 * One-command ingest: real npm registry slice + synthetic service/
 * persistence layer, written to HydraDB via MERGE-only, neo4j.int()-wrapped
 * writes. Regenerate with `npm run ingest`.
 *
 * Real: package names, versions, declared dependencies, maintainers,
 * publish timestamps -- all pulled live from registry.npmjs.org (see
 * npm-fetch.ts for exactly which two packages are seeded and why).
 * Generated: services, deployment windows, persistence footholds, the infra
 * ring, and one typosquat package (see synthetic.ts) -- allowed as synthetic
 * input for the service/deployment layer; nothing here scripts a query
 * result, it only shapes the graph the query layer traverses live.
 */

import neo4j from 'neo4j-driver';
import { loadEnvFile } from '../lib/env.js';
loadEnvFile();

import { connectWithRetry, boltOptionsFromEnv } from '../lib/bolt-client.js';
import { naturalKeys, naturalKeyId } from '../lib/id.js';
import { NPM_SEEDS, ECOSYSTEM_SEEDS, fetchNpmSlice } from './npm-fetch.js';
import { buildSyntheticLayer, INCIDENT_WINDOW } from './synthetic.js';
import { ecosystemBlastRadius, graphScale } from '../query/queries.js';
import type { PackageNode, VersionNode, ServiceNode, MaintainerNode, InfraNode, LocationNode } from './types.js';
import {
  writeDependsOn,
  writeResolvedTo,
  writeMaintains,
  writePublished,
  writeSharesInfra,
  writeTyposquatOf,
  writePersistedIn,
  writeHosts,
  type WriterLookups,
} from './cypher-writer.js';

const COMPROMISED_PACKAGE_NAME = 'color-name';

/**
 * Measured live against this HydraDB container (single-container, no
 * replicas): sustained write throughput plateaus around ~20 writes/sec
 * regardless of client concurrency (18.7 w/s at 20-way parallel sessions,
 * 20.7 at 50-way, 21.6 at 100-way -- the engine's own write path is the
 * ceiling, not the client). But a *sustained* batch of thousands of writes
 * at 24-way concurrency hit a different real failure: a query far enough
 * back in the server-side queue can wait past this engine's ~30s hard
 * per-query timeout before it even starts (confirmed live -- see
 * bolt-client.ts's `isQueryTimeoutError`). Since concurrency past a modest
 * level buys no real throughput anyway, 8 keeps the queue shallow enough to
 * avoid that without giving up meaningful speed.
 */
const WRITE_CONCURRENCY = 8;

/** Runs a batch of independent MERGE writes across a small pool of sessions
 * instead of one write at a time on a single session -- ~1.6x the sequential
 * throughput at this engine's measured ceiling (see WRITE_CONCURRENCY). */
async function writeConcurrently<T>(
  driver: import('neo4j-driver').Driver,
  database: string,
  items: T[],
  writeOne: (session: import('neo4j-driver').Session, item: T) => Promise<void>
): Promise<void> {
  let next = 0;
  async function worker(): Promise<void> {
    const session = driver.session({ database });
    try {
      while (true) {
        const i = next++;
        if (i >= items.length) return;
        await writeOne(session, items[i]!);
      }
    } finally {
      await session.close();
    }
  }
  await Promise.all(Array.from({ length: Math.min(WRITE_CONCURRENCY, items.length) }, () => worker()));
}

async function main(): Promise<void> {
  console.log('=== Undertow ingest: fetching real npm slice ===');
  const real = await fetchNpmSlice(NPM_SEEDS, 3);
  console.log(
    `Fetched ${real.packages.size} real packages, ${real.versions.size} real versions, ` +
      `${real.dependsOn.length} DEPENDS_ON edges, ${real.maintains.length} MAINTAINS edges, ` +
      `${real.published.length} PUBLISHED edges`
  );

  // Ecosystem-breadth slice: additive, at-scale proof layer. Direct
  // dependencies only (maxDepth 1), resilient to individual package fetch
  // failures (skip + warn, see npm-fetch.ts's `resilient` option) since
  // ECOSYSTEM_SEEDS is ~150 real package names and some may 404/be renamed/
  // be scoped oddly. Completely separate fetchNpmSlice() call from `real`
  // above -- never touches NPM_SEEDS, chalk@4.1.2, or debug@4.3.4.
  console.log('\n=== Undertow ingest: fetching ecosystem-breadth npm slice (additive, resilient) ===');
  const ecosystem = await fetchNpmSlice(ECOSYSTEM_SEEDS, 1, { resilient: true });
  console.log(
    `Fetched ${ecosystem.packages.size} ecosystem packages, ${ecosystem.versions.size} ecosystem versions, ` +
      `${ecosystem.dependsOn.length} DEPENDS_ON edges, ${ecosystem.maintains.length} MAINTAINS edges, ` +
      `${ecosystem.published.length} PUBLISHED edges`
  );

  const chalkVersionKey = naturalKeys.version('npm', 'chalk', '4.1.2');
  const debugVersionKey = naturalKeys.version('npm', 'debug', '4.3.4');

  const compromisedPackageKey = naturalKeys.package('npm', COMPROMISED_PACKAGE_NAME);
  const compromisedVersionEntry = [...real.versions.values()].find(
    (v) => v.packageName === COMPROMISED_PACKAGE_NAME
  );
  if (!compromisedVersionEntry) {
    throw new Error(
      `${COMPROMISED_PACKAGE_NAME} was not reached by the dependency crawl -- adjust NPM_SEEDS/maxDepth`
    );
  }
  compromisedVersionEntry.isCompromised = true;
  const compromisedVersionKey = compromisedVersionEntry.naturalKey;

  const compromisedMaintainers = real.maintainersByPackage.get(compromisedPackageKey) ?? [];
  const compromisedPackageMaintainerHandle = compromisedMaintainers[0];
  if (!compromisedPackageMaintainerHandle) {
    throw new Error(`${COMPROMISED_PACKAGE_NAME} has no known maintainer in the fetched data`);
  }

  console.log(
    `Compromised: ${compromisedVersionEntry.packageName}@${compromisedVersionEntry.version} ` +
      `(published ${compromisedVersionEntry.publishedAt}, maintainer ${compromisedPackageMaintainerHandle})`
  );

  console.log('\n=== Building synthetic service/persistence layer ===');
  const synthetic = buildSyntheticLayer({
    chalkVersionKey,
    debugVersionKey,
    compromisedVersionKey,
    compromisedPackageKey,
    compromisedPackageMaintainerHandle,
  });
  console.log(
    `Incident window: ${INCIDENT_WINDOW.start} .. ${INCIDENT_WINDOW.end} ` +
      `(compromised version's real npm publish date, ${compromisedVersionEntry.publishedAt}, is unrelated narrative color, not the window anchor)`
  );
  console.log(
    `Generated ${synthetic.services.length} services, ${synthetic.locations.length} locations, ` +
      `${synthetic.resolvedTo.length} RESOLVED_TO, ${synthetic.hosts.length} HOSTS, ` +
      `${synthetic.persistedIn.length} PERSISTED_IN, ${synthetic.sharesInfra.length} SHARES_INFRA, ` +
      `${synthetic.typosquatOf.length} TYPOSQUAT_OF`
  );

  // -- Assemble lookups the writer needs (natural key -> node) --
  // Ecosystem packages/versions are merged in alongside the real npm slice --
  // same natural-key scheme, so any package/version both slices happen to
  // reach (e.g. many ecosystem seeds directly depend on chalk) just converges
  // on the same Map entry rather than colliding.
  const packages: Map<string, PackageNode> = new Map([...real.packages, ...ecosystem.packages]);
  packages.set(synthetic.typosquatPackage.naturalKey, synthetic.typosquatPackage);
  const versions: Map<string, VersionNode> = new Map([...real.versions, ...ecosystem.versions]);
  const services: Map<string, ServiceNode> = new Map(synthetic.services.map((s) => [s.naturalKey, s]));
  // Maintainer nodes aren't in the fetch result directly -- rebuild the map
  // from every MAINTAINS/PUBLISHED edge's maintainerKey (handle recovered
  // from the natural key, which npm-fetch.ts builds as `mnt:{handle}`).
  // Includes the ecosystem slice's edges too, since its MAINTAINS/PUBLISHED
  // edges reference the same maintainer natural-key scheme.
  const maintainers: Map<string, MaintainerNode> = new Map();
  for (const e of [...real.maintains, ...real.published, ...ecosystem.maintains, ...ecosystem.published]) {
    if (!maintainers.has(e.maintainerKey)) {
      const handle = e.maintainerKey.startsWith('mnt:') ? e.maintainerKey.slice(4) : e.maintainerKey;
      maintainers.set(e.maintainerKey, { naturalKey: e.maintainerKey, handle });
    }
  }
  const infra: Map<string, InfraNode> = new Map(synthetic.infra.map((i) => [i.naturalKey, i]));
  const locations: Map<string, LocationNode> = new Map(synthetic.locations.map((l) => [l.naturalKey, l]));

  const lookups: WriterLookups = { packages, versions, services, maintainers, infra, locations };

  console.log('\n=== Connecting to HydraDB ===');
  const opts = boltOptionsFromEnv();
  console.log(`URI: ${opts.uri}`);
  const driver = await connectWithRetry(opts);
  const session = driver.session({ database: process.env.HYDRADB_DATABASE ?? 'default' });

  try {
    console.log('\n=== Writing graph (MERGE-only, one edge shape per statement, concurrent) ===');
    let written = 0;

    // Real npm slice (pinned demo chain) + ecosystem-breadth slice, same edge
    // shapes, written concurrently across a small session pool -- see
    // WRITE_CONCURRENCY. Independent MERGE writes, so write order doesn't
    // affect the result; only wall-clock time.
    const allDependsOn = [...real.dependsOn, ...ecosystem.dependsOn];
    const allMaintains = [...real.maintains, ...ecosystem.maintains];
    const allPublished = [...real.published, ...ecosystem.published];

    const database = process.env.HYDRADB_DATABASE ?? 'default';
    const writeT0 = Date.now();
    await writeConcurrently(driver, database, allDependsOn, (s, e) =>
      writeDependsOn(s, lookups, e.fromVersionKey, e.toVersionKey)
    );
    await writeConcurrently(driver, database, allMaintains, (s, e) =>
      writeMaintains(s, lookups, e.maintainerKey, e.packageKey)
    );
    await writeConcurrently(driver, database, allPublished, (s, e) =>
      writePublished(s, lookups, e.maintainerKey, e.versionKey)
    );
    written += allDependsOn.length + allMaintains.length + allPublished.length;
    const writeElapsedMs = Date.now() - writeT0;
    console.log(
      `Wrote ${allDependsOn.length + allMaintains.length + allPublished.length} real-data edges in ` +
        `${(writeElapsedMs / 1000).toFixed(1)}s (${WRITE_CONCURRENCY}-way concurrent, ` +
        `${((allDependsOn.length + allMaintains.length + allPublished.length) / (writeElapsedMs / 1000)).toFixed(1)} writes/sec)`
    );

    for (const e of synthetic.resolvedTo) {
      await writeResolvedTo(session, lookups, e.serviceKey, e.versionKey, e.validFrom, e.validTo);
      written++;
    }
    for (const e of synthetic.hosts) {
      await writeHosts(session, lookups, e.serviceKey, e.locationKey);
      written++;
    }
    for (const e of synthetic.persistedIn) {
      await writePersistedIn(session, lookups, e.versionKey, e.locationKey);
      written++;
    }
    for (const e of synthetic.sharesInfra) {
      await writeSharesInfra(session, lookups, e);
      written++;
    }
    for (const e of synthetic.typosquatOf) {
      await writeTyposquatOf(session, lookups, e.packageKey, e.targetPackageKey, e.distance);
      written++;
    }

    console.log(`Wrote ${written} edge-MERGE statements.`);

    console.log('\n=== Read-back verification ===');
    const labels = ['Package', 'Version', 'Service', 'Maintainer', 'Infra', 'Location'] as const;
    const nodeCounts: Record<string, number> = {};
    for (const label of labels) {
      const r = await session.run(`MATCH (n:${label}) RETURN count(*) AS c`);
      nodeCounts[label] = r.records[0]!.get('c').toNumber();
    }
    console.log('Node counts:', JSON.stringify(nodeCounts));

    const edgeTypes = [
      'DEPENDS_ON',
      'RESOLVED_TO',
      'MAINTAINS',
      'PUBLISHED',
      'SHARES_INFRA',
      'TYPOSQUAT_OF',
      'PERSISTED_IN',
      'HOSTS',
    ] as const;
    const edgeCounts: Record<string, number> = {};
    for (const type of edgeTypes) {
      const r = await session.run(`MATCH ()-[e:${type}]->() RETURN count(*) AS c`);
      edgeCounts[type] = r.records[0]!.get('c').toNumber();
    }
    console.log('Edge counts:', JSON.stringify(edgeCounts));

    const compromised = await session.run(
      `MATCH (v:Version {id: $id}) RETURN v.package_name AS pkg, v.version AS version, v.is_compromised AS compromised`,
      { id: neo4j.int(naturalKeyId(compromisedVersionKey).id) }
    );
    console.log('Compromised version read-back:', compromised.records.map((r) => r.toObject()));

    const chainCheck = await session.run(
      `MATCH (a:Version {id: $chalkId})-[:DEPENDS_ON]->(b:Version) RETURN b.package_name AS dep`,
      { chalkId: neo4j.int(naturalKeyId(chalkVersionKey).id) }
    );
    console.log(
      'chalk@4.1.2 direct DEPENDS_ON targets:',
      chainCheck.records.map((r) => r.get('dep'))
    );

    const resolvedCheck = await session.run(
      `MATCH (s:Service)-[r:RESOLVED_TO]->(v:Version) RETURN s.name AS service, v.package_name AS pkg, v.version AS version, r.valid_from AS validFrom, r.valid_to AS validTo`
    );
    console.log('RESOLVED_TO edges:');
    for (const r of resolvedCheck.records) {
      console.log(' ', JSON.stringify(r.toObject()));
    }

    // -- Prove the temporal split the "resolved while live" question (q3)
    // depends on, BEFORE building that query: for every service resolved to
    // the compromised chain's root (chalk), does its RESOLVED_TO window
    // actually overlap INCIDENT_WINDOW? This mirrors exactly the overlap
    // check q3's client-side filter will run -- if the split isn't real
    // here, it won't be real in the query either.
    console.log(`\nIncident window: ${INCIDENT_WINDOW.start} .. ${INCIDENT_WINDOW.end}`);
    console.log('Temporal split proof (chalk-resolving services only, the ones on the compromised chain):');
    const windowStart = new Date(INCIDENT_WINDOW.start).getTime();
    const windowEnd = new Date(INCIDENT_WINDOW.end).getTime();
    let liveCount = 0;
    let notLiveCount = 0;
    for (const r of resolvedCheck.records) {
      const pkg = r.get('pkg') as string;
      if (pkg !== 'chalk') continue; // only the compromised chain's root is relevant to q3
      const service = r.get('service') as string;
      const validFrom = new Date(r.get('validFrom') as string).getTime();
      const validTo = new Date(r.get('validTo') as string).getTime();
      const overlaps = validFrom <= windowEnd && validTo >= windowStart;
      console.log(`  ${service}: resolvedWindow=[${r.get('validFrom')}, ${r.get('validTo')}] -> overlapsIncidentWindow=${overlaps}`);
      if (overlaps) liveCount++;
      else notLiveCount++;
    }
    console.log(`Split: ${liveCount} service(s) resolved the bad version while it was live, ${notLiveCount} did not.`);
    if (liveCount === 0 || notLiveCount === 0) {
      throw new Error(
        'Temporal split is not real: need at least one chalk-resolving service inside ' +
          'INCIDENT_WINDOW and at least one outside it, or q3 is decorative.'
      );
    }

    // -- At-scale proof: the whole ingested ecosystem slice (real + breadth,
    // every Version node this run wrote) against the compromised version, as
    // ONE algo.MSpaths set-to-set call. This is "what Undertow loses without
    // HydraDB" made concrete -- a number, not a sentence.
    console.log('\n=== At-scale blast radius (one set-to-set algo.MSpaths call) ===');
    const scale = await graphScale(session);
    console.log(`Graph scale: ${JSON.stringify(scale)}`);
    // `versions.keys()` are natural keys (e.g. "npm:ora:9.4.1") -- MSpaths
    // matches against the derived `key` property (naturalKeyId(...).key,
    // the same string every write hydrated onto the node), never the raw
    // natural key. Confirmed live: passing natural keys here silently
    // matched nothing (0 results) even though 9 real packages (ora, ava,
    // gatsby, ts-loader, cypress, boxen, parcel, npm-run-all, concurrently)
    // do have a direct DEPENDS_ON edge onto chalk@4.1.2 -- same id/key
    // distinction src/lib/id.ts exists for, just missed at this call site.
    const allVersionKeys = [...versions.keys()].map((nk) => naturalKeyId(nk).key);
    const atScale = await ecosystemBlastRadius(session, allVersionKeys, [naturalKeyId(compromisedVersionKey).key]);
    console.log(
      `Ran algo.MSpaths with ${allVersionKeys.length} source Version nodes, 1 target, ` +
        `in ${atScale.elapsedMs}ms, one round trip -- ${atScale.exposedCount} real package(s) have a ` +
        `DEPENDS_ON path to ${compromisedVersionEntry.packageName}@${compromisedVersionEntry.version}:`
    );
    for (const r of atScale.results) {
      console.log(`  ${r.serviceName} (${r.path.hops.length - 1} hop${r.path.hops.length - 1 === 1 ? '' : 's'})`);
    }
  } finally {
    await session.close();
    await driver.close();
  }

  console.log('\n=== Ingest complete ===');
}

main().catch((err) => {
  console.error('INGEST FAILED:', err);
  process.exit(1);
});
