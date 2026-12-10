import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authenticateRequest, type AdminAuthentication } from './authorization/authService.js';
import type { CatalogMutationService } from './services/catalogMutationService.js';
import { TeamEntryInUseError } from './repositories/gamesRepository.js';
import { mcpTool } from './mcp/tools.js';

const uuid = z.uuid();
const nullableText = z.string().trim().min(1).max(400).nullable();
const color = z.string().regex(/^#[A-Fa-f0-9]{6}$/).nullable();
const logo = z.union([
  z.url().max(2048),
  z.string().max(65536).regex(/^data:image\/(?:png|webp);base64,[A-Za-z0-9+/]+={0,2}$/),
]).nullable();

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
const teamDraftSchema = z.strictObject({
  ageGroupId: uuid,
  teamName: teamNameSchema.optional(),
  variantCode: teamNameSchema.optional(),
  titlePrefix: nullableText,
  titleSuffix: nullableText,
  titleOverride: nullableText,
  shortNameOverride: nullableText,
  branding: brandedValue,
});
function withTeamName<T extends { teamName?: string | undefined; variantCode?: string | undefined }>(
  { teamName, variantCode, ...input }: T,
) {
  return {
    ...input,
    teamName: teamName ?? variantCode ?? '',
  };
}
const teamSchema = teamDraftSchema.transform(withTeamName);
const updateTeamDraftSchema = teamDraftSchema.extend({
  competitionEntryChanges: z.array(z.strictObject({
    competitionSeasonId: uuid,
    selected: z.boolean(),
  })).refine((entries) => new Set(entries.map((entry) => entry.competitionSeasonId)).size === entries.length).optional(),
});

const ageGroupsQuery = z.object({ sportTypeId: uuid, federationId: uuid.optional(), includeInactive: z.enum(['true', 'false']).optional() });
const ageGroupDraft = z.strictObject({
  isActive: z.boolean().optional(),
  federationId: uuid.optional(),
  code: z.string().trim().min(1).max(100),
  label: z.string().trim().min(1).max(200),
  minAge: z.number().int().min(0).max(32767).nullable(),
  maxAge: z.number().int().min(0).max(32767).nullable(),
  genderCategory: z.enum(['open', 'mixed', 'female', 'male']),
});
const validAgeRange = (value: { minAge: number | null; maxAge: number | null }) => value.minAge === null || value.maxAge === null || value.minAge <= value.maxAge;
const rangeError = { path: ['maxAge'], message: 'Maximum age must be at least minimum age' };
const ageGroupInput = ageGroupDraft.refine(validAgeRange, rangeError);
const newAgeGroupInput = ageGroupDraft.extend({ federationId: uuid }).refine(validAgeRange, rangeError);
const publicationInput = z.strictObject({ published: z.boolean() });

export function registerMaintenanceRoutes(
  app: FastifyInstance,
  auth: AdminAuthentication,
  catalog: CatalogMutationService,
) {
  app.get('/api/v1/sport-types',
    mcpTool('list_sport_types', 'List sport types and their UUIDs.'),
    async () => {
    return { items: await catalog.listSportTypes() };
  });
  app.get('/api/v1/age-groups', mcpTool(
    'list_age_groups', 'List age groups for a sport, optionally filtered by federation. Unassigned legacy categories have no federation.', { query: ageGroupsQuery },
  ), async (request) => {
    const query = ageGroupsQuery.parse(request.query);
    return { items: await catalog.listAgeGroups(query.sportTypeId, query.federationId, query.includeInactive === 'true') };
  });

  app.get('/api/v1/me', mcpTool(
    'get_my_permissions', 'Read your SquadHub account UUID, system role, and roles by club.',
  ), async (request) => {
    const actor = await authenticateRequest(auth, request);
    return {
      userId: actor.id,
      systemAdmin: actor.systemAdmin,
      clubRoles: await auth.listClubRoles(actor),
    };
  });

  app.post('/api/v1/admin/age-groups', mcpTool(
    'create_age_group', 'Create an official age group owned by a federation (system administrator).',
    { query: ageGroupsQuery, body: newAgeGroupInput },
  ), async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const { sportTypeId } = ageGroupsQuery.parse(request.query);
    const group = await catalog.createAgeGroup(actor, sportTypeId, newAgeGroupInput.parse(request.body));
    return reply.status(201).send(group);
  });

  app.put<{ Params: { id: string } }>('/api/v1/admin/age-groups/:id', mcpTool(
    'update_age_group', 'Update, deactivate or reactivate an age group without changing its federation (system administrator).',
    { body: ageGroupInput },
  ), async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const group = await catalog.updateAgeGroup(actor, uuid.parse(request.params.id), ageGroupInput.parse(request.body));
    return group ?? reply.status(404).send({ error: { code: 'AGE_GROUP_NOT_FOUND' } });
  });

  app.get<{ Params: { id: string } }>('/api/v1/admin/age-groups/:id/usage', mcpTool(
    'get_age_group_usage', 'Read age-group reference counts before deactivation or deletion (system administrator).',
  ), async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const usage = await catalog.getAgeGroupUsage(actor, uuid.parse(request.params.id));
    return usage ?? reply.status(404).send({ error: { code: 'AGE_GROUP_NOT_FOUND' } });
  });
  app.delete<{ Params: { id: string } }>('/api/v1/admin/age-groups/:id', mcpTool(
    'delete_age_group', 'Permanently delete an unused age group. Linked records block deletion; nothing is cascaded (system administrator).',
  ), async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const removed = await catalog.deleteAgeGroup(actor, uuid.parse(request.params.id));
    return removed ? reply.status(204).send() : reply.status(404).send({ error: { code: 'AGE_GROUP_NOT_FOUND' } });
  });

  app.post('/api/v1/admin/clubs', mcpTool(
    'create_club', 'Create a club and its branding.', { body: newClubSchema },
  ), async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const input = newClubSchema.parse(request.body);
    const club = await catalog.createClub(actor, input);
    return reply.status(201).send(club);
  });

  app.put<{ Params: { id: string } }>('/api/v1/admin/clubs/:id', mcpTool(
    'update_club', 'Update a club by club UUID.', { body: clubSchema },
  ), async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const id = uuid.parse(request.params.id);
    const input = clubSchema.parse(request.body);
    const club = await catalog.updateClub(actor, id, input);
    if (!club) return reply.status(404).send({ error: { code: 'CLUB_NOT_FOUND' } });
    return club;
  });

  app.put<{ Params: { id: string } }>('/api/v1/admin/clubs/:id/publication', mcpTool(
    'set_club_publication', 'Publish or unpublish a club by club UUID.', { body: publicationInput },
  ), async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const id = uuid.parse(request.params.id);
    const { published } = publicationInput.parse(request.body);
    const club = await catalog.setClubPublication(actor, id, published);
    if (!club) return reply.status(404).send({ error: { code: 'CLUB_NOT_FOUND' } });
    return club;
  });

  app.post<{ Params: { id: string } }>('/api/v1/admin/clubs/:id/teams', mcpTool(
    'create_team', 'Create a team for a club by club UUID.', { body: teamDraftSchema },
  ), async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const clubId = uuid.parse(request.params.id);
    const input = teamSchema.parse(request.body);
    const team = await catalog.createTeam(actor, clubId, input);
    return reply.status(201).send(team);
  });

  app.get<{ Params: { id: string } }>('/api/v1/admin/teams/:id', mcpTool(
    'get_managed_team', 'Read a team and its edit settings by team UUID.',
  ), async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const id = uuid.parse(request.params.id);
    const team = await catalog.getTeamEditor(actor, id);
    if (!team) return reply.status(404).send({ error: { code: 'TEAM_NOT_FOUND' } });
    return team;
  });

  app.put<{ Params: { id: string } }>('/api/v1/admin/teams/:id', mcpTool(
    'update_team', 'Update a team and optionally its competition season entries by team UUID.', { body: updateTeamDraftSchema },
  ), async (request, reply) => {
    const actor = await authenticateRequest(auth, request);
    const id = uuid.parse(request.params.id);
    const { competitionEntryChanges, ...draft } = updateTeamDraftSchema.parse(request.body);
    try {
      const team = await catalog.updateTeam(actor, id, withTeamName(draft), competitionEntryChanges);
      if (!team) return reply.status(404).send({ error: { code: 'TEAM_NOT_FOUND' } });
      return team;
    } catch (error) {
      if (error instanceof TeamEntryInUseError) {
        return reply.status(409).send({ error: { code: 'COMPETITION_PARTICIPANT_IN_USE' } });
      }
      throw error;
    }
  });
}
