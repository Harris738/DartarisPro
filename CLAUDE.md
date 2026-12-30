# DARTARIS PRO – Projektstand und Übergabe

Stand: 30.12.2026. Repository: https://github.com/Harris738/DartarisPro (Branch `main`), online: https://harris738.github.io/DartarisPro/.

Die App hieß bis Version 3.14.1 „FlightClub Pro“. Bitte auf Deutsch antworten. Der Nutzer arbeitet mit VS Code.

## Ziel

Eine Darts-Web-App (Dartsport), die man im Alltag wirklich benutzen kann: X01-Counter mit Ansager und DartBot, Statistiken und Turnierverwaltung. Sie soll in Stufen auf das nächste Level gebracht werden.

## Technik

- Reines HTML, CSS und JavaScript (ES-Module), kein Build-Schritt, keine Paketverwaltung
- Firebase 10.7.1 über CDN: Authentication (E-Mail, Google) und Realtime Database
- Lokal starten: Live Server in VS Code. Ein Doppelklick auf `index.html` reicht wegen der Module nicht. Lokale Tests schreiben in die echte Datenbank.

| Datei | Aufgabe |
|---|---|
| `Logik/game.js` | Reine Spielregeln, ohne Oberfläche und Datenbank |
| `Logik/bot.js` | DartBot: Zielwahl, Wurfsimulation, Streuung je Stufe und Modus, auch für Cricket |
| `Logik/counter.js` | Match-Setup, Arena, Ansager, Speichern von Match und Statistik |
| `Logik/dart-input.js` | Eingabe im Counter: Menü „Punkte“, „Darts“ oder „Board“, Tasten für einzelne Darts, Ansicht des eigenen Boards |
| `Logik/board-input.js` | Eigenes Board: Aufnahme aus den gemeldeten Darts, Korrekturen, Eintragen beim Ziehen, ohne Oberfläche und Datenbank |
| `Logik/board.js`, `CSS/board.css` | Eigenes Board: Kopplung per Code, Verbindung, Seite „Mein Board“, Bildschirm anlassen |
| `Logik/board-stats.js` | Eigenes Board: Lage der Darts und Korrekturen als Text, Auswertung, ohne Oberfläche und Datenbank |
| `Logik/heatmap.js` | Zeichnet die Heatmap auf der Dartscheibe |
| `Logik/event.js` | Turniere: Liga, Gruppe, K.o., Finaltag |
| `Logik/app.js` | Navigation (`showView`), Dashboard, Daten laden |
| `Logik/stats.js` | Auswertung der Matches, ohne Oberfläche und Datenbank |
| `Logik/tournament.js` | Turnierspiele: Sieger, Bestleistungen und einzutragende Änderungen, ohne Oberfläche und Datenbank |
| `Logik/caller.js` | Ansager: spielt die MP3s nacheinander, von X01 und Cricket genutzt |
| `Logik/cricket.js` | Cricket: Regeln und Auswertung, ohne Oberfläche und Datenbank |
| `Logik/cricket-view.js`, `CSS/cricket.css` | Cricket spielen, laufendes Match sichern (Setup liegt in `counter.js`, `openSetup`) |
| `Logik/game121.js` | Trainingsspiel 121: Regeln und Auswertung, ohne Oberfläche und Datenbank |
| `Logik/game121-view.js` | 121: Einstellungen, Spielerkarte, Ergebnis (der Ablauf liegt in `counter.js`) |
| `Logik/bob27.js` | Trainingsspiel Bob's 27: Regeln und Auswertung, ohne Oberfläche und Datenbank |
| `Logik/bob27-view.js` | Bob's 27: Einstellungen, Spielerkarte, Eingabe, Ergebnis (der Ablauf liegt in `counter.js`) |
| `Logik/training.js` | Trainingsmodi: Regeln und Auswertung, ohne Oberfläche und Datenbank |
| `Logik/training-view.js`, `CSS/training.css` | Training spielen, laufenden Durchgang sichern, Stile der Spielauswahl |
| `Logik/stats-view.js`, `CSS/stats.css` | Statistikseite: Übersicht, Scoring, Doppel, Spiele, Board |
| `CSS/design.css` | Aussehen der ganzen App (Schwarz & Gold), lädt nach allen anderen Stilen |
| `fonts/` | Schriften Barlow und Barlow Condensed (OFL), für den Start ohne Internet |
| `Logik/friends.js`, `CSS/friends.css` | Freunde: Freundescode, Anfragen, Liste, eigenes Profil für Freunde |
| `Logik/online-match.js` | Match von zwei Geräten: Einladung und Abgleich mit Firebase (das Spiel läuft in `counter.js`, `onlineGame`) |
| `Logik/auth.js` | Login, Registrierung, Profil |
| `Logik/config.js` | Firebase-Start, `ownEntries()` für Abfragen eigener Daten |
| `Logik/touch.js` | Tippen auf Handy und Tablet: Spieltasten sofort, übrige Knöpfe toleranter, Aufleuchten |
| `Logik/ui.js` | `esc()`, `toast()`, `askConfirm()`, Standard-Profilbild |
| `Logik/outbox.js` | Warteschlange für beendete Matches, sendet an Firebase |
| `Logik/online.js` | Verbindungsstatus (`isOnline`), setzt `is-offline` am `body` |
| `Logik/cache.js` | Letzter Stand von Profil, Matches und Turnieren auf dem Gerät |
| `Logik/pwa.js`, `sw.js`, `manifest.webmanifest` | Installierbare App, Offline-Start, Update-Hinweis |
| `sounds/` | Ansagen als MP3 (0 bis 180 und Spielansagen) |

### Datenbank

- `users/{uid}`: Profil und Rekorde (`highFinish`, `bestLeg501`, `bestLeg301`, `bestLeg701`). Das alte Feld `bestLeg` wird nicht mehr verwendet.
- `user_stats/{id}`: ein Eintrag pro Match, mit `uid`. Ab `v: 2` gilt die neue Average-Berechnung. `log` enthält alle Aufnahmen als `Spieler.Punkte.Darts`, optional gefolgt von `.Fehlversuche auf Doppel`; `b` statt Punkten bedeutet überworfen.
- `user_stats/{id}/boardDarts` (nur bei Matches mit dem eigenen Board): Lage und Korrekturen der Darts des Profil-Inhabers, ein Eintrag pro Aufnahme, mit `;` getrennt, leer bei anderer Eingabe. Aufbau siehe oben in `board-stats.js`. Im laufenden Match steht der Text als `t` an der Aufnahme
- `all_events/{id}`: Turniere, mit `uid` des Erstellers. `applied/{id}` merkt sich schon eingetragene Counter-Spiele, damit Bestleistungen nicht doppelt zählen.
- `profiles/{uid}`: was Freunde sehen (`name`, `photo`, `avg`, `code`). Entsteht erst beim ersten Öffnen der Freunde-Seite, danach hält `updateOwnProfile` es aktuell.
- `friend_codes/{code}`: uid, einzeln lesbar, nie als Liste
- `friend_requests/{an}/{von}` und `friends/{uid}/{freund}`: Zeitpunkt. Freunde stehen immer bei beiden.
- `match_invites/{an}/{von}`: offene Einladung (`id`, `name`, `setup`, `at`), gilt 10 Minuten
- `live_matches/{id}`: laufendes Match von zwei Geräten, `a` hat eingeladen, `b` nicht. `log` wie in `user_stats`, Spieler 0 ist dort immer `a`. Wird gelöscht, sobald beide gespeichert haben (`done`) oder abgebrochen wurde.
- `boards/{id}`: eigenes Board (Raspberry Pi), `id` ist seine anonyme uid. `live`: `visit` (Nummer der Aufnahme), `darts` (`Feld/x/y` in Millimetern, mit Komma getrennt), `lastVisit`, `lastDarts`, `status`, `cams`, `at` (meldet sich alle 20 Sekunden). `link`: `owner`, `code`, `reset`. `code`: nur für das Board lesbar
- `board_codes/{code}`: ID des Boards, nur solange es nicht gekoppelt ist. `users/{uid}/board`: ID des eigenen Boards
- `localStorage`, Schlüssel `fc_match_{uid}`: laufendes Match
- `localStorage`, `fc_invite_{uid}` (gesendete Einladung) und `fc_online_end_{uid}` (Matchende, das noch nicht übertragen ist)
- `localStorage`, `fc_training_{uid}`: laufendes Training. Beendete Durchgänge stehen in `user_stats` mit `mode` `atc` oder `doubles`, `hits`, `darts` und `log` (eine Ziffer pro Eingabe).
- `localStorage`, `fc_cricket_{uid}`: laufendes Cricket-Match. Beendete stehen in `user_stats` mit `mode` `cricket`, `marks`, `darts` (beide nur Spieler 0) und `log`: ein Eintrag pro Dart, Treffer * 100 + Feld, 0 = daneben (320 = T20, 125 = SB, 225 = Bull). `bestLeg`: wenigste Darts in einem gewonnenen Leg.
- `localStorage`, `fc_outbox_{uid}`: beendete Matches, die Firebase noch nicht bestätigt hat
- `localStorage`, `fc_cache_{profile|matches|events|friends}_{uid}`: letzter Stand für die Anzeige ohne Internet, wird beim Abmelden gelöscht

## Entscheidungen

- **Match = Einstellungen + Liste aller Aufnahmen.** Der Spielstand wird daraus neu berechnet (`replayGame`). Darauf beruhen Rückgängig und Fortsetzen. Spielstände deshalb nur über `applyVisit` ändern.
- **Average pro geworfenem Dart.** Überworfene Aufnahmen zählen als 3 Darts mit 0 Punkten.
- **Alte Matches** (ohne `v: 2`) bleiben sichtbar und sind mit * markiert. Sobald es neue gibt, zählen sie nicht mehr zu den Gesamtwerten.
- **Doppelquote nur aus Matches ab `v: 3`.** Erst dort sind alle Fehlversuche erfasst (`maxMissedDoubles` in `game.js`), ältere würden die Quote zu gut machen.
- **Statistikseite:** Öffnet immer mit „Übersicht“ und „Alle“. Der Bereich „Spiele“ zeigt alle Modi. Neue Spielarten in `MODES` und `matchMode` in `stats.js` ergänzen, neue Trainingsmodi in `TRAININGS` in `training.js`. Scoring und Doppel gibt es nur für X01.
- **Training zählt nie zu Average, Siegquote oder Rekorden** (`matchesForTotals`, `isTraining`).
- **170 ist Training, läuft aber über den X01-Counter:** Einstellung `startScore: 170` (immer „Legs zum Sieg“), in `user_stats` mit `mode` `170`. Zählt nie zu Gesamt-Average, Rekorden oder Bilanz (`isX01Mode`, `countsForBalance`, `hostRecords`), hat aber eine eigene Übersicht. Der DartBot hat dort eine eigene Streuung (`OTHER_SPREADS`), angezeigt werden Darts pro Leg (`DARTS_PER_LEG_170` in `bot.js`, 20 Werte per Simulation).
- **121 ist Training und nutzt die Spielseite von X01, hat aber eigene Regeln** (`game121.js`, im Counter über `is121` und `replay` getrennt): Start bei 121, nach jedem Check eine Zahl höher. Reichen die Darts pro Check nicht, geht es zurück zum Safehouse, der zuletzt gesicherten gecheckten Zahl. „After Check with 3 Darts“ (Standard) sichert nur Finishes mit höchstens 3 Darts. Eine Runde ist ein Versuch, jeder wirft seinen ganzen Versuch. Schluss nach 10 oder 25 Runden, nach gecheckter 170 (die Runde wird fertig gespielt) oder von Hand, auch dann wird gespeichert, ohne den angefangenen Versuch. Höchstes Finish gewinnt, sonst unentschieden. Bei 3 Darts pro Check fallen Zahlen ohne 3-Dart-Finish weg. In `user_stats` mit `mode` `121`, `dartsPerCheck`, `safehouseRule` (`three`, `each`, `start`), `rounds` (0 = unendlich), `highCheck` und `log`.
- **Bob's 27 ist Training und nutzt die Spielseite von X01 mit eigener Eingabe** (`bob27.js`, im Counter über `is27` getrennt, `startScore: 27`): Start mit 27 Punkten, je drei Darts auf D1 bis D20, zum Schluss Bull (50, Single Bull zählt nicht). Jeder Treffer bringt den Wert des Doppels, ohne Treffer wird er einmal abgezogen. „Schwierig“ (Standard): bei 0 Punkten oder weniger scheidet man aus, die anderen spielen weiter. „Einfach“: auch im Minus bis Bull. Die meisten Punkte gewinnen, sind alle ausgeschieden, wer am weitesten kam, sonst unentschieden. Abgebrochene Spiele werden nicht gespeichert. In `user_stats` mit `mode` `bob27`, `hard`, `points`, `out`, `hits`, `darts` und `log` (Treffer 0 bis 3 statt Punkten). In der Statistik zwei Modi (`bob27-easy`, `bob27-hard`), weil sich die Punkte nicht vergleichen lassen.
- **Cricket zählt nie zum Average**, aber zur Bilanz unter „Spiele“ und gegen Gegner. MPR = gewertete Treffer pro drei Darts. Treffer auf Zahlen, die bei allen zu sind, werden nicht gewertet. Ein Leg gewinnt, wer alles zu hat und mindestens gleich viele Punkte hat. Allein gibt es keine Punkte, es zählen die Darts bis alles zu ist. Diese Spiele haben den eigenen Modus `cricket-solo` in der Statistik (nur in `matchMode`, gespeichert als `cricket`) und zählen nicht zur Bilanz.
- **DartBot in Cricket:** wirft so genau wie bei 170, angezeigt wird sein MPR (`CRICKET_MPR` in `bot.js`, 10 Werte per Simulation gegen einen gleich starken Bot). Taktik in `chooseCricketTarget`: von der 20 abwärts schließen, Bull zuletzt, bei Rückstand punkten, ab Stufe 5 auch einen kleinen Vorsprung ausbauen. Er sitzt immer auf dem letzten Platz (`config.botLevel`), wirft jeden Dart einzeln und ist im `log` ein normaler Spieler. Rückgängig nimmt den letzten eigenen Dart samt allen Bot-Darts danach zurück.
- **Es läuft immer nur ein Spiel:** Die Spielauswahl (`view-games`) führt zum laufenden Match, Cricket oder Training, solange es eines gibt.
- **Bestes Leg getrennt für 501, 301 und 701.** Diese Rekorde haben neu begonnen.
- **Ein beendetes Match wird nie wieder gesichert** (`matchEnded` in `saveMatch`). Das eigene Board meldet sich kurz nach dem Ende noch einmal, bis 3.18.0 blieb es dadurch mit Rest 0 als „Match fortsetzen“ liegen. `restoreMatch` räumt solche Reste weg, außer bei zwei Geräten, wo ein fertiges Match noch auf die Übertragung warten kann.
- **Rekorde werden erst bei Match-Ende oder Abbruch gespeichert**, damit Rückgängig sie nicht verfälscht.
- **Der Ansager darf das Spiel nie aufhalten:** Der DartBot wirft erst nach der Ansage. Hängt der Ton (iPhone), geht es in `caller.js` nach einer Frist trotzdem weiter.
- **Ton nach einer Unterbrechung:** War die App im Hintergrund, meldet das iPhone den Ton oft als laufend, obwohl er stumm bleibt. Deshalb öffnet `unlockAudioContext` beim ersten Tippen danach einen frischen `AudioContext` (`needsFreshContext` in `caller.js`).
- **Einzelne Darts eingeben:** Jedes Match beginnt mit dem Ziffernblock. „Darts“ gilt bis zum Zurückschalten oder zum nächsten Match und steht als `dartInput` im gesicherten Match, nicht in `config`. Aus den Darts wird eine normale Aufnahme (`dartsVisit` in `game.js`), gespeichert und angesagt wird nur die Summe. Check-Dart und Überwerfen stehen damit fest, nach Darts auf Doppel wird weiter gefragt. Gilt für X01, 170, 121, Turnierspiele und zwei Geräte (jeder wählt selbst), nicht für Bob's 27 und Cricket.
- **Eigenes Board (Auto-Scoring):** Dritte Eingabe „Board“, sichtbar erst nach der Kopplung. Eine Aufnahme zählt, wenn alle Darts gezogen sind, auch Check und Überwerfen. Bis dahin lässt sich jeder Dart antippen und ändern, fehlende zählen als daneben. Steckt keiner, trägt OK 0 ein. OK bei steckenden Darts trägt sofort ein, das Ziehen zählt dann nicht noch einmal (`done`, im gesicherten Match `boardDone`). Rückgängig zeigt die letzte Aufnahme zum Ändern, danach OK. Was gezogen wird, bevor man dran ist, zählt nicht und wird gemeldet. Gilt wie „Darts“ nicht für Bob's 27 und Cricket. Der Bildschirm bleibt dabei an (`keepAwake`). Die Darts stehen groß unter der Eingabe (`#board-darts`), damit man sie von der Abwurflinie lesen kann.
- **Fehlversuche auf Doppel beim eigenen Board:** werden ohne Nachfrage gezählt (`countMissedDoubles` in `board-input.js`). Bei geradem Rest bis 40 zählt ein Dart, der höchstens 60 mm neben dem passenden Doppel steckt, bei Rest 50 höchstens 45 mm neben dem Bull. Alles andere gilt als gestellt. Steckt ein Dart gar nicht, zählt er bei geradem Rest bis 40 als Versuch. „Punkte“ und „Darts“ fragen weiter nach.
- **Bereich „Board“ in der Statistik:** sichtbar mit gekoppeltem Board oder vorhandenen Board-Darts, für alle Spiele zusammen (kein Modus-Menü). Ältere Matches fehlen, weil die Lage dort nicht gespeichert wurde. Als Korrektur zählt, was sich am Ende vom Erkannten unterscheidet: falsches Feld, nicht erkannt, zu viel erkannt. Abpraller und Darts von Hand bei getrenntem Board sind kein Fehler. Darts mit falschem Feld kommen nicht in die Heatmap, zählen bei den Feldern aber mit dem richtigen Wert. Bei zwei Geräten wird die Lage nicht übertragen, jeder speichert nur seine. Die anderen Bereiche nutzen `boardDarts` nicht.
- **Programm auf dem Pi:** liegt nicht im Repository, sondern auf dem Pi unter `~/dartaris` (`board.py`, `verbindung.py`, `erkennen.py`, `vermessen.py`, `startpruef.py`, `leerpruef.py`, `nachmessen.py`), Sicherung auf dem PC des Nutzers in `Dartaris-Kamera/sicherung`. Es startet beim Einschalten von selbst (crontab, `start.sh`) und meldet sich anonym bei Firebase an. Kleine Verschiebungen der Kameras gleicht er selbst aus, nach einem Umbau neu vermessen. Beim Start vergleicht `startpruef.py` mit dem gemerkten leeren Board, ob noch Darts stecken. Kleine Verschiebungen gleicht es aus, sonst wartet der Pi fälschlich auf das Ziehen. Aus- und Einschalten mit echten Würfen am 30.12.2026 vom Nutzer geprüft.
- **Pi nach Stößen:** Ein Dart im Surround oder ein Bouncer verschiebt Kamera, Board oder Surround um wenige Bildpunkte. `leerpruef.py` richtet Board und Surround getrennt aus, bevor verglichen wird, sonst gilt das leere Board als besetzt und der Pi bleibt stehen (vom Nutzer am Board geprüft). Danach misst `nachmessen.py` jede Kamera an Drähten und Ringen neu ein, als eigenes Programm mit niedriger Priorität. Übernommen wird das nur, wenn es deutlich besser passt, `vermessung.json` bleibt unverändert. Meldungen stehen in `board.log`. Reines Verschieben der alten Vermessung war beim Testen schlechter als gar kein Ausgleich. Geprüft mit 75 bestätigten Testdarts, künstlichen Stößen und den gespeicherten Legs, die Selbstvermessung mit echten Würfen am Board noch nicht.
- **Turnierspiele:** Einstellungen stehen im Match unter `config.tournament`, der Anwurf in `config.starter`. Spieler 0 bleibt der Profil-Inhaber, `counts: false` heißt, dass er nicht mitspielt (keine Statistik, keine Rekorde). Das Ergebnis geht über `queueMatch` in die Warteschlange. Passt es beim Eintragen nicht mehr (`resultChanges` liefert `null`), wird es gemeldet und nichts überschrieben. Von selbst zählen 180er, Finishes ab 100 und 501-Legs bis 18 Darts, im K.o. keine Bestleistungen.
- **DartBot wirft einzelne Darts** mit zufälliger Streuung auf eine Scheibe mit echten Maßen. Er soll sich wie ein menschlicher Gegner anfühlen: typische Scores, Fehlwürfe, Busts, Schwankungen zwischen Matches. Keine Punktzahlen aus Listen wählen und den Average nicht nachregeln.
- **Der angezeigte Bot-Average gilt im Match, in allen sechs Modi** (501/301/701, Double/Single Out). Dafür gibt es die Tabelle `SPREADS` in `bot.js`, bestimmt mit `matchAverage` gegen einen gleich starken Gegner, zuerst 3 Legs. Nicht nur mit zu Ende gespielten Legs rechnen: Beendet der Gegner das Leg, fehlen dem Bot die Fehlwürfe auf Doppel, bis 3.18.1 war er deshalb im Match bis zu 9 Punkte zu stark. Gegen stärkere liegt sein Average etwas höher, gegen schwächere etwas tiefer. Wer Zielwahl oder Wurfmodell ändert, muss alle 60 Werte per Simulation neu bestimmen. Cricket und 170 haben eine eigene Streuung (`OTHER_SPREADS`).
- **Eigene Meldungen statt `alert()` und `confirm()`:** `toast()` und `askConfirm()` verwenden.
- **K.o. und Finaltag:** Bei Gleichstand kommt niemand weiter, der nächste Platz bleibt „?“ (`getWinner` in `event.js`).
- **Fehlgeschlagenes Laden und Speichern melden:** Datenbankzugriffe in `event.js`, `app.js` und bei den Statistiken in `counter.js` immer mit Fehlerbehandlung.
- **Namen immer mit `esc()` in HTML einsetzen.** Für Firebase-Schlüssel aus Namen `recordKey()` in `event.js` nutzen.
- **Version bei jeder Veröffentlichung erhöhen:** `VERSION` in `sw.js`. Sonst behalten installierte Geräte die alte Version. Neue Dateien dort in `APP_FILES` eintragen, geänderte Ansagen brauchen ein neues `SOUND_CACHE`. `?v=` in `index.html` gibt es nicht mehr. Bei einem Firebase-Update die Version in `config.js`, `auth.js` und `sw.js` gemeinsam ändern.
- **Service Worker läuft nicht auf `localhost` und `127.0.0.1`**, damit Live Server immer die aktuellen Dateien zeigt. Zum Testen `http://app.localhost:PORT` verwenden.
- **Matches nur über `queueMatch()` speichern** (`outbox.js`). Die feste ID verhindert doppelte Einträge.
- **Name „Dartaris Pro“** (Dart + Harris, der Spitzname des Nutzers). „Flight Club“ ist die Marke einer Kette von Darts-Bars, deshalb umbenannt. Den alten Namen behalten nur Dinge, an denen Daten hängen oder die technisch sind: Firebase-Projekt in `config.js`, `fc_…`-Schlüssel und CSS-Klassen. Das Repository hieß bis 30.12.2026 `FLIGHTCLUBPro`; der alte Link ist tot, dort installierte Apps bekommen keine Updates mehr. Kein neues Repository mit dem alten Namen anlegen. Diese nicht umbenennen, sonst sind Daten oder installierte Apps weg. Mit einer eigenen Adresse (z. B. dartaris.de, vom Nutzer noch nicht entschieden) ließen sich Link und Anmeldefenster später ganz umstellen, dann müssen alle neu installieren.
- **Logo:** Vorlage ist `icons/logo.svg` (schräges D, Dart im Bull). Daraus sind alle PNGs in `icons/` erzeugt: 180 ohne runde Ecken (iPhone rundet selbst), `maskable` mit 72 % Größe für runde Ausschnitte auf Android. `icon.png` ist das alte Logo und wird nicht mehr verwendet.
- **Aussehen nur in `CSS/design.css` ändern:** Dort stehen Farben, Flächen, Knöpfe und Schriften als Variablen, die anderen CSS-Dateien regeln den Aufbau. Volles Gold bekommt nur, was gerade zählt: wichtigster Knopf, Spieler am Zug, Auswahl. Linien-Symbole statt Emojis, normale Schreibweise statt Großbuchstaben. Bei Änderungen am Aussehen darf keine Funktion oder Auswahl verloren gehen.
- **Regeln des Nutzers für Änderungen:** Jede Änderung erst absprechen und nur nach seinem Okay beginnen. Nie etwas ändern oder weglassen, das er nicht genannt hat. Vor dem Veröffentlichen alles testen. Neue Spiele vorher als Vorschau zeigen.
- **Randlos auf dem iPhone:** `viewport-fit=cover`, Abstände zu Uhrzeit und Home-Balken nur über `--safe-top` usw. aus `CSS/base.css`. Alles, was oben oder unten fest sitzt, muss sie einrechnen. iOS 27.2 zeichnet darunter noch etwa 30 Punkte weich (WebKit-Fehler 301994). Deshalb rückt die Kopfzeile in der installierten iPhone-App um `--bar-gap` tiefer. Behebt Apple das, den Block in `base.css` entfernen.
- **Bildschirmhöhe auf dem iPhone:** iOS meldet installierten Apps manchmal eine Höhe ohne die Leiste der Uhrzeit (verwandt mit WebKit-Fehler 254868). `refreshScreenHeight` in `app.js` stößt bei jedem Seitenwechsel ein Neurechnen an, und die Spielerkarten werden bei wenig Höhe flacher.
- **Ergebnis nach dem Spiel:** Das Fenster beginnt unter der Kopfzeile. Bei vielen Spielern rollt nur die Liste, die Knöpfe bleiben sichtbar. „Verlassen“ oben links ist beim Ergebnis aller Spiele ausgeblendet (`CSS/arena.css`), auch neue Ergebnisseiten brauchen dafür `data-close` am Schließen-Knopf.
- **Tippen auf Handy und Tablet** (`touch.js`): Der Browser verschluckt Klicks, wenn sich zwei Finger überlappen oder einer rutscht. Spieltasten (`GAME_KEYS`, neue Spiele dort ergänzen) reagieren deshalb beim Berühren, außer die Seite lässt sich scrollen. OK und Rückgängig im Counter (`RELEASE_KEYS`) reagieren auf Wunsch des Nutzers erst beim Loslassen. Alle anderen Knöpfe reagieren beim Loslassen und verzeihen 24 Punkte Rutschen. Ein zweiter Tipper auf OK innerhalb von 0,3 Sekunden zählt nicht, sonst stünde eine 0 im Match. Das Aufleuchten ist `.is-pressed` in `design.css`.
- **Nichts scrollt, was auf den Bildschirm passt:** `canScroll` in `app.js` blockiert das Wischen dann (Schieberegler sind ausgenommen, neue Elemente zum Ziehen ebenso ausnehmen). Bei neuen Seiten auf Handygröße prüfen, dass sie nicht unnötig höher als der Bildschirm sind.
- **701 nur im normalen X01-Setup**, nicht bei Turnierspielen.
- **Freunde nur über Code und Anfrage**, keine öffentliche Suche. Freunde sehen Name, Bild und Average, bei offenen Anfragen sehen beide nur Name und Bild. Beim Entfernen auch alte Anfragen löschen, sonst könnte man sich damit wieder verbinden. Fremde Bilder nur über `SAFE_PHOTO` anzeigen.
- **Match von zwei Geräten:** nur X01 zu zweit und nur unter Freunden. Auf jedem Gerät ist der Profil-Inhaber Spieler 0 (`config.online`, `role`), wer einlädt, wirft an. Jeder gibt nur eigene Würfe ein und nimmt nur seine letzte Aufnahme zurück, solange der andere nicht geworfen hat. `online.base` ist der Stand, den zuletzt beide kannten: Weicht nur das eigene Gerät ab, wird gesendet (Transaktion), sonst gilt der Stand des anderen. Zu Ende ist das Match erst, wenn der letzte Wurf übertragen ist, dann speichert jeder seine eigene Statistik. Ein Abbruch endet für beide und wird nicht gespeichert. Einladungen erscheinen nie während eines laufenden Spiels. „You require“ sagt der Ansager nur auf dem Gerät des Spielers an, der dran ist, alles andere auf beiden.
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

## Fertig (Stufe 2, auf `main`)

- Start ohne künstliche Wartezeit, kleine Icons statt der 7 MB großen `icon.png` (nur noch Vorlage für `icons/`)
- Beendete Matches und Rekorde bleiben auf dem Gerät, bis Firebase sie bestätigt hat, ohne doppelte Einträge
- Auf dem Handy installierbar, startet und spielt ohne Internet, Ansagen inklusive
- Hinweis auf neue Versionen, nie während eines Matches
- Ohne Internet: letzter Stand in Dashboard und Statistik, Turniere melden, dass sie Internet brauchen

Geprüft in Chrome mit nachgebauter Datenbank und am 29.12.2026 vom Nutzer auf dem iPhone mit echtem Firebase: installieren, anmelden, Match im Flugmodus, danach genau einmal in der Statistik. Die App soll auf iPhone und Android laufen, ein Test auf einem Android-Gerät steht noch aus.

## Fertig (Stufe 3, auf `main`)

- Statistikseite mit den Bereichen Übersicht, Scoring, Doppel und Spiele, Zeitraum (30 Tage, 12 Monate, Alle) und Modus-Menü
- Formkurve, Verteilung der Aufnahmen, Doppelquote, Checkout-Chancen, Bilanz gegen Gegner, Spiele zum Aufklappen mit allen Legs
- Nachfrage nach Fehlversuchen auf Doppel auch nach Checkout und Überwerfen, nur wenn welche möglich waren

Geprüft in Chrome (iPhone-Breite) mit nachgebauter Datenbank, Werte mit einer unabhängigen Rechnung verglichen. Am 29.12.2026 online mit echtem Firebase am PC und vom Nutzer auf dem iPhone geprüft. Android steht noch aus.

## Fertig (Stufe 4, Teil 1, auf `main`)

- Spielauswahl vor dem Match: X01, Around the Clock, Doppeltraining
- Training mit Rückgängig, Fortsetzen und Speichern ohne Internet
- Training im Modus-Menü der Statistik (Verlauf, Quote pro Feld) und unter „Spiele“

Geprüft in Chrome (iPhone-Breite) mit nachgebauter Datenbank. Am 29.12.2026 vom Nutzer auf dem iPhone mit echtem Firebase geprüft.

## Fertig (Stufe 4, Cricket, auf `main`)

- Cricket für 2 bis 4 Spieler mit eigenem Setup, Rückgängig, Fortsetzen, Revanche und Speichern ohne Internet
- Statistik: MPR, Siegquote, Treffer pro Zahl, Details unter „Spiele“

Geprüft in Chrome (iPhone-Breite) mit nachgebauter Datenbank, Regeln in 630 Zufallsmatches mit einer unabhängigen Rechnung verglichen. Mit echtem Firebase und auf dem Handy noch nicht geprüft.

## Fertig (Stufe 4, Cricket allein, auf `main`)

- Cricket ohne Mitspieler, mit eigenen Werten in der Statistik: wenigste Darts, Darts pro Leg, MPR

## Fertig (Stufe 4, Turnierspiele im Counter, auf `main`)

- „Spielen“ neben offenen Spielen in Liga, Gruppe, K.o. und Finaltag, Ergebnis und Weiterkommen von selbst, von Hand bleibt möglich
- Ergebnis wartet ohne Internet auf dem Gerät

Geprüft in Chrome (iPhone-Breite) mit nachgebauter Datenbank. Mit echtem Firebase und auf dem Handy noch nicht geprüft.

## Fertig (neues Aussehen, auf `main`)

- Schwarz & Gold mit Metallglanz auf allen Seiten, eigene Schrift, goldener Verlauf unter der Formkurve
- × im Menü ist wieder erreichbar, auf kleinen Handys bleibt die Zeile „… ist am Zug“ frei

Geprüft in Chrome (iPhone-, Tablet- und PC-Breite) mit nachgebauter Datenbank, alle Bedienelemente mit der Fassung davor verglichen. Vom Nutzer auf dem iPhone mit echtem Firebase geprüft. Android steht noch aus.

## Fertig (Änderungsliste, Paket 1, auf `main`)

- Sidebar schließt als Ganzes, ohne nachhängende Schrift
- Kein Verschieben der Seite beim schnellen Tippen, App füllt neuere iPhones bis zum oberen Rand
- Score am PC über Ziffernblock oder Zahlenreihe, Enter und Rücktaste
- Average pro Leg unter „Spiele“
- 701 mit eigenem besten Leg, Eintrag im Modus-Menü und eingestelltem DartBot

Geprüft in Chrome (sechs Handygrößen mit nachgestellten iPhone-Rändern) mit nachgebauter Datenbank, alle Bedienelemente mit der Fassung davor verglichen. Vom Nutzer auf dem iPhone (iOS 27.2.1) geprüft. Danach Kopfzeile wegen der Unschärfe tiefer gesetzt (3.6.1) und Flight beim Start beruhigt (3.6.2), beides vom Nutzer auf dem iPhone bestätigt.

## Fertig (Änderungsliste, Paket 2: 170, auf `main`)

- Trainingsspiel 170 für 1 bis 4 Spieler, Single oder Double Out, mit DartBot und eigener Übersicht in der Statistik
- Zeile „… ist am Zug“ klebt nicht mehr an den Karten, DartBot-Regler lässt sich wieder schieben (3.7.1, vom Nutzer auf dem iPhone geprüft)

Geprüft in Chrome (iPhone-Breite) mit nachgebauter Datenbank. Mit echtem Firebase und auf dem Handy noch nicht geprüft.

## Fertig (Änderungsliste, Paket 2: 121, auf `main`)

- Trainingsspiel 121 für 1 bis 4 Spieler ohne DartBot, mit Safehouse-Regel, Runden, Beenden mit Speichern und eigener Übersicht in der Statistik

Geprüft in Chrome (iPhone-Breite) mit nachgebauter Datenbank, Regeln in 900 Zufallsspielen mit einer unabhängigen Rechnung verglichen. Mit echtem Firebase und auf dem Handy noch nicht geprüft.

## Fertig (Änderungsliste, Paket 2: Bob's 27, auf `main`)

- Trainingsspiel Bob's 27 für 1 bis 4 Spieler ohne DartBot, mit den Modi „Einfach“ und „Schwierig“ und eigener Übersicht in der Statistik. Damit ist die Änderungsliste fertig
- Spielauswahl: größere Symbole, 170, 121 und 27 als Zahl im Kreis

Geprüft in Chrome (iPhone-Breite) mit nachgebauter Datenbank, Regeln in 1.000 Zufallsspielen mit einer unabhängigen Rechnung verglichen. Mit echtem Firebase und auf dem Handy noch nicht geprüft.

## Fertig (Stufe 4, DartBot für Cricket, auf `main`)

- DartBot als Gegner in Cricket, Stufen 1 bis 10, mit bis zu drei Menschen

Geprüft in Chrome (iPhone-Breite) mit nachgebauter Datenbank, Stärke mit 20.000 simulierten Legs je Stufe bestimmt. Mit echtem Firebase und auf dem Handy noch nicht geprüft.

## Fertig (Stufe 5, Freunde, auf `main`)

- Freunde mit Freundescode, Anfragen, Liste mit Average und Entfernen, offene Anfragen als Zahl im Menü

Geprüft in Chrome (iPhone-Breite) mit nachgebauter Datenbank und drei Konten. Die Regeln wurden dabei nachgerechnet, auch mit Angriffsversuchen. Mit echtem Firebase und auf dem Handy noch nicht geprüft.

## Fertig (Stufe 5, Match von zwei Geräten, auf `main`)

- Freund zum X01-Match einladen, annehmen, spielen mit gesperrter Eingabe, Rückgängig, Abbrechen, Revanche und Fortsetzen nach Verbindungsabbruch

Geprüft in Chrome (iPhone-Breite) mit nachgebauter Datenbank und zwei Geräten, dazu Zufallsmatches mit Verbindungsabbrüchen und nachgerechnete Regeln. Am 30.12.2026 vom Nutzer mit einem Freund auf zwei Handys mit echtem Firebase geprüft.

## Fertig (Tippen, Ansager und Match-Statistik, auf `main`)

- Match-Statistik wird oben nicht mehr abgeschnitten, „Verlassen“ ist dort ausgeblendet (3.12.2)
- Spieltasten reagieren sofort, OK und Rückgängig im Counter beim Loslassen, alle Knöpfe verzeihen leichtes Rutschen (3.13.0, 3.13.1)
- Ansager spricht nach der Rückkehr aus einer anderen App gleich bei der ersten Aufnahme (3.13.1)

Geprüft in Chrome mit nachgestellten Fingern und nachgebautem iPhone-Ton. Vom Nutzer auf dem iPhone mit echtem Firebase geprüft. Android und Tablet stehen noch aus.

## Fertig (einzelne Darts eingeben, auf `main`)

- Menü links neben dem Eingabefeld: Punkte oder Darts, Rückgängig sitzt jetzt neben OK

Geprüft in Chrome mit nachgebauter Datenbank, Regeln in 9.000 Zufallsfällen mit einer unabhängigen Rechnung verglichen. Vom Nutzer auf dem iPhone mit echtem Firebase geprüft. Android und Tablet stehen noch aus.

## Fertig (Texte und Hover-Effekt der Spielauswahl, auf `main`)

- Neue, kürzere Texte unter den Spielen, vom Nutzer ausgesucht
- Mit der Maus heben sich die Spiele wie die Kacheln im Dashboard, auf Touch-Geräten nicht

Geprüft in Chrome am PC und auf fünf Handy- und Tablet-Größen. Vom Nutzer online bestätigt.

## Fertig (neuer Name und neues Logo, 3.15.0, auf `main`)

- App heißt „Dartaris Pro“, neues Logo in allen Größen
- Projektname, öffentlicher Name und Name im Google-Anmeldefenster vom Nutzer in Firebase und Google Cloud geändert

Geprüft in Chrome auf fünf Bildschirmgrößen mit nachgebauter Datenbank, Symbol, Anmeldung und Statistiken über den neuen Link vom Nutzer auf dem iPhone mit echtem Firebase geprüft. Markenregister (TMview), Stores und Adressen am 30.12.2026 ohne Treffer für „Dartaris“, eine anwaltliche Prüfung fehlt.

## Fertig (Auto-Scoring mit eigenem Board, 3.16.0, auf `main`)

- Seite „Mein Board“ mit Kopplung per Code, Eingabe „Board“ im Match, Programm auf dem Raspberry Pi mit Autostart

Erkennung vom Nutzer am Board geprüft: 75 von 75 Darts richtig. App in Chrome mit nachgebauter Datenbank geprüft, dazu Pi und App zusammen mit gespeicherten echten Aufnahmen, Regeln für das Eintragen in 4.000 Zufallsabläufen mit einer unabhängigen Rechnung verglichen. Anmeldung des Pi und Regeln mit echtem Firebase geprüft, Kopplung und erstes Match am Board vom Nutzer mit echtem Firebase geprüft.

## Fertig (Board: große Felder, Doppel ohne Nachfrage, 3.17.0, auf `main`)

- Geworfene Darts und Summe groß statt der kleinen Dartscheibe, Fehlversuche auf Doppel zählt die App beim eigenen Board selbst

Geprüft in Chrome auf neun Bildschirmgrößen mit nachgebauter Datenbank, Doppel-Regel in 60.000 Zufallsfällen mit einer unabhängigen Rechnung verglichen. Am Board und auf dem iPhone noch nicht geprüft.

## Fertig (Eingabezeile einheitlich, 3.17.1, auf `main`)

- Rückgängig sitzt bei „Punkte“, „Darts“ und „Board“ links neben dem Menü, OK bleibt rechts. Die Zahl steht bei „Punkte“ und „Board“ genau in der Mitte der Zeile

Geprüft in Chrome auf neun Bildschirmgrößen mit nachgebauter Datenbank. Auf dem iPhone noch nicht geprüft.

## Fertig (Board-Statistik: Heatmap und Erkennung, 3.18.0, auf `main`)

- Neuer Bereich „Board“ in der Statistik mit Heatmap, Triple, Doppel, Daneben, häufigsten Feldern und der Karte „Erkennung“ mit allen korrigierten Würfen

Geprüft in Chrome auf sieben Bildschirmgrößen mit nachgebauter Datenbank, Auswertung in 400 Zufallslisten und Korrekturen in 3.000 Zufallsabläufen mit einer unabhängigen Rechnung verglichen. Am Board und auf dem iPhone noch nicht geprüft.

## Fertig (beendetes Match blieb mit dem Board liegen, 3.18.1, auf `main`)

- Nach einem Match mit der Eingabe „Board“ steht beim nächsten Start wieder „Spiel starten“, liegengebliebene Matches verschwinden von selbst

Geprüft in Chrome mit nachgebauter Datenbank, Fehler mit der Fassung davor nachgestellt. Auf dem iPhone noch nicht geprüft.

## Fertig (DartBot-Stufen neu eingestellt, 3.18.2, auf `main`)

- Der DartBot trifft in X01 jetzt im Match den angezeigten Average, vorher war er dort zu stark. Cricket und 170 sind unverändert

Alle 60 Werte mit je 4.000 simulierten Matches nachgemessen, Abweichung höchstens 0,3 Punkte. Cricket und 170 werfen bei gleichen Zufallszahlen genau wie vorher. Mit echten Matches noch nicht geprüft.

## Als Nächstes

Board-Statistik, zweiter Schritt (vom Nutzer als Vorschau gutgeheißen): Treffsicherheit rund um die T20 und Würfe auf Doppel, sobald genug Darts gesammelt sind.


Heimnetz des Pi: Er meldet jede Stunde gegen Viertel nach einen falschen Adresskonflikt und verliert dabei die IPv4-Route ins Heimnetz (Internet und Board laufen weiter, IPv6 auch). Abhilfe, vom Nutzer noch nicht ausgeführt: `sudo nmcli connection modify netplan-wlan0-WLAN-963064 ipv4.dad-timeout 0`, dann Neustart. Die anonyme Anmeldung in Firebase ist dafür eingeschaltet und muss es bleiben. Möglich wären danach Board-Eingabe für Cricket und Trainings, Cricket von zwei Geräten.

## Offene Fragen

- Fühlt sich der neue DartBot beim Spielen echt an, und passt das Tempo?

## Firebase-Regeln (Realtime Database)

Lese- und Schreibzugriff nur auf eigene Daten, Ausnahmen für Freunde. Vom Nutzer am 30.12.2026 veröffentlicht. Änderungen hier muss er selbst in der Firebase-Konsole eintragen.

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
    },
    "profiles": {
      "$uid": {
        ".read": "auth != null && (auth.uid === $uid || root.child('friends/' + auth.uid + '/' + $uid).exists())",
        ".write": "auth != null && auth.uid === $uid",
        "name": {
          ".read": "auth != null && (root.child('friend_requests/' + auth.uid + '/' + $uid).exists() || root.child('friend_requests/' + $uid + '/' + auth.uid).exists())",
          ".validate": "newData.isString() && newData.val().length <= 60"
        },
        "photo": {
          ".read": "auth != null && (root.child('friend_requests/' + auth.uid + '/' + $uid).exists() || root.child('friend_requests/' + $uid + '/' + auth.uid).exists())",
          ".validate": "newData.isString() && newData.val().length <= 100000"
        },
        "avg": { ".validate": "newData.isNumber()" },
        "code": { ".validate": "newData.isString() && newData.val().length === 6" },
        "$other": { ".validate": false }
      }
    },
    "friend_codes": {
      "$code": {
        ".read": "auth != null",
        ".write": "auth != null && !data.exists() && newData.val() === auth.uid",
        ".validate": "$code.matches(/^[A-Z2-9]{6}$/)"
      }
    },
    "friend_requests": {
      "$to": {
        ".read": "auth != null && auth.uid === $to",
        "$from": {
          ".write": "auth != null && ((!newData.exists() && (auth.uid === $to || auth.uid === $from)) || (newData.exists() && auth.uid === $from && $from !== $to))",
          ".validate": "newData.isNumber()"
        }
      }
    },
    "friends": {
      "$uid": {
        ".read": "auth != null && auth.uid === $uid",
        "$friend": {
          ".write": "auth != null && ((!newData.exists() && (auth.uid === $uid || auth.uid === $friend)) || (newData.exists() && ((auth.uid === $uid && root.child('friend_requests/' + $uid + '/' + $friend).exists()) || (auth.uid === $friend && root.child('friend_requests/' + $friend + '/' + $uid).exists()))))",
          ".validate": "newData.isNumber()"
        }
      }
    },
    "match_invites": {
      "$to": {
        ".read": "auth != null && auth.uid === $to",
        "$from": {
          ".write": "auth != null && ((!newData.exists() && (auth.uid === $to || auth.uid === $from)) || (newData.exists() && auth.uid === $from && root.child('friends/' + $to + '/' + $from).exists()))",
          ".validate": "newData.hasChildren(['id', 'name', 'setup', 'at'])",
          "id": { ".validate": "newData.isString() && newData.val().length <= 40" },
          "name": { ".validate": "newData.isString() && newData.val().length <= 60" },
          "setup": { ".validate": "newData.isString() && newData.val().length <= 40" },
          "at": { ".validate": "newData.isNumber()" },
          "$other": { ".validate": false }
        }
      }
    },
    "live_matches": {
      "$id": {
        ".read": "auth != null && (data.child('a').val() === auth.uid || data.child('b').val() === auth.uid)",
        ".write": "auth != null && ((!data.exists() && newData.child('a').val() === auth.uid && newData.child('status').val() === 'open' && root.child('friends/' + newData.child('b').val() + '/' + auth.uid).exists()) || ((data.child('a').val() === auth.uid || data.child('b').val() === auth.uid) && (!newData.exists() || (newData.child('a').val() === data.child('a').val() && newData.child('b').val() === data.child('b').val() && newData.child('setup').val() === data.child('setup').val()))))",
        ".validate": "newData.hasChildren(['a', 'b', 'setup', 'status'])",
        "a": { ".validate": "newData.isString()" },
        "b": { ".validate": "newData.isString()" },
        "setup": { ".validate": "newData.isString() && newData.val().length <= 40" },
        "status": { ".validate": "newData.val() === 'off' || (newData.val() === 'open' && (!data.exists() || data.val() === 'open')) || (newData.val() === 'on' && (data.val() === 'on' || (data.val() === 'open' && root.child('live_matches/' + $id + '/b').val() === auth.uid)))" },
        "log": { ".validate": "newData.isString() && newData.val().length <= 20000 && (newData.val() === '' || root.child('live_matches/' + $id + '/status').val() === 'on')" },
        "done": { "$role": { ".validate": "newData.isBoolean() && ($role === 'a' || $role === 'b')" } },
        "$other": { ".validate": false }
      }
    },
    "board_codes": {
      "$code": {
        ".read": "auth != null",
        ".write": "auth != null && (!data.exists() || data.val() === auth.uid) && (!newData.exists() || newData.val() === auth.uid)",
        ".validate": "$code.matches(/^[A-Z2-9]{6}$/)"
      }
    },
    "boards": {
      "$board": {
        "code": {
          ".read": "auth != null && auth.uid === $board",
          ".write": "auth != null && auth.uid === $board",
          ".validate": "newData.isString() && newData.val().length === 6"
        },
        "link": {
          ".read": "auth != null && (auth.uid === $board || data.child('owner').val() === auth.uid)",
          ".write": "auth != null && ((!data.exists() && newData.child('owner').val() === auth.uid && newData.child('code').isString() && newData.child('code').val() === root.child('boards/' + $board + '/code').val()) || (data.child('owner').val() === auth.uid && (!newData.exists() || (newData.child('owner').val() === auth.uid && newData.child('code').val() === data.child('code').val()))) || (auth.uid === $board && !newData.exists()))",
          ".validate": "newData.hasChildren(['owner', 'code'])",
          "owner": { ".validate": "newData.isString()" },
          "code": { ".validate": "newData.isString() && newData.val().length === 6" },
          "reset": { ".validate": "newData.isNumber()" },
          "$other": { ".validate": false }
        },
        "live": {
          ".read": "auth != null && (auth.uid === $board || root.child('boards/' + $board + '/link/owner').val() === auth.uid)",
          ".write": "auth != null && auth.uid === $board",
          ".validate": "newData.hasChildren(['visit', 'status', 'at'])",
          "visit": { ".validate": "newData.isNumber()" },
          "lastVisit": { ".validate": "newData.isNumber()" },
          "darts": { ".validate": "newData.isString() && newData.val().length <= 300" },
          "lastDarts": { ".validate": "newData.isString() && newData.val().length <= 300" },
          "status": { ".validate": "newData.isString() && newData.val().length <= 10" },
          "cams": { ".validate": "newData.isNumber()" },
          "at": { ".validate": "newData.isNumber()" },
          "$other": { ".validate": false }
        }
      }
    }
  }
}
```
