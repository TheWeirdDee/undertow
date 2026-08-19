/**
 * The six brief questions, each a bounded traversal against the live graph.
 * Every `sourceValues`/
 * `targetValues` list below is built with `inlineKeyList()` over keys this
 * codebase already discovered/generated -- never bound as a `$param`
 * (composite params are UNWIND-input only) and never built from raw input.
 */

import type { Session } from 'neo4j-driver';
import neo4j from 'neo4j-driver';
import { inlineKeyList } from '../lib/id.js';
import { runQuery } from '../lib/bolt-client.js';
import { summarizePath, type PathSummary } from './path-utils.js';
import { INCIDENT_WINDOW } from '../ingest/synthetic.js';

/** `key` is always `String(id)` (src/lib/id.ts) -- recover the integer id for `sourceNode`. */
function idFromKey(key: string): number {
  return Number(key);
}

export interface ExposedService {
  serviceName: string;
  serviceKey: string;
  targetVersionKey: string;
  path: PathSummary;
}

/** Bolt tx metadata for a `strong` read (`hydradb.consistency`), confirmed live. */
const STRONG_READ = { metadata: { 'hydradb.consistency': 'strong' } };

/**
 * q1 -- transitively exposed services (declared-dependency exposure).
 * Pass `{ strong: true }` for the post-remediation verification read (q7b)
 * so it reflects true current state rather than a stale causal snapshot.
 */
export async function exposedServices(
  session: Session,
  serviceKeys: string[],
  compromisedVersionKeys: string[],
  opts: { strong?: boolean } = {}
): Promise<{ query: string; results: ExposedService[] }> {
  const query = `CALL algo.MSpaths({
  sourceLabel: 'Service', sourceProperty: 'key',
  sourceValues: ${inlineKeyList(serviceKeys)},
  targetLabel: 'Version', targetProperty: 'key',
  targetValues: ${inlineKeyList(compromisedVersionKeys)},
  relTypes: ['RESOLVED_TO','DEPENDS_ON'],
  relDirection: 'outgoing',
  maxLen: 8, pathCount: 3, resultLimit: 500
}) YIELD path RETURN path`;

  const r = opts.strong ? await runQuery(session, query, {}, STRONG_READ) : await runQuery(session, query);
  const results = r.records.map((rec) => {
    const path = rec.get('path');
    const summary = summarizePath(path);
    const lastHop = summary.hops[summary.hops.length - 1]!;
    return {
      serviceName: summary.hops[0]!.properties.name as string,
      serviceKey: summary.hops[0]!.properties.key as string,
      targetVersionKey: lastHop.properties.key as string,
      path: summary,
    };
  });
  return { query, results };
}

/**
 * q2 -- downstream reverse-dependency closure of the introducing version.
 *
 * Two things confirmed live and not obvious from the docs:
 * - `algo.SSpaths` (unlike `MSpaths`) does NOT accept the `sourceLabel`/
 *   `sourceProperty`/`sourceValues` label-matching form -- that form fails
 *   with `"missing OpenCypher query parameter $sourceNode"`. SPpaths/SSpaths
 *   take a single `sourceNode` (an integer id, bound as a plain scalar
 *   `$param` -- scalar params work everywhere, only composite list/map
 *   params are UNWIND-input-only), matching their "one source" semantics.
 *   Only `MSpaths` ("many sources") uses the label+property+values list form.
 * - `pathCount` silently defaults to 1 when omitted -- NOT "all reachable
 *   paths" despite `SSpaths`'s "one source, all reachable" description.
 *   Omitting it (or leaving it at the default) returned exactly one path,
 *   the shortest, even though the real chain has three reachable nodes at
 *   increasing depth (color-convert, ansi-styles, chalk). `pathCount: 50`
 *   below is a generous explicit ceiling, not a magic number tied to this
 *   dataset -- always set it explicitly on every `SSpaths` call.
 */
export async function introducingVersionDownstream(
  session: Session,
  introducingVersionKey: string
): Promise<{ query: string; results: PathSummary[] }> {
  const query = `CALL algo.SSpaths({
  sourceNode: $sourceNode,
  relTypes: ['DEPENDS_ON'], relDirection: 'incoming',
  maxLen: 8, pathCount: 50, resultLimit: 1000
}) YIELD path RETURN path`;

  const r = await runQuery(session, query, { sourceNode: neo4j.int(idFromKey(introducingVersionKey)) });
  const results = r.records.map((rec) => summarizePath(rec.get('path')));
  return { query, results };
}

export interface LiveExposure extends ExposedService {
  resolvedWindow: { validFrom: string; validTo: string };
  overlapsIncidentWindow: boolean;
}

/**
 * q3 -- which apps resolved the bad version while it was live. Pure
 * client-side filter over q1's own results (no new query: negation/temporal
 * predicates aren't available in Cypher here). RESOLVED_TO is always the
 * first relationship out of Service in q1's path (source = Service,
 * relTypes = ['RESOLVED_TO','DEPENDS_ON'] in that order along the chain),
 * so its valid_from/valid_to ride along on `path.rels[0]` already -- no
 * second query needed to fetch the window.
 */
export function resolvedWhileLive(exposed: ExposedService[]): LiveExposure[] {
  const windowStart = new Date(INCIDENT_WINDOW.start).getTime();
  const windowEnd = new Date(INCIDENT_WINDOW.end).getTime();

  return exposed.map((e) => {
    const resolvedToRel = e.path.rels[0];
    if (!resolvedToRel || resolvedToRel.type !== 'RESOLVED_TO') {
      throw new Error(`q1 path for ${e.serviceName} did not start with RESOLVED_TO as expected`);
    }
    const validFrom = resolvedToRel.properties.valid_from as string;
    const validTo = resolvedToRel.properties.valid_to as string;
    const overlapsIncidentWindow =
      new Date(validFrom).getTime() <= windowEnd && new Date(validTo).getTime() >= windowStart;
    return { ...e, resolvedWindow: { validFrom, validTo }, overlapsIncidentWindow };
  });
}

/** q4 -- shared maintainers / infrastructure, from a maintainer outward. */
export async function maintainerRing(
  session: Session,
  maintainerKey: string
): Promise<{ query: string; results: PathSummary[] }> {
  const query = `CALL algo.SSpaths({
  sourceNode: $sourceNode,
  relTypes: ['MAINTAINS','PUBLISHED','SHARES_INFRA'],
  relDirection: 'both', maxLen: 2, pathCount: 50, resultLimit: 200
}) YIELD path RETURN path`;

  const r = await runQuery(session, query, { sourceNode: neo4j.int(idFromKey(maintainerKey)) });
  const results = r.records.map((rec) => summarizePath(rec.get('path')));
  return { query, results };
}

/** q5 -- typosquats nearby a target package. */
export async function typosquatsNear(
  session: Session,
  packageKey: string
): Promise<{ query: string; results: PathSummary[] }> {
  const query = `CALL algo.SSpaths({
  sourceNode: $sourceNode,
  relTypes: ['TYPOSQUAT_OF'], relDirection: 'incoming',
  maxLen: 1, pathCount: 50, resultLimit: 100
}) YIELD path RETURN path`;

  const r = await runQuery(session, query, { sourceNode: neo4j.int(idFromKey(packageKey)) });
  const results = r.records.map((rec) => summarizePath(rec.get('path')));
  return { query, results };
}

/**
 * q7a -- persistence reachability (THE INVERSION). `HOSTS`+`PERSISTED_IN`
 * are untouched by remediating `RESOLVED_TO`/`DEPENDS_ON`, so whatever this
 * returns stays reachable after the exposure pass (q1) goes clean. Same
 * `Service`→`Version` cross-label shape as q1 -- `targetLabel`/
 * `targetProperty` set explicitly, the exact thing that silently returned
 * zero before that fix landed.
 */
export async function persistenceReachability(
  session: Session,
  serviceKeys: string[],
  compromisedVersionKeys: string[]
): Promise<{ query: string; results: ExposedService[] }> {
  const query = `CALL algo.MSpaths({
  sourceLabel: 'Service', sourceProperty: 'key',
  sourceValues: ${inlineKeyList(serviceKeys)},
  targetLabel: 'Version', targetProperty: 'key',
  targetValues: ${inlineKeyList(compromisedVersionKeys)},
  relTypes: ['HOSTS','PERSISTED_IN'],
  relDirection: 'both',
  maxLen: 2, pathCount: 3, resultLimit: 500
}) YIELD path RETURN path`;

  const r = await runQuery(session, query);
  const results = r.records.map((rec) => {
    const path = rec.get('path');
    const summary = summarizePath(path);
    const lastHop = summary.hops[summary.hops.length - 1]!;
    return {
      serviceName: summary.hops[0]!.properties.name as string,
      serviceKey: summary.hops[0]!.properties.key as string,
      targetVersionKey: lastHop.properties.key as string,
      path: summary,
    };
  });
  return { query, results };
}

export interface RemediatedPair {
  serviceKey: string;
  versionKey: string;
}

/**
 * The sanctioned remediation mechanic: a client-side `(service, version)`
 * remediated set, consulted at query time to filter the exposure pass.
 * Deliberately NOT a graph mutation, even though `DELETE` on a relationship
 * is confirmed live and clean on this engine (`MATCH (a)-[r:RESOLVED_TO]->(b) DELETE r`
 * actually removes it, verified via before/after read-back) -- the
 * app-state filter keeps the demo's "before" state re-runnable and auditable
 * without destructively editing the seed graph. The paths themselves are
 * still real, freshly-traversed graph results; only the filter is app-side.
 */
export function filterRemediated(
  exposed: ExposedService[],
  remediated: RemediatedPair[]
): ExposedService[] {
  const remediatedSet = new Set(remediated.map((r) => `${r.serviceKey}::${r.versionKey}`));
  return exposed.filter((e) => !remediatedSet.has(`${e.serviceKey}::${e.targetVersionKey}`));
}
