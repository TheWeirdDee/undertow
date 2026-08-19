/** Undertow MCP server over stdio -- for a coding agent's local MCP config. */

import { loadEnvFile } from '../lib/env.js';
loadEnvFile();

import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { connectWithRetry, boltOptionsFromEnv } from '../lib/bolt-client.js';
import { buildUndertowMcpServer } from './server.js';

async function main(): Promise<void> {
  const driver = await connectWithRetry(boltOptionsFromEnv());
  const server = buildUndertowMcpServer(driver);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // Runs until the parent process closes stdin/kills us -- no explicit loop needed.

  const shutdown = async (): Promise<void> => {
    await server.close();
    await driver.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('undertow MCP (stdio) failed to start:', err);
  process.exit(1);
});
