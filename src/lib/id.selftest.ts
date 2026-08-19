import { hashToId, keyOf, naturalKeyId, naturalKeys, inlineKeyList } from './id.js';

function assert(condition: boolean, message: string): void {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    process.exitCode = 1;
  } else {
    console.log(`OK: ${message}`);
  }
}

const versionKey = naturalKeys.version('npm', 'chalk', '5.3.0');
const idA = hashToId(versionKey);
const idB = hashToId(versionKey);
console.log(`hashToId(${JSON.stringify(versionKey)}) = ${idA}`);

assert(idA === idB, 'same natural key hashes to the same id on repeated calls');
assert(Number.isInteger(idA), 'id is an integer');
assert(idA <= Number.MAX_SAFE_INTEGER, 'id fits inside Number.MAX_SAFE_INTEGER');
assert(idA >= 0, 'id is non-negative (engine requires non-negative integer ids)');

const otherKey = naturalKeys.version('npm', 'chalk', '5.3.1');
const idOther = hashToId(otherKey);
console.log(`hashToId(${JSON.stringify(otherKey)}) = ${idOther}`);
assert(idA !== idOther, 'different natural keys hash to different ids (no collision on this pair)');

const derived = naturalKeyId(versionKey);
assert(derived.id === idA, 'naturalKeyId().id matches hashToId() for the same input');
assert(derived.key === keyOf(idA), 'naturalKeyId().key matches keyOf(id)');
assert(derived.key === String(idA), 'key is the plain string form of id');
console.log(`naturalKeyId(${JSON.stringify(versionKey)}) = ${JSON.stringify(derived)}`);

// Stress: 5,000 distinct natural keys, expect zero collisions at this scale.
const seen = new Map<number, string>();
let collisions = 0;
for (let i = 0; i < 5000; i++) {
  const nk = naturalKeys.version('npm', `pkg-${i}`, '1.0.0');
  const id = hashToId(nk);
  const prior = seen.get(id);
  if (prior !== undefined && prior !== nk) collisions++;
  seen.set(id, nk);
}
console.log(`5000-key stress test: ${collisions} collisions`);
assert(collisions === 0, '5000 distinct natural keys produce 0 id collisions');

const inlined = inlineKeyList([keyOf(idA), keyOf(idOther)]);
console.log(`inlineKeyList(...) = ${inlined}`);
assert(
  inlined === `["${idA}","${idOther}"]`,
  'inlineKeyList renders a JSON list of double-quoted strings'
);

if (process.exitCode === 1) {
  console.error('\nSELF-TEST FAILED');
  process.exit(1);
} else {
  console.log('\nSELF-TEST PASSED');
}
