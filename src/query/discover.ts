/**
 * Incident context, discovered from the graph itself rather than hardcoded
 * -- keeps every query genuinely computed against whatever's actually
 * ingested, not scripted around a known answer.
 */

import type { Session } from 'neo4j-driver';
import { runQuery } from '../lib/bolt-client.js';

export interface CompromisedVersion {
  key: string;
  packageName: string;
  version: string;
  publishedAt: string;
}

export async function findCompromisedVersions(session: Session): Promise<CompromisedVersion[]> {
  const r = await runQuery(
    session,
    `MATCH (v:Version {is_compromised: true})
     RETURN v.key AS key, v.package_name AS packageName, v.version AS version, v.published_at AS publishedAt`
  );
  return r.records.map((rec) => ({
    key: rec.get('key') as string,
    packageName: rec.get('packageName') as string,
    version: rec.get('version') as string,
    publishedAt: rec.get('publishedAt') as string,
  }));
}

export interface ServiceRef {
  key: string;
  name: string;
}

export async function findAllServices(session: Session): Promise<ServiceRef[]> {
  const r = await runQuery(session, `MATCH (s:Service) RETURN s.key AS key, s.name AS name`);
  return r.records.map((rec) => ({ key: rec.get('key') as string, name: rec.get('name') as string }));
}

export interface MaintainerRef {
  key: string;
  handle: string;
}

/** Maintainers of the package that owns a given compromised version. */
export async function findMaintainersOfPackage(
  session: Session,
  packageName: string
): Promise<MaintainerRef[]> {
  const r = await runQuery(
    session,
    `MATCH (m:Maintainer)-[:MAINTAINS]->(p:Package {name: $packageName})
     RETURN m.key AS key, m.handle AS handle`,
    { packageName }
  );
  return r.records.map((rec) => ({ key: rec.get('key') as string, handle: rec.get('handle') as string }));
}

export async function findPackageKeyByName(session: Session, name: string): Promise<string> {
  const r = await runQuery(session, `MATCH (p:Package {name: $name}) RETURN p.key AS key LIMIT 1`, { name });
  const key = r.records[0]?.get('key') as string | undefined;
  if (!key) throw new Error(`no Package found with name ${name}`);
  return key;
}

export async function findMaintainerByHandle(session: Session, handle: string): Promise<MaintainerRef> {
  const r = await runQuery(session, `MATCH (m:Maintainer {handle: $handle}) RETURN m.key AS key`, { handle });
  const key = r.records[0]?.get('key') as string | undefined;
  if (!key) throw new Error(`no Maintainer found with handle ${handle}`);
  return { key, handle };
}
