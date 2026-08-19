import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // MERGE-only graph writes and Bolt sessions are server-side only (API
  // routes) -- nothing here needs a special runtime beyond the Node.js
  // default, which is what lets `neo4j-driver` work at all.
  webpack: (config) => {
    // Every relative import in src/lib, src/query, src/ingest, src/mcp uses
    // an explicit `.js` extension pointing at a sibling `.ts` file -- required
    // by `tsx`'s Node ESM loader for the CLI/ingest/MCP scripts (Phases 1-5,
    // already proven). Confirmed live: webpack's default resolution does NOT
    // follow that alias on its own here ("Module not found: Can't resolve
    // './bolt-client.js'" for a real, existing `bolt-client.ts`), so every API
    // route 500'd. This maps `.js` specifiers to the real `.ts`/`.tsx` files
    // for webpack's bundler only -- the CLI/tsx path is untouched.
    config.resolve.extensionAlias = {
      '.js': ['.ts', '.tsx', '.js'],
    };
    return config;
  },
};

export default nextConfig;
