# SquadHub2 Deployment – CI → Main → Server

Das Repository hat einen **GitHub-hosted CI/Deploy-Workflow** in [`.github/workflows/ci.yml`](../.github/workflows/ci.yml). Nach erfolgreichem `verify` auf einem `main`-Push übernimmt der optionale Job `deploy`. Bei Pull Requests läuft nur `verify`.

## Produktionsziel

- Host: bestehender Server **vialiba** (SSH-Ziel als GitHub Secret, nicht im Code fest verdrahtet)
- Öffentlich: **https://app.squadhub.cloud/**
- PWA: `/data/apps/squadhub2/current/apps/admin/dist` (Nginx-Dokumentwurzel)
- API: Reverse Proxy `https://app.squadhub.cloud/api/*` → `http://127.0.0.1:3101/api/*`
- systemd: `squadhub2-backend.service`, Node.js 22+, `/etc/squadhub2/backend.env`
- Release-Verzeichnis: `/data/apps/squadhub2/releases/<40-stellige-Git-SHA>/`
- Datenbank: PostgreSQL aus `DATABASE_URL` in der vorhandenen EnvironmentFile
- Native Android-/iOS-Builds sind **nicht** Bestandteil dieses Web-Deployments.

Das bestehende Backend wurde bereits unter `/data/apps/squadhub2/current/apps/backend` eingerichtet. **Vor dem Aktivieren prüfen, ob `current` ein Symlink ist.** Ein echtes Verzeichnis wird bewusst nicht automatisch verschoben oder überschrieben.

## GitHub-Konfiguration – einmalig

Unter **Settings → Secrets and variables → Actions**:

| Typ | Name | Inhalt |
|---|---|---|
| Secret | `SQUADHUB_DEPLOY_HOST` | SSH-DNS/IP des Servers, z. B. der bestehende vialiba-Host |
| Secret | `SQUADHUB_DEPLOY_USER` | SSH-Deploy-Benutzer, aktuell voraussichtlich `gregor` |
| Secret | `SQUADHUB_DEPLOY_SSH_KEY` | Privater Deploy-SSH-Key einschließlich Header/Footer |
| Secret | `SQUADHUB_DEPLOY_KNOWN_HOSTS` | **Vorab verifizierter** SSH-Hostkey-Eintrag für exakt diesen Host; nicht blind aus dem CI-Runner übernehmen |
| Variable | `SQUADHUB_DEPLOY_ENABLED` | Zuerst **nicht setzen**, nach vollständigem Bootstrap genau `true` |
| Variable | `SQUADHUB_OIDC_AUTHORIZE_URL` | Öffentlicher OIDC-Authorization-Endpunkt der SPA |
| Variable | `SQUADHUB_OIDC_TOKEN_URL` | Öffentlicher OIDC-Token-Endpunkt |
| Variable | `SQUADHUB_OIDC_CLIENT_ID` | Öffentliche SPA-Client-ID |
| Variable | `SQUADHUB_OIDC_AUDIENCE` | API-Audience |

Die OIDC-Variablen sind öffentliche Clientkonfiguration (keine Client-Secrets). Der Login funktioniert erst, wenn Provider, Redirect `https://app.squadhub.cloud/`, der API-Issuer und das backendseitige Provisioning stimmen. Die PWA bleibt bis dahin lesend nutzbar.

**GitHub Environment `production`**: optional erforderliche Reviewer/Protection-Regeln; der Job referenziert diese Environment.

## Einmaliges Server-Bootstrap

1. `squadhub2` als eingeschränkten Service-/Migrationsbenutzer anlegen, falls noch nicht vorhanden. Beispiel:
   `sudo useradd --system --no-create-home --shell /usr/sbin/nologin squadhub2`.
   Existierender `DynamicUser=yes`-Backenddienst kann bestehen bleiben; für DB-Snapshot/Migration benötigt der Deploy-Helfer einen **festen unprivilegierten** Benutzer.
2. `/data/apps/squadhub2` root-owned halten, folgende Unterordner vorbereiten:
   - `incoming/`: Schreibrechte nur für den GitHub-Deploy-SSH-Benutzer, z. B. `gregor`, Modus 0700.
   - `releases/`, `rollbacks/`: root-owned.
   - `backups/`: `squadhub2`-owned, Modus 0700 (Helfer erstellt dies selbst).
3. `/etc/squadhub2/backend.env` **root-owned, Modus 0600**; der feste Benutzer `squadhub2` erhält gezielte Leseberechtigung per ACL sowie Traverse-Recht auf `/etc/squadhub2`; mindestens `DATABASE_URL`, `HOST=127.0.0.1`, `PORT=3101`. Für Editor-Schreibzugriff ferner `OIDC_ISSUER`, `OIDC_AUDIENCE`, `OIDC_JWKS_URI`. Keine Datenbank-Credentials in GitHub-Vite-Variablen.
4. PostgreSQL-Client `pg_dump`, `flock`, `tar`, `curl` und Node unter `/usr/local/bin/node` installieren/prüfen. `pg_dump` muss zur DB-Version passen; der App-Benutzer benötigt Backup-/Schema-Migrationsrechte.
5. Root-owned Helfer aus einem geprüften Commit installieren. **Nur die gehärtete Fassung verwenden:** Sie kopiert das hochgeladene Archiv in einen root-kontrollierten Staging-Bereich und entpackt es als unprivilegierter Benutzer `squadhub2` (niemals als root). Außerdem übergibt sie die DB-Zugangsdaten nicht als `pg_dump`-Argument. Installieren:
   `sudo install -o root -g root -m 0755 infrastructure/deploy/deploy-squadhub2.sh /usr/local/sbin/deploy-squadhub2`.
   Erst nach Installation und Prüfung der gehärteten Fassung per sudoers dem SSH-Deploy-Benutzer **nur dieses Kommando** ohne Passwort erlauben. Beispiel sudoers-Regel:
   `gregor ALL=(root) NOPASSWD: /usr/local/sbin/deploy-squadhub2`.
   Systemd wird ausschließlich über den installierten Helfer neu gestartet.
6. `current` muss ein Symlink auf eine vorhandene Release-/App-Struktur unter `/data/apps/squadhub2/` sein oder für eine Erstinstallation fehlen. Liegt dort ein echtes Verzeichnis, dieses **vorher bewusst sichern und manuell in ein Release verschieben**. Nicht automatisiert überschreiben.
7. Nginx auf `app.squadhub.cloud` konfigurieren: `root /data/apps/squadhub2/current/apps/admin/dist;` und SPA-Fallback `try_files $uri $uri/ /index.html;`; `/api/` per Proxy zum bestehenden Backend auf 127.0.0.1:3101 (ohne Pfadumschreibung). HTTPS-Zertifikat vorhanden/prüfen. `/deployment.json` mit `Cache-Control: no-store` liefern; `/service-worker.js` nicht langfristig cachen. Die unveränderlichen `/assets/` dürfen langfristig gecacht werden.
8. GitHub SSH-Secrets setzen und dann **erst** `SQUADHUB_DEPLOY_ENABLED=true` aktivieren. Das nächste grüne `main`-Push führt den Deploy-Job aus. Für einen ersten sofortigen Release nach dem Bootstrap: **Actions → SquadHub2 CI → Run workflow → main**. Dabei wird erneut verifiziert und anschließend deployed. Ein bereits abgeschlossener CI-Lauf wird durch die nachträgliche Variable **nicht rückwirkend** deployed.

Systemd-Referenz (nur bei notwendiger Anpassung an den bereits vorhandenen Dienst):
```ini
[Service]
DynamicUser=yes
WorkingDirectory=/data/apps/squadhub2/current/apps/backend
EnvironmentFile=/etc/squadhub2/backend.env
ExecStart=/usr/local/bin/node dist/server.js
Restart=on-failure
```
In `backend.env` muss `PORT=3101` gesetzt sein; Service-Datei und bestehende Umgebungsvariablen nicht blind überschreiben.

## Automatischer Ablauf

1. GitHub Actions `verify`: `npm ci`, Typecheck/Lint/Unit-Test/Build, PostgreSQL-Migrationen und Integrationstests.
2. **Nur bei Erfolg auf `main` und `SQUADHUB_DEPLOY_ENABLED=true`**: frischer GitHub-hosted Runner baut mit den produktiven öffentlichen OIDC-Werten die Ionic-PWA und das Backend. Anschließend Installation **nur der Backend-Production-Dependencies**.
3. SHA-gekennzeichnetes `tar.gz` mit `dist`, SQL-Migrationen, `node_modules` und PWA-Assets. Inhaltlich identifiziert durch Commit-SHA und SHA-256.
4. `scp` über strikt gepinnten SSH-Hostkey nach `incoming/`; privilegierter Helfer validiert SHA/Archiv, extrahiert neues Release, legt vor Migration einen PostgreSQL-Dump ab, führt **additive SQL-Migrationen** als eingeschränkter User aus und schaltet den `current`-Symlink atomar um.
5. Restart `squadhub2-backend.service` und lokaler Readiness-Check. Danach öffentlicher HTTPS-Smoke: `/deployment.json` muss die erwartete Git-SHA zeigen und `/api/v1/clubs?limit=1` ein `items`-Array liefern.
6. Bei Fehlstart/öffentlichem Fehler: Rückschalten des App-Symlinks auf das vorherige Release und Backend-Neustart. **Wichtig:** SQL-Migrationen bleiben erhalten. Deshalb müssen Schemaänderungen beim Rückfall kompatibel sein; keine automatisch destruktiven DB-Migrationen.

Die Releases und Datenbank-Backups werden bewusst nicht durch CI gelöscht. Aufbewahrung/regelmäßige externe Offsite-Backups müssen separat als Betriebspolitik konfiguriert werden.

## Grenzen

- Der Workflow **richtet weder den Server noch die GitHub-Secrets selbst ein**.
- Die Workflow-Variable ist anfangs ausgeschaltet. Ein erfolgreicher Merge ist **kein Beweis**, dass die App öffentlich deployed ist.
- Ohne OIDC-Konfiguration kann der Admin noch nicht schreiben.
- GitHub Branch-Protection ist derzeit nicht aktiviert; Required-CI-Checks und PR-Pflicht in den Repo-Settings aktivieren.
