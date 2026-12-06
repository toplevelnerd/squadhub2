# SquadHub2

Extern gehostete, normalisierte Plattform für Sportclubs. **Wix ist ausschließlich Präsentations-/Integrationsschicht.** Architektur nach den übertragbaren Regeln von Yatrooo/Vialiba: Backend/Domain, PostgreSQL, Admin, API-Verträge und GitHub CI sind eigenständig.

## Workspaces

- `apps/backend` — TypeScript / Fastify / PostgreSQL, versionierte HTTP-API und SQL-Migrationen.
- `apps/admin` — separate Ionic Vue / Capacitor / Vite Pflege-App und installierbare PWA (zunächst Read-only Club/Team-Basis).
- `packages/wix` — reserviert für Wix-Studio-Komponenten nach SDK-Abklärung.

## Setup

`npm ci` — abhängigkeiten reproduzierbar installieren.

`DATABASE_URL` per Environment setzen, `npm run db:migrate` für die SQL-Migrationen. `npm run check` führt Typecheck, Lint, Domain-Tests und Builds aus. **CI und Tests werden gemäß [AGENTS.md](AGENTS.md) ausschließlich auf GitHub-hosted Actions ausgeführt.**

## Status

Initialer Vertical Slice: relationale Sportart-/Club-/Altersklasse-/Team- und Verbandsschemata, vererbte Club-Branding-Defaults, öffentliche Read-API, Admin-Read-UI. Mutierende APIs und personenbezogene Daten bleiben bis zur Umsetzung der zentralen Auth/Authorization-Richtlinien deaktiviert.

## Issue-Navigation

- [Architektur #1](https://github.com/toplevelnerd/squadhub2/issues/1)
- [Datenmodell #10](https://github.com/toplevelnerd/squadhub2/issues/10)
- [Club-Defaults #12](https://github.com/toplevelnerd/squadhub2/issues/12)
- [Teams #14](https://github.com/toplevelnerd/squadhub2/issues/14)
- [Wix SDK Spike #83](https://github.com/toplevelnerd/squadhub2/issues/83)

Nicht entschieden: Stammclubwechsel-Freigabe, Primary Team über Clubgrenzen, Subscription/Auth-Mapping. Keine verdeckte Festlegung.

## CI-Deployment

[Deployment-Anleitung](docs/deployment.md) – PR: vollständige CI, auf `main` anschließend automatisches Release für Backend + Ionic-PWA, **nur** wenn die GitHub-Variable `SQUADHUB_DEPLOY_ENABLED=true` und die SSH-/Host-Konfiguration vollständig eingerichtet sind. Das Deployment verwendet `/data/apps/squadhub2/releases/<SHA>`, atomaren `current`-Symlink, Datenbank-Dump vor Migration, Readiness-/HTTPS-Prüfungen und App-Rollback. Die Einrichtung des Servers und der GitHub-Secrets erfolgt einmalig separat.
