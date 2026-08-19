/**
 * Deterministic id/key derivation for every node.
 *
 * `id` (integer) is what MERGE identity and node property projection use.
 * `key` (string) is the same value stringified -- it exists only because
 * `algo.MSpaths`/`SSpaths` do strict same-type matching on `sourceValues`/
 * `targetValues` against the named property, and those values must be
 * inlined as a JSON list of strings. A string value can never match an
 * integer-typed property on this engine, confirmed live: sourceProperty:'id'
 * + sourceValues:["201"] returns zero rows against an integer id, while
 * sourceProperty:'key' + ["201"] against the same node's string `key`
 * returns the path. So every node carries both.
 *
 * Ingest and query MUST derive ids through this exact function or lookups
 * silently miss.
 */

const FNV_OFFSET_BASIS = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const MASK_53_BIT = (1n << 53n) - 1n; // keeps the result inside Number.MAX_SAFE_INTEGER

/** FNV-1a 64-bit over the UTF-8 bytes of `naturalKey`, masked to 53 bits. */
export function hashToId(naturalKey: string): number {
  let hash = FNV_OFFSET_BASIS;
  const bytes = Buffer.from(naturalKey, 'utf8');
  for (const byte of bytes) {
    hash ^= BigInt(byte);
    hash = (hash * FNV_PRIME) & 0xffffffffffffffffn;
  }
  return Number(hash & MASK_53_BIT);
}

/** The stable string form of an id, for MSpaths/SSpaths sourceValues/targetValues. */
export function keyOf(id: number): string {
  return String(id);
}

export interface NaturalKeyId {
  id: number;
  key: string;
}

/** Derive both the integer id and its string key from a natural key in one call. */
export function naturalKeyId(naturalKey: string): NaturalKeyId {
  const id = hashToId(naturalKey);
  return { id, key: keyOf(id) };
}

// -- Natural-key builders, one per node label --

export const naturalKeys = {
  package: (ecosystem: string, name: string): string => `${ecosystem}:${name}`,
  version: (ecosystem: string, name: string, version: string): string =>
    `${ecosystem}:${name}:${version}`,
  service: (name: string): string => `svc:${name}`,
  maintainer: (handle: string): string => `mnt:${handle}`,
  infra: (kind: string, ref: string): string => `inf:${kind}:${ref}`,
  location: (serviceName: string, path: string): string => `loc:${serviceName}:${path}`,
};

/**
 * Inlines a list of `key` strings as JSON-string literals for direct use in
 * `algo.MSpaths`/`SSpaths` config maps. `$sourceValues` as a bound Bolt
 * parameter is rejected ("composite parameter ... only supported as an
 * UNWIND input"), so these lists must be written into the query text -- but
 * ONLY over values this module produced (already-hashed keys), never over
 * raw or user-supplied strings, so there is no injection surface.
 */
export function inlineKeyList(keys: readonly string[]): string {
  return `[${keys.map((k) => JSON.stringify(k)).join(',')}]`;
}
