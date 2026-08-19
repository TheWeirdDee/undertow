import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Driver, Session } from 'neo4j-driver';
import { registerUndertowTools } from './tools.js';

export function buildUndertowMcpServer(driver: Driver): McpServer {
  const server = new McpServer({ name: 'undertow', version: '0.1.0' });
  const database = process.env.HYDRADB_DATABASE ?? 'default';

  async function withSession<T>(fn: (session: Session) => Promise<T>): Promise<T> {
    const session = driver.session({ database });
    try {
      return await fn(session);
    } finally {
      await session.close();
    }
  }

  registerUndertowTools(server, withSession);
  return server;
}
