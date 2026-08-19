/**
 * Undertow MCP server over stateless Streamable HTTP -- one Bolt driver
 * shared across requests (it's a connection pool), a fresh McpServer +
 * transport per request (the SDK's own documented pattern for stateless
 * mode: `sessionIdGenerator: undefined`, see
 * examples/server/simpleStatelessStreamableHttp.js).
 */

import { loadEnvFile } from '../lib/env.js';
loadEnvFile();

import { createMcpExpressApp } from '@modelcontextprotocol/sdk/server/express.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { connectWithRetry, boltOptionsFromEnv } from '../lib/bolt-client.js';
import { buildUndertowMcpServer } from './server.js';

async function main(): Promise<void> {
  const driver = await connectWithRetry(boltOptionsFromEnv());
  const app = createMcpExpressApp();

  app.post('/mcp', async (req, res) => {
    const server = buildUndertowMcpServer(driver);
    try {
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
      res.on('close', () => {
        void transport.close();
        void server.close();
      });
    } catch (error) {
      console.error('Error handling MCP request:', error);
      if (!res.headersSent) {
        res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal server error' }, id: null });
      }
    }
  });

  app.get('/mcp', (_req, res) => {
    res.writeHead(405).end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed.' }, id: null }));
  });
  app.delete('/mcp', (_req, res) => {
    res.writeHead(405).end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed.' }, id: null }));
  });

  const port = Number(process.env.MCP_HTTP_PORT ?? 3939);
  app.listen(port, () => {
    console.log(`undertow MCP (Streamable HTTP, stateless) listening on http://127.0.0.1:${port}/mcp`);
  });

  process.on('SIGINT', async () => {
    await driver.close();
    process.exit(0);
  });
}

main().catch((err) => {
  console.error('undertow MCP (http) failed to start:', err);
  process.exit(1);
});
