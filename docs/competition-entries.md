# Wettbewerbe und Team-Meldungen

Ein Verband führt Wettbewerbe vom Typ `league` oder `cup`. Pro Wettbewerb und Saison gibt es eine Austragung in `competition_seasons`. Ein Team kann pro Austragung einmal gemeldet werden. Alle Meldungen desselben Teams in einer Saison verweisen auf dasselbe Tupel `(team_id, season_id)` in `team_seasons`. Ein künftiger Saisonkader kann sich auf dieses Tupel beziehen.

Fremdschlüssel prüfen Sportart und Saison auch bei direktem Datenimport. Wettbewerbe, Austragungen und Saisonkalender werden vor der Meldung in der Datenbank eingerichtet.

## Team melden

`POST /api/v1/admin/clubs/:clubId/teams/:teamId/competition-entries`

Der Club-Manager des Teams oder ein Systemadmin sendet `{ "competitionSeasonId": "<uuid>" }`. Der Server prüft Clubzugehörigkeit und Rechte, legt bei Bedarf den Team-Saison-Kontext an und schreibt die Meldung mit einem Audit-Ereignis.

| Status | Bedeutung |
| --- | --- |
| 201 | Meldung erstellt. Antwort mit `id`, `competitionSeasonId`, `teamId` und `seasonId`. |
| 400 | Ungültige Eingabe oder Sportart passt nicht zur Austragung. |
| 401 / 403 | Anmeldung oder Clubberechtigung fehlt. |
| 404 | Aktives Team im Club oder Austragung fehlt. |
| 409 | Team ist bereits zu dieser Austragung gemeldet. |
