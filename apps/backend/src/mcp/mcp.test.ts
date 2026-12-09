import Fastify from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { sessionCookieName, type BrowserSessions } from '../authorization/browserSessions.js';
import { takeMcpActor } from './actorContext.js';
import {
  chatGptClientId, chatGptRedirect, consentPath, mcpPath, mcpScope, oauthPath, protectedResourcePath,
} from './config.js';
import type { McpConnections } from './connections.js';
import { registerMcpAuthorization } from './oauth.js';
import { collectMcpTools, mcpTool } from './tools.js';
import { registerMcpTransport } from './transport.js';

const origin = 'https://squadhub.example';
const actor = { id: 'account', systemAdmin: false };
const token = 'a'.repeat(43);

describe('SquadHub MCP HTTP contract', () => {
  it('requires MCP coverage for product routes while keeping login and health separate', async () => {
    const app = Fastify();
    collectMcpTools(app);
    try {
      app.get('/health/ready', async () => ({ status: 'ready' }));
      app.post('/api/v1/auth/logout', async () => ({ success: true }));
      expect(() => app.post('/api/v1/admin/unexposed-action', async () => ({})))
        .toThrow('Product route missing SquadHub MCP tool');
      expect(() => app.get('/api/v1/unexposed-catalog', async () => ({})))
        .toThrow('Product route missing SquadHub MCP tool');
    } finally {
      await app.close();
    }
  });

  it('discovers tools and dispatches them only in the authenticated actor context', async () => {
    const app = Fastify();
    registerMcpTransport(app, {
      origin, async resolve(value) { return value === token ? actor : null; },
    });
    app.get('/api/v1/me', mcpTool('get_me', 'Read the account.'), async (request) =>
      ({ user: takeMcpActor(request.headers.authorization)?.id ?? null }));
    app.put('/api/v1/admin/clubs/:id', mcpTool('update_club', 'Update a club.', {
      body: z.strictObject({ name: z.string() }),
    }), async (request) => ({ actor: takeMcpActor(request.headers.authorization), body: request.body }));
    app.post('/api/v1/auth/logout', async () => ({ success: true }));
    const post = (method: string, params?: unknown, authorization?: string) => app.inject({
      method: 'POST', url: mcpPath,
      headers: { ...(authorization ? { authorization } : {}), accept: 'application/json, text/event-stream' },
      payload: { jsonrpc: '2.0', id: 1, method, params },
    });
    try {
      expect((await post('initialize', { protocolVersion: '2025-11-25' })).json().result)
        .toMatchObject({ protocolVersion: '2025-11-25', capabilities: { tools: {} } });
      const { tools } = (await post('tools/list')).json().result;
      expect(tools.map((tool: { name: string }) => tool.name)).toEqual(['get_me', 'update_club']);
      expect(tools[1]).toMatchObject({
        annotations: { readOnlyHint: false },
        inputSchema: { properties: { body: { properties: { name: { type: 'string' } } } } },
      });
      const blocked = await post('tools/call', { name: 'get_me' });
      expect(blocked.statusCode).toBe(401);
      expect(blocked.headers['www-authenticate']).toContain(origin + protectedResourcePath);
      const authorization = 'Bearer ' + token;
      expect((await post('tools/call', { name: 'get_me' }, authorization)).json().result)
        .toMatchObject({ structuredContent: { user: actor.id } });
      expect((await post('tools/call', {
        name: 'update_club', arguments: { id: crypto.randomUUID(), body: { name: 'Pirates' } },
      }, authorization)).json().result)
        .toMatchObject({ structuredContent: { actor, body: { name: 'Pirates' } } });
      expect((await post('tools/call', { name: 'logout' }, authorization)).json().error.code).toBe(-32602);
      expect((await app.inject({
        method: 'GET', url: '/api/v1/me', headers: { authorization: 'SquadHubMcp ' + token },
      })).json()).toEqual({ user: null });
      expect((await app.inject({ method: 'POST', url: mcpPath, headers: {
        origin: 'https://untrusted.example',
      }, payload: { jsonrpc: '2.0', id: 1, method: 'ping' } })).statusCode).toBe(403);
    } finally {
      await app.close();
    }
  });

  it('requires browser consent and announces the issuer on the OAuth callback', async () => {
    const app = Fastify();
    const sessions: BrowserSessions = {
      origin,
      async create() { return token; },
      async resolve(value) { return value === token ? actor : null; },
      async destroy() {},
    };
    const connections: McpConnections = {
      authorize: vi.fn(async () => token),
      exchange: vi.fn(async () => null),
      async refresh() { return null; },
      async revoke() {},
      async resolve() { return actor; },
    };
    registerMcpAuthorization(app, sessions, connections, async () => true);
    const params = new URLSearchParams({
      response_type: 'code', client_id: chatGptClientId, redirect_uri: chatGptRedirect,
      code_challenge: token, code_challenge_method: 'S256',
      scope: mcpScope, resource: origin + mcpPath, state: 'state',
    });
    try {
      const metadata = await app.inject({ url: protectedResourcePath });
      expect(metadata.json()).toMatchObject({ resource: origin + mcpPath, authorization_servers: [origin + oauthPath] });
      const issuer = await app.inject({ url: oauthPath + '/.well-known/openid-configuration' });
      expect(issuer.json()).toMatchObject({
        issuer: origin + oauthPath, authorization_response_iss_parameter_supported: true,
        code_challenge_methods_supported: ['S256'],
      });
      const begin = await app.inject({
        url: oauthPath + '/authorize?' + params,
        cookies: { [sessionCookieName]: token },
      });
      expect(begin.headers.location).toBe(consentPath);
      const cookie = begin.cookies[0];
      const cookies = { [sessionCookieName]: token, [cookie.name]: cookie.value };
      const page = await app.inject({ url: consentPath, cookies });
      expect(page.headers['referrer-policy']).toBe('same-origin');
      const csrf = page.body.match(/name="csrf" value="([^"]+)"/)?.[1];
      expect(csrf).toBeTruthy();
      const form = new URLSearchParams({ decision: 'approve', csrf: csrf ?? '' }).toString();
      const headers = { origin, 'content-type': 'application/x-www-form-urlencoded' };
      const untrusted = await app.inject({
        method: 'POST', url: consentPath, cookies, headers: { ...headers, origin: 'https://untrusted.example' },
        payload: form,
      });
      expect(untrusted.statusCode).toBe(403);
      expect(connections.authorize).not.toHaveBeenCalled();
      const approve = await app.inject({ method: 'POST', url: consentPath, cookies, headers, payload: form });
      const callback = new URL(String(approve.headers.location));
      expect(callback.origin + callback.pathname).toBe(chatGptRedirect);
      expect(Object.fromEntries(callback.searchParams)).toEqual({
        code: token, state: 'state', iss: origin + oauthPath,
      });
      expect(connections.authorize).toHaveBeenCalledWith(token, token);
      const wrongAudience = await app.inject({
        method: 'POST', url: oauthPath + '/token', headers,
        payload: new URLSearchParams({
          grant_type: 'authorization_code', client_id: chatGptClientId, redirect_uri: chatGptRedirect,
          resource: origin + '/elsewhere', code: token, code_verifier: token,
        }).toString(),
      });
      expect(wrongAudience.statusCode).toBe(400);
      expect(connections.exchange).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });
});
