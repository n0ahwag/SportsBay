# SportsBay 🎳🏓🏀🎾🏐

Sportspiele im Browser, bei denen das **Handy der Controller** ist. Es gibt **Bowling**, **Tischtennis**, **Basketball**, **Tennis** und **Beachvolleyball**, alle lokal und online.

- Das Spielbild läuft auf dem **Laptop/PC oder iPad** (im Browser).
- Jedes Handy (iPhone oder Android) scannt einen QR-Code und wird zum Controller. Eine App braucht man nicht.
- **Lokal:** bis zu 4 Spieler vor einem Bildschirm. Spieler ohne Handy spielen per Maus oder Finger direkt am Bildschirm.
- **Online:** bis zu 8 Spieler an mehreren Orten. Jeder Ort hat einen Bildschirm mit bis zu 4 Handys.
- Konto: als Gast ohne Anmeldung oder freiwillig mit Google.

## So wird gespielt

1. `index.html` auf dem Laptop/iPad öffnen und **Lokal spielen** wählen. Es erscheinen ein QR-Code und ein Raumcode.
2. Den QR-Code mit der Handy-Kamera scannen, den Namen eingeben und auf **Los geht's** tippen.
   Auf dem iPhone fragt Safari, ob die Seite Bewegungen nutzen darf: **Erlauben**.
3. Im Probeschwung die Steuerung ausprobieren, dann **Spiel starten**.
4. Bowlen:
   - **Position / Richtung** mit den Pfeiltasten auf dem Handy einstellen.
   - Mit dem Handy **zum Bildschirm zeigen** und den großen **HALTEN**-Knopf drücken. Diese Richtung gilt als „geradeaus“.
   - Ausholen, nach vorne schwingen und dabei **loslassen**.
   - Schneller schwingen = schnellere Kugel.
   - **Schräg schwingen = schräger Wurf.** Schon wenige Grad schief führen in die Rinne, gerade schwingen ist also wichtig.
   - **Unterarm beim Loslassen drehen wie einen Türknauf** = Drall (Kurve). Gegen den Uhrzeigersinn = Kurve nach links.
   - Halte das Handy gut fest!

Ohne Handy (am Bildschirm): Maus oder Finger drücken, nach unten ziehen (ausholen), nach oben schnippen, loslassen.
Schräg schnippen = schräger Wurf, ein Bogen am Ende = Drall.
Mit den Pfeiltasten links/rechts verschiebst du die Position, mit A/D änderst du die Richtung.

**Empfindlichkeit** (in der Lobby am Handy oder in ⚙︎, für Maus-Spieler am Bildschirm):
- *Unempfindlich*: kleine Abweichungen werden verziehen, schiefe Würfe lenken nur leicht ab.
- *Empfindlich*: der Standard.
- *Sehr empfindlich*: jedes Grad zählt, schon wenige Grad schief führen in die Rinne.

Falls die Kurve in die falsche Richtung geht: am Handy ⚙︎ → **Drall-Richtung umkehren**.

**Handy als Fernbedienung:** Schon auf dem Startbildschirm unten auf **Handy verbinden** tippen (oder den Raumcode
eingeben). Außerhalb des Spiels zeigt das Handy ein Steuerkreuz mit **A** (Auswählen) und **B** (Zurück); die Auswahl
am Bildschirm ist gelb umrandet. Am Laptop gehen auch Pfeiltasten, Enter und Esc.

Alle Spiele laufen in der **Ich-Perspektive** (First Person): Du siehst Bahn, Tisch, Korb oder Platz aus den Augen deiner Figur,
beim Tischtennis und Tennis mit deinem Schläger im Bild, beim Basketball und Volleyball mit deinen Händen am Ball.
Spielen beim Tischtennis oder Tennis zwei an einem Bildschirm, zeigt eine Kamera von schräg oben beide Spieler,
beim Volleyball eine Fernsehkamera von der Seite.

**Grafik:** Bowlinghalle, Strand, Spielfiguren und Lichtstimmung sind im verspielten Stil, aber mit hoher Auflösung,
weichen Schatten, Umgebungslicht und Kantenglättung. Die Qualität passt sich automatisch dem Gerät an
(Optionen → **Grafik**: Auto, Hoch, Mittel, Niedrig; zum Testen auch per Adresse `?q=high`, `?q=medium` oder `?q=low`).

## Tischtennis

1. In **Lokal spielen** oben die Kachel **Tischtennis** wählen.
2. Jeder Spieler wählt am Handy **Rechtshänder** oder **Linkshänder**. Das ist wichtig, weil davon abhängt, welche Seite Vorhand ist.
   Spieler ohne Handy stellen ihre Hand am Bildschirm in der Spielerliste um.
3. Allein spielst du gegen den Computer (Leicht, Mittel, Schwer), zu zweit gegeneinander. Gespielt wird bis 5, 11 oder 21 mit 2 Punkten Vorsprung.
   Aufschlag wechselt alle 2 Punkte, ab 10:10 nach jedem Punkt.
4. Spielen:
   - Das Handy wie einen Schläger halten. **Kein Knopf nötig:** Jede schnelle Schwungbewegung ist ein Schlag.
   - Deine Figur läuft von selbst zum Ball. Du entscheidest, **wann**, **mit welcher Seite** und **wie fest** du schlägst.
   - Ball kommt auf deine Vorhand-Seite (Rechtshänder: rechts): **Vorhand**, also quer vor den Körper schwingen.
     Ball kommt auf die andere Seite: **Rückhand**, mit dem Handrücken voran nach außen schwingen.
   - Falsche Seite oder schlechtes Timing = **komisch getroffen**: Der Ball fliegt hoch (eine Chance für den Gegner) oder ins Aus.
   - **Leicht** schwingen = kurzer Schupf, **mittel** = sicherer Konter, **fest** mit gutem Timing = **Angriff**.
     Kommt ein hoher Ball, gibt **fest** einen **Schmetterball**, der kaum zurückkommt.
   - **Früh** geschlagen geht der Ball diagonal, **spät** geschlagen eher gerade (longline). Wer zu früh schwingt, darf nochmal.
   - Der Ball leuchtet auf, wenn er schlagbereit ist (grün = genau jetzt).
   - Jeder Ballwechsel beginnt **langsam** (gut 55 % Tempo) und wird mit jedem Schlag schneller, bis zum vollen Tempo.
   - **Schmetterball-Chance:** Kommt ein hoher Ball, erscheint ein **lila Ring** um den Ball und das Spiel läuft kurz in **Zeitlupe**. Jetzt fest schlagen.
5. **Online:** Beim Erstellen der Lobby die Kachel **Tischtennis** wählen. Es spielen genau 2 Spieler (an zwei Bildschirmen oder beide an einem).
   Jeder sieht das Spiel aus den Augen seines Spielers.
6. Erkennt das Handy Vorhand und Rückhand vertauscht: ⚙︎ → **Vorhand und Rückhand vertauscht erkannt**.

Ohne Handy: am Bildschirm schnell **seitlich wischen**. Die Richtung bestimmt Vorhand oder Rückhand, das Tempo die Kraft.
Tasten: erster Spieler ohne Handy **F** = Vorhand, **D** = Rückhand; zweiter **J** = Vorhand, **K** = Rückhand; mit **Shift** fester.

## Basketball

1. In **Lokal spielen** die Kachel **Basketball** wählen (1–4 Spieler, online bis 8).
2. Geworfen wird von **5 Positionen** rund um den Korb, von jeder Position **5 Bälle**. Jeder Treffer zählt einen Punkt, also höchstens 25.
   Bei mehreren Spielern wirft erst jeder seine 5 Bälle von Position 1, dann geht es zu Position 2 usw.
3. Werfen mit dem Handy: **HALTEN**-Knopf drücken, Hand mit dem Handy nach hinten **anwinkeln**, dann **nach vorne-oben schnippen** und dabei loslassen.
   Die Kraft entscheidet über die Weite; nach jedem Wurf zeigt das Handy, ob er zu schwach oder zu stark war und welche Kraft ungefähr passt.
4. **Swish** = Treffer, ohne den Ring zu berühren. **5 von 5** von einer Position gibt Extra-XP.
5. Ohne Handy: Maustaste oder Leertaste gedrückt halten und loslassen, wenn die Kraftanzeige im grünen Bereich ist.

## Tennis

1. In **Lokal spielen** die Kachel **Tennis** wählen. Allein spielst du gegen den Computer (Leicht, Mittel, Schwer), zu zweit gegeneinander.
2. Matchlänge: **1 Spiel**, **Best of 3** oder **Best of 5** (gewonnene Spiele). Gezählt wird wie im echten Tennis: 15, 30, 40, Einstand, Vorteil.
   Der Aufschlag wechselt nach jedem Spiel, es gibt einen zweiten Aufschlag, ins Netz oder ins Aus = Fehler.
3. **Aufschlag:** einmal schwingen wirft den Ball hoch (die Kamera schaut ihm nach), nochmal schwingen, wenn er **ganz oben** ist.
   Gutes Timing = schneller Aufschlag nah an die Linien. Wer den Ball verpasst, fängt ihn und wirft neu hoch.
4. **Ballwechsel:** wie beim Tischtennis. Deine Figur läuft selbst zum Ball, du schlägst **Vorhand** oder **Rückhand** zur richtigen Zeit.
   Fest mit gutem Timing = Power-Schlag, leicht = Slice. Früh geschlagen geht der Ball cross, spät longline. Der Ballwechsel wird mit jedem Schlag schneller.
   Hohe Bälle zeigen einen **lila Ring** mit kurzer **Zeitlupe**: jetzt fest schlagen für einen **Schmetterball**.
5. **Online:** genau 2 Spieler an zwei Bildschirmen (oder beide an einem), immer Best of 3.
6. Ohne Handy: seitlich wischen oder Tasten wie beim Tischtennis (**F**/**D** bzw. **J**/**K**, mit **Shift** fester).

## Beachvolleyball

1. In **Lokal spielen** die Kachel **Volleyball** wählen. Gespielt wird 2 gegen 2 im Sand: Du hast einen **Computer-Partner**.
   Allein spielt ihr gegen ein Computer-Team (Leicht, Mittel, Schwer), zu zweit hat jeder einen Partner und ihr spielt gegeneinander.
2. Gezählt wird mit **Rally-Punkten**: Jeder Ballwechsel gibt einen Punkt, ein Satz geht bis **7**, **15** oder **21** mit 2 Punkten Vorsprung.
   Wer den Punkt macht, schlägt auf; im Team wechseln sich beide beim Aufschlag ab.
3. **Aufschlag:** einmal schwingen wirft den Ball hoch, nochmal schwingen, wenn er oben ist (Sprungaufschlag).
   Gutes Timing = Aufschlag nah an die Linien, fester = schneller; zu fest geht leichter ins Aus.
4. **Ballwechsel:** Deine Figur läuft von selbst zum Ball, du bestimmst den **Moment**. Wer annimmt, greift auch an:
   **Annahme/Abwehr** (Bagger) → dein Partner spielt zu (**Pritschen**) → du springst zum **Angriff**.
   Kommt der Partner nicht dran, spielst du selbst zu. Der Partner blockt am Netz, du wehrst hinten ab, notfalls mit Hechtbagger.
5. **Angriff:** fest schwingen = Angriffsschlag, locker = **Lob** über den Block. Gute Zuspiele zeigen einen **lila Ring** mit **Zeitlupe**:
   jetzt fest schlagen für einen **Schmetterball**.
6. **Online:** genau 2 Spieler an zwei Bildschirmen (oder beide an einem), jeder mit seinem Computer-Partner. Den Satz bis 7, 15 oder 21 wählt der Gastgeber.
7. Ohne Handy: wischen (schnell = fest, langsam = Lob) oder Tasten **F** bzw. **J** (mit **Shift** fester), **D** bzw. **K** für den Lob.

## Online spielen

1. Jeder Ort öffnet SportsBay auf seinem Bildschirm und wählt **Online spielen**.
2. Einer erstellt eine Lobby (öffentlich oder privat, 10 oder 5 Frames, 2–8 Spieler) und verschickt den **Lobby-Code**
   oder über **Einladen** einen Link. Öffentliche Lobbys erscheinen bei allen in der Liste **Offene Lobbys**.
3. Die anderen treten per Liste, Code oder Link bei.
4. An jedem Bildschirm verbinden sich die Handys über den QR-Code im Bereich **Dein Bildschirm** (wie lokal).
5. Der Gastgeber startet. Wer dran ist, wirft an seinem eigenen Bildschirm, alle anderen sehen den Wurf live.

Verlässt der Gastgeber die Lobby, übernimmt automatisch der nächste Bildschirm. Verlässt ein Bildschirm ein laufendes Spiel,
werden seine Spieler übersprungen.

## Profil, Level und Ranked

- **Profil:** oben rechts. Benutzername, Profilfarbe und (mit Google) Profilbild lassen sich ändern. Dazu eine Statistik.
- **XP und Level:** Jedes beendete Spiel bringt XP (Spiel beendet, Strikes, Spares, Punkte, Sieg, +50 % in Ranked).
  Die XP bekommt der Spieler mit dem Stern **Dein Profil** – an einem Bildschirm mit mehreren Spielern lässt sich das per
  **Das bin ich** umstellen.
- **Tagesaufgaben:** Jeden Tag drei neue Aufgaben (für alle gleich, z. B. „Wirf 3 Strikes“), jede mit eigenen XP,
  alle drei zusammen geben +100 XP Tagesbonus. Anzeige auf der Startseite und nach dem Spiel. Liste: `QUESTS` in `js/progress.js`.
- **Belohnungen:** Neue Kugeln (Ozean, Flamme, Galaxie, Eis, Gold, Neon, Regenbogen, Champion), Ranked ab Level 3 und
  neue Spiele, sobald es sie gibt. Die Liste steht in `js/progress.js` (`UNLOCKS`).
- **Ranked:** Beim Erstellen einer Online-Lobby **Ranked** wählen (Google-Konto und Level 3 nötig). Immer 10 Frames,
  ein Spieler pro Bildschirm. Wertung nach Elo (Start 1000), Ränge Bronze bis Champion, **Bestenliste** auf der Startseite.
  Jeder künftige Spielmodus bekommt seine eigene Wertung (`RANKED_MODES`).

Ohne eigenen Server (in Firebase kostenpflichtig) schreibt jeder Bildschirm seine Werte selbst. Die Sicherheitsregeln
begrenzen das (nur eigenes Profil, XP nur steigend und höchstens +600 pro Schreibvorgang, Wertung höchstens ±150 pro Spiel,
Bestenliste muss zum Profil passen, Ranked nur mit Google-Konto). Wer es darauf anlegt, kann trotzdem schummeln.

## Technik

| Teil | Datei |
| --- | --- |
| Bildschirm: Start, Lobbys, Spieler, Steuerung ohne Handy | `index.html`, `js/app.js`, `css/screen.css` |
| Online: Anmeldung, Lobbys, Direktverbindung zwischen Bildschirmen | `js/online/fb.js`, `session.js`, `mesh.js`, `config.js` |
| Sicherheitsregeln der Datenbank | `database.rules.json` |
| Handy-Controller | `controller.html`, `js/controller.js`, `css/controller.css` |
| Schwungerkennung (Gyroskop und Wischen) | `js/motion.js` |
| Verbindung Handy ↔ Bildschirm (WebRTC über PeerJS) | `js/net.js` |
| Bowling: Physik, 3D-Szene, Ablauf, Zählung | `js/bowling/physics.js`, `scene.js`, `game.js`, `score.js` |
| Tischtennis: Ballflug, 3D-Szene am Strand, Ablauf, CPU-Gegner | `js/pingpong/sim.js`, `scene.js`, `game.js` |
| Basketball: Wurfphysik, Strandplatz, Ablauf | `js/basketball/sim.js`, `scene.js`, `game.js` |
| Tennis: Ballflug mit Luftwiderstand, Platz mit Tribünen, Zählung, CPU-Gegner | `js/tennis/sim.js`, `scene.js`, `game.js` |
| Beachvolleyball: Ballflug, Sandplatz mit Netz und Tribünen, Spielzüge, Block, CPU-Partner und -Team | `js/volleyball/sim.js`, `scene.js`, `game.js` |
| Grafik: Renderer mit Qualitätsstufen, Spielfiguren, Strand | `js/gfx/core.js`, `avatar.js`, `outdoor.js` |
| Sounds (synthetisch, keine Dateien) | `js/sound.js` |
| Bibliotheken (lokal eingebunden) | `lib/` – three.js, cannon-es, PeerJS, qrcode-generator, Firebase (gebündelt) |

- **Verbindung:** Der Bildschirm meldet sich beim kostenlosen PeerJS-Vermittlungsdienst unter einem Raumcode an.
  Das Handy verbindet sich darüber direkt (WebRTC) mit dem Bildschirm. Die Bewegungsdaten laufen danach direkt zwischen den Geräten.
- **Schwungerkennung:** Die erste deutliche Drehbewegung nach dem Drücken gilt als Ausholen. Die Geschwindigkeit beim Vorschwung ergibt die Kraft.
  Ab dem Drücken wird die Lage des Handys im Raum mitgerechnet (Gyroskop plus Schwerkraftrichtung aus `deviceorientation`).
  Der Schwung dreht um eine waagerechte Achse, daraus folgt die Schwungrichtung relativ zur Zeigerichtung beim Drücken.
  Die Drehung um die senkrechte Achse kurz vor dem Loslassen (Unterarm drehen) ergibt den Drall. Das klappt unabhängig davon, wie das Handy gehalten wird.
- **Tischtennis-Schläge:** `PaddleSwing` in `js/motion.js` erkennt einen Schlag, sobald das Handy schneller als ca. 260 °/s dreht.
  Die Drehung um die senkrechte Achse (Schwerkraftrichtung, während des Schlags mit dem Gyroskop mitgedreht) ergibt die Seite:
  gegen den Uhrzeigersinn = Vorhand bei Rechtshändern, Rückhand bei Linkshändern. Die höchste Drehgeschwindigkeit ergibt die Kraft.
  Der Bildschirm vergleicht den Zeitpunkt (mit Ausgleich für die Funkverzögerung) mit dem idealen Treffmoment.
- **Tischtennis, Tennis und Volleyball online:** Die Ballphysik ist so gebaut, dass jeder Bildschirm aus einem Schlag (Position, Tempo, Drall) dieselbe Flugbahn berechnet.
  Übertragen werden deshalb nur Schläge und Punkte: per Direktverbindung und zusätzlich zuverlässig in Firebase (`game/ev`), doppelt Ankommendes wird ignoriert.
  Ein empfangener Schlag wird um die gemessene Laufzeit vorgespult. Das Timing des eigenen Schlags wird am eigenen Bildschirm bewertet,
  also ohne Verzögerung. Über einen Punkt entscheidet der Bildschirm des Spielers, der den Ball zurückspielen müsste.
  Beim Tennis kommen Hochwurf, Fangen und Schiedsrichter-Entscheidungen (Punkt, Fehler, Spielstand) als eigene Ereignisse dazu.
  Beim Volleyball steuert jeder Bildschirm sein Team (Spieler und Computer-Partner); Ballkontakte samt Block werden genauso übertragen.
- **Grafik:** Ein gemeinsamer three.js-Renderer (`js/gfx/core.js`) für alle Spiele: physikalisch basierte Materialien, Umgebungslicht aus der Szene,
  weiche Schatten, Ambient Occlusion (GTAO), Bloom, Kantenglättung und eine Farbabstimmung zum Schluss.
  Läuft ein Gerät zu langsam, schaltet die automatische Stufe herunter (Hoch → Mittel → Niedrig).
- **Achsen-Erkennung:** iOS und Android liefern `rotationRate` mit unterschiedlicher Achsenzuordnung. Bei jedem Schwung wird geprüft,
  welche Zuordnung zur gemessenen Schwerkraftrichtung passt. Die erkannte Zuordnung wird gespeichert und unter ⚙︎ → Sensor angezeigt.
- **Online:** Firebase Realtime Database verwaltet Lobbys, Anwesenheit (verschwindet automatisch bei Verbindungsabbruch)
  und Spielstand. Die Physik rechnet nur der Bildschirm des Werfers. Er schickt das Live-Bild (Kugel und Pins, ca. 30-mal pro Sekunde)
  direkt per WebRTC an die anderen Bildschirme; klappt keine Direktverbindung, läuft es mit 10 Bildern pro Sekunde über Firebase.
  Das Ergebnis jedes Wurfs (Pins und Endlage) wird zuverlässig in Firebase gespeichert. Alle Bildschirme zählen damit gleich weiter.
- **Vorbereitet für die Kamera:** Die Spiele bekommen fertige Ereignisse (Ausholen, Armwinkel, Wurf mit Kraft und Drall)
  statt roher Sensordaten. Kamera-Tracking kann später als weitere Eingabequelle dazukommen.

## Online stellen (nötig fürs iPhone)

iPhones geben Bewegungssensoren nur auf **HTTPS**-Seiten frei. Am einfachsten geht das mit GitHub Pages:
Repository → Settings → Pages → „Deploy from a branch“ → Branch `main`, Ordner `/ (root)`.
Danach ist das Spiel unter `https://<name>.github.io/<repo>/` erreichbar.

## Lokal testen

```bash
python3 -m http.server 8080
```

Dann `http://localhost:8080` öffnen. Am Laptop funktioniert das so. Ein Handy im selben WLAN erreicht die Seite zwar, aber ohne HTTPS gibt es auf dem Handy nur die Wisch-Steuerung.

Für Tests ohne Internet kann ein eigener PeerJS-Server angegeben werden: `index.html?ph=localhost&pp=9000&ps=0`.
Der QR-Code gibt diese Einstellung automatisch an das Handy weiter.

Online-Modus lokal testen (mit dem Firebase-Emulator statt dem echten Projekt): `index.html?emu=1`, dazu
`firebase emulators:start --only auth,database` mit Auth auf Port 9099 und Database auf Port 9010.

## Firebase einrichten

Das Projekt ist in `js/online/config.js` eingetragen. In der Firebase-Konsole muss einmalig eingestellt sein:

1. **Authentication → Anmeldemethode:** „Anonym“ und „Google“ eingeschaltet.
2. **Authentication → Einstellungen → Autorisierte Domains:** die GitHub-Pages-Domain (z. B. `n0ahwag.github.io`).
3. **Realtime Database → Regeln:** den Inhalt von `database.rules.json` einfügen und **Veröffentlichen**.
