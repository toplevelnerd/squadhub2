import { createHash, randomBytes } from 'node:crypto';
import type { Pool } from 'pg';
import type { VerifiedIdentity } from './oidc.js';
import type { Actor } from './policy.js';

export const sessionCookieName = '__Host-squadhub-session';
export const sessionLifetime = 12 * 60 * 60;

export interface BrowserSessions {
  origin: string;
  create(identity: VerifiedIdentity): Promise<string | null>;
  resolve(token: string): Promise<Actor | null>;
  destroy(token: string): Promise<void>;
}

export function readCookie(header: string | undefined, name: string) {
  return header?.split(';').map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`))?.slice(name.length + 1);
}

export function secureCookie(name: string, value: string, maxAge: number) {
  return `${name}=${value}; Max-Age=${maxAge}; Path=/; Secure; HttpOnly; SameSite=Lax`;
}

export function tokenHash(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

export function createBrowserSessions(pool: Pool, origin: string): BrowserSessions {
  return {
    origin,
    async create(identity) {
      const token = randomBytes(32).toString('base64url');
      await pool.query('DELETE FROM browser_sessions WHERE expires_at <= now()');
      const result = await pool.query(
        `INSERT INTO browser_sessions (token_hash, identity_id, expires_at)
         SELECT $1, id, now() + ($2::int * interval '1 second')
         FROM user_identities WHERE issuer = $3 AND subject = $4`,
        [tokenHash(token), sessionLifetime, identity.issuer, identity.subject],
      );
      return result.rowCount === 1 ? token : null;
    },
    async resolve(token) {
      const { rows: [actor] } = await pool.query<Actor>(
        `SELECT i.user_id AS id, EXISTS (
           SELECT 1 FROM system_administrators WHERE user_id = i.user_id
         ) AS "systemAdmin"
         FROM browser_sessions s JOIN user_identities i ON i.id = s.identity_id
         WHERE s.token_hash = $1 AND s.expires_at > now()`,
        [tokenHash(token)],
      );
      return actor ?? null;
    },
    async destroy(token) {
      await pool.query('DELETE FROM browser_sessions WHERE token_hash = $1', [tokenHash(token)]);
    },
  };
}
