# SquadHub2 Authentifizierung und Data-Editor-Rechte

## Trennung der Verantwortung

- Externer OIDC-Provider verwaltet Passwort und Login; SquadHub2 akzeptiert ausschließlich **RS256-signierte Access-Tokens** mit konfiguriertem Issuer + API-Audience. Verifizierte `(issuer, sub)`-Identität wird gegen `user_identities` aufgelöst. Nur bekannte, ausdrücklich provisionierte Identitäten erhalten Zugriff.
- API-Backend entscheidet jede Schreibberechtigung für die konkrete Resource und wiederholt die Prüfung bei jeder Mutation. Client-Anzeigen von Actions sind UX, kein Berechtigungsnachweis.
- `system_administrators` werden ausschließlich kontrolliert über Server-CLI provisioniert; kein automatischer `first-login admin`.
- Ein Club-Manager darf seinen Club und seine Teams pflegen. Club-Editor darf Teamdaten bearbeiten; Fremdclubs sind nicht editierbar. Rollen/Rechte leben im Backend, nicht in Wix oder Ionic.

## Backend-Konfiguration

Setze serverseitig (nicht im Vite-Bundle):

```
OIDC_ISSUER=https://<dein-issuer>/
OIDC_AUDIENCE=<API-Audience>
OIDC_JWKS_URI=https://<dein-issuer>/.well-known/jwks.json
DATABASE_URL=postgresql://...
```

Beim Fehlen der OIDC-Konfiguration antworten Admin-Endpunkte mit **503 AUTH_NOT_CONFIGURED**. Öffentliche Club-/Team-Reads funktionieren weiterhin. Ein nicht bekanntes OIDC-Konto erhält **403 ACCOUNT_NOT_PROVISIONED**, ein ungültiges Token **401 INVALID_TOKEN**.

Provisions-CLI auf dem Server mit der **verifizierten Provider-Subject-ID**, niemals anhand der E-Mail-Adresse:

`npm run auth:bootstrap-admin --workspace @squadhub2/backend -- https://issuer.example/ provider-subject`

Diese Aktion setzt das Erstadmin-Konto; weitere Benutzer-/Clubrollenzuweisungen müssen über einen noch zu implementierenden autorisierten Admin-Workflow erfolgen.

## Freigaberegeln für Spieler (beschlossen)

- Stammclubwechsel: bisheriger und neuer Stammclub stimmen zu. Nur autorisierter Systemadministrator darf mit Audit-Log übersteuern.
- Anderer Club möchte einen Spieler aufnehmen: Zielclub stellt Antrag, aktueller Stammclub genehmigt. Keine automatische Übernahme von Stammdatenrechten.
- Primary Team: ausschließlich aktueller Stammclub darf es clubübergreifend festlegen oder wechseln; genau ein Primary Team je Spieler und Saison mit aktiver Membership.

Die Kader-/Spieler-Domain ist **noch nicht implementiert**. Diese Regeln werden nicht vorzeitig per Club-/Team-CRUD behauptet.

## API

`GET /api/v1/sport-types`, `GET /api/v1/age-groups?sportTypeId=...` öffentlich; `GET /api/v1/me` OIDC-authentifiziert.
`POST /api/v1/admin/clubs` nur Systemadmin.
`PUT /api/v1/admin/clubs/:id` nur Systemadmin/Club-Manager.
`POST /api/v1/admin/clubs/:id/teams` nur Systemadmin/Club-Manager.
`GET/PUT /api/v1/admin/teams/:id` nur Systemadmin/Club-Manager/Club-Editor.

Die SQL-Migration `0002_authz_and_editor.sql` legt Identitäten, Rollen/Memberships und Audit an. Alle Writes erzeugen `domain_audit_events`. Integritäts- und API-Tests laufen ausschließlich auf GitHub-hosted Runnern.
