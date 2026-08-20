/**
 * MERGE-only writer for the ingest graph.
 *
 * Two engine constraints, confirmed live, shape every function here:
 *
 * - A standalone node MERGE is rejected outright: "only one-hop edge
 *   patterns are executable in Query engine MERGE". There is no way to
 *   write an isolated node -- every node must be created as the endpoint of
 *   a relationship MERGE. The generator (synthetic.ts) and fetcher
 *   (npm-fetch.ts) are built so every node is touched by at least one edge;
 *   this writer never MERGEs a node on its own.
 * - MERGE identity is the integer `id` alone, not the full property map.
 *   Confirmed live: MERGE-ing the same id twice through two different edges
 *   with different property sets produces exactly one node (count stays 1),
 *   and the later write's properties win -- there is no ON CREATE/ON MATCH
 *   SET step, the pattern's own property map is what lands. So every write
 *   below includes a node's FULL property set, every time that node
 *   appears, rather than relying on partial writes accumulating.
 */

import type { Session } from 'neo4j-driver';
import neo4j from 'neo4j-driver';
import { runQuery } from '../lib/bolt-client.js';
import { naturalKeyId } from '../lib/id.js';
import type {
  PackageNode,
  VersionNode,
  ServiceNode,
  MaintainerNode,
  InfraNode,
  LocationNode,
} from './types.js';

function hydratePackage(p: PackageNode) {
  const { id, key } = naturalKeyId(p.naturalKey);
  return { id: neo4j.int(id), key, name: p.name, ecosystem: p.ecosystem };
}

function hydrateVersion(v: VersionNode) {
  const { id, key } = naturalKeyId(v.naturalKey);
  return {
    id: neo4j.int(id),
    key,
    package_name: v.packageName,
    version: v.version,
    published_at: v.publishedAt,
    is_compromised: v.isCompromised,
  };
}

function hydrateService(s: ServiceNode) {
  const { id, key } = naturalKeyId(s.naturalKey);
  return { id: neo4j.int(id), key, name: s.name };
}

function hydrateMaintainer(m: MaintainerNode) {
  const { id, key } = naturalKeyId(m.naturalKey);
  return { id: neo4j.int(id), key, handle: m.handle };
}

function hydrateInfra(i: InfraNode) {
  const { id, key } = naturalKeyId(i.naturalKey);
  return { id: neo4j.int(id), key, kind: i.kind, ref: i.ref };
}

function hydrateLocation(l: LocationNode) {
  const { id, key } = naturalKeyId(l.naturalKey);
  return { id: neo4j.int(id), key, path: l.path, kind: l.kind };
}

export type NodeLookup<T> = Map<string, T>;

function require_<T>(lookup: NodeLookup<T>, key: string, what: string): T {
  const v = lookup.get(key);
  if (!v) throw new Error(`ingest: missing ${what} for natural key ${key}`);
  return v;
}

export interface WriterLookups {
  packages: NodeLookup<PackageNode>;
  versions: NodeLookup<VersionNode>;
  services: NodeLookup<ServiceNode>;
  maintainers: NodeLookup<MaintainerNode>;
  infra: NodeLookup<InfraNode>;
  locations: NodeLookup<LocationNode>;
}

async function run(session: Session, query: string, params: Record<string, unknown>): Promise<void> {
  await runQuery(session, query, params);
}

export async function writeDependsOn(
  session: Session,
  lookups: WriterLookups,
  fromVersionKey: string,
  toVersionKey: string
): Promise<void> {
  const from = hydrateVersion(require_(lookups.versions, fromVersionKey, 'Version'));
  const to = hydrateVersion(require_(lookups.versions, toVersionKey, 'Version'));
  await run(
    session,
    `MERGE (a:Version {id: $aId, key: $aKey, package_name: $aPkg, version: $aVer, published_at: $aPub, is_compromised: $aComp})
     -[:DEPENDS_ON]->
     (b:Version {id: $bId, key: $bKey, package_name: $bPkg, version: $bVer, published_at: $bPub, is_compromised: $bComp})`,
    {
      aId: from.id, aKey: from.key, aPkg: from.package_name, aVer: from.version, aPub: from.published_at, aComp: from.is_compromised,
      bId: to.id, bKey: to.key, bPkg: to.package_name, bVer: to.version, bPub: to.published_at, bComp: to.is_compromised,
    }
  );
}

export async function writeResolvedTo(
  session: Session,
  lookups: WriterLookups,
  serviceKey: string,
  versionKey: string,
  validFrom: string,
  validTo: string
): Promise<void> {
  const svc = hydrateService(require_(lookups.services, serviceKey, 'Service'));
  const ver = hydrateVersion(require_(lookups.versions, versionKey, 'Version'));
  await run(
    session,
    `MERGE (s:Service {id: $sId, key: $sKey, name: $sName})
     -[:RESOLVED_TO {valid_from: $validFrom, valid_to: $validTo}]->
     (v:Version {id: $vId, key: $vKey, package_name: $vPkg, version: $vVer, published_at: $vPub, is_compromised: $vComp})`,
    {
      sId: svc.id, sKey: svc.key, sName: svc.name,
      validFrom, validTo,
      vId: ver.id, vKey: ver.key, vPkg: ver.package_name, vVer: ver.version, vPub: ver.published_at, vComp: ver.is_compromised,
    }
  );
}

export async function writeMaintains(
  session: Session,
  lookups: WriterLookups,
  maintainerKey: string,
  packageKey: string
): Promise<void> {
  const m = hydrateMaintainer(require_(lookups.maintainers, maintainerKey, 'Maintainer'));
  const p = hydratePackage(require_(lookups.packages, packageKey, 'Package'));
  await run(
    session,
    `MERGE (m:Maintainer {id: $mId, key: $mKey, handle: $mHandle})
     -[:MAINTAINS]->
     (p:Package {id: $pId, key: $pKey, name: $pName, ecosystem: $pEco})`,
    { mId: m.id, mKey: m.key, mHandle: m.handle, pId: p.id, pKey: p.key, pName: p.name, pEco: p.ecosystem }
  );
}

export async function writePublished(
  session: Session,
  lookups: WriterLookups,
  maintainerKey: string,
  versionKey: string
): Promise<void> {
  const m = hydrateMaintainer(require_(lookups.maintainers, maintainerKey, 'Maintainer'));
  const v = hydrateVersion(require_(lookups.versions, versionKey, 'Version'));
  await run(
    session,
    `MERGE (m:Maintainer {id: $mId, key: $mKey, handle: $mHandle})
     -[:PUBLISHED]->
     (v:Version {id: $vId, key: $vKey, package_name: $vPkg, version: $vVer, published_at: $vPub, is_compromised: $vComp})`,
    { mId: m.id, mKey: m.key, mHandle: m.handle, vId: v.id, vKey: v.key, vPkg: v.package_name, vVer: v.version, vPub: v.published_at, vComp: v.is_compromised }
  );
}

export async function writeSharesInfra(
  session: Session,
  lookups: WriterLookups,
  edge: { maintainerKey?: string; packageKey?: string; infraKey: string }
): Promise<void> {
  const infra = hydrateInfra(require_(lookups.infra, edge.infraKey, 'Infra'));
  if (edge.maintainerKey) {
    const m = hydrateMaintainer(require_(lookups.maintainers, edge.maintainerKey, 'Maintainer'));
    await run(
      session,
      `MERGE (m:Maintainer {id: $mId, key: $mKey, handle: $mHandle})
       -[:SHARES_INFRA]->
       (i:Infra {id: $iId, key: $iKey, kind: $iKind, ref: $iRef})`,
      { mId: m.id, mKey: m.key, mHandle: m.handle, iId: infra.id, iKey: infra.key, iKind: infra.kind, iRef: infra.ref }
    );
  } else if (edge.packageKey) {
    const p = hydratePackage(require_(lookups.packages, edge.packageKey, 'Package'));
    await run(
      session,
      `MERGE (p:Package {id: $pId, key: $pKey, name: $pName, ecosystem: $pEco})
       -[:SHARES_INFRA]->
       (i:Infra {id: $iId, key: $iKey, kind: $iKind, ref: $iRef})`,
      { pId: p.id, pKey: p.key, pName: p.name, pEco: p.ecosystem, iId: infra.id, iKey: infra.key, iKind: infra.kind, iRef: infra.ref }
    );
  } else {
    throw new Error('SHARES_INFRA edge needs a maintainerKey or a packageKey');
  }
}

export async function writeTyposquatOf(
  session: Session,
  lookups: WriterLookups,
  packageKey: string,
  targetPackageKey: string,
  distance: number
): Promise<void> {
  const p = hydratePackage(require_(lookups.packages, packageKey, 'Package'));
  const t = hydratePackage(require_(lookups.packages, targetPackageKey, 'Package'));
  await run(
    session,
    `MERGE (p:Package {id: $pId, key: $pKey, name: $pName, ecosystem: $pEco})
     -[:TYPOSQUAT_OF {distance: $distance}]->
     (t:Package {id: $tId, key: $tKey, name: $tName, ecosystem: $tEco})`,
    { pId: p.id, pKey: p.key, pName: p.name, pEco: p.ecosystem, distance: neo4j.int(distance), tId: t.id, tKey: t.key, tName: t.name, tEco: t.ecosystem }
  );
}

export async function writePersistedIn(
  session: Session,
  lookups: WriterLookups,
  versionKey: string,
  locationKey: string
): Promise<void> {
  const v = hydrateVersion(require_(lookups.versions, versionKey, 'Version'));
  const l = hydrateLocation(require_(lookups.locations, locationKey, 'Location'));
  await run(
    session,
    `MERGE (v:Version {id: $vId, key: $vKey, package_name: $vPkg, version: $vVer, published_at: $vPub, is_compromised: $vComp})
     -[:PERSISTED_IN]->
     (l:Location {id: $lId, key: $lKey, path: $lPath, kind: $lKind})`,
    { vId: v.id, vKey: v.key, vPkg: v.package_name, vVer: v.version, vPub: v.published_at, vComp: v.is_compromised, lId: l.id, lKey: l.key, lPath: l.path, lKind: l.kind }
  );
}

export async function writeHosts(
  session: Session,
  lookups: WriterLookups,
  serviceKey: string,
  locationKey: string
): Promise<void> {
  const s = hydrateService(require_(lookups.services, serviceKey, 'Service'));
  const l = hydrateLocation(require_(lookups.locations, locationKey, 'Location'));
  await run(
    session,
    `MERGE (s:Service {id: $sId, key: $sKey, name: $sName})
     -[:HOSTS]->
     (l:Location {id: $lId, key: $lKey, path: $lPath, kind: $lKind})`,
    { sId: s.id, sKey: s.key, sName: s.name, lId: l.id, lKey: l.key, lPath: l.path, lKind: l.kind }
  );
}
