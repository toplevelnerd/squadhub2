# Opponent clubs and teams

Manage reference data under **Games → Master data: opponent clubs**. A manager maintains these inside the currently selected club. An editor can read and use them while editing allowed fixtures. Opponents never create staff memberships, a public slug or a public club/team API resource.

A fixture with an opponent can have the local registered team on either side. API game drafts use `homeTeamId` and `awayTeamId` for real teams; set one side to null and specify `homeOpponentTeamId` or `awayOpponentTeamId` for the corresponding opponent. Two real teams retain the existing rules. The opponent does not have to register in the competition; the local team still must.

An explicitly published fixture for an active team of a published club can show the saved opponent label. Public game responses have null opponent-side `id`, `clubId` and `logoUrl`, exclude the private opponent team identifier, and suppress private game notes on opponent fixtures. The existing publication requirements continue to apply when both sides are real clubs.

Renaming or archiving an opponent does not change existing fixture labels. Unavailable opponents cannot be selected for new fixtures. Existing real clubs are not converted.
