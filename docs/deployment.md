# SquadHub2: Deployment wie Vialiba

## Architektur

1. `SquadHub2 CI` prüft PRs und `main`: TypeScript, Lint, Tests, PostgreSQL und reproduzierbares Release-Paket.
2. Nach erfolgreichem `main`-CI und nur bei GitHub-Variable `SQUADHUB_DEPLOY_ENABLED=true` veröffentlicht der GitHub-hosted Runner einen **GitHub Release** `deploy-<SHA>` mit `squadhub2-release.tar.gz` und `release.json`. Der Archiv-Hash liegt in der Manifestdatei.
3. GitHub verbindet sich über einen **dedizierten Forced-Command-SSH-Key** als `gregor@vialiba.app`. Erlaubt sind ausschließlich `deploy-squadhub2 <SHA> <RUN-ID>-<ATTEMPT>` oder `rollback-squadhub2 <RUN-ID>-<ATTEMPT>`.
4. Der Server-Launcher `/usr/local/libexec/squadhub2-deploy` prüft `main`/Commit, aktualisiert den **vorhandenen** Checkout `/data/apps/squadhub2/checkout` per Fast-forward und startet `scripts/squadhub2-release.mjs`.
5. Das Node-Skript lädt das geprüfte Release **selbst per HTTPS von GitHub** (kein SCP). Es validiert SHA-256, extrahiert als `gregor` mit Python-`tarfile`-Sicherheitsfilter nach `/data/apps/squadhub2/releases/<SHA>` und schaltet den bereits bestehenden `current`-Symlink atomar um.
6. Ein fest definierter systemd-One-shot `squadhub2-db-prepare.service` führt **als Benutzer `squadhub2`** erst ein `pg_dump` (vor SQL) und dann Migrationen aus. Ausschließlich `systemctl start squadhub2-db-prepare.service` und `systemctl restart squadhub2-backend.service` werden per sudoers für `gregor` freigegeben.
7. Lokale Readiness sowie öffentliche Checks `https://app.squadhub.cloud/deployment.json` und `/api/v1/clubs`. Bei Fehler: Anwendung auf vorherigen Symlink zurücksetzen. **SQL-Migrationen bleiben bestehen**, daher nur rückwärtskompatible additive Migrationen.
8. Kein Server-Build, kein SSH-Runner auf dem Server, kein pauschales sudo auf den Deploy-Helfer. Android/iOS-Builds gehören in einen späteren eigenen Mobile-Release-Workflow.

## Aktueller Serverstand (06.12.2026)

- `/data/apps/squadhub2/checkout`: Git-Checkout als `gregor`, Branch `main`.
- `/data/apps/squadhub2/current`: Symlink auf bestehendes `releases/d3fe46f`, Backend läuft via `squadhub2-backend.service` mit `DynamicUser=yes`.
- `/data/apps/squadhub2/releases` und der übergeordnete Ordner: ACL gewährt `gregor` Schreibzugriff.
- `/data/apps/squadhub2/backups` gehört festem `squadhub2`-Benutzer, Schema-`pg_dump` als dieser Benutzer bereits erfolgreich geprüft.
- `/etc/squadhub2/backend.env`: root:root, 0600; `squadhub2` hat per ACL lesenden Zugriff.
- `app.squadhub.cloud` Nginx-HTTPS-VHost zeigt PWA auf `current/apps/admin/dist` und `/api/` auf `127.0.0.1:3101`.
- `sudo -n -l /usr/bin/systemctl restart squadhub2-backend.service` war bereits erlaubt.
- Der frühere `/usr/local/sbin/deploy-squadhub2` (Root-SCP-Konzept) ist **nicht mehr Bestandteil dieses Workflows** und bekommt keine sudoers-Berechtigung.

## Einmaliger Server-Bootstrap als gregor auf vialiba

**1. Checkout aktualisieren.** Nur nach grünem PR/Merge:

```bash
cd /data/apps/squadhub2/checkout
git pull --ff-only origin main
```

**2. Root-owned Forced-Command-Launcher und DB-Vorbereitungsdienst installieren:**

```bash
sudo install -D -o root -g root -m 0755 \
  scripts/ssh-squadhub2-deploy.sh /usr/local/libexec/squadhub2-deploy
sudo install -D -o root -g root -m 0644 \
  infrastructure/deploy/squadhub2-prepare-db.mjs \
  /usr/local/libexec/squadhub2-prepare-db.mjs
sudo install -D -o root -g root -m 0644 \
  infrastructure/deploy/squadhub2-db-prepare.service \
  /etc/systemd/system/squadhub2-db-prepare.service
sudo systemctl daemon-reload
```

**3. Nur die zwei systemd-Aktionen in sudoers erlauben:** Vorhandene Restart-Erlaubnis nicht blind überschreiben. Mit `sudo visudo -f /etc/sudoers.d/squadhub2-db-prepare` eine zusätzliche Regel eintragen:

```sudoers
gregor ALL=(root) NOPASSWD: /usr/bin/systemctl start squadhub2-db-prepare.service
```

Prüfen: `sudo -n -l /usr/bin/systemctl start squadhub2-db-prepare.service`. **Noch nicht starten**, bis ein neues Release aktiviert ist.

**4. Dedizierten Deploy-Key erzeugen und Forced Command eintragen.**

```bash
umask 077
mkdir -p "$HOME/.ssh"
ssh-keygen -t ed25519 -N '' -C squadhub2-github-actions \
  -f "$HOME/.ssh/squadhub2-actions-deploy"
pub="$(cat "$HOME/.ssh/squadhub2-actions-deploy.pub")"
entry="restrict,command=\"/usr/local/libexec/squadhub2-deploy\" $pub"
touch "$HOME/.ssh/authorized_keys"
chmod 600 "$HOME/.ssh/authorized_keys"
grep -qxF -- "$entry" "$HOME/.ssh/authorized_keys" || \
  printf '%s\n' "$entry" >> "$HOME/.ssh/authorized_keys"
sudo awk '{print "vialiba.app " $1 " " $2}' /etc/ssh/ssh_host_ed25519_key.pub
```

Gib den **privaten Schlüssel nicht im Chat aus**. Dessen Inhalt ausschließlich in GitHub Secrets eintragen.

**5. GitHub → Settings → Secrets and variables → Actions.**

| Typ | Name | Wert |
|---|---|---|
| Secret | `SQUADHUB_DEPLOY_KEY` | Privater Inhalt `~/.ssh/squadhub2-actions-deploy` (mit BEGIN/END-Zeilen) |
| Secret | `SQUADHUB_DEPLOY_KNOWN_HOSTS` | Der am Server verifizierte `vialiba.app ssh-ed25519 …`-Hostkey |
| Variable | `SQUADHUB_DEPLOY_ENABLED` | Nach vollständiger Einrichtung auf `true` setzen |
| Variable | `SQUADHUB_OIDC_AUTHORIZE_URL` | OIDC SPA Authorize URL |
| Variable | `SQUADHUB_OIDC_TOKEN_URL` | OIDC SPA Token URL |
| Variable | `SQUADHUB_OIDC_CLIENT_ID` | Öffentliche OIDC SPA Client-ID |
| Variable | `SQUADHUB_OIDC_AUDIENCE` | Backend-API Audience |

Der direkte Google-Login der Web-App wird zur Laufzeit über `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` und `GOOGLE_OAUTH_REDIRECT_URI` in `/etc/squadhub2/backend.env` aktiviert. Callback und Erstadmin stehen in der [Anleitung zur Anmeldung](authorization.md#google-für-appsquadhubcloud-einrichten). Die `SQUADHUB_OIDC_*`-Variablen sind für den optionalen OIDC-Bearer-Zugang bestimmt. Dessen Backend-Konfiguration steht ebenfalls in `backend.env`.

**6. Erstes Deployment:** Unter `Actions → SquadHub2 CI → Run workflow → main` startet ein neuer vollständiger CI-Lauf samt optionalem Deploy. Nach erfolgreichem Smoke ist `https://app.squadhub.cloud` auf dem aktuellen Release.

**Hinweis zum aktuellen Nginx:** Es ist kein Umbau erforderlich; aktuelle Root-/Proxy-Konfiguration passt. `/deployment.json` und `/service-worker.js` dürfen nicht langfristig gecacht werden.

## Betrieb

- Nur nach grünem Main-CI, für die exakt geprüfte Git-SHA. Falls `main` zwischenzeitlich vorgerückt ist, wird der Lauf übersprungen.
- Package wird in GitHub Releases veröffentlicht, nicht per SCP auf den Server übertragen.
- Serverseitiger Prozess läuft als `gregor`, Migration/Backup läuft über festen, eingeschränkten systemd-Dienst als `squadhub2`.
- Release-Verzeichnis `releases/<SHA>` bleibt erhalten; keine automatische Datenbank-Rückmigration.
- Für ein Rollback ist der zulässige SSH-Befehl `rollback-squadhub2 <RUN_ID>-<RUN_ATTEMPT>`; er setzt nur das von dieser Anforderung aktivierte Release zurück.
- Der alte Root-Deploy-Helfer darf später nach Abschluss der Umstellung entfernt werden, aber nicht vor der ersten geprüften Auslieferung.
