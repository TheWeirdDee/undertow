/**
 * Phase 4 -- the inversion, the money shot. Proves the full before/
 * remediate/after sequence in one run, against one live graph:
 *   1. exposed set BEFORE remediation (q1, declared-dependency exposure)
 *   2. persistence set (q7a, HOSTS+PERSISTED_IN) -- computed independently
 *   3. remediate: mark every exposed (service, compromised version) pair
 *      remediated in app state (the sanctioned mechanic, not a graph write)
 *   4. exposed set AFTER remediation (q1 again, strong read, filtered)
 *   5. persistence set AGAIN (q7a again, unfiltered) -- must be unchanged
 *   6. the diff: cleared vs. still-poisoned
 *   7. the negative-case proof: an exposed-but-not-footholded service must
 *      go fully green on BOTH passes, or persistence-red is just painting
 *      every service red and this whole layer is decorative.
 *
 * Nothing here hardcodes which services end up where -- the compromised
 * version, the service set, and the remediated set are all discovered from
 * or built directly on top of live query results.
 */

import { loadEnvFile } from '../lib/env.js';
loadEnvFile();

import { connectWithRetry, boltOptionsFromEnv } from '../lib/bolt-client.js';
import { findCompromisedVersions, findAllServices } from './discover.js';
import { exposedServices, persistenceReachability, filterRemediated, type RemediatedPair } from './queries.js';
import { formatPathSummary } from './path-utils.js';

function section(title: string): void {
  console.log(`\n${'='.repeat(3)} ${title} ${'='.repeat(3)}`);
}

function names(list: { serviceName: string }[]): string[] {
  return list.map((x) => x.serviceName).sort();
}

async function main(): Promise<void> {
  const opts = boltOptionsFromEnv();
  const driver = await connectWithRetry(opts);
  const session = driver.session({ database: process.env.HYDRADB_DATABASE ?? 'default' });

  try {
    const compromised = await findCompromisedVersions(session);
    if (compromised.length === 0) throw new Error('no is_compromised version found -- run `npm run ingest` first');
    const compromisedKeys = compromised.map((c) => c.key);
    const services = await findAllServices(session);
    const serviceKeys = services.map((s) => s.key);
    console.log('Compromised version(s):', JSON.stringify(compromised.map((c) => `${c.packageName}@${c.version}`)));

    // ---------- 1. BEFORE: declared-dependency exposure ----------
    section('BEFORE remediation -- q1 declared-dependency exposure');
    const before = await exposedServices(session, serviceKeys, compromisedKeys);
    console.log('QUERY:\n' + before.query);
    console.log(`RESULT: ${before.results.length} exposed service(s): [${names(before.results).join(', ')}]`);
    for (const r of before.results) console.log('  ' + r.serviceName + ': ' + formatPathSummary(r.path));

    // ---------- 2. Persistence reachability (independent of remediation) ----------
    section('q7a -- persistence reachability (HOSTS+PERSISTED_IN)');
    const persistenceBefore = await persistenceReachability(session, serviceKeys, compromisedKeys);
    console.log('QUERY:\n' + persistenceBefore.query);
    console.log(`RESULT: ${persistenceBefore.results.length} service(s) with a surviving foothold: [${names(persistenceBefore.results).join(', ')}]`);
    for (const r of persistenceBefore.results) console.log('  ' + r.serviceName + ': ' + formatPathSummary(r.path));

    // ---------- 3. Remediate: every exposed (service, version) pair ----------
    section('REMEDIATE -- mark every exposed pair remediated (app-state, not a graph write)');
    const remediated: RemediatedPair[] = before.results.map((r) => ({
      serviceKey: r.serviceKey,
      versionKey: r.targetVersionKey,
    }));
    console.log(
      `Remediated ${remediated.length} (service, version) pair(s): [${before.results.map((r) => r.serviceName).join(', ')}]`
    );
    console.log(
      "(DELETE on a relationship is confirmed live and clean on this engine -- MATCH (a)-[r:RESOLVED_TO]->(b) DELETE r " +
        'genuinely removes it, verified via before/after read-back -- but this is the sanctioned app-state filter, not a graph mutation.)'
    );

    // ---------- 4. AFTER: re-run q1 fresh, strong read, then filter ----------
    section('AFTER remediation -- q1 re-run with a strong read, then filtered');
    const afterRaw = await exposedServices(session, serviceKeys, compromisedKeys, { strong: true });
    console.log(`Fresh strong-read exposure (pre-filter, should be identical to BEFORE since nothing in the graph changed): ${afterRaw.results.length} service(s)`);
    const exposedAfter = filterRemediated(afterRaw.results, remediated);
    console.log(`RESULT after remediation filter: ${exposedAfter.length} exposed service(s): [${names(exposedAfter).join(', ')}]`);

    // ---------- 5. Persistence reachability again -- must be unchanged ----------
    section('q7a again -- persistence reachability, UNFILTERED, must be unchanged');
    const persistenceAfter = await persistenceReachability(session, serviceKeys, compromisedKeys);
    console.log(`RESULT: ${persistenceAfter.results.length} service(s) still reachable: [${names(persistenceAfter.results).join(', ')}]`);
    const persistenceUnchanged =
      names(persistenceAfter.results).join(',') === names(persistenceBefore.results).join(',');
    console.log(`Persistence set unchanged by remediation: ${persistenceUnchanged}`);
    if (!persistenceUnchanged) {
      throw new Error('persistence set changed after remediation -- HOSTS/PERSISTED_IN must be untouched by the exposure filter');
    }

    // ---------- 6. The diff -- the money shot ----------
    section('THE DIFF -- the money shot');
    const wasExposedNames = new Set(names(before.results));
    const exposedAfterNames = new Set(names(exposedAfter));
    const stillReachableNames = new Set(names(persistenceAfter.results));
    const cleared = [...wasExposedNames].filter((n) => !exposedAfterNames.has(n));
    const stillPoisoned = [...stillReachableNames];
    console.log(`npm uninstall says clean: ${cleared.length} service(s) -> [${cleared.join(', ')}]`);
    console.log(`Undertow says still reachable: ${stillPoisoned.length} service(s) -> [${stillPoisoned.join(', ')}]`);
    for (const r of persistenceAfter.results) {
      console.log(`  ${r.serviceName} evidence: ${formatPathSummary(r.path)}`);
    }

    // ---------- 7. The negative-case proof ----------
    section('NEGATIVE-CASE PROOF -- an exposed-but-not-footholded service must go fully green on BOTH passes');
    const footholdedNames = new Set(names(persistenceBefore.results));
    const exposedNotFootholded = before.results.find((r) => !footholdedNames.has(r.serviceName));
    if (!exposedNotFootholded) {
      throw new Error('no exposed-but-not-footholded service exists in this seed -- cannot prove the negative case');
    }
    const name = exposedNotFootholded.serviceName;
    const isGreenOnExposure = !exposedAfterNames.has(name);
    const isGreenOnPersistence = !stillReachableNames.has(name);
    console.log(`Chosen service: ${name} (exposed before remediation, no persistence foothold ever)`);
    console.log(`  green on exposure pass after remediation: ${isGreenOnExposure}`);
    console.log(`  green on persistence pass (never appeared): ${isGreenOnPersistence}`);
    if (!isGreenOnExposure || !isGreenOnPersistence) {
      throw new Error(
        `${name} did not go fully green on both passes -- persistence-red would be indistinguishable from ` +
          `"every service stays red," which means this layer proves nothing`
      );
    }
    console.log(`CONFIRMED: ${name} is fully green on both passes -- persistence-red is a real, discriminating computation, not a blanket flag.`);

    // ---------- 8. Full per-service status table, for full transparency ----------
    section('FULL STATUS TABLE -- every originally-exposed service, both passes, before and after');
    console.log('service          | exposed-before | exposed-after | persistence-before | persistence-after');
    for (const svcName of names(before.results)) {
      const exposedBeforeFlag = wasExposedNames.has(svcName);
      const exposedAfterFlag = exposedAfterNames.has(svcName);
      const persistenceBeforeFlag = footholdedNames.has(svcName);
      const persistenceAfterFlag = stillReachableNames.has(svcName);
      console.log(
        `${svcName.padEnd(16)} | ${String(exposedBeforeFlag).padEnd(15)} | ${String(exposedAfterFlag).padEnd(14)} | ${String(persistenceBeforeFlag).padEnd(19)} | ${persistenceAfterFlag}`
      );
    }
  } finally {
    await session.close();
    await driver.close();
  }
}

main().catch((err) => {
  console.error('PHASE 4 RUN FAILED:', err);
  process.exit(1);
});
