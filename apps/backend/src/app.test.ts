import { describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import type { CatalogReader, PublicClub, PublicTeam } from './repositories/catalogRepository.js';

const clubId = '01234567-89ab-4def-8123-456789abcdef';
const teamId = '11234567-89ab-4def-8123-456789abcdef';

const club: PublicClub = {
  id: clubId,
  name: 'Pirates',
  shortName: 'PIR',
  sportCode: 'basketball',
  logoUrl: null,
  primaryColor: null,
  secondaryColor: null,
};

const team: PublicTeam = {
  id: teamId,
  clubId,
  ageGroupId: '21234567-89ab-4def-8123-456789abcdef',
  ageGroupLabel: 'U16',
  variantCode: 'A',
  name: 'Pirates U16 A',
  shortName: 'PIR U16 A',
  logoUrl: null,
  primaryColor: null,
  secondaryColor: null,
};

const reader: CatalogReader = {
  async ready() {},
  async listClubs() { return [club]; },
  async getClub(id) { return id === clubId ? club : null; },
  async listTeams(id) { return id === clubId ? [team] : []; },
  async getTeam(id) { return id === teamId ? team : null; },
  async listClubFederations() { return []; },
  async getFederation() { return null; },
  async listFederationAgeGroups() { return []; },
};

describe('public catalog API', () => {
  it('lists clubs without private player or membership data', async () => {
    const app = createApp(reader);
    try {
      const response = await app.inject({ method: 'GET', url: '/api/v1/clubs' });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({ items: [{ name: 'Pirates' }] });
    } finally {
      await app.close();
    }
  });

  it('returns teams with effective presentation values', async () => {
    const app = createApp(reader);
    try {
      const response = await app.inject({ method: 'GET', url: `/api/v1/clubs/${clubId}/teams` });
      expect(response.statusCode).toBe(200);
      expect(response.json().items[0].name).toBe('Pirates U16 A');
    } finally {
      await app.close();
    }
  });

  it('rejects invalid IDs and pagination parameters', async () => {
    const app = createApp(reader);
    try {
      expect((await app.inject({ method: 'GET', url: '/api/v1/teams/not-a-uuid' })).statusCode)
        .toBe(400);
      expect((await app.inject({ method: 'GET', url: '/api/v1/clubs?limit=500' })).statusCode)
        .toBe(400);
    } finally {
      await app.close();
    }
  });

  it('returns 404 for unknown clubs and teams', async () => {
    const app = createApp(reader);
    try {
      const otherId = '31234567-89ab-4def-8123-456789abcdef';
      expect((await app.inject({ method: 'GET', url: `/api/v1/clubs/${otherId}` })).statusCode)
        .toBe(404);
      expect((await app.inject({ method: 'GET', url: `/api/v1/teams/${otherId}` })).statusCode)
        .toBe(404);
    } finally {
      await app.close();
    }
  });
});
