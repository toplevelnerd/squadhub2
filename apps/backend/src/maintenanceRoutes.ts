import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AdminAuthentication } from './authorization/authService.js';
import type { CatalogMutationService } from './services/catalogMutationService.js';

const uuid = z.uuid();
const nullableText = z.string().trim().min(1).max(400).nullable();
const color = z.string().regex(/^#[A-Fa-f0-9]{6}$/).nullable();
const logo = z.url().max(2048).nullable();

const clubSchema = z.strictObject({
  name: z.string().trim().min(1).max(200),
  shortName: z.string().trim().min(1).max(40).nullable(),
  logoUrl: logo,
  primaryColor: color,
  secondaryColor: color,
});
const newClubSchema = clubSchema.extend({ sportTypeId: uuid });

const brandingMode = z.enum(['inherit', 'override', 'clear']);
const brandedValue = z.strictObject({
  logoMode: brandingMode,
  logoUrl: logo,
  primaryColorMode: brandingMode,
  primaryColor: color,
  secondaryColorMode: brandingMode,
  secondaryColor: color,
}).superRefine((value, context) => {
  for (const field of ['logo', 'primaryColor', 'secondaryColor'] as const) {
    const mode = value[`${field}Mode`];
    const property = field === 'logo' ? value.logoUrl : value[field];
    if ((mode === 'override') !== (property !== null)) {
      context.addIssue({
        code: 'custom',
        message: `${field} must be set exactly when mode is override`,
      });
    }
  }
});
const competitionEntrySchema = z.strictObject({ competitionSeasonId: uuid });

const teamSchema = z.strictObject({
  ageGroupId: uuid,
  variantCode: z.string().trim().max(20).regex(/^[A-Z0-9_]*$/),
  titlePrefix: nullableText,
  titleSuffix: nullableText,
  titleOverride: nullableText,
  shortNameOverride: nullableText,
  branding: brandedValue,
});

export function registerMaintenanceRoutes(
  app: FastifyInstance,
  auth: AdminAuthentication,
  catalog: CatalogMutationService,
) {
  app.get('/api/v1/sport-types', async () => {
    return { items: await catalog.listSportTypes() };
  });
  app.get('/api/v1/age-groups', async (request) => {
    const query = z.object({ sportTypeId: uuid }).parse(request.query);
    return { items: await catalog.listAgeGroups(query.sportTypeId) };
  });

  app.get('/api/v1/me', async (request) => {
    const actor = await auth.authenticate(request.headers.authorization);
    return {
      userId: actor.id,
      systemAdmin: actor.systemAdmin,
      clubRoles: await auth.listClubRoles(actor),
    };
  });

  app.post('/api/v1/admin/clubs', async (request, reply) => {
    const actor = await auth.authenticate(request.headers.authorization);
    const input = newClubSchema.parse(request.body);
    const club = await catalog.createClub(actor, input);
    return reply.status(201).send(club);
  });

  app.put<{ Params: { id: string } }>('/api/v1/admin/clubs/:id', async (request, reply) => {
    const actor = await auth.authenticate(request.headers.authorization);
    const id = uuid.parse(request.params.id);
    const input = clubSchema.parse(request.body);
    const club = await catalog.updateClub(actor, id, input);
    if (!club) return reply.status(404).send({ error: { code: 'CLUB_NOT_FOUND' } });
    return club;
  });

  app.post<{ Params: { id: string } }>('/api/v1/admin/clubs/:id/teams', async (request, reply) => {
    const actor = await auth.authenticate(request.headers.authorization);
    const clubId = uuid.parse(request.params.id);
    const input = teamSchema.parse(request.body);
    const team = await catalog.createTeam(actor, clubId, input);
    return reply.status(201).send(team);
  });

  app.post<{ Params: { clubId: string; teamId: string } }>(
    '/api/v1/admin/clubs/:clubId/teams/:teamId/competition-entries',
    async (request, reply) => {
      const actor = await auth.authenticate(request.headers.authorization);
      const clubId = uuid.parse(request.params.clubId);
      const teamId = uuid.parse(request.params.teamId);
      const { competitionSeasonId } = competitionEntrySchema.parse(request.body);
      const entry = await catalog.createCompetitionEntry(actor, clubId, teamId, competitionSeasonId);
      if (!entry) {
        return reply.status(404).send({ error: { code: 'TEAM_OR_COMPETITION_SEASON_NOT_FOUND' } });
      }
      return reply.status(201).send(entry);
    },
  );

  app.get<{ Params: { id: string } }>('/api/v1/admin/teams/:id', async (request, reply) => {
    const actor = await auth.authenticate(request.headers.authorization);
    const id = uuid.parse(request.params.id);
    const team = await catalog.getTeamEditor(actor, id);
    if (!team) return reply.status(404).send({ error: { code: 'TEAM_NOT_FOUND' } });
    return team;
  });

  app.put<{ Params: { id: string } }>('/api/v1/admin/teams/:id', async (request, reply) => {
    const actor = await auth.authenticate(request.headers.authorization);
    const id = uuid.parse(request.params.id);
    const input = teamSchema.parse(request.body);
    const team = await catalog.updateTeam(actor, id, input);
    if (!team) return reply.status(404).send({ error: { code: 'TEAM_NOT_FOUND' } });
    return team;
  });
}
