# Einrichten

Die App läuft wie Podboard: Sie liegt auf GitHub Pages (https://jenstcg.github.io/pokemon-sammlung/),
lässt sich in Chrome **installieren** und holt die Daten über das Script an deiner Tabelle.
Verbunden wird per QR-Code. Script-Adresse und Schlüssel stehen nur in der Tabelle und auf deinem Handy.

## 1. Script an der Tabelle aktualisieren
Am einfachsten lade ich das Script per `clasp` hoch (dafür brauche ich einmal die **Skript-ID**:
Apps-Script-Editor → Zahnrad „Projekteinstellungen“ → „Skript-ID“ kopieren).
Von Hand: Inhalt von `Code.gs` komplett in den Editor kopieren. Die alte Datei `index.html` im Editor löschen.

## 2. Als Web-App bereitstellen
1. **Bereitstellen → Neue Bereitstellung → Zahnrad → Web-App**.
2. **Ausführen als: Ich**, **Zugriff: Jeder** (nicht „Jeder mit Google-Konto“).
   Das ist nötig, damit die App ohne Google-Anmeldung auf die Daten kommt. Geschützt ist es durch den geheimen Schlüssel.
3. Bereitstellen und Zugriff erlauben.

## 3. Handy verbinden
1. Tabelle neu laden. Oben erscheint das Menü **Pokémon-App**.
2. **Pokémon-App → Einrichten / Verbindung anzeigen** → QR-Code erscheint.
3. Mit der Handy-Kamera scannen → die App öffnet sich in Chrome → **Verbinden** tippen.
4. Chrome-Menü **⋮ → App installieren** (oder „Zum Startbildschirm hinzufügen“ → **Installieren**).

## Bedienung
- **+ unten rechts** am Bild = habe ich (wird grün ✓). Nochmal tippen = fehlt wieder.
- **Bild antippen** = Kartenseite: große Karte in Farbe, Set, Seltenheit, Illustrator, Preis, Knopf „Habe ich“,
  Links zu Limitless und Cardmarket. Zurück mit ‹ oder der Zurück-Taste.
- Oben: Reihe, Alle/Fehlt/Habe ich, Sortierung. ⟳ = neu laden, ⚙︎ = Verbindung.
- Ohne Netz funktioniert die App weiter; Änderungen werden gespeichert, sobald wieder Netz da ist.

## Preise
Jede Nacht automatisch (wird beim ersten „Einrichten“ angelegt). Sofort: Menü **Pokémon-App → Preise jetzt aktualisieren**.

## Eigene Bilder
Bilder in den **Drive-Unterordner der Reihe** legen (Jens.TCG / Pokémon Sammlung / Morpeko usw.).
Der **Dateiname** sagt, welche Karte: `<Set Code> <Nummer>` wie in der Tabelle.

| Ordner | Dateiname | Karte |
|---|---|---|
| Einzelkarten | `G1.jpg` | Mistys Tränen |
| Einzelkarten | `G2.jpg` | Kogas Ninjatrick |
| Famieps | `CSV4C 158.jpg` | Famieps-ex |
| Morpeko | `SWSH 287.jpg`, `SWSH 288.jpg`, `SWSH 289.jpg`, `SWSH 290.jpg` | Morpeko V-UNION |
| Morpeko | `SHF SV44.jpg` | Morpeko (Glitzer-Tresor) |
| Zwieps | `M23 13.jpg` | Zwieps (McDonald's 2023) |

- Endung egal (.jpg, .png, .webp). Eigenes Reverse-Holo-Foto: `PAF 74 RH.jpg`. Ein eigenes Foto ersetzt auch ein TCGdex-Bild.
- **Freigabe:** jeden der fünf Unterordner einmal auf **„Jeder mit dem Link: Betrachter“** stellen
  (Rechtsklick → Freigeben → Allgemeiner Zugriff). Sonst kann die App die Fotos nicht anzeigen. Die Tabelle bleibt privat.
- Danach Menü **Pokémon-App → Eigene Bilder aus Drive übernehmen** (passiert sonst nachts automatisch).

## Neue Karten
Zeile unten anfügen. Mit TCGdex-ID in Spalte I (z. B. `sv05-155`) kommen Preis und Bild automatisch.
