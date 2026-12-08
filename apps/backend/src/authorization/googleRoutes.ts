import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { consentPath } from '../mcp/config.js';
import { readCookie, secureCookie, sessionCookieName, sessionLifetime, type BrowserSessions } from './browserSessions.js';
import { googleCallbackPath, newGoogleLoginTransaction, type GoogleOAuth } from './googleOAuth.js';
import { AuthorizationError } from './policy.js';

const transactionCookie = '__Host-squadhub-google';
const transactionLifetime = 10 * 60;
const randomValue = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const callbackQuery = z.object({
  state: randomValue,
  code: z.string().min(1).max(2048),
});
const transactionParts = z.union([
  z.tuple([randomValue, randomValue, randomValue]),
  z.tuple([randomValue, randomValue, randomValue, z.literal('mcp')]),
]);

export interface GoogleLogin {
  oauth: GoogleOAuth;
  sessions: BrowserSessions;
  mcpEnabled?: boolean;
}

export function registerGoogleRoutes(app: FastifyInstance, login?: GoogleLogin) {
  app.get('/api/v1/auth/providers', async () => ({ google: Boolean(login) }));
  if (!login) return;
  const { oauth, sessions } = login;

  app.get('/api/v1/auth/google', async (request, reply) => {
    const transaction = newGoogleLoginTransaction();
    const { state, nonce, verifier } = transaction;
    const { data: query } = z.object({ continue: z.literal('mcp') }).safeParse(request.query);
    const values = [state, nonce, verifier];
    if (query && login.mcpEnabled) values.push('mcp');
    reply.header('Set-Cookie', secureCookie(transactionCookie, values.join('.'), transactionLifetime));
    return reply.redirect(oauth.authorizationUrl(transaction).toString());
  });

  app.get(googleCallbackPath, async (request, reply) => {
    reply.header('Referrer-Policy', 'no-referrer');
    const cookies = [secureCookie(transactionCookie, '', 0)];
    const finish = (status?: string) => {
      const target = new URL('/', oauth.origin);
      if (status) target.searchParams.set('login', status);
      return reply.header('Set-Cookie', cookies).redirect(target.toString(), 303);
    };

    const query = callbackQuery.safeParse(request.query);
    const parts = transactionParts.safeParse(readCookie(request.headers.cookie, transactionCookie)?.split('.'));
    if (!query.success || !parts.success || query.data.state !== parts.data[0]) {
      return finish('failed');
    }
    const [state, nonce, verifier, continuation] = parts.data;
    let identity;
    try {
      identity = await oauth.exchange(query.data.code, { state, nonce, verifier });
    } catch {
      request.log.warn('Google OAuth token exchange or verification failed');
      return finish('failed');
    }
    const token = await sessions.create(identity);
    if (!token) return finish('unprovisioned');
    const oldToken = readCookie(request.headers.cookie, sessionCookieName);
    if (oldToken) await sessions.destroy(oldToken);
    cookies.push(secureCookie(sessionCookieName, token, sessionLifetime));
    if (continuation === 'mcp' && login.mcpEnabled) {
      return reply.header('Set-Cookie', cookies).redirect(consentPath, 303);
    }
    return finish();
  });

  app.post('/api/v1/auth/logout', async (request, reply) => {
    if (request.headers.origin !== sessions.origin) {
      throw new AuthorizationError(403, 'INVALID_ORIGIN');
    }
    const token = readCookie(request.headers.cookie, sessionCookieName);
    if (token) await sessions.destroy(token);
    return reply.header('Set-Cookie', secureCookie(sessionCookieName, '', 0)).status(204).send();
  });
}
