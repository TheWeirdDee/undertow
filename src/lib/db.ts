/**
 * Server-only Bolt driver singleton for API routes. `globalThis`-guarded so
 * Next.js dev-mode module reloads don't open a fresh driver (and a fresh
 * `connectWithRetry` retry cycle) on every hot reload -- the same pattern
 * used for e.g. Prisma clients in Next.js apps.
 *
 * Retry for the flaky Bolt handshake lives at two levels: `connectWithRetry`
 * for the driver's initial connect, and
 * `runQuery` (used by every call in `src/query/*.ts`) for each individual
 * `session.run()` -- confirmed live that a long-running server can hit the
 * same handshake corruption on a freshly-pooled connection well after the
 * driver itself connected successfully, on any query, not just the first.
 * This wrapper just owns the session lifecycle; it does not retry itself.
 */

import 'server-only';
import type { Driver, Session } from 'neo4j-driver';
import { connectWithRetry, boltOptionsFromEnv } from './bolt-client.js';

const globalForDriver = globalThis as unknown as { undertowDriver?: Promise<Driver> };

function getDriver(): Promise<Driver> {
  if (!globalForDriver.undertowDriver) {
    globalForDriver.undertowDriver = connectWithRetry(boltOptionsFromEnv());
  }
  return globalForDriver.undertowDriver;
}

export async function withDbSession<T>(fn: (session: Session) => Promise<T>): Promise<T> {
  const driver = await getDriver();
  const session = driver.session({ database: process.env.HYDRADB_DATABASE ?? 'default' });
  try {
    return await fn(session);
  } finally {
    await session.close();
  }
}
