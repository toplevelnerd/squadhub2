import { describe, expect, it } from 'vitest';
import { getAllowedActions, requireAction, type Actor, type ClubRole } from './policy.js';

const actor: Actor = { id: 'user-1', systemAdmin: false };
const rolesInClubOne = (role: ClubRole) => ({
  async getMembership(_userId: string, clubId: string) {
    return clubId === 'club-1' ? { clubId, role } : null;
  },
});
const manager = rolesInClubOne('manager');
const editor = rolesInClubOne('editor');
const club = { type: 'club', id: 'club-1' } as const;
const team = { type: 'team', id: 'team-1', clubId: club.id } as const;

describe('resource-specific role policy', () => {
  it('reserves central age-group definitions for system administrators', async () => {
    for (const id of [null, 'age-group-id']) {
      const resource = { type: 'age_group', id } as const;
      const action = id === null ? 'age_group.create' : 'age_group.update';
      await expect(requireAction(actor, action, resource, manager)).rejects.toMatchObject({ status: 403 });
      await expect(requireAction(actor, action, resource, editor)).rejects.toMatchObject({ status: 403 });
      await expect(requireAction({ ...actor, systemAdmin: true }, action, resource, manager))
        .resolves.toBeUndefined();
    }
  });

  it('reserves age-group reference inspection and deletion for administrators', async () => {
    const resource = { type: 'age_group', id: 'age-group' } as const;
    for (const action of ['age_group.read', 'age_group.delete'] as const) {
      await expect(requireAction(actor, action, resource, manager)).rejects.toMatchObject({ status: 403 });
      await expect(requireAction(actor, action, resource, editor)).rejects.toMatchObject({ status: 403 });
      await expect(requireAction({ ...actor, systemAdmin: true }, action, resource, manager)).resolves.toBeUndefined();
    }
  });
  it('reserves new club creation for the platform administrator', async () => {
    const draft = { type: 'club', id: null } as const;
    await expect(requireAction(actor, 'club.create', draft, manager)).rejects.toMatchObject({ status: 403 });
    await expect(requireAction({ ...actor, systemAdmin: true }, 'club.create', draft, manager)).resolves.toBeUndefined();
  });

  it('grants the matching actions on the record and keeps delete disabled', async () => {
    await expect(getAllowedActions(actor, club, manager)).resolves.toEqual(['club.read', 'club.update', 'club.publish']);
    await expect(getAllowedActions(actor, club, editor)).resolves.toEqual(['club.read']);
    await expect(getAllowedActions(actor, team, editor)).resolves.toEqual(['team.read', 'team.update']);
    await expect(requireAction(actor, 'team.delete', team, manager)).rejects.toMatchObject({ status: 403 });
    await expect(requireAction(actor, 'club.update', team, manager)).rejects.toMatchObject({ status: 403 });
  });

  it('limits team creation to managers and rejects access using another club role', async () => {
    await expect(requireAction(actor, 'team.create', { ...team, id: null }, manager)).resolves.toBeUndefined();
    await expect(requireAction(actor, 'team.create', { ...team, id: null }, editor))
      .rejects.toMatchObject({ status: 403 });
    await expect(requireAction(actor, 'team.update', { ...team, clubId: 'club-2' }, manager))
      .rejects.toMatchObject({ code: 'ACCESS_DENIED' });
  });
  it('allows only club managers to manage tenant opponent master data', async () => {
    const local = { type: 'opponent', id: 'opponent-id', clubId: 'club-1' } as const;
    await expect(requireAction(actor, 'opponent.read', local, editor)).resolves.toBeUndefined();
    await expect(requireAction(actor, 'opponent.update', local, editor)).rejects.toMatchObject({ status: 403 });
    await expect(requireAction(actor, 'opponent.create', { ...local, id: null }, manager)).resolves.toBeUndefined();
    await expect(requireAction(actor, 'opponent.update', { ...local, clubId: 'club-2' }, manager))
      .rejects.toMatchObject({ status: 403 });
  });
});
