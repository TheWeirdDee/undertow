/**
 * Bolt connection with retry-with-backoff.
 *
 * Live smoke testing showed fresh Bolt connections against the local
 * HydraDB container intermittently fail with a
 * `handshakeNegotiationV2` RangeError while the server's own logs stay
 * healthy throughout -- Docker Desktop / Windows port-forwarding jitter, not
 * an engine fault. It reproduces on a cold connect, not mid-session, and the
 * failures can streak: one ingest run hit 5 consecutive failures before the
 * old default `maxAttempts` gave up, server healthy (`/readyz` green) the
 * entire time. This must not surface live during the demo, so every
 * connection attempt is retried with exponential-up-to-a-cap backoff, with
 * enough attempts to ride out a streak longer than any observed so far.
 *
 * Also: connect with `bolt://` (direct), not `neo4j://` (routed) -- the
 * routed scheme hits a *different*, consistently-reproducing handshake
 * break against this engine build, not the intermittent one above.
 */

import neo4j, { type Driver, type Session, type QueryResult } from 'neo4j-driver';
import type { TransactionConfig } from 'neo4j-driver-core';

export interface BoltClientOptions {
  uri: string;
  token: string;
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isFlakyHandshakeError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return message.includes('offset') && message.includes('out of range');
}

/**
 * Confirmed live during a ~24-way concurrent write batch (ecosystem-scale
 * ingest, thousands of MERGE writes): this engine has a hard ~30s per-query
 * timeout (`client_query_runtime exceeded query timeout after 29999 ms`).
 * Sustained write throughput plateaus around ~20 writes/sec regardless of
 * client concurrency (measured: 18.7 w/s at 20-way, 20.7 at 50-way, 21.6 at
 * 100-way parallel sessions) -- past a fairly low concurrency, extra
 * concurrent writers don't add real throughput, they just queue deeper
 * server-side, and a query far enough back in that queue can wait long
 * enough to hit the timeout before it ever starts executing. Retrying it is
 * legitimate (the write never applied), unlike a query that's slow because
 * of its own complexity.
 */
function isQueryTimeoutError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return message.includes('exceeded query timeout');
}

/**
 * `session.run()` with the same bounded retry as `connectWithRetry`, for the
 * same reason but a different failure point: a `Session` doesn't hold one
 * connection for its whole lifetime -- a plain (non-transactional) `run()`
 * can check out a fresh pooled connection each call, so the flaky handshake
 * can resurface on *any* query, not just the driver's initial connect.
 * Confirmed live: a long-running server issuing many sequential queries per
 * request hit this mid-session, which
 * `connectWithRetry` alone doesn't cover -- an outer retry around the whole
 * multi-query request compounds badly (25-34s worst case, observed), so this
 * retries the one query that actually failed.
 */
export async function runQuery(
  session: Session,
  query: string,
  params?: Record<string, unknown>,
  txConfig?: TransactionConfig,
  maxAttempts = 4
): Promise<QueryResult> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return txConfig ? await session.run(query, params, txConfig) : await session.run(query, params);
    } catch (error) {
      lastError = error;
      const retriable = isFlakyHandshakeError(error) || isQueryTimeoutError(error);
      if (!retriable || attempt === maxAttempts) throw error;
      await delay(200 * 2 ** (attempt - 1));
    }
  }
  throw lastError;
}

/**
 * Opens a Bolt driver and proves connectivity before returning it. Retries
 * the full driver-create + verifyConnectivity cycle on failure -- a fresh
 * driver per attempt, since the broken handshake leaves the failed
 * connection unusable.
 */
export async function connectWithRetry(opts: BoltClientOptions): Promise<Driver> {
  const maxAttempts = opts.maxAttempts ?? 10;
  const baseDelayMs = opts.baseDelayMs ?? 250;
  const maxDelayMs = opts.maxDelayMs ?? 2000;

  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const driver = neo4j.driver(opts.uri, neo4j.auth.bearer(opts.token), {
      encrypted: false,
    });
    try {
      await driver.verifyConnectivity();
      return driver;
    } catch (error) {
      lastError = error;
      await driver.close();
      if (attempt < maxAttempts) {
        const backoff = Math.min(baseDelayMs * 2 ** (attempt - 1), maxDelayMs);
        console.warn(
          `[bolt-client] connect attempt ${attempt}/${maxAttempts} failed ` +
            `(${(error as Error)?.message ?? error}); retrying in ${backoff}ms`
        );
        await delay(backoff);
      }
    }
  }

  throw new Error(
    `Bolt connection failed after ${maxAttempts} attempts: ${(lastError as Error)?.message ?? lastError}`
  );
}

export function boltOptionsFromEnv(): BoltClientOptions {
  const uri = process.env.HYDRADB_BOLT_URI ?? 'bolt://127.0.0.1:7687';
  const token = process.env.HYDRADB_TOKEN;
  if (!token) {
    throw new Error('HYDRADB_TOKEN is not set (see .env.example)');
  }
  if (uri.startsWith('neo4j://')) {
    throw new Error(
      `HYDRADB_BOLT_URI uses the routed "neo4j://" scheme, which hits a broken ` +
        `handshake against this engine build. Use "bolt://" instead. Got: ${uri}`
    );
  }
  return { uri, token };
}
