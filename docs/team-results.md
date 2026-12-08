# Mannschaftsspielergebnisse

Spielstatus, Ergebnis und Ergebnisaufbau sind voneinander getrennt. Die
bestehenden Gesamtwerte und die sortierte Liste der Abschnitte bleiben erhalten.

- `resultFormat.mode = "sum"`: Die Werte der regulären Abschnitte und der
  Verlängerungen werden je Seite addiert. `unit` bezeichnet Halbzeit, Drittel,
  Viertel oder einen generischen Abschnitt, `regularCount` legt deren Anzahl fest.
- `resultFormat.mode = "sets_won"`: Jeder Abschnitt speichert die Punkte eines
  Satzes. Das Gesamtergebnis zählt gewonnene Sätze statt aller Einzelpunkte.
  `setsToWin` legt fest, nach wie vielen Satzgewinnen das Spiel endet.
- `shootout`: Optionales separates Ergebnis einer Entscheidung im Fußball
  oder Eishockey. Diese Treffer gehen nicht in die Summe der Spielabschnitte ein.
  Die Ergebnisübersicht kann beide Werte zeigen. Die Teamzusammenfassung wertet
  bei gleichem Spielstand den separat gespeicherten Sieger aus, ohne die
  Trefferstatistik oder offizielle Tabellenregeln zu verändern.
- `ruling`: Eine ausdrückliche offizielle Wertung wird separat gespeichert,
  beispielsweise `forfeit` oder `awarded`, optional mit offiziellem Ergebnis und
  ausdrücklich angegebenem Sieger. Sie ersetzt weder das gespielte Ergebnis
  noch die Abschnitte und erfordert keine erfundene Spielaufzeichnung.

Standardaufbau: Basketball 4 Viertel, Fußball/Handball 2 Halbzeiten, Eishockey 3
Drittel, Volleyball 3 Gewinnsätze. Ein abweichender Aufbau kann als Snapshot pro
Spiel angegeben werden; neue Regeln sollten beim Wettbewerb konfiguriert
werden, sobald es dafür eine eigene Eingabe gibt. Bestandsdaten benötigen keine
Umschreibung. Ergebnisse ohne Abschnittsdetails bleiben möglich. Alte PUT-Clients,
die die neuen Felder nicht senden, behalten die gespeicherten Werte; mit
`null` werden sie explizit zurückgesetzt.

Beispiele: Basketball 89:84 mit vier Vierteln; Fußball 1:1 plus 5:4 im
Elfmeterschießen; Volleyball 3:1 mit Satzständen 25:22, 20:25, 25:18, 27:25.
Eine offizielle Wertung (etwa Kampflos) ist nicht dasselbe wie ein Shootout und
wird weder abgeleitet noch für die offizielle Tabelle automatisiert.
