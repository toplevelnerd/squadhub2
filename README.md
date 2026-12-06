# SquadHub2

SquadHub2 ist eine eigenständig gehostete Sportvereins-Datenplattform. **Wix ist ausschließlich Präsentations-/Integrationsschicht**, nicht Datenspeicher oder Domain-Backend.

## Projekt

- [Issues – Epic → Feature → Use Case → Task](https://github.com/toplevelnerd/squadhub2/issues)
- [Plattformarchitektur #1](https://github.com/toplevelnerd/squadhub2/issues/1)
- [Relationales Datenmodell #10](https://github.com/toplevelnerd/squadhub2/issues/10)
- [Clubs, Teams, Verbände #2](https://github.com/toplevelnerd/squadhub2/issues/2)

## Entwicklung

Entwickelt wird über **Feature-Branches, Pull Requests und GitHub-hosted Actions**. Keine direkten Feature-Pushes auf `main`. Fachregeln und Berechtigungen liegen ausschließlich im Backend; die Oberfläche verarbeitet versionierte API-Verträge.

Die erste technische Ausbaustufe baut das SQL-Schema und die Club-/Team-Domain auf. API, Dateneditor und Wix-Komponenten folgen auf dieser geprüften Basis.
