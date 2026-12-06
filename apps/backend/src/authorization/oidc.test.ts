import { generateKeyPairSync, sign } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGoogleIdTokenVerifier, createOidcVerifier, googleIssuer } from './oidc.js';

const issuer = 'https://login.example.test/';
const audience = 'squadhub-api';
const jwksUri = 'https://login.example.test/.well-known/jwks.json';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = publicKey.export({ format: 'jwk' });
const verifier = createOidcVerifier({ issuer, audience, jwksUri });

function makeToken(payload: Record<string, unknown>) {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'test-key' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const data = `${header}.${body}`;
  const signature = sign('RSA-SHA256', Buffer.from(data), privateKey)
    .toString('base64url');
  return `${data}.${signature}`;
}

describe('OIDC JWT signature and claim checks', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  it('accepts only signed tokens with expected issuer and audience', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true, json: async () => ({ keys: [{ ...jwk, kid: 'test-key', use: 'sig' }] }),
    }));
    const now = Math.floor(Date.now() / 1000);
    const valid = makeToken({ iss: issuer, aud: audience, sub: 'provider|user', exp: now + 60 });
    expect(await verifier.verify(valid)).toEqual({ issuer, subject: 'provider|user' });

    const wrong = makeToken({ iss: issuer, aud: 'different-api', sub: 'provider|user', exp: now + 60 });
    await expect(verifier.verify(wrong)).rejects.toMatchObject({ status: 401 });
    await expect(verifier.verify(`${valid.slice(0, -5)}abcde`)).rejects.toMatchObject({ status: 401 });
    const expired = makeToken({ iss: issuer, aud: audience, sub: 'provider|user', exp: now - 1 });
    await expect(verifier.verify(expired)).rejects.toMatchObject({ status: 401 });
  });

  it('accepts a Google ID token only for the intended web client and login nonce', async () => {
    const fetchKeys = vi.fn().mockResolvedValue({
      ok: true, json: async () => ({ keys: [{ ...jwk, kid: 'test-key', use: 'sig' }] }),
    });
    vi.stubGlobal('fetch', fetchKeys);
    const verify = createGoogleIdTokenVerifier('squadhub-web-client');
    const now = Math.floor(Date.now() / 1000);
    const claims = {
      iss: 'accounts.google.com',
      sub: 'google-user',
      aud: 'squadhub-web-client',
      nonce: 'squad-login',
      iat: now,
      exp: now + 60,
    };
    const valid = makeToken(claims);
    await expect(verify(valid, 'squad-login')).resolves.toEqual({ issuer: googleIssuer, subject: 'google-user' });
    expect(fetchKeys).toHaveBeenCalledWith('https://www.googleapis.com/oauth2/v3/certs', expect.anything());
    await expect(verify(valid, 'different-nonce')).rejects.toMatchObject({ code: 'INVALID_TOKEN' });
    const wrongPresenter = makeToken({ ...claims, azp: 'other-client' });
    await expect(verify(wrongPresenter, 'squad-login')).rejects.toMatchObject({ code: 'INVALID_TOKEN' });
    const wrongAudience = makeToken({ ...claims, aud: 'other-client' });
    await expect(verify(wrongAudience, 'squad-login')).rejects.toMatchObject({ code: 'INVALID_TOKEN' });
  });
});
