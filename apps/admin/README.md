# SquadHub Pflege-App

Ein **Ionic-Vue-Frontend** für Web/PWA und Capacitor auf Android/iOS. `apps/admin` ist die App selbst; Wix bleibt unabhängig und nutzt die gleichen API-Verträge.

## Entwicklung / CI
`npm run dev:admin` für Entwicklung; `npm run build --workspace @squadhub2/admin` baut die installierbare PWA. Deploy mit SPA-Fallback auf `index.html` und Reverse-Proxy: `/api/*` zum Backend. Unter anderem `/manifest.webmanifest` und `/service-worker.js` öffentlich ausliefern. Der Service Worker cached **keine API-Daten** und speichert keine Schreibentwürfe offline.

## Capacitor
App-ID `cloud.squadhub.mobile`. `npm run mobile:init:android --workspace @squadhub2/admin` und `npm run mobile:init:ios --workspace @squadhub2/admin` erzeugen je einmal die Plattformprojekte auf unterstützten Build-Systemen. Anschließend `npm run mobile:sync:android` bzw. `mobile:sync:ios` im App-Workspace. Die Plugins/SDK- und Signatur-/Store-Konfiguration werden vor der ersten nativen Veröffentlichung gesondert geprüft; es liegt **noch keine veröffentlichungsfertige APK oder iOS-App** vor.

## Zustand
Erste Version: navigierbare App, Club- und Mannschaftslisten über `/api/v1` sowie Club-Detailentwurf. Tatsächliches Speichern bleibt deaktiviert, **bis OIDC-Anmeldung und serverseitige Clubrechte umgesetzt sind**; hier werden keine geheimen API-Schlüssel im Frontend hinterlegt.

PWA-Offline unterstützt nur die App-Oberfläche, nicht Datenpflege ohne Internet.
