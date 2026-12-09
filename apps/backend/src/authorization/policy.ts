export type ClubRole = 'manager' | 'editor';
export type CrudAction = 'create' | 'read' | 'update' | 'delete';
export type Action = `club.${CrudAction | 'publish'}` | `team.${CrudAction}` | `game.${CrudAction}` | `opponent.${CrudAction}` | `age_group.${CrudAction}`;

export type Resource =
  | { type: 'age_group'; id: string | null }
  | { type: 'club'; id: string | null }
  | { type: 'team'; id: string | null; clubId: string }
  | { type: 'game' | 'opponent'; id: string | null; clubId: string };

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

const grants: Record<ClubRole | 'systemAdmin', readonly Action[]> = {
  systemAdmin: ['club.create', 'club.read', 'club.update', 'club.publish', 'team.create', 'team.read', 'team.update', 'game.create', 'game.read', 'game.update', 'game.delete', 'opponent.read', 'opponent.create', 'opponent.update', 'age_group.create', 'age_group.read', 'age_group.update', 'age_group.delete'],
  manager: ['club.read', 'club.update', 'club.publish', 'team.create', 'team.read', 'team.update', 'game.create', 'game.read', 'game.update', 'game.delete', 'opponent.read', 'opponent.create', 'opponent.update'],
  editor: ['club.read', 'team.read', 'team.update', 'game.read', 'game.update', 'opponent.read'],
};

export class AuthorizationError extends Error {
  constructor(readonly status: 401 | 403 | 503, readonly code: string) {
    super(code);
  }
}

export async function getAllowedActions(
  actor: Actor,
  resource: Resource,
  memberships: MembershipLookup,
): Promise<Action[]> {
  const clubId = resource.type === 'age_group' ? null : resource.type === 'club' ? resource.id : resource.clubId;
  const role = actor.systemAdmin
    ? 'systemAdmin'
    : clubId && (await memberships.getMembership(actor.id, clubId))?.role;
  if (!role) return [];

  return grants[role].filter((action) =>
    action.startsWith(`${resource.type}.`) &&
    action.endsWith('.create') === (resource.id === null),
  );
}

export async function requireAction(
  actor: Actor,
  action: Action,
  resource: Resource,
  memberships: MembershipLookup,
): Promise<void> {
  if (!(await getAllowedActions(actor, resource, memberships)).includes(action)) {
    throw new AuthorizationError(403, 'ACCESS_DENIED');
  }
}
