# SportsBay 🎳

Sportspiele im Browser, bei denen das **Handy der Controller** ist. Das erste Spiel ist **Bowling**.

- Das Spielbild läuft auf dem **Laptop/PC oder iPad** (im Browser).
- Jedes Handy (iPhone oder Android) scannt einen QR-Code und wird zum Controller. Eine App braucht man nicht.
- Bis zu 4 Spieler. Spieler ohne Handy spielen per Maus oder Finger direkt am Bildschirm.

## So wird gespielt

1. `index.html` auf dem Laptop/iPad öffnen. Es erscheinen ein QR-Code und ein Raumcode.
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

## Technik

| Teil | Datei |
| --- | --- |
| Bildschirm: Lobby, Spieler, Steuerung ohne Handy | `index.html`, `js/host.js`, `css/screen.css` |
| Handy-Controller | `controller.html`, `js/controller.js`, `css/controller.css` |
| Schwungerkennung (Gyroskop und Wischen) | `js/motion.js` |
| Verbindung Handy ↔ Bildschirm (WebRTC über PeerJS) | `js/net.js` |
| Bowling: Physik, 3D-Szene, Ablauf, Zählung | `js/bowling/physics.js`, `scene.js`, `game.js`, `score.js` |
| Sounds (synthetisch, keine Dateien) | `js/sound.js` |
| Bibliotheken (lokal eingebunden) | `lib/` – three.js, cannon-es, PeerJS, qrcode-generator |

- **Verbindung:** Der Bildschirm meldet sich beim kostenlosen PeerJS-Vermittlungsdienst unter einem Raumcode an.
  Das Handy verbindet sich darüber direkt (WebRTC) mit dem Bildschirm. Die Bewegungsdaten laufen danach direkt zwischen den Geräten.
- **Schwungerkennung:** Die erste deutliche Drehbewegung nach dem Drücken gilt als Ausholen. Die Geschwindigkeit beim Vorschwung ergibt die Kraft.
  Ab dem Drücken wird die Lage des Handys im Raum mitgerechnet (Gyroskop plus Schwerkraftrichtung aus `deviceorientation`).
  Der Schwung dreht um eine waagerechte Achse, daraus folgt die Schwungrichtung relativ zur Zeigerichtung beim Drücken.
  Die Drehung um die senkrechte Achse kurz vor dem Loslassen (Unterarm drehen) ergibt den Drall. Das klappt unabhängig davon, wie das Handy gehalten wird.
- **Achsen-Erkennung:** iOS und Android liefern `rotationRate` mit unterschiedlicher Achsenzuordnung. Bei jedem Schwung wird geprüft,
  welche Zuordnung zur gemessenen Schwerkraftrichtung passt. Die erkannte Zuordnung wird gespeichert und unter ⚙︎ → Sensor angezeigt.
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
