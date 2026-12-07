import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authenticateRequest, type AdminAuthentication } from './authorization/authService.js';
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
const teamNameSchema = z.string().trim().max(200);
const teamSchema = z.strictObject({
  ageGroupId: uuid,
  teamName: teamNameSchema.optional(),
  variantCode: teamNameSchema.optional(),
  titlePrefix: nullableText,
  titleSuffix: nullableText,
  titleOverride: nullableText,
  shortNameOverride: nullableText,
  branding: brandedValue,
}).transform(({ teamName, variantCode, ...input }) => ({
  ...input,
  teamName: teamName ?? variantCode ?? '',
}));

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
    const actor = await authenticateRequest(auth, request);
    return {
      userId: actor.id,
      systemAdmin: actor.systemAdmin,
      clubRoles: await auth.listClubRoles(actor),
    };
  });

  app.post('/api/v1/admin/clubs', async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const input = newClubSchema.parse(request.body);
    const club = await catalog.createClub(actor, input);
    return reply.status(201).send(club);
  });

  app.put<{ Params: { id: string } }>('/api/v1/admin/clubs/:id', async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const id = uuid.parse(request.params.id);
    const input = clubSchema.parse(request.body);
    const club = await catalog.updateClub(actor, id, input);
    if (!club) return reply.status(404).send({ error: { code: 'CLUB_NOT_FOUND' } });
    return club;
  });

  app.put<{ Params: { id: string } }>('/api/v1/admin/clubs/:id/publication', async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const id = uuid.parse(request.params.id);
    const { published } = z.strictObject({ published: z.boolean() }).parse(request.body);
    const club = await catalog.setClubPublication(actor, id, published);
    if (!club) return reply.status(404).send({ error: { code: 'CLUB_NOT_FOUND' } });
    return club;
  });

  app.post<{ Params: { id: string } }>('/api/v1/admin/clubs/:id/teams', async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const clubId = uuid.parse(request.params.id);
    const input = teamSchema.parse(request.body);
    const team = await catalog.createTeam(actor, clubId, input);
    return reply.status(201).send(team);
  });

  app.get<{ Params: { id: string } }>('/api/v1/admin/teams/:id', async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const id = uuid.parse(request.params.id);
    const team = await catalog.getTeamEditor(actor, id);
    if (!team) return reply.status(404).send({ error: { code: 'TEAM_NOT_FOUND' } });
    return team;
  });

  app.put<{ Params: { id: string } }>('/api/v1/admin/teams/:id', async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const id = uuid.parse(request.params.id);
    const input = teamSchema.parse(request.body);
    const team = await catalog.updateTeam(actor, id, input);
    if (!team) return reply.status(404).send({ error: { code: 'TEAM_NOT_FOUND' } });
    return team;
  });
}
