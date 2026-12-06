# Club als Mandant

Ein Club ist ein Mandant. Das angemeldete Konto kann mehreren Clubs angehören. Die Zuordnungen liegen in `club_staff_memberships`. Bei einer Zuordnung öffnet die Pflege den Club direkt, bei mehreren über eine Vereinsauswahl. Beim Anlegen eines Clubs erhält der angemeldete Plattformadministrator die Managerrolle für diesen Club. Die Pflege öffnet den neuen Club direkt. Für zuvor angelegte Clubs ohne Zuordnungen holt eine einmalige Migration die Managerrolle nach, wenn genau ein Ersteller im Audit dokumentiert und weiterhin Plattformadministrator ist. Bestehende Zuordnungen behalten ihren Status.

`GET /api/v1/me` liefert die aktiven Clubzuordnungen mit Name und Rolle. Die Pflegeseite liest das Vereinsprofil und seine Teams unter `/api/v1/admin/clubs/:id` und `/api/v1/admin/clubs/:id/teams`. Der Server prüft die Clubrolle. Die bestehende Plattformadmin-Berechtigung bleibt erhalten.

Jeder Club bekommt einen stabilen, eindeutigen initialen Slug. Clubs beginnen unveröffentlicht. Ein Clubmanager kann sein Vereinsprofil und die aktiven Teams im ausgewählten Verein veröffentlichen oder die Veröffentlichung zurückziehen. Die öffentlichen Club- und Teamabfragen berücksichtigen den Veröffentlichungsstatus. Die zugehörigen Slug-Routen sind `/api/v1/public/clubs/:slug` und `/api/v1/public/clubs/:slug/teams`.

Die spätere Wix-Anbindung verknüpft eine serverseitig geprüfte Installation mit der internen Club-ID. Der öffentliche Slug bleibt eine Adresse für öffentliche Abfragen. Der Wix-Verknüpfungsablauf ist Bestandteil von [#83](https://github.com/toplevelnerd/squadhub2/issues/83).

## Rollen, Aktionen und Datensätze

Die zentrale Policy prüft das Konto, die verlangte Aktion sowie den konkreten Club- oder Team-Datensatz. Bei einer neuen Mannschaft bildet der übergeordnete Club den Kontext. Der Club-Manager pflegt und veröffentlicht den Club und darf Teams anlegen. Der Editor darf Teams seines Clubs lesen und bearbeiten. Die privaten API-Antworten liefern die für den jeweiligen Datensatz erlaubten Aktionen für die Oberfläche. Löschaktionen sind im CRUD-Modell definiert und bis zur Festlegung des Löschablaufs gesperrt.
