import type { Pool, PoolClient } from 'pg';
import { AuthorizationError, requireAction, type Actor,
  type MembershipLookup } from '../authorization/policy.js';
import { createPlayersRepository } from '../repositories/playersRepository.js';

export class RosterError extends Error {
  constructor(readonly code: string) { super(code); }
}
export interface PlayerDraft {
  firstName: string;
  lastName: string;
  birthDate: string | null;
  nationality: string | null;
  portraitUrl: string | null;
  email: string | null;
  phone: string | null;
  biography: string | null;
  published: boolean;
  loanHomeClubId?: string | null | undefined;
}
export interface MembershipDraft {
  playerId: string;
  seasonId: string;
  teamId: string;
  jerseyNumber: number | null;
  position: string | null;
}

export function createPlayerService(pool: Pool, memberships: MembershipLookup) {
  const reader = createPlayersRepository(pool);

  async function transaction<T>(action: (client: PoolClient) => Promise<T>) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const value = await action(client);
      await client.query('COMMIT');
      return value;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
  async function audit(client: PoolClient, actor: Actor, clubId: string,
    action: string, type: string, resourceId: string, before: unknown, after: unknown) {
    await client.query(
      'INSERT INTO domain_audit_events ' +
      '(actor_user_id,club_id,resource_type,resource_id,action,before_value,after_value) ' +
      'VALUES ($1,$2,$3,$4,$5,$6,$7)',
      [actor.id, clubId, type, resourceId, action,
        before === null ? null : JSON.stringify(before),
        after === null ? null : JSON.stringify(after)],
    );
  }
  async function assertManager(actor: Actor, clubId: string) {
    await requireAction(actor, 'club.update', { type: 'club', id: clubId }, memberships);
  }
  async function currentHome(client: PoolClient, playerId: string) {
    const result = await client.query<{ club_id: string; valid_from: string; loan_home_opponent_id: string | null }>(
      'SELECT club_id, valid_from::text, loan_home_opponent_id FROM player_home_club_periods ' +
      'WHERE player_id=$1 AND valid_from<=CURRENT_DATE ' +
      'AND (valid_to IS NULL OR valid_to>CURRENT_DATE) ' +
      'ORDER BY valid_from DESC LIMIT 1', [playerId],
    );
    if (!result.rows[0]) throw new RosterError('PLAYER_HOME_CLUB_REQUIRED');
    return result.rows[0];
  }
  async function requireLoanHomeClub(client: PoolClient, clubId: string, opponentId: string | null) {
    if (opponentId === null) return;
    const result = await client.query(
      'SELECT 1 FROM opponent_clubs WHERE owner_club_id=$1 AND id=$2 AND is_active FOR SHARE',
      [clubId, opponentId],
    );
    if (!result.rowCount) throw new RosterError('LOAN_HOME_CLUB_NOT_FOUND');
  }
  async function lockPlayer(client: PoolClient, id: string) {
    const r = await client.query('SELECT id FROM players WHERE id=$1 FOR UPDATE', [id]);
    if (!r.rowCount) throw new RosterError('PLAYER_NOT_FOUND');
  }
  async function teamClub(client: PoolClient, id: string) {
    const r = await client.query<{ club_id: string }>('SELECT club_id FROM teams WHERE id=$1', [id]);
    if (!r.rows[0]) throw new RosterError('TEAM_NOT_FOUND');
    return r.rows[0].club_id;
  }
  async function addMembership(client: PoolClient, actor: Actor,
    input: MembershipDraft, auditClubId: string) {
    const existing = await client.query<{ count: string }>(
      'SELECT count(*)::text AS count FROM player_team_memberships ' +
      'WHERE player_id=$1 AND season_id=$2',
      [input.playerId, input.seasonId],
    );
    const primary = Number(existing.rows[0].count) === 0;
    await client.query(
      'INSERT INTO player_team_memberships ' +
      '(player_id,season_id,team_id,jersey_number,position,is_primary) ' +
      'VALUES ($1,$2,$3,$4,$5,$6)',
      [input.playerId, input.seasonId, input.teamId,
        input.jerseyNumber, input.position, primary],
    );
    await audit(client, actor, auditClubId, 'roster.membership.create', 'player',
      input.playerId, null, { ...input, primary });
    return { ...input, primary };
  }

  return {
    async createPlayer(actor: Actor, homeClubId: string, input: PlayerDraft) {
      const id = await transaction(async (client) => {
        await assertManager(actor, homeClubId);
        const loanHomeClubId = input.loanHomeClubId ?? null;
        await requireLoanHomeClub(client, homeClubId, loanHomeClubId);
        const r = await client.query<{ id: string }>(
          'INSERT INTO players (first_name,last_name,birth_date,nationality,' +
          'portrait_url,email,phone,biography,is_published) ' +
          'VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id',
          [input.firstName, input.lastName, input.birthDate, input.nationality,
            input.portraitUrl, input.email, input.phone, input.biography, input.published],
        );
        const playerId = r.rows[0].id;
        await client.query(
          'INSERT INTO player_home_club_periods (player_id,club_id,valid_from,loan_home_opponent_id) ' +
          'VALUES ($1,$2,CURRENT_DATE,$3)', [playerId, homeClubId, loanHomeClubId],
        );
        await audit(client, actor, homeClubId, 'player.create', 'player',
          playerId, null, input);
        return playerId;
      });
      return reader.getPrivate(id);
    },
    async updatePlayer(actor: Actor, id: string, input: PlayerDraft) {
      const exists = await transaction(async (client) => {
        await lockPlayer(client, id);
        const home = await currentHome(client, id);
        await assertManager(actor, home.club_id);
        if (input.loanHomeClubId !== undefined && input.loanHomeClubId !== home.loan_home_opponent_id) {
          await requireLoanHomeClub(client, home.club_id, input.loanHomeClubId);
          await client.query(
            'UPDATE player_home_club_periods SET loan_home_opponent_id=$3 WHERE player_id=$1 AND valid_from=$2',
            [id, home.valid_from, input.loanHomeClubId],
          );
        }
        const previous = await client.query(
          'SELECT first_name,last_name,birth_date,nationality,portrait_url,' +
          'email,phone,biography,is_published FROM players WHERE id=$1', [id],
        );
        await client.query(
          'UPDATE players SET first_name=$2,last_name=$3,birth_date=$4,' +
          'nationality=$5,portrait_url=$6,email=$7,phone=$8,biography=$9,' +
          'is_published=$10,updated_at=now() WHERE id=$1',
          [id, input.firstName, input.lastName, input.birthDate, input.nationality,
            input.portraitUrl, input.email, input.phone, input.biography, input.published],
        );
        await audit(client, actor, home.club_id, 'player.update', 'player', id,
          { ...previous.rows[0], loanHomeClubId: home.loan_home_opponent_id },
          { ...input, loanHomeClubId: input.loanHomeClubId === undefined ? home.loan_home_opponent_id : input.loanHomeClubId });
        return true;
      });
      return exists ? reader.getPrivate(id) : null;
    },
    async assignOwnTeam(actor: Actor, input: MembershipDraft) {
      return transaction(async (client) => {
        await lockPlayer(client, input.playerId);
        const home = await currentHome(client, input.playerId);
        const club = await teamClub(client, input.teamId);
        if (club !== home.club_id) throw new RosterError('CROSS_CLUB_APPROVAL_REQUIRED');
        await assertManager(actor, club);
        return addMembership(client, actor, input, club);
      });
    },
    async requestCrossClubMembership(actor: Actor, input: MembershipDraft) {
      return transaction(async (client) => {
        await lockPlayer(client, input.playerId);
        const home = await currentHome(client, input.playerId);
        const club = await teamClub(client, input.teamId);
        if (home.club_id === club) throw new RosterError('OWN_CLUB_MEMBERSHIP_IS_DIRECT');
        await assertManager(actor, club);
        const r = await client.query<{ id: string }>(
          'INSERT INTO roster_membership_requests ' +
          '(player_id,season_id,team_id,requesting_club_id,requested_by,jersey_number,position) ' +
          'VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id',
          [input.playerId, input.seasonId, input.teamId, club, actor.id,
            input.jerseyNumber, input.position],
        );
        await audit(client, actor, club, 'roster.request.create', 'player',
          input.playerId, null, { requestId: r.rows[0].id, ...input });
        return r.rows[0].id;
      });
    },
    async reviewCrossClubMembership(actor: Actor, requestId: string, approved: boolean) {
      return transaction(async (client) => {
        const r = await client.query<{
          id: string; player_id: string; season_id: string; team_id: string;
          requesting_club_id: string; jersey_number: number | null;
          position: string | null; state: string;
        }>('SELECT * FROM roster_membership_requests WHERE id=$1 FOR UPDATE', [requestId]);
        const requested = r.rows[0];
        if (!requested) throw new RosterError('ROSTER_REQUEST_NOT_FOUND');
        if (requested.state !== 'pending') throw new RosterError('ROSTER_REQUEST_ALREADY_REVIEWED');
        await lockPlayer(client, requested.player_id);
        const home = await currentHome(client, requested.player_id);
        if (home.club_id === requested.requesting_club_id) {
          throw new RosterError('HOME_CLUB_CHANGED');
        }
        await assertManager(actor, home.club_id);
        if (approved) {
          await addMembership(client, actor, {
            playerId: requested.player_id, seasonId: requested.season_id,
            teamId: requested.team_id, jerseyNumber: requested.jersey_number,
            position: requested.position,
          }, home.club_id);
        }
        await client.query(
          'UPDATE roster_membership_requests SET state=$2,reviewed_by=$3,' +
          'reviewed_at=now() WHERE id=$1',
          [requestId, approved ? 'approved' : 'rejected', actor.id],
        );
        await audit(client, actor, home.club_id,
          approved ? 'roster.request.approve' : 'roster.request.reject',
          'player', requested.player_id, requested, { requestId, approved });
        return { requestId, state: approved ? 'approved' : 'rejected' };
      });
    },
    async changePrimaryTeam(actor: Actor, playerId: string, seasonId: string, teamId: string) {
      return transaction(async (client) => {
        await lockPlayer(client, playerId);
        const home = await currentHome(client, playerId);
        await assertManager(actor, home.club_id);
        const exists = await client.query(
          'SELECT 1 FROM player_team_memberships ' +
          'WHERE player_id=$1 AND season_id=$2 AND team_id=$3',
          [playerId, seasonId, teamId],
        );
        if (!exists.rowCount) throw new RosterError('TEAM_MEMBERSHIP_NOT_FOUND');
        const old = await client.query<{ team_id: string }>(
          'SELECT team_id FROM player_team_memberships ' +
          'WHERE player_id=$1 AND season_id=$2 AND is_primary',
          [playerId, seasonId],
        );
        await client.query(
          'UPDATE player_team_memberships SET is_primary=false ' +
          'WHERE player_id=$1 AND season_id=$2 AND is_primary', [playerId, seasonId],
        );
        await client.query(
          'UPDATE player_team_memberships SET is_primary=true ' +
          'WHERE player_id=$1 AND season_id=$2 AND team_id=$3',
          [playerId, seasonId, teamId],
        );
        await audit(client, actor, home.club_id, 'roster.primary.change', 'player',
          playerId, { teamId: old.rows[0]?.team_id ?? null }, { seasonId, teamId });
        return { seasonId, teamId };
      });
    },
    async removeTeamMembership(actor: Actor, input: {
      playerId: string; seasonId: string; teamId: string; replacementTeamId: string | null;
    }) {
      return transaction(async (client) => {
        await lockPlayer(client, input.playerId);
        const teamOwner = await teamClub(client, input.teamId);
        await assertManager(actor, teamOwner);
        const row = await client.query<{ is_primary: boolean }>(
          'SELECT is_primary FROM player_team_memberships ' +
          'WHERE player_id=$1 AND season_id=$2 AND team_id=$3 FOR UPDATE',
          [input.playerId, input.seasonId, input.teamId],
        );
        if (!row.rows[0]) return false;
        const primary = row.rows[0].is_primary;
        if (primary) {
          const home = await currentHome(client, input.playerId);
          await assertManager(actor, home.club_id);
        }
        await client.query(
          'DELETE FROM player_team_memberships WHERE player_id=$1 AND season_id=$2 AND team_id=$3',
          [input.playerId, input.seasonId, input.teamId],
        );
        if (primary && input.replacementTeamId) {
          const changed = await client.query(
            'UPDATE player_team_memberships SET is_primary=true ' +
            'WHERE player_id=$1 AND season_id=$2 AND team_id=$3',
            [input.playerId, input.seasonId, input.replacementTeamId],
          );
          if (!changed.rowCount) throw new RosterError('REPLACEMENT_TEAM_NOT_FOUND');
        }
        // The deferred DB constraint rejects removing the sole primary while
        // other season memberships remain and no replacement was selected.
        await audit(client, actor, teamOwner, 'roster.membership.remove', 'player',
          input.playerId, { ...input, primary }, null);
        return true;
      });
    },
    async requestHomeTransfer(actor: Actor, input: {
      playerId: string; nextClubId: string; effectiveFrom: string;
    }) {
      return transaction(async (client) => {
        await lockPlayer(client, input.playerId);
        const home = await currentHome(client, input.playerId);
        if (home.club_id === input.nextClubId) throw new RosterError('HOME_CLUB_UNCHANGED');
        if (input.effectiveFrom <= home.valid_from) {
          throw new RosterError('TRANSFER_DATE_TOO_EARLY');
        }
        await assertManager(actor, input.nextClubId);
        const result = await client.query<{ id: string }>(
          'INSERT INTO player_home_club_transfer_requests ' +
          '(player_id,previous_club_id,next_club_id,effective_from,requested_by) ' +
          'VALUES ($1,$2,$3,$4,$5) RETURNING id',
          [input.playerId, home.club_id, input.nextClubId, input.effectiveFrom, actor.id],
        );
        await audit(client, actor, home.club_id, 'player.transfer.request', 'player',
          input.playerId, { homeClubId: home.club_id },
          { requestId: result.rows[0].id, nextClubId: input.nextClubId, effectiveFrom: input.effectiveFrom });
        return result.rows[0].id;
      });
    },
    async reviewHomeTransfer(actor: Actor, requestId: string, actingClubId: string,
      approved: boolean, overrideReason?: string) {
      return transaction(async (client) => {
        const req = await client.query<{
          id: string; player_id: string; previous_club_id: string;
          next_club_id: string; effective_from: string;
          previous_approved_by: string | null; next_approved_by: string | null;
          state: string;
        }>(
          'SELECT id,player_id,previous_club_id,next_club_id,effective_from::text, ' +
          'previous_approved_by,next_approved_by,state ' +
          'FROM player_home_club_transfer_requests WHERE id=$1 FOR UPDATE', [requestId],
        );
        const request = req.rows[0];
        if (!request) throw new RosterError('TRANSFER_REQUEST_NOT_FOUND');
        if (request.state !== 'pending') throw new RosterError('TRANSFER_ALREADY_REVIEWED');
        await lockPlayer(client, request.player_id);
        const home = await currentHome(client, request.player_id);
        if (home.club_id !== request.previous_club_id) throw new RosterError('HOME_CLUB_CHANGED');
        if (overrideReason !== undefined) {
          if (!actor.systemAdmin || !overrideReason.trim()) {
            throw new AuthorizationError(403, 'ADMIN_OVERRIDE_REQUIRED');
          }
        } else {
          if (actingClubId !== request.previous_club_id && actingClubId !== request.next_club_id) {
            throw new AuthorizationError(403, 'ACCESS_DENIED');
          }
          await assertManager(actor, actingClubId);
        }
        const oldApprover = overrideReason !== undefined ? request.previous_approved_by :
          actingClubId === request.previous_club_id && approved
            ? actor.id : request.previous_approved_by;
        const newApprover = overrideReason !== undefined ? request.next_approved_by :
          actingClubId === request.next_club_id && approved
            ? actor.id : request.next_approved_by;
        const finalized = overrideReason !== undefined || (oldApprover && newApprover);
        const nextState = overrideReason !== undefined ? 'approved' :
          approved ? finalized ? 'approved' : 'pending' : 'rejected';
        await client.query(
          'UPDATE player_home_club_transfer_requests SET previous_approved_by=$2,' +
          'next_approved_by=$3,overridden_by=$4,override_reason=$5,state=$6,' +
          'decided_at=CASE WHEN $6=$7 THEN NULL ELSE now() END WHERE id=$1',
          [requestId, oldApprover, newApprover,
            overrideReason !== undefined ? actor.id : null,
            overrideReason ?? null, nextState, 'pending'],
        );
        if (nextState === 'approved') {
          if (request.effective_from <= home.valid_from) {
            throw new RosterError('TRANSFER_DATE_TOO_EARLY');
          }
          await client.query(
            'UPDATE player_home_club_periods SET valid_to=$2 ' +
            'WHERE player_id=$1 AND club_id=$3 AND valid_from=$4 AND ' +
            '(valid_to IS NULL OR valid_to>$2)',
            [request.player_id, request.effective_from, request.previous_club_id, home.valid_from],
          );
          await client.query(
            'INSERT INTO player_home_club_periods (player_id,club_id,valid_from) ' +
            'VALUES ($1,$2,$3)',
            [request.player_id, request.next_club_id, request.effective_from],
          );
        }
        await audit(client, actor, request.previous_club_id,
          overrideReason === undefined ? 'player.transfer.review' : 'player.transfer.override',
          'player', request.player_id,
          { previousClubId: request.previous_club_id, nextClubId: request.next_club_id },
          { requestId, actingClubId, approved, state: nextState,
            overrideReason: overrideReason ?? null });
        return { requestId, state: nextState };
      });
    },
  };
}
