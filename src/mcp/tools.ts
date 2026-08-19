/**
 * The four MCP tools, each a thin wrapper over `src/query/actions.ts` --
 * the same shared service layer the Next.js API routes call (`src/app/api/**`).
 * No second implementation: MCP path, web path, and the CLI proof scripts
 * (`run-phase3.ts`, `run-phase4.ts`) all call the same `queries.ts`/
 * `discover.ts` functions, so they cannot drift apart.
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Session } from 'neo4j-driver';
import { z } from 'zod';
import { getBlastRadius, getVerifyRemediation, getMaintainerRing, getTyposquatScan } from '../query/actions.js';

type WithSession = <T>(fn: (session: Session) => Promise<T>) => Promise<T>;

function jsonContent(payload: unknown): { content: [{ type: 'text'; text: string }] } {
  return { content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }] };
}

export function registerUndertowTools(server: McpServer, withSession: WithSession): void {
  server.registerTool(
    'blast_radius',
    {
      title: 'Blast radius',
      description:
        'Complete blast radius for the current incident: which services are transitively exposed ' +
        '(declared-dependency reachability, RESOLVED_TO+DEPENDS_ON) to the compromised version, plus the ' +
        'shared-maintainer/infra ring and any typosquats around the compromised package. Every result is a ' +
        'real traversal over the live graph, with the evidence path attached to each claim.',
      inputSchema: {
        packageName: z
          .string()
          .optional()
          .describe(
            'Restrict to the compromised version(s) of this package name. Omit to use every is_compromised version in the graph.'
          ),
      },
    },
    async ({ packageName }) => withSession((session) => getBlastRadius(session, packageName)).then(jsonContent)
  );

  server.registerTool(
    'verify_remediation',
    {
      title: 'Verify remediation',
      description:
        'The inversion: runs the full before/remediate/after sequence live. Computes declared-dependency ' +
        'exposure, simulates remediating every currently-exposed (service, version) pair via the app-state ' +
        'filter (not a graph mutation), re-checks exposure with a strong read, and separately re-checks ' +
        'persistence reachability (HOSTS+PERSISTED_IN, untouched by remediation) before and after. Returns the ' +
        'still-reachable services WITH their evidence path (HOSTS -> PERSISTED_IN -> compromised version) -- ' +
        'not just names, so the result is checkable, not a bare claim.',
      inputSchema: {},
    },
    async () => withSession((session) => getVerifyRemediation(session)).then(jsonContent)
  );

  server.registerTool(
    'maintainer_ring',
    {
      title: 'Maintainer ring',
      description:
        "Shared maintainers and infrastructure reachable from one maintainer, one hop through MAINTAINS/" +
        "PUBLISHED/SHARES_INFRA. Defaults to the compromised package's own maintainer if none is given.",
      inputSchema: {
        handle: z
          .string()
          .optional()
          .describe("Maintainer handle. Omit to use the compromised package's maintainer."),
      },
    },
    async ({ handle }) => withSession((session) => getMaintainerRing(session, handle)).then(jsonContent)
  );

  server.registerTool(
    'typosquat_scan',
    {
      title: 'Typosquat scan',
      description:
        'Packages one edit-distance hop away from a target package via the precomputed TYPOSQUAT_OF edge. ' +
        'Defaults to the compromised package if none is given.',
      inputSchema: {
        packageName: z.string().optional().describe('Package to scan around. Omit to use the compromised package.'),
      },
    },
    async ({ packageName }) => withSession((session) => getTyposquatScan(session, packageName)).then(jsonContent)
  );
}
