import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { createGoogleIdTokenVerifier, type VerifiedIdentity } from './oidc.js';

export const googleCallbackPath = '/api/v1/auth/google/callback';

export interface GoogleLoginTransaction {
  state: string;
  nonce: string;
  verifier: string;
}

export interface GoogleOAuth {
  origin: string;
  authorizationUrl(transaction: GoogleLoginTransaction): URL;
  exchange(code: string, transaction: GoogleLoginTransaction): Promise<VerifiedIdentity>;
}

export function newGoogleLoginTransaction(): GoogleLoginTransaction {
  return {
    state: randomBytes(32).toString('base64url'),
    nonce: randomBytes(32).toString('base64url'),
    verifier: randomBytes(32).toString('base64url'),
  };
}

export function createGoogleOAuth(clientId: string, clientSecret: string, redirectUri: string): GoogleOAuth {
  const callback = new URL(redirectUri);
  if (callback.protocol !== 'https:' || callback.pathname !== googleCallbackPath ||
      callback.search || callback.hash || callback.username || callback.password) {
    throw new Error('Invalid GOOGLE_OAUTH_REDIRECT_URI');
  }
  const verify = createGoogleIdTokenVerifier(clientId);
  return {
    origin: callback.origin,
    authorizationUrl({ state, nonce, verifier }) {
      const target = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      target.search = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: 'openid email',
        access_type: 'online',
        state,
        nonce,
        code_challenge: createHash('sha256').update(verifier).digest('base64url'),
        code_challenge_method: 'S256',
      }).toString();
      return target;
    },
    async exchange(code, { nonce, verifier }) {
      const response = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
          code_verifier: verifier,
        }),
      });
      if (!response.ok) throw new Error('Google token exchange failed');
      const { id_token } = z.object({ id_token: z.string().min(1) }).parse(await response.json());
      return verify(id_token, nonce);
    },
  };
}
