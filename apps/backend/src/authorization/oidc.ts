import { createPublicKey, verify as verifySignature } from 'node:crypto';
import { z } from 'zod';
import { AuthorizationError } from './policy.js';

export interface VerifiedIdentity {
  issuer: string;
  subject: string;
}

export interface TokenVerifier {
  verify(token: string): Promise<VerifiedIdentity>;
}

export interface OidcConfiguration {
  issuer: string;
  audience: string;
  jwksUri: string;
}

const jwtHeader = z.object({
  alg: z.literal('RS256'),
  kid: z.string().min(1),
});
const jwtClaims = z.object({
  iss: z.string(),
  sub: z.string().min(1),
  aud: z.union([z.string(), z.array(z.string())]),
  exp: z.number().int(),
  nbf: z.number().int().optional(),
  iat: z.number().int().optional(),
  nonce: z.string().optional(),
  azp: z.string().optional(),
});
const jwksSchema = z.object({
  keys: z.array(z.object({
    kid: z.string(),
    kty: z.literal('RSA'),
    n: z.string(),
    e: z.string(),
    use: z.string().optional(),
    alg: z.string().optional(),
  })),
});

type Jwks = z.infer<typeof jwksSchema>;

function decodeJson<T>(input: string): T {
  return JSON.parse(Buffer.from(input, 'base64url').toString('utf8')) as T;
}

export function createOidcVerifier(configuration: OidcConfiguration): TokenVerifier {
  if (new URL(configuration.jwksUri).origin !== new URL(configuration.issuer).origin) {
    throw new Error('JWKS endpoint must be hosted by the configured issuer');
  }
  return { verify: createJwtVerifier(configuration, [configuration.issuer]) };
}

export const googleIssuer = 'https://accounts.google.com';

export function createGoogleIdTokenVerifier(clientId: string) {
  return createJwtVerifier({
    issuer: googleIssuer,
    audience: clientId,
    jwksUri: 'https://www.googleapis.com/oauth2/v3/certs',
  }, [googleIssuer, 'accounts.google.com']);
}

function createJwtVerifier(configuration: OidcConfiguration, acceptedIssuers: string[]) {
  const { issuer, audience, jwksUri } = configuration;
  const jwksUrl = new URL(jwksUri);
  if (jwksUrl.protocol !== 'https:' || new URL(issuer).protocol !== 'https:') {
    throw new Error('OIDC issuer and JWKS URL must be HTTPS');
  }

  let cache: { keys: Jwks; expiresAt: number } | null = null;
  async function loadKeys(force = false): Promise<Jwks> {
    if (!force && cache && cache.expiresAt > Date.now()) return cache.keys;
    const response = await fetch(jwksUri, { redirect: 'error', signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error('Could not load OIDC verification keys');
    const keys = jwksSchema.parse(await response.json());
    cache = { keys, expiresAt: Date.now() + 5 * 60_000 };
    return keys;
  }

  return async (token: string, expectedNonce?: string): Promise<VerifiedIdentity> => {
    if (token.length > 16_384 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) {
      throw new AuthorizationError(401, 'INVALID_TOKEN');
    }
    try {
      const parts = token.split('.');
      const header = jwtHeader.parse(decodeJson(parts[0]));
      const payload = jwtClaims.parse(decodeJson(parts[1]));
      const now = Math.floor(Date.now() / 1000);
      const acceptedAudience =
        typeof payload.aud === 'string' ? payload.aud === audience : payload.aud.includes(audience);
      if (
        !acceptedIssuers.includes(payload.iss) ||
        (expectedNonce !== undefined && (
          payload.nonce !== expectedNonce ||
          payload.aud !== audience ||
          (payload.azp !== undefined && payload.azp !== audience) ||
          payload.iat === undefined
        )) ||
        !acceptedAudience ||
        payload.exp <= now ||
        (payload.nbf !== undefined && payload.nbf > now) ||
        (payload.iat !== undefined && payload.iat > now + 60)
      ) {
        throw new AuthorizationError(401, 'INVALID_TOKEN');
      }

      let keys = await loadKeys();
      let key = keys.keys.find((entry) =>
        entry.kid === header.kid && entry.kty === 'RSA' &&
        (!entry.use || entry.use === 'sig') && (!entry.alg || entry.alg === 'RS256'));
      if (!key) {
        keys = await loadKeys(true);
        key = keys.keys.find((entry) =>
          entry.kid === header.kid && (!entry.use || entry.use === 'sig') &&
          (!entry.alg || entry.alg === 'RS256'));
      }
      if (!key) throw new AuthorizationError(401, 'INVALID_TOKEN');

      const publicKey = createPublicKey({ key: { kty: 'RSA', n: key.n, e: key.e }, format: 'jwk' });
      const valid = verifySignature(
        'RSA-SHA256',
        Buffer.from(`${parts[0]}.${parts[1]}`),
        publicKey,
        Buffer.from(parts[2], 'base64url'),
      );
      if (!valid) throw new AuthorizationError(401, 'INVALID_TOKEN');
      return { issuer, subject: payload.sub };
    } catch (error) {
      if (error instanceof AuthorizationError) throw error;
      if (error instanceof Error && error.message === 'Could not load OIDC verification keys') {
        throw new AuthorizationError(503, 'OIDC_KEYS_UNAVAILABLE');
      }
      throw new AuthorizationError(401, 'INVALID_TOKEN');
    }
  };
}
