# SquadHub2 Architecture Decisions (Initial Slice)

## Deployment / boundaries
- Separate PostgreSQL data store, TypeScript/Fastify HTTP application, Ionic Vue/Capacitor admin + PWA, future Wix Studio UI adapters.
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
- **Decided 2026-12-06:** home-club transfer requires both previous and new home club approval; an authorized system administrator may override with audit. A destination club requests cross-club roster membership; the current home club approves. Only the current home club may change a player's primary team, including across clubs. **Still unresolved:** privacy/consent details, OIDC provider and billing. These are [clarification #59](https://github.com/toplevelnerd/squadhub2/issues/59), not implicit assumptions.

## First PR scope
Catalog schema: `sport_types`, `clubs`, `club_branding`, `age_groups`, `teams`, `team_branding_overrides`, `federations`, `club_federation_memberships`, `federation_age_group_rules`. Explicit foreign keys, uniqueness and sport consistency triggers. Public read API on `/api/v1` and a read-only admin entry UI. No production deployment, user accounts, edits, teams-in-league, players, or season memberships yet.

## Pflege-App / PWA
Die zentrale Datenpflege erfolgt nicht in Wix, sondern in **Ionic Vue 9 + Capacitor 8**. Web/PWA ist eine einzige Oberfläche, Android/iOS verwenden denselben Frontend-Code über Capacitor. Der Backend-API-Vertrag bleibt unabhängig. Erste App-Version liest öffentliche Clubs/Teams und zeigt einen nicht speicherbaren Detailentwurf; schreibende Endpunkte bleiben blockiert bis zur Auth-/Rechte-Umsetzung. [Feature #23](https://github.com/toplevelnerd/squadhub2/issues/23).

## Saisonkalender

- Jede Saison hat eine stabile ID, ein frei konfigurierbares Anzeigelabel (z. B. `2027` oder `2026/27`) und eine benannte Zeitzone.
- `seasons` speichert die vier Stichtage. `season_phases` stellt daraus Vor-, Haupt- und Nachsaison als Datumsintervalle bereit. Ein Starttag zählt zur Phase, der nächste Stichtag gehört bereits zur Folgephase oder liegt außerhalb der Saison. Vor- und Nachsaison können entfallen, die Hauptsaison umfasst mindestens einen Tag.
- `resolveSeason` nimmt eine Saison-ID und einen Zeitpunkt, bestimmt den Kalendertag in der Zeitzone der Saison und liefert die zugehörige Phase. Bei einem Zeitpunkt außerhalb der Saison ist die Phase leer. Eine unbekannte Saison-ID liefert keinen Treffer.
- Die Auswahl einer aktuellen Saison für Club, Verband oder Wettbewerb wird in den jeweiligen Fachmodulen festgelegt. Der Resolver berücksichtigt die übergebene Saison-ID auch bei überlappenden Kalendern.
