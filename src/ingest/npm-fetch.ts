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

/**
 * Real, well-known npm packages with no pinned version (crawled at
 * `dist-tags.latest`), added purely for ecosystem breadth: many of these
 * declare `chalk` (or a package a few hops from it) as a real dependency, so
 * a shallow crawl naturally converges dozens of independent real chains onto
 * the same compromised subtree without inventing anything. This is the
 * at-scale proof layer, additive to NPM_SEEDS -- it never touches the pinned
 * chalk@4.1.2/debug@4.3.4 versions the demo money-shot depends on.
 */
export const ECOSYSTEM_SEEDS: NpmSeed[] = [
  'webpack', 'rollup', 'vite', 'esbuild', 'parcel', 'terser', 'terser-webpack-plugin',
  'css-loader', 'style-loader', 'postcss', 'postcss-loader', 'autoprefixer', 'tailwindcss',
  'sass', 'sass-loader', 'less', 'less-loader', 'babel-loader', 'ts-loader',
  '@babel/core', '@babel/preset-env', '@babel/preset-react', '@babel/preset-typescript',
  '@babel/plugin-transform-runtime', '@babel/runtime', '@babel/cli',
  'eslint', 'eslint-plugin-react', 'eslint-plugin-import', 'eslint-config-airbnb',
  'prettier', 'stylelint', 'husky', 'lint-staged',
  'jest', 'mocha', 'chai', 'sinon', 'vitest', 'karma', 'jasmine-core', 'supertest',
  'nyc', 'istanbul-lib-coverage', 'ava', 'tape',
  'commander', 'yargs', 'yargs-parser', 'inquirer', 'ora', 'boxen', 'figlet',
  'cli-table3', 'meow', 'minimist', 'cross-env', 'rimraf', 'mkdirp', 'glob',
  'globby', 'fast-glob', 'chokidar', 'nodemon', 'concurrently', 'npm-run-all',
  'express', 'koa', 'fastify', 'socket.io', 'ws', 'cors', 'helmet', 'morgan',
  'compression', 'body-parser', 'cookie-parser', 'multer', 'express-session',
  'mongoose', 'sequelize', 'typeorm', 'prisma', 'knex', 'pg', 'mysql2', 'ioredis',
  'lodash', 'underscore', 'ramda', 'moment', 'dayjs', 'date-fns', 'uuid', 'nanoid',
  'axios', 'node-fetch', 'undici', 'got', 'qs', 'query-string', 'validator',
  'joi', 'yup', 'zod', 'ajv',
  'react', 'react-dom', 'react-router-dom', 'redux', 'react-redux', 'mobx',
  'zustand', 'styled-components', '@emotion/react', 'classnames', 'clsx',
  'prop-types', 'framer-motion',
  'vue', 'vuex', 'vue-router', 'pinia',
  'next', 'nuxt', 'gatsby',
  'graphql', 'apollo-server', 'graphql-tag',
  'jsonwebtoken', 'bcrypt', 'bcryptjs', 'passport', 'passport-local', 'passport-jwt',
  'winston', 'pino', 'bunyan',
  'typescript', 'ts-node', 'tsx', 'webpack-dev-server', 'webpack-cli',
  'sharp', 'jimp', 'puppeteer', 'playwright', 'cypress', 'storybook',
  'semver', 'minimatch', 'glob-parent', 'brace-expansion', 'supports-color',
  'wrap-ansi', 'string-width', 'strip-ansi', 'ansi-regex', 'has-flag',
  'find-up', 'locate-path', 'p-limit', 'p-locate', 'execa', 'cross-spawn',
  'which', 'shelljs', 'fs-extra', 'del', 'temp', 'tmp', 'tar', 'unzipper',
  'archiver', 'adm-zip', 'chokidar-cli', 'rollup-plugin-terser',
  '@rollup/plugin-node-resolve', '@rollup/plugin-commonjs', '@rollup/plugin-json',
  'rxjs', 'immer', 'reselect', 'normalizr', 'lru-cache', 'dotenv',
  'dotenv-expand', 'config', 'convict', 'table', 'columnify',
].map((name) => ({ name, version: '' }));

export interface NpmFetchResult {
  packages: Map<string, PackageNode>; // keyed by natural key
  versions: Map<string, VersionNode>; // keyed by natural key
  dependsOn: DependsOnEdge[];
  maintains: MaintainsEdge[];
  published: PublishedEdge[];
  /** natural key -> real maintainer handles, for building the ring later */
  maintainersByPackage: Map<string, string[]>;
}

const docCache = new Map<string, Promise<NpmRegistryDoc>>();
const REGISTRY_FETCH_CONCURRENCY = 24;

/** Simple counting semaphore -- gates real outbound HTTP concurrency to the
 * registry regardless of how many `visit()` calls fan out at once above it. */
class Semaphore {
  private available: number;
  private readonly waiters: (() => void)[] = [];
  constructor(count: number) {
    this.available = count;
  }
  async acquire(): Promise<() => void> {
    if (this.available > 0) {
      this.available--;
      return () => this.release();
    }
    return new Promise((resolve) => {
      this.waiters.push(() => {
        this.available--;
        resolve(() => this.release());
      });
    });
  }
  private release(): void {
    this.available++;
    const next = this.waiters.shift();
    if (next) next();
  }
}

const fetchGate = new Semaphore(REGISTRY_FETCH_CONCURRENCY);

/**
 * Full registry doc -- deliberately NOT the abbreviated "corgi" format
 * (`Accept: application/vnd.npm.install-v1+json`): corgi drops both `time`
 * (publish timestamps) and `maintainers` entirely, which would mean every
 * ecosystem-breadth package gets a fabricated placeholder publish date
 * instead of a real one. This module's whole premise is "nothing invented" --
 * concurrency is the speedup, not a thinner doc. Real HTTP concurrency is
 * capped by `fetchGate` regardless of how many `visit()` calls fan out above
 * it. The in-flight promise (not just the resolved value) is cached so
 * concurrent visits to the same package name share one HTTP request instead
 * of racing duplicate fetches.
 */
function fetchRegistryDoc(name: string): Promise<NpmRegistryDoc> {
  const cached = docCache.get(name);
  if (cached) return cached;
  const promise = (async () => {
    const release = await fetchGate.acquire();
    try {
      // A ~200-seed, multi-minute crawl hits ordinary transient network
      // errors (ECONNRESET etc.) often enough that one failure shouldn't
      // crash the whole run -- confirmed live: an 11-minute unretried crawl
      // died on exactly this.
      let lastError: unknown;
      for (let attempt = 1; attempt <= 4; attempt++) {
        try {
          const res = await fetch(`${REGISTRY}/${encodeURIComponent(name)}`);
          if (!res.ok) {
            throw new Error(`npm registry fetch failed for ${name}: HTTP ${res.status}`);
          }
          return (await res.json()) as NpmRegistryDoc;
        } catch (error) {
          lastError = error;
          if (attempt < 4) await new Promise((r) => setTimeout(r, 300 * 2 ** (attempt - 1)));
        }
      }
      throw lastError;
    } finally {
      release();
    }
  })();
  docCache.set(name, promise);
  return promise;
}

/** Bounded-concurrency map, so a wide crawl doesn't fire thousands of
 * simultaneous registry requests at once. */
async function mapWithConcurrency<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  async function worker(): Promise<void> {
    while (true) {
      const i = next++;
      if (i >= items.length) return;
      results[i] = await fn(items[i]!);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return results;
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
  maxDepth: number,
  opts: { resilient?: boolean } = {}
): Promise<NpmFetchResult> {
  const resilient = opts.resilient ?? false;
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

  // Concurrent crawling needs `visit` itself memoized by name (not just the
  // registry fetch) -- otherwise two parents reaching the same dependency at
  // the same tick both pass the `!versions.has` check before either sets it,
  // and both push duplicate DEPENDS_ON edges for that node's own children.
  // Memoizing the in-flight promise means the second caller awaits the
  // first's result instead of re-doing its work.
  // `resilient` (only ever true for the ECOSYSTEM_SEEDS slice, never for the
  // pinned NPM_SEEDS one -- see fetchNpmSlice's `opts.resilient` above) makes
  // `visit` swallow a failed fetch/resolve for one name and log+skip it,
  // instead of the promise rejecting up through every awaiter (top-level seed
  // *and* every parent's dependency fan-out, since they all go through this
  // same memoized `visit`). Non-resilient callers get the exact original
  // behavior: `visitOnce`'s rejection propagates untouched.
  const visitPromises = new Map<string, Promise<string | null>>();

  function visit(name: string, range: string | null, depth: number): Promise<string | null> {
    const cached = visitPromises.get(name);
    if (cached) return cached;
    const promise = resilient
      ? visitOnce(name, range, depth).catch((err: unknown) => {
          const message = err instanceof Error ? err.message : String(err);
          console.warn(`[npm-fetch] skipping ${name}${range ? `@${range}` : ''}: ${message}`);
          return null;
        })
      : visitOnce(name, range, depth);
    visitPromises.set(name, promise);
    return promise;
  }

  async function visitOnce(name: string, range: string | null, depth: number): Promise<string> {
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
        const deps = Object.entries(versionDoc?.dependencies ?? {});
        const depVersionKeys = await Promise.all(deps.map(([depName, depRange]) => visit(depName, depRange, depth + 1)));
        for (const depVersionKey of depVersionKeys) {
          // Non-resilient path: depVersionKey is always a string (visit()
          // rejects instead of resolving null, so we'd never get here on
          // failure). Resilient path: null means that one dependency's fetch
          // failed and was already warned about above -- skip just that edge.
          if (depVersionKey) {
            dependsOn.push({ fromVersionKey: versionKey, toVersionKey: depVersionKey });
          }
        }
      }
    }

    return versionKey;
  }

  // Bounded concurrency across the whole seed set, not sequential -- with
  // ~150+ seeds this is the difference between a multi-minute and
  // multi-second fetch phase. Individual dependency fan-out (above) is
  // unbounded Promise.all, but real HTTP concurrency is capped in
  // `fetchRegistryDoc`'s semaphore, so this doesn't burst the registry.
  await mapWithConcurrency(seeds, REGISTRY_FETCH_CONCURRENCY, (seed) => visit(seed.name, seed.version || null, 0));

  return { packages, versions, dependsOn, maintains, published, maintainersByPackage };
}
