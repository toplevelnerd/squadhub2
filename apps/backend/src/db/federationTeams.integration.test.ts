import pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createGamesRepository } from '../repositories/gamesRepository.js';
import { createFederationRepository } from '../repositories/federationRepository.js';

let pool: pg.Pool;
beforeAll(() => {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required');
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
});
afterAll(async () => { await pool?.end(); });

it('keeps federation classes distinct and enforces one federation across team entries and edits', async () => {
  const client = await pool.connect();
  await client.query('BEGIN');
  try {
    const sport = (await client.query("SELECT id FROM sport_types WHERE code='basketball'")).rows[0].id;
    const club = (await client.query('INSERT INTO clubs(sport_type_id,name) VALUES ($1,$2) RETURNING id', [sport, 'Shared club'])).rows[0].id;
    const federation = async (name: string) => (await client.query(
      'INSERT INTO federations(sport_type_id,code,name,age_cutoff_month,age_cutoff_day,age_cutoff_year_basis) ' +
      "VALUES ($1,$2,$3,12,31,'season_start') RETURNING id", [sport, crypto.randomUUID(), name])).rows[0].id as string;
    const swiss = await federation('Swiss hypothesis');
    const austrian = await federation('Austrian hypothesis');
    const group = async (owner: string | null, code: string) => (await client.query(
      'INSERT INTO age_groups(sport_type_id,federation_id,code,label) VALUES ($1,$2,$3,$3) RETURNING id',
      [sport, owner, code])).rows[0].id as string;
    const u18 = await group(swiss, 'U18');
    const u19 = await group(austrian, 'U19');
    const otherU18 = await group(austrian, 'U18');
    expect(u18).not.toBe(otherU18);
    const legacy = await group(null, crypto.randomUUID());
    const makeTeam = async (age: string, name: string) => (await client.query(
      'INSERT INTO teams(club_id,age_group_id,variant_code) VALUES ($1,$2,$3) RETURNING id', [club, age, name])).rows[0].id as string;
    const swissTeam = await makeTeam(u18, 'Pride');
    const austrianTeam = await makeTeam(u19, 'Pride');
    const legacyTeam = await makeTeam(legacy, 'Legacy');
    const season = (await client.query('INSERT INTO seasons(sport_type_id,code,label,starts_on,ends_on) ' +
      "VALUES ($1,$2,'2026/27','2026-07-01','2027-07-01') RETURNING id", [sport, crypto.randomUUID()])).rows[0].id;
    const edition = async (owner: string, name: string) => {
      const competition = (await client.query("INSERT INTO competitions(sport_type_id,federation_id,name,kind) VALUES ($1,$2,$3,'league') RETURNING id",
        [sport, owner, name])).rows[0].id;
      return (await client.query('INSERT INTO competition_seasons(competition_id,season_id) VALUES ($1,$2) RETURNING id', [competition, season])).rows[0].id as string;
    };
    const swissEdition = await edition(swiss, 'Swiss league');
    const swissCup = await edition(swiss, 'Swiss cup');
    const austrianEdition = await edition(austrian, 'Austrian league');
    const enter = (team: string, target: string) => client.query('INSERT INTO team_entries(team_id,competition_season_id) VALUES ($1,$2)', [team, target]);
    await enter(swissTeam, swissEdition);
    await enter(swissTeam, swissCup);
    await enter(austrianTeam, austrianEdition);
    let point = 0;
    async function rejected(sql: string, values: unknown[], code = '23514') {
      const savepoint = `failure_${++point}`;
      await client.query(`SAVEPOINT ${savepoint}`);
      await expect(client.query(sql, values)).rejects.toMatchObject({ code });
      await client.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
    }
    await rejected('INSERT INTO team_entries(team_id,competition_season_id) VALUES ($1,$2)', [swissTeam, austrianEdition]);
    await rejected('INSERT INTO team_entries(team_id,competition_season_id) VALUES ($1,$2)', [legacyTeam, swissEdition]);
    await rejected('UPDATE teams SET age_group_id=$2 WHERE id=$1', [swissTeam, u19]);
    await rejected('UPDATE teams SET age_group_id=$2 WHERE id=$1', [swissTeam, legacy]);
    await rejected('UPDATE age_groups SET federation_id=$2 WHERE id=$1', [u18, austrian]);
    await rejected('INSERT INTO age_groups(sport_type_id,federation_id,code,label) VALUES ($1,$2,$3,$3)', [sport, swiss, 'U18'], '23505');
    const foreignSport = (await client.query('SELECT id FROM sport_types WHERE id<>$1 LIMIT 1', [sport])).rows[0].id;
    await rejected('INSERT INTO age_groups(sport_type_id,federation_id,code,label) VALUES ($1,$2,$3,$3)', [foreignSport, swiss, 'wrong-sport'], '23503');
    await rejected("INSERT INTO federation_age_group_rules(federation_id,age_group_id,valid_from) VALUES ($1,$2,'2026-07-01')", [austrian, u18]);
    // An unassigned legacy team can be explicitly classified without changing its identity.
    await client.query('UPDATE teams SET age_group_id=$2 WHERE id=$1', [legacyTeam, u18]);
    await enter(legacyTeam, swissEdition);
    const legacyCategory = await client.query('SELECT federation_id FROM age_groups WHERE id=$1', [legacy]);
    expect(legacyCategory.rows[0].federation_id).toBeNull();
    // Club membership in another federation must not change this team's age rules.
    await client.query("INSERT INTO club_federation_memberships(club_id,federation_id,valid_from) VALUES ($1,$2,'2026-07-01')", [club, austrian]);
    const rules = await createFederationRepository(client).rosterRules(swissTeam, season);
    expect(rules).toHaveLength(1);
    expect(rules[0].id).toBe(swiss);
    const opponentClub = (await client.query('INSERT INTO opponent_clubs(owner_club_id,name) VALUES ($1,$2) RETURNING id', [club, 'Visitors'])).rows[0].id;
    const opponentTeam = (await client.query('INSERT INTO opponent_teams(owner_club_id,opponent_club_id,name,age_group_id) VALUES ($1,$2,$3,$4) RETURNING id',
      [club, opponentClub, 'U18', u18])).rows[0].id;
    await client.query('INSERT INTO competition_opponent_entries(competition_season_id,owner_club_id,opponent_team_id) VALUES ($1,$2,$3)', [swissEdition, club, opponentTeam]);
    await rejected('INSERT INTO competition_opponent_entries(competition_season_id,owner_club_id,opponent_team_id) VALUES ($1,$2,$3)', [austrianEdition, club, opponentTeam]);
    await rejected('UPDATE opponent_teams SET age_group_id=$2 WHERE id=$1', [opponentTeam, u19]);
    await rejected('UPDATE competitions SET federation_id=$2 WHERE id=(SELECT competition_id FROM competition_seasons WHERE id=$1)', [swissEdition, austrian]);
    await client.query('UPDATE age_groups SET is_active=false WHERE id=$1', [u18]);
    expect((await client.query('SELECT age_group_id FROM teams WHERE id=$1', [swissTeam])).rows[0].age_group_id).toBe(u18);
    expect((await client.query('SELECT team_id FROM team_entries WHERE team_id=$1', [swissTeam])).rowCount).toBe(2);
    await rejected('INSERT INTO teams(club_id,age_group_id,variant_code) VALUES ($1,$2,$3)', [club, u18, 'New inactive team']);
    await rejected('INSERT INTO opponent_teams(owner_club_id,opponent_club_id,name,age_group_id) VALUES ($1,$2,$3,$4)', [club, opponentClub, 'Inactive new team', u18]);
    await rejected('DELETE FROM age_groups WHERE id=$1', [u18], '23503');
    await client.query('UPDATE teams SET variant_code=$2 WHERE id=$1', [swissTeam, 'Renamed while inactive']);
    await client.query('UPDATE age_groups SET is_active=true WHERE id=$1', [u18]);
    const reactivatedTeam = await makeTeam(u18, 'After reactivation');
    expect(reactivatedTeam).toBeTruthy();
    const nextSeason = (await client.query("INSERT INTO seasons(sport_type_id,code,label,starts_on,ends_on) VALUES ($1,$2,'2027/28','2027-07-01','2028-07-01') RETURNING id", [sport,crypto.randomUUID()])).rows[0].id;
    await client.query("INSERT INTO federation_age_group_rules(federation_id,age_group_id,valid_from,label_override,max_age_override,active_override) VALUES ($1,$2,'2027-07-01','New category',17,true)", [swiss,u18]);
    expect((await createFederationRepository(client).rosterRules(swissTeam,season))[0].firstEligibleBirthDate).toBe('2009-01-01');
    expect((await createFederationRepository(client).rosterRules(swissTeam,nextSeason))[0].firstEligibleBirthDate).toBe('2011-01-01');
    const reader = createGamesRepository(client);
    const otherClub = (await client.query("INSERT INTO clubs(sport_type_id,name) VALUES ($1,'Other club') RETURNING id", [sport])).rows[0].id;
    const privateCup = (await client.query("INSERT INTO competitions(sport_type_id,federation_id,name,kind,owner_club_id) VALUES ($1,$2,'Private cup','cup',$3) RETURNING id", [sport,swiss,club])).rows[0].id;
    await client.query('INSERT INTO club_competition_selections VALUES ($1,$2)', [club,privateCup]);
    expect((await reader.listCompetitions(undefined,club)).some(c => c.id===privateCup)).toBe(true);
    expect((await reader.listCompetitions(undefined,otherClub,swiss)).some(c => c.id===privateCup)).toBe(false);
    expect((await reader.listCompetitions()).some(c => c.id===privateCup)).toBe(false);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
});
