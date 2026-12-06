# Verbände und Altersklassen zum Stichtag

- `GET /api/v1/clubs/:id/federations?on=2026-07-01` liefert die zu diesem Datum gültigen Verbandsmitgliedschaften des Clubs. Die Antwort enthält Verbands-ID, Code, Name und Mitgliedschaftsdaten.
- `GET /api/v1/federations/:id/age-groups?on=2026-07-01` liefert die zentralen Altersklassen der Sportart mit den an diesem Datum geltenden Feld-Overrides des Verbands. Die Antwort enthält bei einem Override dessen ID und Gültigkeitsdaten.

Beide Abfragen liefern `{ items: [...] }`. `on` ist ein obligatorisches Kalenderdatum im Format `YYYY-MM-DD`. Ein Intervall enthält `validFrom` und endet vor `validTo`. Ein leeres Enddatum bedeutet unbefristet. Ein unbekannter Club oder Verband ergibt HTTP 404.

Historisiert sind die Verbandsmitgliedschaften und die Overrides. Felder ohne einen gültigen Override greifen auf den aktuellen zentralen Altersklassenkatalog zurück.
