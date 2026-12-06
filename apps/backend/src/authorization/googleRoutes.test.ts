import { createHash } from 'node:crypto';
import Fastify from 'fastify';
import type { Pool } from 'pg';
import { describe, expect, it, vi } from 'vitest';
import { createAdminAuthentication } from './authService.js';
import { sessionCookieName, type BrowserSessions } from './browserSessions.js';
import { createGoogleOAuth, googleCallbackPath } from './googleOAuth.js';
import { registerGoogleRoutes } from './googleRoutes.js';

const origin = 'https://app.squadhub.cloud';
const identity = { issuer: 'https://accounts.google.com', subject: 'google-user' };
const actor = { id: 'squadhub-user', systemAdmin: false };

describe('direct Google sign-in', () => {
  it('binds the callback to the login cookie, establishes a session and revokes it on logout', async () => {
    const app = Fastify();
    const oauth = createGoogleOAuth('client-id', 'server-only-secret', origin + googleCallbackPath);
    const exchange = vi.fn(async () => identity);
    const sessions = {
      origin,
      create: vi.fn(async () => 'squadhub-token'),
      resolve: vi.fn(async () => actor),
      destroy: vi.fn(async () => {}),
    };
    registerGoogleRoutes(app, { oauth: { ...oauth, exchange }, sessions });
    try {
      expect((await app.inject('/api/v1/auth/providers')).json()).toEqual({ google: true });
      const start = await app.inject('/api/v1/auth/google');
      expect(start.statusCode).toBe(302);
      const target = new URL(start.headers.location!);
      expect(target.origin).toBe('https://accounts.google.com');
      expect(target.searchParams.get('client_secret')).toBeNull();
      expect(target.searchParams.get('code_challenge_method')).toBe('S256');
      const state = target.searchParams.get('state')!;
      const transactionCookie = String(start.headers['set-cookie']);
      expect(transactionCookie).toContain('Secure; HttpOnly; SameSite=Lax');
      const cookie = transactionCookie.split(';')[0];
      const [, nonce, verifier] = cookie.split('=')[1].split('.');
      expect(target.searchParams.get('nonce')).toBe(nonce);
      expect(target.searchParams.get('code_challenge'))
        .toBe(createHash('sha256').update(verifier).digest('base64url'));

      const url = `${googleCallbackPath}?state=${state}&code=google-code`;
      const invalid = await app.inject({ url, headers: { cookie: cookie.replace(state, 'X'.repeat(43)) } });
      expect(invalid.headers.location).toBe(origin + '/?login=failed');
      expect(exchange).not.toHaveBeenCalled();

      const completed = await app.inject({ url, headers: { cookie } });
      expect(completed.statusCode).toBe(303);
      expect(completed.headers.location).toBe(origin + '/');
      expect(exchange).toHaveBeenCalledWith('google-code', { state, nonce, verifier });
      expect(sessions.create).toHaveBeenCalledWith(identity);
      expect(completed.headers['set-cookie']).toEqual(expect.arrayContaining([
        expect.stringContaining(`${sessionCookieName}=squadhub-token;`),
      ]));

      const logout = '/api/v1/auth/logout';
      const session = `${sessionCookieName}=squadhub-token`;
      expect((await app.inject({ method: 'POST', url: logout, headers: { origin: 'https://other.example', cookie: session } })).statusCode).toBe(403);
      expect(sessions.destroy).not.toHaveBeenCalled();
      expect((await app.inject({ method: 'POST', url: logout, headers: { origin, cookie: session } })).statusCode).toBe(204);
      expect(sessions.destroy).toHaveBeenCalledWith('squadhub-token');
    } finally {
      await app.close();
    }
  });

  it('rejects browser-session writes from another origin before loading the actor', async () => {
    const sessions: BrowserSessions = {
      origin,
      async create() { return null; },
      resolve: vi.fn(async () => actor),
      async destroy() {},
    };
    const auth = createAdminAuthentication({} as Pool, null, sessions);
    const cookie = `${sessionCookieName}=squadhub-token`;
    await expect(auth.authenticate(undefined, { method: 'GET', headers: { cookie } })).resolves.toEqual(actor);
    await expect(auth.authenticate(undefined, { method: 'POST', headers: { origin: 'https://other.example', cookie } }))
      .rejects.toMatchObject({ code: 'INVALID_ORIGIN' });
    expect(sessions.resolve).toHaveBeenCalledTimes(1);
  });
});
