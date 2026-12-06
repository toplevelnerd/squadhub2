import { describe, expect, it } from 'vitest';
import { AuthorizationError, requireAction, type Actor, type MembershipLookup } from './policy.js';

const actor: Actor = { id: 'user-1', systemAdmin: false };
const manager: MembershipLookup = {
  async getMembership() { return { clubId: 'club-1', role: 'manager' }; },
};
const editor: MembershipLookup = {
  async getMembership() { return { clubId: 'club-1', role: 'editor' }; },
};
const none: MembershipLookup = {
  async getMembership() { return null; },
};

describe('resource-specific role policy', () => {
  it('restricts club creation to system administrators', async () => {
    await expect(requireAction(actor, 'club.create', null, manager))
      .rejects.toBeInstanceOf(AuthorizationError);
    await expect(requireAction({ ...actor, systemAdmin: true }, 'club.create', null, none))
      .resolves.toBeUndefined();
  });
  it('allows managers to maintain their own clubs and teams', async () => {
    await expect(requireAction(actor, 'club.update', 'club-1', manager)).resolves.toBeUndefined();
    await expect(requireAction(actor, 'team.create', 'club-1', manager)).resolves.toBeUndefined();
  });
  it('limits editors to team updates', async () => {
    await expect(requireAction(actor, 'team.update', 'club-1', editor)).resolves.toBeUndefined();
    await expect(requireAction(actor, 'club.update', 'club-1', editor))
      .rejects.toMatchObject({ status: 403 });
  });
  it('does not accept roles from another club', async () => {
    await expect(requireAction(actor, 'team.update', 'club-2', none))
      .rejects.toMatchObject({ code: 'ACCESS_DENIED' });
  });
});
