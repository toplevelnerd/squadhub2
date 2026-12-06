export type ClubRole = 'manager' | 'editor';
export type Action =
  | 'club.create'
  | 'club.update'
  | 'team.create'
  | 'team.update'
  | 'competition.entry.create';
export interface Actor {
  id: string;
  systemAdmin: boolean;
}
export interface ClubMembership {
  clubId: string;
  role: ClubRole;
}
export interface MembershipLookup {
  getMembership(userId: string, clubId: string): Promise<ClubMembership | null>;
}

export class AuthorizationError extends Error {
  constructor(readonly status: 401 | 403 | 503, readonly code: string) {
    super(code);
  }
}

export async function requireAction(
  actor: Actor,
  action: Action,
  clubId: string | null,
  memberships: MembershipLookup,
): Promise<void> {
  if (actor.systemAdmin) return;
  if (action === 'club.create' || clubId === null) throw new AuthorizationError(403, 'ACCESS_DENIED');
  const membership = await memberships.getMembership(actor.id, clubId);
  if (!membership) throw new AuthorizationError(403, 'ACCESS_DENIED');
  const actions: Record<ClubRole, Action[]> = {
    manager: ['club.update', 'team.create', 'team.update', 'competition.entry.create'],
    editor: ['team.update'],
  };
  if (!actions[membership.role].includes(action)) {
    throw new AuthorizationError(403, 'ACCESS_DENIED');
  }
}
