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
import { NPM_SEEDS, fetchNpmSlice } from './npm-fetch.js';
import { buildSyntheticLayer, INCIDENT_WINDOW } from './synthetic.js';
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

async function main(): Promise<void> {
  console.log('=== Undertow ingest: fetching real npm slice ===');
  const real = await fetchNpmSlice(NPM_SEEDS, 3);
  console.log(
    `Fetched ${real.packages.size} real packages, ${real.versions.size} real versions, ` +
      `${real.dependsOn.length} DEPENDS_ON edges, ${real.maintains.length} MAINTAINS edges, ` +
      `${real.published.length} PUBLISHED edges`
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
  const packages: Map<string, PackageNode> = new Map(real.packages);
  packages.set(synthetic.typosquatPackage.naturalKey, synthetic.typosquatPackage);
  const versions: Map<string, VersionNode> = new Map(real.versions);
  const services: Map<string, ServiceNode> = new Map(synthetic.services.map((s) => [s.naturalKey, s]));
  // Maintainer nodes aren't in the fetch result directly -- rebuild the map
  // from every MAINTAINS/PUBLISHED edge's maintainerKey (handle recovered
  // from the natural key, which npm-fetch.ts builds as `mnt:{handle}`).
  const maintainers: Map<string, MaintainerNode> = new Map();
  for (const e of [...real.maintains, ...real.published]) {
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
    console.log('\n=== Writing graph (MERGE-only, one edge shape per statement) ===');
    let written = 0;

    for (const e of real.dependsOn) {
      await writeDependsOn(session, lookups, e.fromVersionKey, e.toVersionKey);
      written++;
    }
    for (const e of real.maintains) {
      await writeMaintains(session, lookups, e.maintainerKey, e.packageKey);
      written++;
    }
    for (const e of real.published) {
      await writePublished(session, lookups, e.maintainerKey, e.versionKey);
      written++;
    }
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
