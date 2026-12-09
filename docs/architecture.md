# SquadHub2 Architecture Decisions (Initial Slice)

## Deployment / boundaries
- Separate PostgreSQL data store, TypeScript/Fastify HTTP application, Ionic Vue/Capacitor admin + PWA, future Wix Studio UI adapters.
- SQL migrations are the only physical schema source. TypeScript repositories map to domain view models; API sends **public DTOs** rather than raw rows.
- OAuth/OIDC with internal user identity, club resource grants and entitlements are later features ([#28](https://github.com/toplevelnerd/squadhub2/issues/28)). No write endpoints are published before actor-action-resource authorization is installed.
- No direct DB access from admin or Wix. No API secrets in browser/Wix frontend.
- CI, builds and database integration tests run on GitHub-hosted Actions; feature branches/PR before merge.

## Confirmed domain rules
- One club owns precisely one sport; a club may belong to multiple federations.
- `teams` is a stable identity tied to a club, with multiple individually named teams in each age group. Teams **do not become a new row** because they register in another league within the same federation. The federation ownership decision below supersedes the original central-age-group-only model.
- The display name combines the club name, age group and the optional team name, e.g. `Dornbirn Lions U16 Pride`. Prefixes, suffixes and display-name overrides are supported. The API exposes the case-preserving field `teamName`. The original stored values and the versioned `variantCode` API alias are retained for existing clients.
- Club logo/colors are dynamically inherited; team override columns explicitly distinguish inherit, replace and clear.
- **Decided 2026-12-09: one federation registration per team.** Each team has exactly one federation registration and the corresponding federation-defined age group. A club may still belong to several federations. Do not introduce multiple federation classifications on the same team.
- Official age-group definitions belong to the federation, with time-valid rules. General sport categories may remain shared, but cannot replace the official federation classification.
- Competition entries and season rosters are distinct structures; one team may join several competitions within its federation with one season roster. The team's federation and age class must be compatible with its competition entries.
- In the hypothetical Switzerland U18 / Austria U19 case, create two teams with separate season rosters and team statistics. Players may belong to both through Player Team History; the existing shared player identity and primary-team rules remain unchanged. Do not add per-competition sub-rosters to support multiple federations on one team.
- **Implementation:** official `age_groups` have a federation owner with sport consistency and federation-scoped code uniqueness. A team's single age-group reference determines its federation. New team creation requires an official class through HTTP/MCP; legacy renames preserve their existing classification. Official federation ownership cannot be cleared or switched; a different federation requires a separate team. Database guards reject cross-federation entries (own and opponent), incompatible reclassification, and competition federation changes after entries exist. Dated `federation_age_group_rules` remain supported for seasonal deviations.
- **Migration:** existing general categories and team identities remain unchanged with `federation_id = NULL`. The UI explicitly marks this pending state. Administrators create official classes under Settings → Federations; a manager then explicitly assigns teams to the correct class. No federation or national age policy is inferred from names. Existing games, PTH and statistics remain tied to the same team IDs. New entries into federation competitions require classification; neutral competitions/friendlies can retain legacy participants.
- Player identity is club-independent; each player can join many teams in a season, including other clubs. Primary team is global per player+season, not per club.
- A player has a time-valid home (Stamm-) club, which exclusively manages the shared player master record; transfer history is retained. Primary team and home club are independent.
- **Decided 2026-12-06:** home-club transfer requires both previous and new home club approval; an authorized system administrator may override with audit. A destination club requests cross-club roster membership; the current home club approves. Only the current home club may change a player's primary team, including across clubs. **Still unresolved:** privacy/consent details, OIDC provider and billing. These are [clarification #59](https://github.com/toplevelnerd/squadhub2/issues/59), not implicit assumptions.

## Age-class lifecycle and editor recovery

Age classes support inactive status without deleting team assignments, PTH,
games or historical statistics. Active classes are listed first, followed by a
separate labelled inactive section. New assignments reject inactive classes;
existing teams retain them. Administrators can reactivate a class.

The red Danger Zone offers status changes with team-reference counts and a
confirmation. Permanent deletion also requires confirmation and is allowed only
with zero references (own teams, private opponent teams or dated federation
rules). Server-side authorization, a locked reference check, restrictive foreign
keys and audit events protect deletion even if the UI is bypassed or references
change concurrently. No cascading deletion is used. The HTTP actions and MCP
contracts are shared, including reference inspection and permanent deletion.

Editors release their busy/dismiss guard before closing; errors keep the form
editable. Child-modal and confirmation dismissal events cannot close parent
modals. A duplicate code identifies the conflict within the same federation and
links to the existing class. GitHub-hosted Chromium tests exercise conflict,
retry, nested navigation, deactivation, reactivation and confirmed deletion.

## First PR scope
Catalog schema: `sport_types`, `clubs`, `club_branding`, `age_groups`, `teams`, `team_branding_overrides`, `federations`, `club_federation_memberships`, `federation_age_group_rules`. Explicit foreign keys, uniqueness and sport consistency triggers. Public read API on `/api/v1` and a read-only admin entry UI. No production deployment, user accounts, edits, teams-in-league, players, or season memberships yet.

## Pflege-App / PWA
Die zentrale Datenpflege erfolgt nicht in Wix, sondern in **Ionic Vue 9 + Capacitor 8**. Web/PWA ist eine einzige Oberfläche, Android/iOS verwenden denselben Frontend-Code über Capacitor. Der Backend-API-Vertrag bleibt unabhängig. Erste App-Version liest öffentliche Clubs/Teams und zeigt einen nicht speicherbaren Detailentwurf; schreibende Endpunkte bleiben blockiert bis zur Auth-/Rechte-Umsetzung. [Feature #23](https://github.com/toplevelnerd/squadhub2/issues/23).
