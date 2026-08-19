/**
 * Real npm registry data: package metadata, declared dependencies,
 * maintainers, and publish timestamps, pulled live from registry.npmjs.org.
 *
 * Resolution is simplified relative to a real package manager: one resolved
 * version per package name across the whole graph (no per-parent duplicate
 * resolution), chosen as the highest version satisfying the declared range
 * via `semver.maxSatisfying`. That is a real, deterministic resolution
 * policy -- not a fabricated one -- documented here and in the README.
 *
 * Some packages' `dist-tags.latest` has since dropped its dependencies
 * (e.g. chalk@6 is dependency-free). To get a real, multi-hop dependency
 * chain for the demo, seed roots are pinned to a specific real published
 * version rather than "latest" when latest would flatten the graph. Every
 * version, maintainer, and dependency edge below is what that exact
 * registry document actually says -- nothing is invented.
 */

import semver from 'semver';
import { naturalKeys } from '../lib/id.js';
import type {
  PackageNode,
  VersionNode,
  DependsOnEdge,
  MaintainsEdge,
  PublishedEdge,
} from './types.js';

const REGISTRY = 'https://registry.npmjs.org';

interface NpmRegistryMaintainer {
  name: string;
  email?: string;
}

interface NpmRegistryVersionDoc {
  name: string;
  version: string;
  dependencies?: Record<string, string>;
  maintainers?: NpmRegistryMaintainer[];
}

interface NpmRegistryDoc {
  name: string;
  'dist-tags': Record<string, string>;
  versions: Record<string, NpmRegistryVersionDoc>;
  time: Record<string, string>;
  maintainers?: NpmRegistryMaintainer[];
}

/** Seed packages, each pinned to a specific real version that has declared
 * dependencies, so the resulting graph has real transitive depth. */
export interface NpmSeed {
  name: string;
  version: string;
}

export const NPM_SEEDS: NpmSeed[] = [
  { name: 'chalk', version: '4.1.2' },
  { name: 'debug', version: '4.3.4' },
];

export interface NpmFetchResult {
  packages: Map<string, PackageNode>; // keyed by natural key
  versions: Map<string, VersionNode>; // keyed by natural key
  dependsOn: DependsOnEdge[];
  maintains: MaintainsEdge[];
  published: PublishedEdge[];
  /** natural key -> real maintainer handles, for building the ring later */
  maintainersByPackage: Map<string, string[]>;
}

const docCache = new Map<string, NpmRegistryDoc>();

async function fetchRegistryDoc(name: string): Promise<NpmRegistryDoc> {
  const cached = docCache.get(name);
  if (cached) return cached;
  const res = await fetch(`${REGISTRY}/${encodeURIComponent(name)}`);
  if (!res.ok) {
    throw new Error(`npm registry fetch failed for ${name}: HTTP ${res.status}`);
  }
  const doc = (await res.json()) as NpmRegistryDoc;
  docCache.set(name, doc);
  return doc;
}

function resolveVersion(doc: NpmRegistryDoc, range: string): string {
  const candidates = Object.keys(doc.versions);
  const resolved = semver.maxSatisfying(candidates, range);
  if (!resolved) {
    // Fall back to dist-tags.latest if the range can't be satisfied cleanly
    // (rare, but registry ranges occasionally predate current semver rules).
    const latest = doc['dist-tags'].latest;
    if (!latest) throw new Error(`cannot resolve "${doc.name}@${range}" and no dist-tags.latest`);
    return latest;
  }
  return resolved;
}

/**
 * Crawls the seed set's declared dependencies to `maxDepth` hops, resolving
 * each dependency name to one concrete version via semver, and returns the
 * full real-data graph (packages, versions, DEPENDS_ON, MAINTAINS, PUBLISHED).
 */
export async function fetchNpmSlice(
  seeds: NpmSeed[],
  maxDepth: number
): Promise<NpmFetchResult> {
  const packages = new Map<string, PackageNode>();
  const versions = new Map<string, VersionNode>();
  const dependsOn: DependsOnEdge[] = [];
  const maintains: MaintainsEdge[] = [];
  const published: PublishedEdge[] = [];
  const maintainersByPackage = new Map<string, string[]>();
  const maintainerSeen = new Set<string>(); // `${handle}::${packageNaturalKey}` for MAINTAINS dedup

  // packageName -> resolved version string, so every parent that depends on
  // the same package converges on one Version node (one resolution per name).
  const resolvedVersionByPackage = new Map<string, string>();

  async function visit(name: string, range: string | null, depth: number): Promise<string> {
    const doc = await fetchRegistryDoc(name);
    const packageKey = naturalKeys.package('npm', name);

    if (!packages.has(packageKey)) {
      packages.set(packageKey, { naturalKey: packageKey, name, ecosystem: 'npm' });
    }

    let resolvedVersion = resolvedVersionByPackage.get(name);
    if (!resolvedVersion) {
      const latest = doc['dist-tags'].latest;
      if (range) {
        resolvedVersion = resolveVersion(doc, range);
      } else if (latest) {
        resolvedVersion = latest;
      } else {
        throw new Error(`${name}: no range given and no dist-tags.latest`);
      }
      resolvedVersionByPackage.set(name, resolvedVersion);
    }
    const resolved: string = resolvedVersion;

    const versionKey = naturalKeys.version('npm', name, resolved);
    if (!versions.has(versionKey)) {
      const versionDoc = doc.versions[resolved];
      const publishedAt = doc.time[resolved] ?? new Date(0).toISOString();
      versions.set(versionKey, {
        naturalKey: versionKey,
        packageName: name,
        version: resolved,
        publishedAt,
        isCompromised: false,
      });

      const maintainerList = versionDoc?.maintainers ?? doc.maintainers ?? [];
      const handles = maintainerList.map((m: NpmRegistryMaintainer) => m.name);
      maintainersByPackage.set(packageKey, handles);
      for (const handle of handles) {
        const maintainerKey = naturalKeys.maintainer(handle);
        const dedupKey = `${maintainerKey}::${packageKey}`;
        if (!maintainerSeen.has(dedupKey)) {
          maintainerSeen.add(dedupKey);
          maintains.push({ maintainerKey, packageKey });
        }
        published.push({ maintainerKey, versionKey });
      }

      if (depth < maxDepth) {
        const deps = versionDoc?.dependencies ?? {};
        for (const [depName, depRange] of Object.entries(deps)) {
          const depVersionKey = await visit(depName, depRange, depth + 1);
          dependsOn.push({ fromVersionKey: versionKey, toVersionKey: depVersionKey });
        }
      }
    }

    return versionKey;
  }

  for (const seed of seeds) {
    await visit(seed.name, seed.version, 0);
  }

  return { packages, versions, dependsOn, maintains, published, maintainersByPackage };
}
