# SquadHub2 Authentifizierung und Data-Editor-Rechte

## Trennung der Verantwortung

- Google authentifiziert das Konto über OpenID Connect. SquadHub2 prüft das signierte ID-Token serverseitig und stellt nach Zuordnung der `(issuer, sub)`-Identität eine eigene Browser-Sitzung aus. Der bestehende OIDC-Bearer-Zugang bleibt separat konfigurierbar. Nur ausdrücklich provisionierte Identitäten erhalten Zugriff.
- API-Backend entscheidet jede Schreibberechtigung für die konkrete Resource und wiederholt die Prüfung bei jeder Mutation. Client-Anzeigen von Actions sind UX, kein Berechtigungsnachweis.
- `system_administrators` werden ausschließlich kontrolliert über Server-CLI provisioniert; kein automatischer `first-login admin`.
- Ein Club-Manager darf seinen Club und seine Teams pflegen. Club-Editor darf Teamdaten bearbeiten; Fremdclubs sind nicht editierbar. Rollen/Rechte leben im Backend, nicht in Wix oder Ionic.

## Google für app.squadhub.cloud einrichten

Im SquadHub-Projekt in der Google Auth Platform einen OAuth-Client vom Typ **Webanwendung** verwenden und als autorisierte Weiterleitungs-URI exakt folgenden Wert eintragen:

```text
https://app.squadhub.cloud/api/v1/auth/google/callback
```

Client-ID und Secret in `/etc/squadhub2/backend.env` auf dem Server setzen. Der Google-Client wird zur Laufzeit erkannt und braucht keine Build-Variable.

```dotenv
GOOGLE_OAUTH_CLIENT_ID=<SquadHub-Web-Client-ID>
GOOGLE_OAUTH_CLIENT_SECRET=<SquadHub-Web-Client-Secret>
GOOGLE_OAUTH_REDIRECT_URI=https://app.squadhub.cloud/api/v1/auth/google/callback
```

Beim ersten Admin wird der bereits verifizierte Google-`sub` als Identität verwendet. Wenn dasselbe Google-Konto in Vialiba angemeldet wurde, kann ein autorisierter Betreiber den `provider_subject` aus dessen `user_identities` für `provider = 'google'` übernehmen. Google verwendet einen stabilen `sub` für das Konto. Die E-Mail-Adresse dient nicht zur Verknüpfung. Die CLI muss mit der SquadHub-`DATABASE_URL` laufen. Im installierten Release ist sie unter `apps/backend/dist/authorization/bootstrapSystemAdmin.js` verfügbar.

```bash
node /data/apps/squadhub2/current/apps/backend/dist/authorization/bootstrapSystemAdmin.js https://accounts.google.com '<verifizierter-google-sub>'
```

Dienst nach der Konfiguration neu starten. `GET /api/v1/auth/providers` zeigt `{"google":true}`, sobald die Konfiguration aktiv ist. Danach den Login in der Web-App mit dem provisionierten Konto prüfen. Die App speichert eine widerrufbare Sitzung mit einem zwölf Stunden gültigen Secure-HttpOnly-Cookie. Google-Tokens bleiben beim Backend. Bei HTTP-Logs am Reverse Proxy den Query-String des OAuth-Callbacks auslassen.

## Optionaler OIDC-Bearer-Zugang

Setze serverseitig (nicht im Vite-Bundle):

```
OIDC_ISSUER=https://<dein-issuer>/
OIDC_AUDIENCE=<API-Audience>
OIDC_JWKS_URI=https://<dein-issuer>/.well-known/jwks.json
DATABASE_URL=postgresql://...
```

Wenn beide Verfahren unkonfiguriert sind, antworten Admin-Endpunkte mit **503 AUTH_NOT_CONFIGURED**. Öffentliche Club-/Team-Reads funktionieren weiterhin. Ein nicht bekanntes OIDC-Konto erhält **403 ACCOUNT_NOT_PROVISIONED**, ein ungültiges Token **401 INVALID_TOKEN**.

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
