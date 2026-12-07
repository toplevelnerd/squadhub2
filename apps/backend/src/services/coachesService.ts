import type { Pool, PoolClient } from 'pg';
import { requireAction, type Actor, type MembershipLookup } from '../authorization/policy.js';

export interface CoachDraft {
  firstName: string;
  lastName: string;
  portraitUrl: string | null;
  email: string | null;
  phone: string | null;
  biography: string | null;
  published: boolean;
}
interface CoachRow {
  id: string; club_id: string; first_name: string; last_name: string;
  portrait_url: string | null; email: string | null; phone: string | null;
  biography: string | null; is_published: boolean;
}
function coachPublic(r: CoachRow) {
  return {
    id: r.id, clubId: r.club_id, firstName: r.first_name,
    lastName: r.last_name, portraitUrl: r.portrait_url, biography: r.biography,
  };
}
function coachPrivate(r: CoachRow) {
  return { ...coachPublic(r), email: r.email, phone: r.phone, published: r.is_published };
}
export function createCoachService(pool: Pool, memberships: MembershipLookup) {
  async function transact<T>(cb: (client: PoolClient) => Promise<T>) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await cb(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
  async function audit(client: PoolClient, actor: Actor, clubId: string,
    coachId: string, action: string, before: unknown, after: unknown) {
    await client.query(
      'INSERT INTO domain_audit_events ' +
      '(actor_user_id,club_id,resource_type,resource_id,action,before_value,after_value) ' +
      'VALUES ($1,$2,$3,$4,$5,$6,$7)',
      [actor.id, clubId, 'coach', coachId, action,
        before === null ? null : JSON.stringify(before),
        after === null ? null : JSON.stringify(after)],
    );
  }
  return {
    async listPublic(clubId: string) {
      const result = await pool.query<CoachRow>(
        'SELECT co.* FROM coaches co JOIN clubs c ON c.id=co.club_id ' +
        'WHERE co.club_id=$1 AND co.is_published AND c.is_published ' +
        'ORDER BY lower(co.last_name),lower(co.first_name),co.id LIMIT 100', [clubId],
      );
      return result.rows.map(coachPublic);
    },
    async listPrivate(actor: Actor, clubId: string) {
      await requireAction(actor, 'club.read',
        { type: 'club', id: clubId }, memberships);
      const result = await pool.query<CoachRow>(
        'SELECT * FROM coaches WHERE club_id=$1 ' +
        'ORDER BY lower(last_name),lower(first_name),id LIMIT 100', [clubId],
      );
      return result.rows.map(coachPrivate);
    },
    async getPrivate(actor: Actor, id: string) {
      const result = await pool.query<CoachRow>('SELECT * FROM coaches WHERE id=$1', [id]);
      const coach = result.rows[0];
      if (!coach) return null;
      await requireAction(actor, 'club.read',
        { type: 'club', id: coach.club_id }, memberships);
      return coachPrivate(coach);
    },
    async create(actor: Actor, clubId: string, draft: CoachDraft) {
      return transact(async (client) => {
        await requireAction(actor, 'club.update',
          { type: 'club', id: clubId }, memberships);
        const result = await client.query<{ id: string }>(
          'INSERT INTO coaches (club_id,first_name,last_name,portrait_url,email,' +
          'phone,biography,is_published) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id',
          [clubId, draft.firstName, draft.lastName, draft.portraitUrl, draft.email,
            draft.phone, draft.biography, draft.published],
        );
        const id = result.rows[0].id;
        await audit(client, actor, clubId, id, 'coach.create', null, draft);
        return { id, clubId, ...draft };
      });
    },
    async update(actor: Actor, id: string, draft: CoachDraft) {
      return transact(async (client) => {
        const row = await client.query<CoachRow>(
          'SELECT * FROM coaches WHERE id=$1 FOR UPDATE', [id]);
        const coach = row.rows[0];
        if (!coach) return null;
        await requireAction(actor, 'club.update',
          { type: 'club', id: coach.club_id }, memberships);
        await client.query(
          'UPDATE coaches SET first_name=$2,last_name=$3,portrait_url=$4,email=$5,' +
          'phone=$6,biography=$7,is_published=$8,updated_at=now() WHERE id=$1',
          [id, draft.firstName, draft.lastName, draft.portraitUrl, draft.email,
            draft.phone, draft.biography, draft.published],
        );
        await audit(client, actor, coach.club_id, id, 'coach.update', coach, draft);
        return { id, clubId: coach.club_id, ...draft };
      });
    },
    async listRoles(coachId: string, publishedOnly = true) {
      const result = await pool.query<{
        team_id: string; season_id: string; role: string; team_name: string;
      }>(
        'SELECT r.team_id,r.season_id,r.role, ' +
        "coalesce(t.title_override,concat_ws(' ',c.name,a.label,nullif(t.variant_code,''))) AS team_name " +
        'FROM coach_team_roles r JOIN coaches co ON co.id=r.coach_id ' +
        'JOIN teams t ON t.id=r.team_id JOIN age_groups a ON a.id=t.age_group_id ' +
        'JOIN clubs c ON c.id=t.club_id ' +
        'WHERE r.coach_id=$1 ' +
        (publishedOnly ? 'AND co.is_published AND c.is_published AND t.is_active ' : '') +
        'ORDER BY r.season_id,r.role,t.id', [coachId],
      );
      return result.rows.map((r) => ({
        teamId: r.team_id, seasonId: r.season_id, role: r.role, teamName: r.team_name,
      }));
    },
    async addRole(actor: Actor, id: string, teamId: string, seasonId: string, role: string) {
      return transact(async (client) => {
        const r = await client.query<{ club_id: string }>(
          'SELECT club_id FROM coaches WHERE id=$1 FOR UPDATE', [id]);
        const coach = r.rows[0];
        if (!coach) return false;
        await requireAction(actor, 'club.update',
          { type: 'club', id: coach.club_id }, memberships);
        const target = await client.query<{ club_id: string }>(
          'SELECT club_id FROM teams WHERE id=$1', [teamId]);
        if (!target.rows[0] || target.rows[0].club_id !== coach.club_id) {
          return false;
        }
        await client.query(
          'INSERT INTO coach_team_roles (coach_id,team_id,season_id,role) ' +
          'VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING',
          [id, teamId, seasonId, role],
        );
        await audit(client, actor, coach.club_id, id,
          'coach.role.assign', null, { teamId, seasonId, role });
        return true;
      });
    },
    async removeRole(actor: Actor, id: string, teamId: string, seasonId: string, role: string) {
      return transact(async (client) => {
        const r = await client.query<{ club_id: string }>(
          'SELECT club_id FROM coaches WHERE id=$1 FOR UPDATE', [id]);
        const coach = r.rows[0];
        if (!coach) return false;
        await requireAction(actor, 'club.update',
          { type: 'club', id: coach.club_id }, memberships);
        const removed = await client.query(
          'DELETE FROM coach_team_roles WHERE coach_id=$1 AND team_id=$2 ' +
          'AND season_id=$3 AND role=$4', [id, teamId, seasonId, role],
        );
        if (!removed.rowCount) return false;
        await audit(client, actor, coach.club_id, id,
          'coach.role.remove', { teamId, seasonId, role }, null);
        return true;
      });
    },
  };
}
