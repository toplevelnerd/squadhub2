import type { FastifyInstance, RouteOptions } from 'fastify';
import { z } from 'zod';
import type { Actor } from '../authorization/policy.js';
import { withMcpActor } from './actorContext.js';
import { mcpPath, mcpScope } from './config.js';

interface ToolConfig {
  name: string;
  description: string;
  query?: z.ZodType;
  body?: z.ZodType;
}

declare module 'fastify' {
  interface FastifyContextConfig {
    squadHubTool?: ToolConfig;
  }
}

export function mcpTool(name: string, description: string, input?: Pick<ToolConfig, 'query' | 'body'>) {
  return { config: { squadHubTool: { name, description, ...input } } };
}

const pathParameter = /:([a-zA-Z]\w*)/g;
const securitySchemes = [{ type: 'oauth2', scopes: [mcpScope] }];
const paramsSchema = z.object({ name: z.string(), arguments: z.unknown().optional() });

type ToolMethod = 'GET' | 'POST' | 'PUT' | 'DELETE';

function isToolMethod(method: RouteOptions['method']): method is ToolMethod {
  return method === 'GET' || method === 'POST' || method === 'PUT' || method === 'DELETE';
}

function registerTool(app: FastifyInstance, route: RouteOptions, config: ToolConfig) {
  const method = route.method;
  if (!isToolMethod(method)) {
    throw new Error('Unsupported HTTP method for SquadHub MCP tool');
  }

  const shape: Record<string, z.ZodType> = {};
  for (const [, name] of route.url.matchAll(pathParameter)) {
    shape[name] = name === 'slug'
      ? z.string().min(1).max(200).regex(/^[a-z0-9-]+$/)
      : z.uuid();
  }
  if (config.query) {
    shape.query = config.query.safeParse({}).success ? config.query.optional() : config.query;
  }
  if (config.body) shape.body = config.body;
  const input = z.strictObject(shape);
  const readOnly = method === 'GET';

  return {
    descriptor: {
      name: config.name,
      description: config.description,
      inputSchema: z.toJSONSchema(input, { io: 'input' }),
      annotations: {
        readOnlyHint: readOnly,
        destructiveHint: !readOnly,
        idempotentHint: readOnly,
        openWorldHint: false,
      },
      securitySchemes,
      _meta: { securitySchemes },
    },
    async invoke(actor: Actor, argumentsValue: unknown) {
      const parsed = input.safeParse(argumentsValue === undefined ? {} : argumentsValue);
      if (!parsed.success) {
        return toolResult({
          error: 'INVALID_INPUT',
          issues: parsed.error.issues.map(({ path, message }) => ({ path, message })),
        }, true);
      }
      const { query, body, ...path } = parsed.data;
      const url = route.url.replace(pathParameter, (_, name: string) =>
        encodeURIComponent(String(path[name])));
      const queryString = new URLSearchParams();
      for (const [key, value] of Object.entries(query ?? {})) {
        if (value !== undefined) queryString.set(key, String(value));
      }
      const suffix = queryString.size ? '?' + queryString.toString() : '';
      const response = await withMcpActor(actor, (authorization) => app.inject({
        method, url: url + suffix,
        headers: { authorization, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
        ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
      }));
      const content: Record<string, unknown> = response.body ? response.json() : { success: true };
      return toolResult(content, response.statusCode >= 400);
    },
  };
}

function toolResult(content: Record<string, unknown>, isError: boolean) {
  return {
    content: [{ type: 'text', text: JSON.stringify(content) }],
    ...(isError ? { isError } : { structuredContent: content }),
  };
}

export function collectMcpTools(app: FastifyInstance) {
  const registry = new Map<string, ReturnType<typeof registerTool>>();
  app.addHook('onRoute', (route) => {
    if (route.method === 'HEAD') return;
    const config = route.config?.squadHubTool;
    const productRoute = route.url.startsWith('/api/v1/') &&
      !route.url.startsWith('/api/v1/auth/') && route.url !== mcpPath;
    if (productRoute && !config) {
      throw new Error(`Product route missing SquadHub MCP tool: ${String(route.method)} ${route.url}`);
    }
    if (!config) return;
    if (registry.has(config.name)) throw new Error('Duplicate SquadHub MCP tool: ' + config.name);
    registry.set(config.name, registerTool(app, route, config));
  });
  return {
    list() {
      return [...registry.values()].map(({ descriptor }) => descriptor);
    },
    async call(actor: Actor, value: unknown) {
      const parsed = paramsSchema.safeParse(value);
      if (!parsed.success) return undefined;
      return registry.get(parsed.data.name)?.invoke(actor, parsed.data.arguments);
    },
  };
}
