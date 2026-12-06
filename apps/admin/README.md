# SquadHub Pflege-App

Ionic Vue 9 + Capacitor 8 für dieselbe Datenpflege-Oberfläche im Browser, als installierbare PWA und auf Android/iOS. Wix bleibt getrennte Präsentations-/API-Schicht.

## PWA- und API-Betrieb

Die produktive Web-App wird über HTTPS ausgeliefert. Backend-Anfragen nutzen same-origin `/api` via Reverse-Proxy oder in Native-Builds die explizite `VITE_API_BASE_URL=https://...`.

Die App lädt öffentliche Clubs/Teams und bietet nach OIDC-Anmeldung **berechtigte Club- und Team-Pflege** (Anlegen/Bearbeiten, Club-Branding, dynamische Team-Overrides). Das Backend prüft Actor/Action/Club bei jeder Mutation, die UI dient nur zur Bedienung.

`npm run build --workspace @squadhub2/admin` baut die PWA. PWA-Service-Worker cached keine API-Daten und keine privaten Schreibentwürfe.

## OIDC Code + PKCE

Vite-Build-Konfiguration, keine Client-Secrets:

```env
VITE_OIDC_AUTHORIZE_URL=https://<provider>/authorize
VITE_OIDC_TOKEN_URL=https://<provider>/oauth/token
VITE_OIDC_CLIENT_ID=<public-client-id>
VITE_OIDC_AUDIENCE=<squadhub-api-audience>
VITE_OIDC_REDIRECT_URI=https://<pwa-domain>/
VITE_API_BASE_URL=
```

Anmeldung per **Authorization Code + PKCE S256 mit State**. Nur das Backend akzeptiert den Access Token nach RS256-Signatur-, Issuer-, Audience- und Ablaufprüfung. Tokens bleiben im Arbeitsspeicher, nicht im Offline-Cache oder localStorage; nach App-Neustart muss neu angemeldet werden. Kein Passwort liegt bei SquadHub.

Backend benötigt `OIDC_ISSUER`, `OIDC_AUDIENCE`, `OIDC_JWKS_URI` und die systemseitige Erstadmin-Provisionierung aus [Authorization](../../docs/authorization.md). Ohne OIDC-Konfiguration sind Bearbeitungen nicht verfügbar, öffentliches Lesen funktioniert weiter.

## Capacitor/Native

`npm run mobile:init:android --workspace @squadhub2/admin` bzw. `mobile:init:ios` generiert Plattformprojekte. `npm run mobile:sync:android` und `mobile:sync:ios` verwenden denselben Vite-Web-Build.

Vor nativer Auslieferung: Betriebssystem-Deep-Link `cloud.squadhub.mobile://auth/callback` registrieren und **genau** diesen URI als nativen OIDC-Redirect konfigurieren; die App verarbeitet `appUrlOpen` von Capacitor. HTTPS-API-Origin und die CORS-Origin für die jeweilige Plattform konfigurieren. Android/iOS CI- und Store-Signierung sind noch nicht eingerichtet.

Es liegt noch keine veröffentlichungsfertige native APK/IPA vor; die verifizierte PWA ist der erste Client.
