# SquadHub2 Architecture Decisions (Initial Slice)

## Deployment / boundaries
- Separate PostgreSQL data store, TypeScript/Fastify HTTP application, Vue/Vite admin, future Wix Studio UI adapters.
- SQL migrations are the only physical schema source. TypeScript repositories map to domain view models; API sends **public DTOs** rather than raw rows.
- OAuth/OIDC with internal user identity, club resource grants and entitlements are later features ([#28](https://github.com/toplevelnerd/squadhub2/issues/28)). No write endpoints are published before actor-action-resource authorization is installed.
- No direct DB access from admin or Wix. No API secrets in browser/Wix frontend.
- CI, builds and database integration tests run on GitHub-hosted Actions; feature branches/PR before merge.

## Confirmed domain rules
- One club owns precisely one sport; a club may belong to multiple federations.
- `teams` is a stable identity tied to a club and central age group, with multiple variants (A/B/C). Teams **do not become a new row** because they register in another league.
- Team names derive dynamically from club name, age group, variant plus optional prefix/suffix, or complete override.
- Club logo/colors are dynamically inherited; team override columns explicitly distinguish inherit, replace and clear.
- Central age groups per sport; federation-specific rules have effective date ranges.
- Competition entries and season rosters are distinct structures; one team may join several competitions with one roster.
- Player identity is club-independent; each player can join many teams in a season, including other clubs. Primary team is global per player+season, not per club.
- A player has a time-valid home (Stamm-) club, which exclusively manages the shared player master record; transfer history is retained. Primary team and home club are independent.
- Unresolved: who approves a home-club transfer; who is allowed to change a cross-club primary team; cross-club membership invitation and privacy consent. These are [clarification #59](https://github.com/toplevelnerd/squadhub2/issues/59), not implicit assumptions.

## First PR scope
Catalog schema: `sport_types`, `clubs`, `club_branding`, `age_groups`, `teams`, `team_branding_overrides`, `federations`, `club_federation_memberships`, `federation_age_group_rules`. Explicit foreign keys, uniqueness and sport consistency triggers. Public read API on `/api/v1` and a read-only admin entry UI. No production deployment, user accounts, edits, teams-in-league, players, or season memberships yet.
