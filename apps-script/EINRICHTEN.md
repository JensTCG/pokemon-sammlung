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
1. Tabelle neu laden. Oben erscheint das Menü **Magic-App**.
2. **Magic-App → Einrichten / Verbindung anzeigen** → QR-Code erscheint.
3. Mit der Handy-Kamera scannen → die App öffnet sich in Chrome → **Verbinden** tippen.
4. Chrome-Menü **⋮ → App installieren** (oder „Zum Startbildschirm hinzufügen“ → **Installieren**).

## Bedienung
- **Bild antippen** = Kartenseite: große Karte in Farbe, Set, Seltenheit, Illustrator, Preis, Besitz/Anzahl/Tausch, Kaufdaten, Preisverlauf und Link zu Cardmarket. Zurück mit ‹ oder der Zurück-Taste.
- Oben: Suche, Filter (Reihe, Alle/Fehlt/Habe ich/Tausch, Set, Sortierung, Spalten). + = von Hand suchen, Scan = Kamera, ⟳ = neu laden, ⚙︎ = Einstellungen.
- Ohne Netz funktioniert die App weiter; Änderungen werden gespeichert, sobald wieder Netz da ist.

## Preise
Jede Nacht automatisch (wird beim ersten „Einrichten“ angelegt). Sofort: Menü **Magic-App → Preise jetzt aktualisieren**.

## Eigene Bilder
Bilder in den **Drive-Unterordner des Blatts** legen (z. B. Jens.TCG / Karten Sammlung / Magic).
Der **Dateiname** sagt, welche Karte: `<Set Code> <Nummer>` wie in der Tabelle (z. B. `SLD 2144.jpg`, `NEO 58.png`).

- Endung egal (.jpg, .png, .webp). Eigenes Foil-Foto: `SLD 2144 FOIL.jpg`. Ein eigenes Foto ersetzt auch ein Scryfall-Bild.
- **Freigabe:** den Unterordner einmal auf **„Jeder mit dem Link: Betrachter“** stellen
  (Rechtsklick → Freigeben → Allgemeiner Zugriff). Sonst kann die App die Fotos nicht anzeigen. Die Tabelle bleibt privat.
- Danach Menü **Magic-App → Eigene Bilder aus Drive übernehmen** (passiert sonst nachts automatisch).

## Neue Karten
Am einfachsten per Scan oder `+` in der App. Steht die Karte schon in der Tabelle, wird „In Besitz“ gesetzt bzw. die Anzahl erhöht.

Von Hand: Zeile unten anfügen. Es reicht die Scryfall-ID in Spalte I (z. B. `sld/2144`), dann werden Releasedatum, Name, Preis, Cardmarket-Link und Bild automatisch von Scryfall ergänzt.

## Sortierung
Alle Kartenblätter werden automatisch sortiert: nach Releasedatum von alt nach neu, dann nach Name.
Das passiert nach jedem Hinzufügen, nachts, wenn du das Datum änderst, und über **Magic-App → Jetzt sortieren**.
