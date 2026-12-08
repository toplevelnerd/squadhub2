import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  readCookie, secureCookie, sessionCookieName, type BrowserSessions,
} from '../authorization/browserSessions.js';
import {
  chatGptClientId, chatGptRedirect, consentPath, mcpPath, mcpScope, oauthPath, protectedResourcePath,
} from './config.js';
import type { McpConnections } from './connections.js';

const transactionCookie = '__Host-squadhub-mcp';
const transactionLifetime = 600;
const nonce = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const oauthRequest = z.object({
  client_id: z.literal(chatGptClientId),
  redirect_uri: z.literal(chatGptRedirect),
  response_type: z.literal('code'),
  scope: z.literal(mcpScope).default(mcpScope),
  resource: z.string(),
  state: z.string().min(1).max(1024),
  code_challenge: nonce,
  code_challenge_method: z.literal('S256'),
});
const consentInput = z.object({ csrf: nonce, decision: z.enum(['approve', 'deny']) });
const transactionSchema = z.object({
  request: oauthRequest,
  csrf: nonce,
  expiresAt: z.number(),
});
const publicClient = {
  client_id: z.literal(chatGptClientId),
  client_secret: z.never().optional(),
  client_assertion: z.never().optional(),
};
const tokenRequest = z.discriminatedUnion('grant_type', [
  z.object({
    grant_type: z.literal('authorization_code'),
    ...publicClient,
    redirect_uri: z.literal(chatGptRedirect),
    resource: z.string(),
    code: nonce,
    code_verifier: z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/),
  }),
  z.object({
    grant_type: z.literal('refresh_token'),
    ...publicClient,
    resource: z.string().optional(),
    scope: z.literal(mcpScope).optional(),
    refresh_token: nonce,
  }),
]);
const revokeRequest = z.object({ ...publicClient, token: nonce });

const clientMetadataSchema = z.object({
  client_id: z.literal(chatGptClientId),
  client_name: z.string().min(1),
  redirect_uris: z.array(z.string()),
  token_endpoint_auth_methods_supported: z.array(z.string()),
});
function chatGptClient() {
  let validUntil = 0;
  return async () => {
    if (Date.now() < validUntil) return true;
    const result = await fetch(chatGptClientId, {
      redirect: 'error', signal: AbortSignal.timeout(5000),
      headers: { accept: 'application/json' },
    });
    if (!result.ok) return false;
    const metadata = clientMetadataSchema.safeParse(await result.json());
    if (!metadata.success || !metadata.data.redirect_uris.includes(chatGptRedirect) ||
        !metadata.data.token_endpoint_auth_methods_supported.includes('none')) return false;
    const maxAge = Number(result.headers.get('cache-control')?.match(/\bmax-age=(\d+)\b/)?.[1] ?? 0);
    validUntil = Date.now() + Math.min(maxAge, 3600) * 1000;
    return true;
  };
}

function readTransaction(cookie: string | undefined, resource: string) {
  const value = readCookie(cookie, transactionCookie);
  if (!value || !/^[A-Za-z0-9_-]{1,3072}$/.test(value)) return null;
  let data: unknown;
  try {
    data = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  const transaction = transactionSchema.safeParse(data);
  if (!transaction.success || transaction.data.expiresAt <= Date.now() ||
      transaction.data.request.resource !== resource) return null;
  return transaction.data;
}

function consentPage(csrf: string) {
  return `<!doctype html>
<html lang="de">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>SquadHub mit ChatGPT verbinden</title>
</head>
<body>
  <main>
    <h1>SquadHub mit ChatGPT verbinden</h1>
    <p>ChatGPT erhält Zugriff mit den Rechten deines angemeldeten SquadHub-Kontos.
       Je nach Rolle kann ChatGPT Vereins- und Personendaten lesen und ändern.</p>
    <form method="post">
      <input type="hidden" name="csrf" value="${csrf}">
      <button type="submit" name="decision" value="deny">Ablehnen</button>
      <button type="submit" name="decision" value="approve">Zugriff erlauben</button>
    </form>
  </main>
</body>
</html>`;
}

export function registerMcpAuthorization(
  app: FastifyInstance,
  sessions: BrowserSessions,
  connections: McpConnections,
  validateClient = chatGptClient(),
) {
  const { origin } = sessions;
  const issuer = origin + oauthPath;
  const resource = origin + mcpPath;
  const metadata = {
    issuer,
    authorization_endpoint: issuer + '/authorize',
    token_endpoint: issuer + '/token',
    revocation_endpoint: issuer + '/revoke',
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_methods_supported: ['none'],
    revocation_endpoint_auth_methods_supported: ['none'],
    code_challenge_methods_supported: ['S256'],
    scopes_supported: [mcpScope],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
  };

  app.register(async (oauth) => {
    oauth.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string', bodyLimit: 8192 },
      (_request, body, done) => {
        const fields = new URLSearchParams(String(body));
        const input = Object.fromEntries(fields);
        done(null, Object.keys(input).length === fields.size ? input : null);
      });

    oauth.addHook('onRequest', async (_request, reply) => {
      reply
        .header('Cache-Control', 'no-store')
        .header('Referrer-Policy', 'no-referrer')
        .header('X-Content-Type-Options', 'nosniff')
        .header('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; form-action 'self' " + chatGptRedirect);
    });

    oauth.get(protectedResourcePath, async () => ({
      resource, authorization_servers: [issuer], scopes_supported: [mcpScope],
    }));
    oauth.get('/.well-known/oauth-authorization-server' + oauthPath, async () => metadata);
    oauth.get(oauthPath + '/.well-known/openid-configuration', async () => metadata);

    oauth.get(oauthPath + '/authorize', async (request, reply) => {
      const parsed = oauthRequest.safeParse(request.query);
      if (!parsed.success || parsed.data.resource !== resource) {
        return reply.code(400).send({ error: 'invalid_request' });
      }
      if (!await validateClient().catch(() => false)) {
        return reply.code(503).send({ error: 'temporarily_unavailable' });
      }

      const transaction = Buffer.from(JSON.stringify({
        request: parsed.data,
        csrf: randomBytes(32).toString('base64url'),
        expiresAt: Date.now() + transactionLifetime * 1000,
      })).toString('base64url');
      reply.header('Set-Cookie', secureCookie(transactionCookie, transaction, transactionLifetime));
      const session = readCookie(request.headers.cookie, sessionCookieName);
      const user = session ? await sessions.resolve(session) : null;
      return reply.redirect(user ? consentPath : '/api/v1/auth/google?continue=mcp', 303);
    });

    oauth.get(consentPath, async (request, reply) => {
      const transaction = readTransaction(request.headers.cookie, resource);
      if (!transaction) return reply.code(400).send({ error: 'invalid_request' });
      const session = readCookie(request.headers.cookie, sessionCookieName);
      if (!session || !await sessions.resolve(session)) {
        return reply.redirect('/api/v1/auth/google?continue=mcp', 303);
      }
      return reply.header('Referrer-Policy', 'same-origin')
        .type('text/html; charset=utf-8').send(consentPage(transaction.csrf));
    });

    oauth.post(consentPath, async (request, reply) => {
      if (request.headers.origin !== origin) return reply.code(403).send({ error: 'invalid_origin' });
      const transaction = readTransaction(request.headers.cookie, resource);
      const decision = consentInput.safeParse(request.body);
      const session = readCookie(request.headers.cookie, sessionCookieName);
      if (!transaction || !decision.success || transaction.csrf !== decision.data.csrf || !session) {
        return reply.code(400).send({ error: 'invalid_request' });
      }
      const code = decision.data.decision === 'approve'
        ? await connections.authorize(session, transaction.request.code_challenge)
        : null;
      const target = new URL(transaction.request.redirect_uri);
      target.searchParams.set('state', transaction.request.state);
      target.searchParams.set('iss', issuer);
      if (code) target.searchParams.set('code', code);
      else target.searchParams.set('error', 'access_denied');
      return reply.header('Set-Cookie', secureCookie(transactionCookie, '', 0)).redirect(target.toString(), 303);
    });

    oauth.post(oauthPath + '/token', async (request, reply) => {
      const parsed = tokenRequest.safeParse(request.body);
      if (!parsed.success || request.headers.authorization !== undefined ||
          (parsed.data.resource !== undefined && parsed.data.resource !== resource)) {
        return reply.code(400).send({ error: 'invalid_request' });
      }
      const input = parsed.data;
      const tokens = input.grant_type === 'authorization_code'
        ? await connections.exchange(input.code, input.code_verifier)
        : await connections.refresh(input.refresh_token);
      return tokens ?? reply.code(400).send({ error: 'invalid_grant' });
    });

    oauth.post(oauthPath + '/revoke', async (request, reply) => {
      const parsed = revokeRequest.safeParse(request.body);
      if (!parsed.success || request.headers.authorization !== undefined) {
        return reply.code(400).send({ error: 'invalid_request' });
      }
      await connections.revoke(parsed.data.token);
      return reply.code(200).send();
    });
  });
}
