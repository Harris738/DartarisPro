# FLIGHTCLUB PRO – Projektstand und Übergabe

Stand: 29.12.2026. Repository: https://github.com/Harris738/FLIGHTCLUBPro (Branch `main`).

Bitte auf Deutsch antworten. Der Nutzer arbeitet mit VS Code.

## Ziel

Eine Darts-Web-App (Dartsport), die man im Alltag wirklich benutzen kann: X01-Counter mit Ansager und DartBot, Statistiken und Turnierverwaltung. Sie soll in Stufen auf das nächste Level gebracht werden.

## Technik

- Reines HTML, CSS und JavaScript (ES-Module), kein Build-Schritt, keine Paketverwaltung
- Firebase 10.7.1 über CDN: Authentication (E-Mail, Google) und Realtime Database
- Lokal starten: Live Server in VS Code. Ein Doppelklick auf `index.html` reicht wegen der Module nicht. Lokale Tests schreiben in die echte Datenbank.

| Datei | Aufgabe |
|---|---|
| `Logik/game.js` | Reine Spielregeln, ohne Oberfläche und Datenbank |
| `Logik/bot.js` | DartBot: Zielwahl, Wurfsimulation, Streuung je Stufe und Modus |
| `Logik/counter.js` | Match-Setup, Arena, Ansager, Speichern von Match und Statistik |
| `Logik/event.js` | Turniere: Liga, Gruppe, K.o., Finaltag |
| `Logik/app.js` | Navigation (`showView`), Dashboard, Statistikseite |
| `Logik/auth.js` | Login, Registrierung, Profil |
| `Logik/config.js` | Firebase-Start, `ownEntries()` für Abfragen eigener Daten |
| `Logik/ui.js` | `esc()`, `toast()`, `askConfirm()`, Standard-Profilbild |
| `Logik/outbox.js` | Warteschlange für beendete Matches, sendet an Firebase |
| `Logik/online.js` | Verbindungsstatus (`isOnline`), setzt `is-offline` am `body` |
| `Logik/cache.js` | Letzter Stand von Profil, Matches und Turnieren auf dem Gerät |
| `Logik/pwa.js`, `sw.js`, `manifest.webmanifest` | Installierbare App, Offline-Start, Update-Hinweis |
| `sounds/` | Ansagen als MP3 (0 bis 180 und Spielansagen) |

### Datenbank

- `users/{uid}`: Profil und Rekorde (`highFinish`, `bestLeg501`, `bestLeg301`). Das alte Feld `bestLeg` wird nicht mehr verwendet.
- `user_stats/{id}`: ein Eintrag pro Match, mit `uid`. Ab `v: 2` gilt die neue Average-Berechnung. `log` enthält alle Aufnahmen als `Spieler.Punkte.Darts`, optional gefolgt von `.Fehlversuche auf Doppel`; `b` statt Punkten bedeutet überworfen.
- `all_events/{id}`: Turniere, mit `uid` des Erstellers
- `localStorage`, Schlüssel `fc_match_{uid}`: laufendes Match
- `localStorage`, `fc_outbox_{uid}`: beendete Matches, die Firebase noch nicht bestätigt hat
- `localStorage`, `fc_cache_{profile|matches|events}_{uid}`: letzter Stand für die Anzeige ohne Internet, wird beim Abmelden gelöscht

## Entscheidungen

- **Match = Einstellungen + Liste aller Aufnahmen.** Der Spielstand wird daraus neu berechnet (`replayGame`). Darauf beruhen Rückgängig und Fortsetzen. Spielstände deshalb nur über `applyVisit` ändern.
- **Average pro geworfenem Dart.** Überworfene Aufnahmen zählen als 3 Darts mit 0 Punkten.
- **Alte Matches** (ohne `v: 2`) bleiben sichtbar und sind mit * markiert. Sobald es neue gibt, zählen sie nicht mehr zu den Gesamtwerten.
- **Bestes Leg getrennt für 501 und 301.** Diese Rekorde haben neu begonnen.
- **Rekorde werden erst bei Match-Ende oder Abbruch gespeichert**, damit Rückgängig sie nicht verfälscht.
- **DartBot wirft einzelne Darts** mit zufälliger Streuung auf eine Scheibe mit echten Maßen. Er soll sich wie ein menschlicher Gegner anfühlen: typische Scores, Fehlwürfe, Busts, Schwankungen zwischen Matches. Keine Punktzahlen aus Listen wählen und den Average nicht nachregeln.
- **Der angezeigte Bot-Average gilt in allen vier Modi** (501/301, Double/Single Out). Dafür gibt es die Tabelle `SPREADS` in `bot.js`. Wer Zielwahl oder Wurfmodell ändert, muss alle 40 Werte per Simulation neu bestimmen.
- **Eigene Meldungen statt `alert()` und `confirm()`:** `toast()` und `askConfirm()` verwenden.
- **K.o. und Finaltag:** Bei Gleichstand kommt niemand weiter, der nächste Platz bleibt „?“ (`getWinner` in `event.js`).
- **Fehlgeschlagenes Laden und Speichern melden:** Datenbankzugriffe in `event.js`, `app.js` und bei den Statistiken in `counter.js` immer mit Fehlerbehandlung.
- **Namen immer mit `esc()` in HTML einsetzen.** Für Firebase-Schlüssel aus Namen `recordKey()` in `event.js` nutzen.
- **Version bei jeder Veröffentlichung erhöhen:** `VERSION` in `sw.js`. Sonst behalten installierte Geräte die alte Version. Neue Dateien dort in `APP_FILES` eintragen, geänderte Ansagen brauchen ein neues `SOUND_CACHE`. `?v=` in `index.html` gibt es nicht mehr. Bei einem Firebase-Update die Version in `config.js`, `auth.js` und `sw.js` gemeinsam ändern.
- **Service Worker läuft nicht auf `localhost` und `127.0.0.1`**, damit Live Server immer die aktuellen Dateien zeigt. Zum Testen `http://app.localhost:PORT` verwenden.
- **Matches nur über `queueMatch()` speichern** (`outbox.js`). Die feste ID verhindert doppelte Einträge.
- **Turniere brauchen Internet:** Funktionen, die sie laden oder ändern, beginnen mit `requireOnline()`.

## Fertig (Stufe 1, auf `main`)

- Average und Leg-Darts bei überworfenen Aufnahmen korrigiert
- Unmögliche Würfe und Finishes werden abgefangen, Checkout-Fenster lässt sich abbrechen
- Rückgängig bis zum Matchbeginn, auch über Legs und Bot-Würfe hinweg
- Laufendes Match übersteht Seitenwechsel und Neuladen
- Turniere ab 2 Spielern (unter 4 direktes Finale), Sonderzeichen in Namen
- Spielernamen im Setup lassen sich ändern
- DartBot neu gebaut und für 10 Stufen in 4 Modi eingestellt (Abweichung höchstens 0,33 Punkte bei 30.000 simulierten Legs)
- App fragt nur noch Daten des angemeldeten Nutzers ab
- Gleichstand in K.o. und Halbfinale lässt niemanden mehr weiterkommen
- Fehlermeldungen, wenn Laden oder Speichern scheitert
- Feste Abzeichen „RANK #1“ und „PRO USER“ entfernt (eine Rangliste geht mit den Firebase-Regeln nicht)

Geprüft mit einer nachgebauten Datenbank. Am 29.12.2026 außerdem online mit echtem Firebase und neuen Regeln: Google-Login, Dashboard, Statistik, Match speichern und fortsetzen, Gruppenturnier (noch vor den letzten drei Punkten). Online nicht geprüft: Login mit E-Mail, K.o. und Liga, DartBot, Handy, Zugriff durch ein fremdes Konto. Die Tests und das Skript zum Einstellen des Bots liegen nicht im Repository.

## Als Nächstes

1. **Stufe 2, echte App:** Schritte 1 bis 4 (Ladezeit, sicheres Speichern, installierbar und offline, Anzeige ohne Internet) sind umgesetzt und in Chrome mit nachgebauter Datenbank geprüft. Offen ist Schritt 5: Test auf dem iPhone mit echtem Firebase (Google-Login in der installierten App, Flugmodus, Match, wieder online). Muss auch auf Android laufen. `icon.png` ist nur noch die Vorlage für `icons/`, besser wäre ein Bild ohne Rahmen und Stern.
2. **Stufe 3, Statistiken:** Doppelquote (`missedDoubles` wird schon gespeichert), Formkurve, 100+/140+/180, Bilanz gegen Gegner
3. **Stufe 4, mehr Spiel:** Cricket, Around the Clock, Trainingsmodi, Turnierspiele direkt im Counter
4. **Stufe 5, online:** Freunde, Live-Zuschauen, Matches von zwei Geräten

## Offene Fragen

- Fühlt sich der neue DartBot beim Spielen echt an, und passt das Tempo?

## Firebase-Regeln (Realtime Database, veröffentlicht)

Lese- und Schreibzugriff nur auf eigene Daten. Setzt Stufe 1 voraus.

```json
{
  "rules": {
    "all_events": {
      ".read": "auth != null && query.orderByChild === 'uid' && query.equalTo === auth.uid",
      ".indexOn": "uid",
      "$event_id": {
        ".read": "auth != null && data.child('uid').val() === auth.uid",
        ".write": "auth != null && (!data.exists() || data.child('uid').val() === auth.uid) && (!newData.exists() || newData.child('uid').val() === auth.uid)"
      }
    },
    "user_stats": {
      ".read": "auth != null && query.orderByChild === 'uid' && query.equalTo === auth.uid",
      ".indexOn": "uid",
      "$stat_id": {
        ".write": "auth != null && (!data.exists() || data.child('uid').val() === auth.uid) && (!newData.exists() || newData.child('uid').val() === auth.uid)"
      }
    },
    "users": {
      "$uid": {
        ".read": "auth != null && auth.uid === $uid",
        ".write": "auth != null && auth.uid === $uid"
      }
    }
  }
}
```
