# SquadHub MCP

Remote Streamable HTTP endpoint: `https://app.squadhub.cloud/api/v1/mcp`.

In ChatGPT Plugins, add a custom MCP server named SquadHub. Select OAuth and
Client ID Metadata Documents (CIMD). Sign in with your existing SquadHub Google
account and confirm access. The initial tool list describes all available
operations. Each call requires your own SquadHub connection and is authorized
against the corresponding API's current role and club permissions.

The tools cover public catalog data, club and team maintenance, players, rosters,
home-club transfers, coaches, seasons, competitions, opposing teams, games and
results. Use `get_my_permissions` for your current club roles.

## Backend

The MCP is enabled when the existing Google login is configured. Deploy through
the usual GitHub Actions release, including the additive database migration.
The endpoint and OAuth routes are under the existing Nginx `/api/` proxy.
The HTTP challenge identifies the protected resource metadata at
`/api/v1/auth/mcp/resource`. The issuer is `/api/v1/auth/mcp` with the
appended `/.well-known/openid-configuration` discovery route.

ChatGPT uses a single registered CIMD URL, an exact callback URL and PKCE S256.
A user grants access from an existing SquadHub browser session. Access tokens
last up to an hour. The rotating refresh grant has a 30-day maximum lifetime.
OAuth clients can revoke the connection through the advertised revocation
endpoint. Removing an identity revokes its connections, and changes to club
membership and system roles take effect on subsequent tool calls.

A product route opts in through its `mcpTool` configuration with its existing
Zod request schemas. Add that configuration alongside new product actions.
The MCP dispatches to the same route with the authenticated user context.

Every `/api/v1/` product route must declare an MCP tool. Registration fails if
coverage is missing, so CI cannot accept an app action without MCP access.
Login, OAuth, session logout, the MCP transport itself and health checks are
transport/session operations and are excluded from this requirement.

## Central age groups

`create_age_group` takes `query.sportTypeId` and a body containing `code`, `label`,
nullable `minAge`/`maxAge`, and `genderCategory` (`open`, `mixed`, `female`, `male`).
Creation also requires `body.federationId`. The owner cannot be changed by an update.
Use `isActive` to deactivate/reactivate a class. `get_age_group_usage` reports
references; `delete_age_group` only removes unused classes.
`update_age_group` takes the age-group `id` and the same body. The sport remains
unchanged. `list_age_groups` returns those fields with the IDs.

Both writes require a system administrator, use the shared catalog service and
record an audit event in the same transaction. Duplicate codes within a sport
produce a conflict; invalid age ranges are rejected. Club roles do not grant
permission to change the central catalog.

## Federation classification and competitions

A team derives its federation from `ageGroupId`: use `update_team` (or
`update_opponent_team`) with an official class returned by `list_age_groups`.
There is no separate team federation field. Preserve the team's other edit fields.

`update_competition` takes an `id` and `body` with `name`, `kind` and nullable
`federationId`. It requires a system administrator, preserves the sport, and
audits the update atomically. PostgreSQL rejects an incompatible sport or a
federation change after team entries exist. It never deletes entries or games.

## Diagnose a stale host tool catalog

Compare the connected host's tool names **and input schemas** with the live
`tools/list` response before diagnosing a missing server implementation. A host
can retain older descriptors even when the server already exposes new actions.
For example, `create_age_group` and `update_age_group` may exist on the server
while the host only offers `list_age_groups`; an old `update_opponent_team`
descriptor may also omit `body.ageGroupId`.

Refresh the host's tool catalog through its supported connection management
flow. A backend deployment does not prove that the host refreshed its tools.
Existing working OAuth authorization is not evidence of a missing browser login;
do not request an unrelated application login or broaden permissions to solve
a catalog mismatch. Verify both discovery and an authorized call in the host
before reporting end-to-end availability.
