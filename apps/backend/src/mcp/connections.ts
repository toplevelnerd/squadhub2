import { createHash, randomBytes } from 'node:crypto';
import type { Pool } from 'pg';
import { tokenHash } from '../authorization/browserSessions.js';
import type { Actor } from '../authorization/policy.js';
import { mcpScope } from './config.js';

const accessLifetime = 3600;
const randomToken = () => randomBytes(32).toString('base64url');
const pkce = (verifier: string) => createHash('sha256').update(verifier).digest('base64url');

function issueTokens() {
  return {
    access_token: randomToken(),
    refresh_token: randomToken(),
    token_type: 'Bearer',
    expires_in: accessLifetime,
    scope: mcpScope,
  };
}

export interface McpConnections {
  authorize(session: string, challenge: string): Promise<string | null>;
  exchange(code: string, verifier: string): Promise<ReturnType<typeof issueTokens> | null>;
  refresh(token: string): Promise<ReturnType<typeof issueTokens> | null>;
  revoke(token: string): Promise<void>;
  resolve(token: string): Promise<Actor | null>;
}

export function createMcpConnections(pool: Pool, resource: string): McpConnections {
  return {
    async authorize(session, challenge) {
      const code = randomToken();
      await pool.query('DELETE FROM mcp_connections WHERE expires_at <= now() OR (code_hash IS NOT NULL AND code_expires_at <= now())');
      const result = await pool.query(
        `INSERT INTO mcp_connections (identity_id, resource, code_hash, code_challenge, code_expires_at, expires_at)
         SELECT identity_id, $1, $2, $3, now() + interval '90 seconds', now() + interval '30 days'
         FROM browser_sessions WHERE token_hash = $4 AND expires_at > now()`,
        [resource, tokenHash(code), challenge, tokenHash(session)],
      );
      return result.rowCount ? code : null;
    },
    async exchange(code, verifier) {
      const tokens = issueTokens();
      const result = await pool.query(
        `WITH exchanged AS (
           UPDATE mcp_connections SET code_hash = NULL, code_challenge = NULL,
             access_hash = $4, access_expires_at = now() + ($5::int * interval '1 second')
           WHERE code_hash = $1 AND code_challenge = $2 AND resource = $3
             AND code_expires_at > now()
           RETURNING id
         )
         INSERT INTO mcp_refresh_tokens (token_hash, connection_id)
         SELECT $6, id FROM exchanged`,
        [tokenHash(code), pkce(verifier), resource, tokenHash(tokens.access_token), accessLifetime,
          tokenHash(tokens.refresh_token)],
      );
      return result.rowCount ? tokens : null;
    },
    async refresh(token) {
      const tokens = issueTokens();
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const hash = tokenHash(token);
        const { rows: [grant] } = await client.query<{ id: string; reused: boolean }>(
          `SELECT c.id, r.consumed_at IS NOT NULL AS reused
           FROM mcp_refresh_tokens r JOIN mcp_connections c ON c.id = r.connection_id
           WHERE r.token_hash = $1 AND c.resource = $2 AND c.expires_at > now()
           FOR UPDATE OF c, r`,
          [hash, resource],
        );
        if (grant?.reused) {
          await client.query('DELETE FROM mcp_connections WHERE id = $1', [grant.id]);
        } else if (grant) {
          await client.query('UPDATE mcp_refresh_tokens SET consumed_at = now() WHERE token_hash = $1', [hash]);
          await client.query(
            `UPDATE mcp_connections SET access_hash = $2,
               access_expires_at = LEAST(expires_at, now() + ($3::int * interval '1 second'))
             WHERE id = $1`,
            [grant.id, tokenHash(tokens.access_token), accessLifetime],
          );
          await client.query(
            'INSERT INTO mcp_refresh_tokens (token_hash, connection_id) VALUES ($1, $2)',
            [tokenHash(tokens.refresh_token), grant.id],
          );
        }
        await client.query('COMMIT');
        return grant && !grant.reused ? tokens : null;
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    },
    async revoke(token) {
      await pool.query(
        `DELETE FROM mcp_connections c WHERE c.resource = $2 AND (
           c.access_hash = $1 OR EXISTS (
             SELECT 1 FROM mcp_refresh_tokens r WHERE r.connection_id = c.id AND r.token_hash = $1
           )
         )`,
        [tokenHash(token), resource],
      );
    },
    async resolve(token) {
      const { rows: [actor] } = await pool.query<Actor>(
        `SELECT i.user_id AS id, EXISTS (
           SELECT 1 FROM system_administrators WHERE user_id = i.user_id
         ) AS "systemAdmin"
         FROM mcp_connections c JOIN user_identities i ON i.id = c.identity_id
         WHERE c.access_hash = $1 AND c.resource = $2
           AND c.access_expires_at > now() AND c.expires_at > now()`,
        [tokenHash(token), resource],
      );
      return actor ?? null;
    },
  };
}
