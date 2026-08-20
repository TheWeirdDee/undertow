/**
 * Shared service layer: the exact payload shapes for each of the four
 * product-facing operations (blast radius, verify remediation, maintainer
 * ring, typosquat scan). Both `src/mcp/tools.ts` (MCP path) and the Next.js
 * API routes (`src/app/api/**`, web path) call these same functions against
 * the same `src/query/queries.ts`/`discover.ts` layer the CLI proof scripts
 * (`run-phase3.ts`, `run-phase4.ts`) already exercised byte-for-byte. Three
 * consumers, one implementation -- this is what "cannot drift apart" means
 * in practice.
 */

import type { Session } from 'neo4j-driver';
import {
  findCompromisedVersions,
  findAllServices,
  findMaintainersOfPackage,
  findMaintainerByHandle,
  findPackageKeyByName,
} from './discover.js';
import {
  exposedServices,
  persistenceReachability,
  filterRemediated,
  maintainerRing as maintainerRingQuery,
  typosquatsNear,
  graphScale,
  type RemediatedPair,
  type ExposedService,
  type GraphScale,
} from './queries.js';
import { formatPathSummary, type PathSummary } from './path-utils.js';
import { INCIDENT_WINDOW } from '../ingest/synthetic.js';

export interface EvidenceEntry {
  service: string;
  evidencePath: string;
  hops: PathSummary['hops'];
  rels: PathSummary['rels'];
}

export function withEvidence(list: ExposedService[]): EvidenceEntry[] {
  return list.map((r) => ({
    service: r.serviceName,
    evidencePath: formatPathSummary(r.path),
    hops: r.path.hops,
    rels: r.path.rels,
  }));
}

export interface BlastRadiusResult {
  error?: string;
  compromisedVersions?: Awaited<ReturnType<typeof findCompromisedVersions>>;
  exposedServices?: EvidenceEntry[];
  ring?: { maintainers: string[]; packages: string[] };
  typosquats?: string[];
  /** Surfaced so the client (SecondaryTabs' live-window filter) never has to
   * import ingest/server code directly -- confirmed live that webpack's
   * bundler resolution won't follow `../lib/id.js`-style ESM specifiers out
   * of `src/ingest/*` the way `tsx`'s Node loader does; this keeps that
   * server-only module out of the client bundle entirely. */
  incidentWindow?: { start: string; end: string };
  /** Real counts off the live graph plus the measured wall-clock time of the
   * one `algo.MSpaths` call below -- the on-screen answer to "why HydraDB
   * and not Postgres," never a placeholder. */
  graphScale?: GraphScale;
  msPathsLatencyMs?: number;
}

export async function getBlastRadius(session: Session, packageName?: string): Promise<BlastRadiusResult> {
  const compromised = (await findCompromisedVersions(session)).filter(
    (c) => !packageName || c.packageName === packageName
  );
  if (compromised.length === 0) {
    return { error: 'no is_compromised version found matching that filter' };
  }
  const compromisedKeys = compromised.map((c) => c.key);
  const services = await findAllServices(session);
  const serviceKeys = services.map((s) => s.key);

  const msPathsStart = performance.now();
  const exposed = await exposedServices(session, serviceKeys, compromisedKeys);
  const msPathsLatencyMs = performance.now() - msPathsStart;
  const scale = await graphScale(session);

  const compromisedPackageName = compromised[0]!.packageName;
  const maintainers = await findMaintainersOfPackage(session, compromisedPackageName);
  const ringPaths: PathSummary[] = [];
  for (const m of maintainers) {
    const ring = await maintainerRingQuery(session, m.key);
    ringPaths.push(...ring.results);
  }
  const ringPackages = new Set<string>();
  for (const p of ringPaths) {
    for (const hop of p.hops) if (hop.label === 'Package') ringPackages.add(hop.properties.name as string);
  }

  const compromisedPackageKey = await findPackageKeyByName(session, compromisedPackageName);
  const typosquats = await typosquatsNear(session, compromisedPackageKey);
  const typosquatNames = typosquats.results
    .map(
      (p) =>
        p.hops.find((h) => h.label === 'Package' && h.properties.name !== compromisedPackageName)?.properties.name
    )
    .filter((n): n is string => Boolean(n));

  return {
    compromisedVersions: compromised,
    exposedServices: withEvidence(exposed.results),
    ring: { maintainers: maintainers.map((m) => m.handle), packages: [...ringPackages] },
    typosquats: typosquatNames,
    incidentWindow: { start: INCIDENT_WINDOW.start, end: INCIDENT_WINDOW.end },
    graphScale: scale,
    msPathsLatencyMs: Math.round(msPathsLatencyMs),
  };
}

export interface VerifyRemediationResult {
  error?: string;
  remediatedCount?: number;
  exposedBefore?: EvidenceEntry[];
  exposedAfter?: EvidenceEntry[];
  cleared?: string[];
  stillReachable?: EvidenceEntry[];
  persistenceUnchangedByRemediation?: boolean;
  note?: string;
  graphScale?: GraphScale;
  msPathsLatencyMs?: number;
}

export async function getVerifyRemediation(session: Session): Promise<VerifyRemediationResult> {
  const compromised = await findCompromisedVersions(session);
  if (compromised.length === 0) {
    return { error: 'no is_compromised version found -- run `npm run ingest` first' };
  }
  const compromisedKeys = compromised.map((c) => c.key);
  const services = await findAllServices(session);
  const serviceKeys = services.map((s) => s.key);

  const before = await exposedServices(session, serviceKeys, compromisedKeys);
  const persistenceBefore = await persistenceReachability(session, serviceKeys, compromisedKeys);

  const remediated: RemediatedPair[] = before.results.map((r) => ({
    serviceKey: r.serviceKey,
    versionKey: r.targetVersionKey,
  }));

  const msPathsStart = performance.now();
  const afterRaw = await exposedServices(session, serviceKeys, compromisedKeys, { strong: true });
  const msPathsLatencyMs = performance.now() - msPathsStart;
  const exposedAfter = filterRemediated(afterRaw.results, remediated);
  const persistenceAfter = await persistenceReachability(session, serviceKeys, compromisedKeys);
  const scale = await graphScale(session);

  const wasExposedNames = new Set(before.results.map((r) => r.serviceName));
  const exposedAfterNames = new Set(exposedAfter.map((r) => r.serviceName));
  const cleared = [...wasExposedNames].filter((n) => !exposedAfterNames.has(n));

  return {
    remediatedCount: remediated.length,
    exposedBefore: withEvidence(before.results),
    exposedAfter: withEvidence(exposedAfter),
    cleared,
    stillReachable: withEvidence(persistenceAfter.results),
    persistenceUnchangedByRemediation:
      JSON.stringify(persistenceBefore.results.map((r) => r.serviceName).sort()) ===
      JSON.stringify(persistenceAfter.results.map((r) => r.serviceName).sort()),
    note:
      'Remediation modeled as a client-side (service, version) filter, not a graph mutation -- keeps the seed ' +
      'graph a clean, re-runnable audit record. Targeted DELETE on a relationship is confirmed to work cleanly ' +
      'on this engine (verified via before/after read-back) and remains an option; this deliberately does not use it.',
    graphScale: scale,
    msPathsLatencyMs: Math.round(msPathsLatencyMs),
  };
}

export interface MaintainerRingResult {
  error?: string;
  maintainer?: string;
  paths?: Array<{ path: string; hops: PathSummary['hops']; rels: PathSummary['rels'] }>;
}

export async function getMaintainerRing(session: Session, handle?: string): Promise<MaintainerRingResult> {
  let maintainer;
  if (handle) {
    maintainer = await findMaintainerByHandle(session, handle);
  } else {
    const compromised = await findCompromisedVersions(session);
    if (compromised.length === 0) {
      return { error: 'no handle given and no is_compromised version to default to' };
    }
    const maintainers = await findMaintainersOfPackage(session, compromised[0]!.packageName);
    if (maintainers.length === 0) {
      return { error: `no maintainer found for ${compromised[0]!.packageName}` };
    }
    maintainer = maintainers[0]!;
  }
  const ring = await maintainerRingQuery(session, maintainer.key);
  return {
    maintainer: maintainer.handle,
    paths: ring.results.map((p) => ({ path: formatPathSummary(p), hops: p.hops, rels: p.rels })),
  };
}

export interface TyposquatScanResult {
  error?: string;
  targetPackage?: string;
  typosquats?: Array<{ path: string; hops: PathSummary['hops'] }>;
}

export async function getTyposquatScan(session: Session, packageName?: string): Promise<TyposquatScanResult> {
  let name = packageName;
  if (!name) {
    const compromised = await findCompromisedVersions(session);
    if (compromised.length === 0) {
      return { error: 'no packageName given and no is_compromised version to default to' };
    }
    name = compromised[0]!.packageName;
  }
  const packageKey = await findPackageKeyByName(session, name);
  const result = await typosquatsNear(session, packageKey);
  return {
    targetPackage: name,
    typosquats: result.results.map((p) => ({ path: formatPathSummary(p), hops: p.hops })),
  };
}
