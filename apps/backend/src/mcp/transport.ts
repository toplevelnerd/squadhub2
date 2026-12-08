import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Actor } from '../authorization/policy.js';
import { mcpPath, mcpScope, protectedResourcePath } from './config.js';
import { collectMcpTools } from './tools.js';

const versions = ['2025-11-25', '2025-06-18'];
const rpcMessage = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.union([z.string(), z.number().int()]).optional(),
  method: z.string(),
  params: z.record(z.string(), z.unknown()).optional(),
});

function rpcError(id: string | number | null, code: number, message: string) {
  return { jsonrpc: '2.0', id, error: { code, message } };
}

export interface McpAuthentication {
  origin: string;
  resolve(token: string): Promise<Actor | null>;
}

export function registerMcpTransport(app: FastifyInstance, auth: McpAuthentication) {
  const tools = collectMcpTools(app);
  const challenge = 'Bearer resource_metadata="' + auth.origin + protectedResourcePath +
    '", scope="' + mcpScope + '"';

  app.register(async (mcp) => {
    mcp.addHook('onRequest', async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      if (request.headers.origin !== undefined && request.headers.origin !== auth.origin) {
        return reply.code(403).send(rpcError(null, -32000, 'Invalid Origin'));
      }
      const version = request.headers['mcp-protocol-version'];
      if (version !== undefined && (typeof version !== 'string' || !versions.includes(version))) {
        return reply.code(400).send(rpcError(null, -32600, 'Unsupported MCP protocol version'));
      }
    });

    mcp.route({
      method: ['GET', 'DELETE'],
      url: mcpPath,
      handler: async (_request, reply) => reply.code(405).header('Allow', 'POST').send(),
    });

    mcp.post(mcpPath, {
      bodyLimit: 128 * 1024,
      errorHandler(error, request, reply) {
        if (error.statusCode === 400) {
          return reply.code(400).send(rpcError(null, -32700, 'Invalid JSON'));
        }
        if (error.statusCode === 413 || error.statusCode === 415) {
          return reply.code(error.statusCode).send(rpcError(null, -32600, 'Invalid request body'));
        }
        request.log.error(error);
        return reply.code(500).send(rpcError(null, -32603, 'Internal error'));
      },
    }, async (request, reply) => {
      const parsed = rpcMessage.safeParse(request.body);
      if (!parsed.success) return reply.code(400).send(rpcError(null, -32600, 'Invalid request'));
      const { id, method, params } = parsed.data;
      if (id === undefined) return reply.code(202).send();
      const ok = (result: unknown) => ({ jsonrpc: '2.0', id, result });

      switch (method) {
        case 'initialize': {
          const requested = params?.protocolVersion;
          if (typeof requested !== 'string') return rpcError(id, -32602, 'Missing protocol version');
          return ok({
            protocolVersion: versions.includes(requested) ? requested : versions[0],
            capabilities: { tools: {} },
            serverInfo: { name: 'squadhub', title: 'SquadHub', version: '1.0.0' },
            instructions: 'Use get_my_permissions to see your club roles. The SquadHub API authorizes every tool call for your account.',
          });
        }
        case 'ping':
          return ok({});
        case 'tools/list':
          return ok({ tools: tools.list() });
        case 'tools/call': {
          const token = request.headers.authorization?.match(/^Bearer ([A-Za-z0-9_-]{43})$/i)?.[1];
          const actor = token ? await auth.resolve(token) : null;
          if (!actor) {
            return reply.code(401).header('WWW-Authenticate', challenge)
              .send(rpcError(id, -32000, 'Connect your SquadHub account'));
          }
          const result = await tools.call(actor, params);
          return result ? ok(result) : rpcError(id, -32602, 'Unknown tool or invalid parameters');
        }
        default:
          return rpcError(id, -32601, 'Method not found');
      }
    });
  });
}
