import type { FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { AuthorizationError, type Actor, type MembershipLookup } from './policy.js';
import type { TokenVerifier } from './oidc.js';
import { readCookie, sessionCookieName, type BrowserSessions } from './browserSessions.js';

import { takeMcpActor } from '../mcp/actorContext.js';

type BrowserRequest = Pick<FastifyRequest, 'headers' | 'method'>;

export function authenticateRequest(auth: AdminAuthentication, request: BrowserRequest) {
  return auth.authenticate(request.headers.authorization, request);
}

export interface AdminAuthentication {
  authenticate(authorization: string | undefined, request?: BrowserRequest): Promise<Actor>;
  listClubRoles(actor: Actor): Promise<{ clubId: string; clubName: string; logoUrl: string | null; role: 'manager' | 'editor' }[]>;
  memberships: MembershipLookup;
}

export function createAdminAuthentication(
  pool: Pool,
  verifier: TokenVerifier | null,
  sessions?: BrowserSessions,
): AdminAuthentication {
  return {
    async authenticate(header, request) {
      const mcpActor = takeMcpActor(header);
      if (mcpActor) return mcpActor;
      if (!header && sessions) {
        const token = readCookie(request?.headers.cookie, sessionCookieName);
        if (!token) throw new AuthorizationError(401, 'LOGIN_REQUIRED');
        if (request && request.method !== 'GET' && request.method !== 'HEAD' &&
            request.headers.origin !== sessions.origin) {
          throw new AuthorizationError(403, 'INVALID_ORIGIN');
        }
        const actor = await sessions.resolve(token);
        if (!actor) throw new AuthorizationError(401, 'LOGIN_REQUIRED');
        return actor;
      }
      if (!verifier) throw new AuthorizationError(503, 'AUTH_NOT_CONFIGURED');
      if (!header?.startsWith('Bearer ') || header.length <= 7) {
        throw new AuthorizationError(401, 'LOGIN_REQUIRED');
      }
      const identity = await verifier.verify(header.slice(7));
      const result = await pool.query<{ id: string; system_admin: boolean }>(
        `SELECT u.id,
           EXISTS (SELECT 1 FROM system_administrators sa WHERE sa.user_id = u.id) AS system_admin
         FROM app_users u
         JOIN user_identities i ON i.user_id = u.id
         WHERE i.issuer = $1 AND i.subject = $2`,
        [identity.issuer, identity.subject],
      );
      const user = result.rows[0];
      if (!user) throw new AuthorizationError(403, 'ACCOUNT_NOT_PROVISIONED');
      return { id: user.id, systemAdmin: user.system_admin };
    },
    async listClubRoles(actor) {
      const result = await pool.query<{ club_id: string; club_name: string; logo_url: string | null; role: 'manager' | 'editor' }>(
        `SELECT m.club_id, c.name AS club_name, b.logo_url, m.role
         FROM club_staff_memberships m JOIN clubs c ON c.id = m.club_id
         LEFT JOIN club_branding b ON b.club_id = c.id
         WHERE m.user_id = $1 AND m.is_active
         ORDER BY c.name, c.id`,
        [actor.id],
      );
      return result.rows.map((row) => ({ clubId: row.club_id, clubName: row.club_name, logoUrl: row.logo_url, role: row.role }));
    },
    memberships: {
      async getMembership(userId, clubId) {
        const result = await pool.query<{ club_id: string; role: 'manager' | 'editor' }>(
          `SELECT club_id, role FROM club_staff_memberships
            WHERE user_id = $1 AND club_id = $2 AND is_active = true`,
          [userId, clubId],
        );
        const row = result.rows[0];
        return row ? { clubId: row.club_id, role: row.role } : null;
      },
    },
  };
}
