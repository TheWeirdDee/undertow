/**
 * Proves all six brief questions against the live, already-ingested graph.
 * Every incident fact (compromised version, its
 * package, its maintainer, the service set) is discovered from the graph
 * itself -- nothing here is hardcoded to a known answer.
 */

import { loadEnvFile } from '../lib/env.js';
loadEnvFile();

import { connectWithRetry, boltOptionsFromEnv } from '../lib/bolt-client.js';
import {
  findCompromisedVersions,
  findAllServices,
  findMaintainersOfPackage,
  findPackageKeyByName,
  findMaintainerByHandle,
} from './discover.js';
import {
  exposedServices,
  introducingVersionDownstream,
  resolvedWhileLive,
  maintainerRing,
  typosquatsNear,
} from './queries.js';
import { formatPathSummary } from './path-utils.js';
import { INCIDENT_WINDOW } from '../ingest/synthetic.js';

function section(title: string): void {
  console.log(`\n${'='.repeat(3)} ${title} ${'='.repeat(3)}`);
}

async function main(): Promise<void> {
  const opts = boltOptionsFromEnv();
  const driver = await connectWithRetry(opts);
  const session = driver.session({ database: process.env.HYDRADB_DATABASE ?? 'default' });

  try {
    const compromised = await findCompromisedVersions(session);
    if (compromised.length === 0) throw new Error('no is_compromised version found -- run `npm run ingest` first');
    const compromisedKeys = compromised.map((c) => c.key);
    console.log('Compromised version(s):', JSON.stringify(compromised));

    const services = await findAllServices(session);
    const serviceKeys = services.map((s) => s.key);
    console.log('All services:', JSON.stringify(services.map((s) => s.name)));

    // ---------- q1: transitively exposed services ----------
    section('q1 -- transitively exposed services');
    const q1 = await exposedServices(session, serviceKeys, compromisedKeys);
    console.log('QUERY:\n' + q1.query);
    console.log('RESULT: ' + q1.results.length + ' exposed service(s):');
    for (const r of q1.results) {
      console.log('  ' + r.serviceName + ': ' + formatPathSummary(r.path));
    }

    // ---------- q2: which version introduced it ----------
    section('q2 -- which version introduced the vulnerability');
    for (const c of compromised) {
      console.log(`Introducing version: ${c.packageName}@${c.version} (real npm publish date: ${c.publishedAt})`);
      const q2 = await introducingVersionDownstream(session, c.key);
      console.log('QUERY:\n' + q2.query);
      console.log(`RESULT: ${q2.results.length} downstream-dependent path(s):`);
      for (const p of q2.results) {
        console.log('  ' + formatPathSummary(p));
      }
    }

    // ---------- q3: resolved while live ----------
    section('q3 -- apps that resolved the bad version while it was live');
    console.log(`Incident window: ${INCIDENT_WINDOW.start} .. ${INCIDENT_WINDOW.end}`);
    console.log('(client-side filter over q1 results -- no new query; RESOLVED_TO.valid_from/valid_to ride on q1\'s path)');
    const q3 = resolvedWhileLive(q1.results);
    for (const r of q3) {
      console.log(
        `  ${r.serviceName}: resolvedWindow=[${r.resolvedWindow.validFrom}, ${r.resolvedWindow.validTo}] -> resolvedWhileLive=${r.overlapsIncidentWindow}`
      );
    }
    const liveNow = q3.filter((r) => r.overlapsIncidentWindow);
    console.log(`RESULT: ${liveNow.length} of ${q3.length} exposed service(s) resolved the bad version while it was live: [${liveNow.map((r) => r.serviceName).join(', ')}]`);

    // ---------- q4: shared maintainers / infrastructure ----------
    section('q4 -- shared maintainers / infrastructure (the ring)');
    const compromisedPackageName = compromised[0]!.packageName;
    const maintainers = await findMaintainersOfPackage(session, compromisedPackageName);
    console.log(`Maintainer(s) of compromised package "${compromisedPackageName}":`, JSON.stringify(maintainers));
    const q4RingPaths = [];
    for (const m of maintainers) {
      const q4 = await maintainerRing(session, m.key);
      q4RingPaths.push(...q4.results);
      console.log('QUERY:\n' + q4.query);
      console.log(`RESULT for ${m.handle}: ${q4.results.length} ring path(s):`);
      for (const p of q4.results) {
        console.log('  ' + formatPathSummary(p));
      }
    }
    // Bonus: a real (non-synthetic) ring found in the fetched npm data,
    // independent of the compromised package -- proves the query
    // generalizes. sindresorhus, by handle (chalk@4.1.2's own maintainer
    // snapshot legitimately lists two real co-maintainers, sindresorhus and
    // qix, confirmed live against the real registry data -- so this picks a specific one
    // rather than "whichever MATCH happens to return first").
    const sindresorhus = await findMaintainerByHandle(session, 'sindresorhus');
    const bonusRing = await maintainerRing(session, sindresorhus.key);
    console.log(`BONUS (real data, not tied to the incident) -- sindresorhus ring: ${bonusRing.results.length} path(s):`);
    for (const p of bonusRing.results) {
      console.log('  ' + formatPathSummary(p));
    }

    // ---------- q5: typosquats nearby ----------
    section('q5 -- typosquats nearby the compromised package');
    const compromisedPackageKey = await findPackageKeyByName(session, compromisedPackageName);
    const q5 = await typosquatsNear(session, compromisedPackageKey);
    console.log('QUERY:\n' + q5.query);
    console.log(`RESULT: ${q5.results.length} typosquat(s):`);
    for (const p of q5.results) {
      console.log('  ' + formatPathSummary(p));
    }

    // ---------- q6: complete blast radius ----------
    section('q6 -- complete blast radius (union)');
    const exposedServiceNames = new Set(q1.results.map((r) => r.serviceName));
    const ringPackageNames = new Set<string>();
    for (const p of q4RingPaths) {
      for (const hop of p.hops) {
        if (hop.label === 'Package') ringPackageNames.add(hop.properties.name as string);
      }
    }
    const typosquatNames = new Set(
      q5.results.map((p) => p.hops.find((h) => h.label === 'Package' && h.properties.name !== compromisedPackageName)?.properties.name).filter(Boolean)
    );
    console.log('Complete blast radius (client-side union of q1 services + q4 ring packages + q5 typosquats):');
    console.log('  exposed services:', JSON.stringify([...exposedServiceNames]));
    console.log('  ring packages:', JSON.stringify([...ringPackageNames]));
    console.log('  typosquats:', JSON.stringify([...typosquatNames]));
  } finally {
    await session.close();
    await driver.close();
  }
}

main().catch((err) => {
  console.error('PHASE 3 RUN FAILED:', err);
  process.exit(1);
});
