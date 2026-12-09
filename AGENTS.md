# SquadHub2 Engineering Rules

## Architecture
- PostgreSQL is the canonical relational datastore; `apps/backend/migrations/*.sql` own the physical schema. Model entities, foreign keys, constraints, history and uniqueness explicitly.
- Backend: TypeScript + Fastify + PostgreSQL. HTTP route handlers only handle transport; business rules belong in services, domain, and repositories.
- Admin/Pflege: Ionic Vue + Capacitor + Vite, eine installierbare PWA für Web/Android/iOS; Backend bleibt unabhängig. Wix Studio is a separate presentation/API adapter layer; no Wix Collections or Velo business logic.
- A user-facing API response is a DTO, never a raw private database row. Read actions are scoped; mutations must be checked server-side.
- Use the Yatrooo/Vialiba pattern: `actor + action + resource`; domain ownership, grants and entitlements remain separate. Every write rechecks authorization. Avoid a second generic ACL truth.
- External identities are mapped to internal users; identity linking must never rely only on a matching email.
- Club ≠ Team ≠ Competition Entry. Club belongs to exactly one sport. Teams are stable across seasons and inherit branding from the club with per-field overrides. A team has one season roster even across concurrent competitions.
- A team has exactly one federation registration through its official federation age class. Different federations require separate teams; overlapping players use PTH. Never introduce multiple federation classifications or per-competition sub-rosters on one team. Unassigned legacy categories remain explicit until classified; never infer a federation from names.
- Player identities are global across clubs. Stammclub is time-bound and controls shared player master data. A season has at most one primary-team designation per player; the domain service must also ensure one when memberships exist.
- Unresolved rules (who may transfer Stammclub, cross-club primary-team authority, billing) must **not** be silently decided in code.

## GitHub workflow
- Feature branches and pull requests; never push feature changes directly to main.
- CI, tests, builds, smoke/perf checks: **GitHub Actions with GitHub-hosted runners only**, never run on user devices or self-hosted runners.
- Regression tests for new domain rules, API contract tests at the transport boundary, migrated PostgreSQL integrity tests.
- Prefer fixing a shared invariant at its owning layer instead of per-view workarounds.
