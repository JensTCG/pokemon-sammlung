// Sammlung (Pokémon + Magic): Preise von TCGdex bzw. Scryfall (Cardmarket-Trend in EUR) + private Web-App.
// Spalten je Blatt: A In Besitz | B Releasedatum | C Name | D Set Code | E Kartennummer
//                   F Reverse Holo (Magic: Foil) | G Aktueller Preis | H Cardmarket-Link
//                   I TCGdex-ID (Magic: Scryfall "<set>/<nummer>", z. B. neo/123) | J Bild
//                   K Kaufdatum | L Kaufpreis (trägt der Nutzer über die App ein; „unbekannt“ = habe ich, Preis weiß ich nicht)
//                   M Signiert | N Gealtert (Ja/leer, über die App; v. a. Magic: von Hand unterschrieben bzw. bemalt/verändert)
//                   O Anzahl (Zahl ≥ 1 wenn im Besitz, sonst leer) | P Tausch (Anzahl zum Tauschen, sonst leer)

//                   Pokémon-Blatt: davor Spalte A „Kategorie“ (Einzelkarten, Hundekarten, Jens, Morpeko), alles andere eine Spalte weiter rechts.

// Kartenblätter = alle außer diesen; Blätter, deren Name mit „Magic“ beginnt, holen Preise/Bilder von Scryfall.
// So kann Jens Blätter umbenennen oder neue anlegen, ohne dass das Script geändert werden muss.
const KEINE_KARTEN = ['Dashboard', 'Preisverlauf'];
const blaetter_ = () => SpreadsheetApp.getActive().getSheets().map(s => s.getName()).filter(n => KEINE_KARTEN.indexOf(n) < 0);
// Blatt mit „Kategorie“ in A1: jede Kategorie ist in der App eine eigene Reihe, alle anderen Spalten rücken um 1.
const versatz_ = sh => String(sh.getRange(1, 1).getValue()).trim() === 'Kategorie' ? 1 : 0;
const KATEGORIEN = ['Einzelkarten', 'Hundekarten', 'Jens', 'Morpeko'];
const NEUE_KARTEN = 'Einzelkarten'; // hierhin kommt eine neue Karte, wenn die App nichts anderes sagt
// Die App kennt nur „Reihen“: Magic-Blätter heißen wie das Blatt, Pokémon-Reihen sind Kategorien im Blatt mit Kategorie-Spalte.
function blattFuer_(reihe) {
  const ss = SpreadsheetApp.getActive();
  if (blaetter_().indexOf(reihe) >= 0) return ss.getSheetByName(reihe);
  const name = blaetter_().find(n => versatz_(ss.getSheetByName(n)));
  if (!name || !String(reihe || '').trim()) throw new Error('Unbekannte Reihe');
  return ss.getSheetByName(name);
}
const API = 'https://api.tcgdex.net/v2/de/cards/';
const SCRYFALL = 'https://api.scryfall.com/cards/';
const istMagic_ = name => /^magic/i.test(String(name).trim());
// Karten-ID aus Spalte I; bei Magic notfalls aus Set Code + Nummer (D/E), z. B. "sld/2144"
const kartenId_ = (r, magic) => String(r[8]).trim() || (magic && r[3] && r[4] !== '' ? String(r[3]).trim().toLowerCase() + '/' + String(r[4]).trim() : '');

// ---------- Preise ----------

function updatePrices() {
  const ss = SpreadsheetApp.getActive();
  const props = PropertiesService.getScriptProperties();
  const heute = {}; // "<TCGdex-ID>|<RH 0/1>" -> Preis, für den Preisverlauf
  // Google bricht ein Script nach 6 Min. ab; ab 4,5 Min. keine Preise mehr holen (Rest behält den alten Preis), damit Verlauf und Sortieren noch laufen
  const schluss = Date.now() + 4.5 * 60e3;
  // Bei großen Sammlungen rotieren: dort weitermachen, wo der letzte Lauf wegen Zeitlimit gestoppt hat
  let liste = blaetter_();
  const startBlatt = props.getProperty('PRICE_START_SHEET');
  const startIdx = startBlatt ? liste.indexOf(startBlatt) : -1;
  if (startIdx > 0) liste = liste.slice(startIdx).concat(liste.slice(0, startIdx));
  let abgebrochenBei = '';
  liste.forEach(name => {
    if (Date.now() > schluss) { if (!abgebrochenBei) abgebrochenBei = name; return; }
    const sh = ss.getSheetByName(name);
    const n = sh.getLastRow() - 1;
    if (n < 1) return;
    const magic = istMagic_(name), o = versatz_(sh);
    const rows = sh.getRange(2, 1 + o, n, 10).getValues();
    const id = r => kartenId_(r, magic);
    const ids = [...new Set(rows.map(id).filter(Boolean))];
    const cards = fetchCards(ids, magic, schluss);
    if (Date.now() > schluss && !abgebrochenBei) abgebrochenBei = name;
    const prices = rows.map(r => {
      const c = cards[id(r)];
      const pm = c && c.pricing && c.pricing.cardmarket;
      const p = magic ? (c ? scryPrice(c, r[5]) : null) : pm ? pickPrice(pm, r[5]) : null;
      if (p != null) heute[id(r) + '|' + (r[5] === 'Ja' ? 1 : 0)] = p;
      return [p == null ? r[6] : p]; // kein neuer Preis -> alten behalten
    });
    sh.getRange(2, 7 + o, n, 1).setValues(prices);
    // leere Bild-Zellen mit dem TCGdex-/Scryfall-Bild füllen, eigene Links bleiben unangetastet
    const imgs = rows.map(r => {
      const c = cards[id(r)];
      const bild = c && (magic ? scryImg(c) : c.image && c.image + '/high.webp');
      return [!r[9] && bild ? bild : r[9]];
    });
    sh.getRange(2, 10 + o, n, 1).setValues(imgs);
    // Magic: leere Felder (Erschienen, Name, Cardmarket-Link) von Scryfall füllen – Spalte I reicht zum Anlegen.
    if (magic) {
      const card = r => cards[id(r)];
      sh.getRange(2, 2 + o, n, 2).setValues(rows.map(r => {
        const c = card(r);
        return [!r[1] && c && c.released_at ? new Date(c.released_at + 'T12:00:00') : r[1], !r[2] && c ? c.name : r[2]];
      }));
      sh.getRange(2, 8 + o, n, 1).setValues(rows.map(r => {
        const c = card(r);
        return [!r[7] && c && c.purchase_uris && c.purchase_uris.cardmarket ? cmMagicLink(c.purchase_uris.cardmarket) : r[7]];
      }));
    }
  });
  if (abgebrochenBei) props.setProperty('PRICE_START_SHEET', abgebrochenBei);
  else props.deleteProperty('PRICE_START_SHEET');
  speichereVerlauf_(heute);
  leereVerlaufCache_();
  ordnen();
  try { linkDriveImages(); } catch (e) { Logger.log('Drive-Bilder übersprungen: ' + e.message); }
}

// ---------- Preisverlauf ----------
// Blatt „Preisverlauf“: jede Nacht eine Zeile je Karte (Datum | TCGdex-ID | Reverse Holo | Preis).
// TCGdex liefert keinen Verlauf, darum sammeln wir ihn selbst – er wächst ab dem ersten Lauf.
// Damit das Blatt kurz bleibt: die letzten 14 Tage täglich (für 1W), älter nur noch montags (1 Punkt pro Woche).
const VERLAUF = 'Preisverlauf';
const tag_ = d => d instanceof Date ? Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyy-MM-dd') : String(d);

function speichereVerlauf_(heute) {
  const ss = SpreadsheetApp.getActive();
  const sh = ss.getSheetByName(VERLAUF) || ss.insertSheet(VERLAUF).appendRow(['Datum', 'TCGdex-ID', 'Reverse Holo', 'Preis']);
  const datum = tag_(new Date());
  const letzte = sh.getLastRow();
  if (letzte > 1 && tag_(sh.getRange(letzte, 1).getValue()) === datum) return; // heute schon gespeichert
  const zeilen = Object.keys(heute).map(k => { const [id, rh] = k.split('|'); return [datum, id, rh === '1' ? 'Ja' : '', heute[k]]; });
  if (!zeilen.length) return;
  sh.getRange(letzte + 1, 1, zeilen.length, 3).setNumberFormat('@'); // Datum/ID als Text, sonst macht Google ein deutsches Datum daraus
  sh.getRange(letzte + 1, 1, zeilen.length, 4).setValues(zeilen);
  ausduennen_(sh);
}

const behalten_ = (datum, grenze) => datum >= grenze || new Date(datum + 'T12:00:00Z').getUTCDay() === 1;

function ausduennen_(sh) {
  const n = sh.getLastRow() - 1;
  if (n < 1) return;
  const grenze = tag_(new Date(Date.now() - 14 * 864e5));
  const alle = sh.getRange(2, 1, n, 4).getValues();
  const rest = alle.filter(r => behalten_(tag_(r[0]), grenze));
  if (rest.length === alle.length) return;
  sh.getRange(2, 1, n, 4).clearContent();
  if (rest.length) sh.getRange(2, 1, rest.length, 4).setValues(rest);
}

function leereVerlaufCache_() {
  try { CacheService.getScriptCache().remove('portfolio_v2'); } catch (_) {}
}

// Verlauf einer einzelnen Karte: nutzt Cache (6 Std.) und ab 5000 Zeilen TextFinder statt Voll-Scan.
function getVerlauf(id, rh) {
  id = String(id).trim().toLowerCase();
  const cacheKey = 'v1|' + id + '|' + (rh ? 1 : 0);
  try {
    const cached = CacheService.getScriptCache().get(cacheKey);
    if (cached) return JSON.parse(cached);
  } catch (_) {}
  const sh = SpreadsheetApp.getActive().getSheetByName(VERLAUF);
  if (!sh || sh.getLastRow() < 2) return [];
  const n = sh.getLastRow() - 1;
  let punkte;
  if (n > 5000) {
    const hits = sh.getRange(2, 2, n, 1).createTextFinder(id).matchEntireCell(true).matchCase(false).findAll();
    punkte = hits.map(cell => sh.getRange(cell.getRow(), 1, 1, 4).getValues()[0])
      .filter(r => (r[2] === 'Ja') === rh && typeof r[3] === 'number')
      .map(r => [tag_(r[0]), r[3]]);
  } else {
    punkte = sh.getRange(2, 1, n, 4).getValues()
      .filter(r => String(r[1]).toLowerCase() === id && (r[2] === 'Ja') === rh && typeof r[3] === 'number')
      .map(r => [tag_(r[0]), r[3]]);
  }
  try { CacheService.getScriptCache().put(cacheKey, JSON.stringify(punkte), 21600); } catch (_) {}
  return punkte;
}

// Gesamt-Portfolio-Verlauf aller aktuell besessenen Karten (inkl. Stückzahl) aus dem Blatt „Preisverlauf“.
// Zeigt die echte Preisentwicklung der aktuellen Sammlung:
// - Karten, die erst später im Preisverlauf auftauchen, starten mit ihrem ersten bekannten Preis (kein künstlicher Sprung von 0 €).
// - Fehlende Zwischentage werden mit dem letzten bekannten Preis fortgeschrieben (Carry-Forward).
// - Besessene Karten ohne Verlaufseintrag fließen mit ihrem aktuellen Tabellenpreis als Basis mit ein,
//   damit der Endwert exakt zur Gesamtsumme auf der Startseite passt.
function berechnePortfolio_(cards, verlaufZeilen) {
  const besitz = {}; // "<id>|<rh>" -> { all, pokemon, magic }
  const basis = { all: 0, pokemon: 0, magic: 0 };
  cards.forEach(c => {
    if (!c.owned) return;
    const q = c.qty > 0 ? c.qty : 1;
    const g = c.game === 'magic' ? 'magic' : 'pokemon';
    if (!c.id) {
      if (c.price > 0) { basis.all += c.price * q; basis[g] += c.price * q; }
      return;
    }
    const k = String(c.id).trim().toLowerCase() + '|' + (c.rh ? 1 : 0);
    if (!besitz[k]) besitz[k] = { all: 0, pokemon: 0, magic: 0, price: c.price || 0 };
    besitz[k].all += q;
    besitz[k][g] += q;
    if (c.price > 0) besitz[k].price = c.price;
  });

  const nachTag = {}; // datum -> { key: preis }
  const ersterPreis = {}; // key -> { datum, preis }
  const tageProSpiel = { all: new Set(), pokemon: new Set(), magic: new Set() };
  verlaufZeilen.forEach(r => {
    if (typeof r[3] !== 'number') return;
    const k = String(r[1]).trim().toLowerCase() + '|' + (r[2] === 'Ja' ? 1 : 0);
    const b = besitz[k];
    if (!b) return;
    const d = tag_(r[0]);
    if (!d) return;
    if (!nachTag[d]) nachTag[d] = {};
    nachTag[d][k] = r[3];
    if (!ersterPreis[k] || d < ersterPreis[k].datum) ersterPreis[k] = { datum: d, preis: r[3] };
    tageProSpiel.all.add(d);
    if (b.pokemon) tageProSpiel.pokemon.add(d);
    if (b.magic) tageProSpiel.magic.add(d);
  });

  // Startzustand vor dem ersten Tag:
  // - Karten mit Verlauf: erster bekannter Preis (Backfill -> keine künstlichen Sprünge)
  // - Karten ohne Verlauf: aktueller Tabellenpreis als konstante Basis
  const aktuell = {};
  Object.keys(besitz).forEach(k => {
    const b = besitz[k];
    if (ersterPreis[k]) {
      aktuell[k] = ersterPreis[k].preis;
    } else if (b.price > 0) {
      basis.all += b.price * b.all;
      basis.pokemon += b.price * b.pokemon;
      basis.magic += b.price * b.magic;
    }
  });

  const tage = Object.keys(nachTag).sort();
  const out = { all: [], pokemon: [], magic: [] };
  const runden = v => Math.round(v * 100) / 100;
  tage.forEach(d => {
    Object.assign(aktuell, nachTag[d]);
    let sAll = basis.all, sPok = basis.pokemon, sMag = basis.magic;
    Object.keys(aktuell).forEach(k => {
      const p = aktuell[k], b = besitz[k];
      if (b.all) sAll += p * b.all;
      if (b.pokemon) sPok += p * b.pokemon;
      if (b.magic) sMag += p * b.magic;
    });
    if (tageProSpiel.all.size >= 2 && tageProSpiel.all.has(d)) out.all.push([d, runden(sAll)]);
    if (tageProSpiel.pokemon.size >= 2 && tageProSpiel.pokemon.has(d)) out.pokemon.push([d, runden(sPok)]);
    if (tageProSpiel.magic.size >= 2 && tageProSpiel.magic.has(d)) out.magic.push([d, runden(sMag)]);
  });
  return out;
}

function getPortfolioVerlauf() {
  try {
    const cached = CacheService.getScriptCache().get('portfolio_v2');
    if (cached) return JSON.parse(cached);
  } catch (_) {}
  const sh = SpreadsheetApp.getActive().getSheetByName(VERLAUF);
  if (!sh || sh.getLastRow() < 2) return { all: [], pokemon: [], magic: [] };
  const zeilen = sh.getRange(2, 1, sh.getLastRow() - 1, 4).getValues();
  const out = berechnePortfolio_(getCards(), zeilen);
  try { CacheService.getScriptCache().put('portfolio_v2', JSON.stringify(out), 21600); } catch (_) {}
  return out;
}

// Reverse Holo = Ja -> Cardmarket-Trend der Holo-/Reverse-Variante, sonst normaler Trend.
function pickPrice(pm, rh) {
  const v = rh === 'Ja' ? pm['trend-holo'] : pm.trend;
  return typeof v === 'number' && v > 0 ? v : null;
}

// Scryfall liefert Preise als Text ("0.16"); Foil = Ja -> Foil-Preis.
// Gibt es die Karte nur in einer Ausführung (z. B. Secret-Lair-Islands nur Foil), zählt deren Preis, egal was in F steht.
function scryPrice(c, foil) {
  const p = c.prices || {}, f = c.finishes || [];
  let v = Number(foil === 'Ja' ? p.eur_foil : p.eur);
  if (!(v > 0) && f.length === 1) v = Number(f[0] === 'foil' ? p.eur_foil : p.eur);
  return v > 0 ? v : null;
}

// Doppelseitige Karten haben das Bild je Seite: dann die Vorderseite.
function scryImg(c) {
  const u = c.image_uris || (c.card_faces && c.card_faces[0].image_uris);
  return u ? u.normal : '';
}

// Scryfall-Link ohne Werbe-Anhängsel, deutsche Cardmarket-Seite.
function cmMagicLink(u) {
  return String(u).replace(/[?&](referrer|utm_\w+)=[^&]*/g, '').replace(/^([^?]*)&/, '$1?').replace('cardmarket.com/en/', 'cardmarket.com/de/');
}

// "neo/123" -> Scryfall-Adresse; der Schrägstrich bleibt, Nummern wie "123★" werden kodiert.
function scryUrl(id) {
  const [set, num] = String(id).split('/');
  return SCRYFALL + encodeURIComponent(set.trim().toLowerCase()) + '/' + encodeURIComponent((num || '').trim());
}

// TCGdex drosselt bei zu vielen parallelen Abrufen, darum Päckchen à 8 mit Pause (passt auch zu Scryfalls Limit).
function fetchCards(ids, magic, schluss = Infinity) {
  const out = {};
  for (let i = 0; i < ids.length; i += 8) {
    if (Date.now() > schluss) { Logger.log('Zeitgrenze: ' + (ids.length - i) + ' Karten ohne neuen Preis'); break; }
    const chunk = ids.slice(i, i + 8);
    const res = UrlFetchApp.fetchAll(chunk.map(id => magic
      ? { url: scryUrl(id), headers: { Accept: 'application/json' }, muteHttpExceptions: true }
      : { url: API + encodeURIComponent(id), muteHttpExceptions: true }));
    res.forEach((r, j) => {
      if (r.getResponseCode() === 200) out[chunk[j]] = JSON.parse(r.getContentText());
    });
    Utilities.sleep(1500);
  }
  return out;
}

// Einmal ausführen: Preise jede Nacht automatisch aktualisieren.
function installDailyTrigger() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'updatePrices').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('updatePrices').timeBased().everyDays(1).atHour(5).create();
}

// ---------- Schnittstelle für die Handy-App (GitHub Pages) ----------
// Gleiches Muster wie Podboard: Web-App „Jeder“, geschützt durch einen geheimen Schlüssel,
// den nur der QR-Code aus „Pokémon-App → Einrichten“ kennt.

const APP_URL = 'https://jenstcg.github.io/pokemon-sammlung/';
const URL_MUSTER = /^https:\/\/script\.google\.com\/(a\/[^/]+\/)?macros\/s\/[\w-]+\/exec$/;

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Pokémon-App')
    .addItem('Einrichten / Verbindung anzeigen', 'einrichten')
    .addItem('Preise jetzt aktualisieren', 'updatePrices')
    .addItem('Jetzt sortieren', 'ordnen')
    .addItem('Eigene Bilder aus Drive übernehmen', 'linkDriveImages')
    .addToUi();
}

function eigenschaften_() {
  const p = PropertiesService.getScriptProperties();
  if (!p.getProperty('KEY')) p.setProperty('KEY', Utilities.getUuid().replace(/-/g, ''));
  return p;
}

function speichereUrl(url) {
  url = String(url || '').trim();
  if (!URL_MUSTER.test(url)) throw new Error('Die Adresse muss mit https://script.google.com/macros/s/ beginnen und auf /exec enden.');
  eigenschaften_().setProperty('URL', url);
}

function einrichten() {
  // Keine automatische Adresse hier: im Tabellen-Menü liefert Google eine falsche /exec-Adresse.
  // Die richtige merkt sich doGet beim ersten Aufruf der App, sonst wird sie unten im Dialog eingefügt.
  const p = eigenschaften_();
  if (!ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'updatePrices')) installDailyTrigger();
  const d = JSON.stringify({ url: p.getProperty('URL') || '', key: p.getProperty('KEY'), app: APP_URL }).replace(/</g, '\\u003c');
  const box = 'style="width:100%;font:13px monospace;box-sizing:border-box"';
  // Der QR-Code öffnet die App mit Adresse + Schlüssel im #-Teil; der wird nie an einen Server geschickt.
  // Adresse unkodiert + Fehlerkorrektur L: sonst ist der Text zu lang für qrcodejs.
  const html = '<div style="font:14px sans-serif">' +
    '<div id="mit" hidden><p><b>Mit dem Handy scannen</b> (Kamera-App):</p><div id="qr" style="display:flex;justify-content:center"></div>' +
    '<p><b>Oder von Hand:</b> App öffnen (' + APP_URL + ') und diese beiden Werte einfügen.</p>' +
    '<p>Script-Adresse</p><textarea id="u" readonly rows="3" ' + box + ' onclick="this.select()"></textarea>' +
    '<p>Schlüssel (geheim halten)</p><textarea id="k" readonly rows="2" ' + box + ' onclick="this.select()"></textarea>' +
    '<p><a href="#" id="aendern">Script-Adresse ändern</a></p></div>' +
    '<div id="ohne" hidden><p><b>Füge hier die Web-App-URL ein.</b> Du findest sie in <i>Erweiterungen → Apps Script → Bereitstellen → Bereitstellungen verwalten</i> (endet auf /exec).</p>' +
    '<input id="neu" ' + box + ' placeholder="https://script.google.com/macros/s/…/exec"><p><button id="speichern">Speichern</button></p><p id="fehler" style="color:#c00"></p></div>' +
    '<script src="https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js"></script><script>' +
    'const D=' + d + ';const $=i=>document.getElementById(i);' +
    'function zeige(){$("mit").hidden=!D.url;$("ohne").hidden=!!D.url;if(!D.url)return;$("qr").innerHTML="";' +
    'new QRCode($("qr"),{text:D.app+"#url="+D.url+"&key="+D.key,width:260,height:260,correctLevel:QRCode.CorrectLevel.L});$("u").value=D.url;$("k").value=D.key;}' +
    '$("speichern").onclick=()=>{const v=$("neu").value.trim();$("fehler").textContent="Speichere …";' +
    'google.script.run.withSuccessHandler(()=>{D.url=v;$("fehler").textContent="";zeige();}).withFailureHandler(e=>{$("fehler").textContent=e.message;}).speichereUrl(v);};' +
    '$("aendern").onclick=e=>{e.preventDefault();$("neu").value=D.url;D.url="";zeige();};zeige();</script></div>';
  SpreadsheetApp.getUi().showModalDialog(HtmlService.createHtmlOutput(html).setWidth(480).setHeight(660), 'Pokémon-App – Verbindung');
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  if (!e || !e.parameter || e.parameter.key !== eigenschaften_().getProperty('KEY')) return json_({ ok: false, error: 'Falscher Schlüssel' });
  const eigeneUrl = ScriptApp.getService().getUrl();
  if (/\/exec$/.test(eigeneUrl || '')) eigenschaften_().setProperty('URL', eigeneUrl);
  if (e.parameter.verlauf) return json_({ ok: true, punkte: getVerlauf(e.parameter.verlauf, e.parameter.rh === '1') });
  if (e.parameter.portfolio) return json_({ ok: true, portfolio: getPortfolioVerlauf() });
  return json_({ ok: true, cards: getCards() });
}

// Body: {key, sheet, row, owned, check: {code, num, rh}, buy?: {date, price}}. check schützt davor, dass nach Sortieren
// der Tabelle die falsche Zeile abgehakt wird.
function doPost(e) {
  let d;
  try { d = JSON.parse(e.postData.contents); } catch (_) { return json_({ ok: false, error: 'Ungültige Daten' }); }
  if (!d || d.key !== eigenschaften_().getProperty('KEY')) return json_({ ok: false, error: 'Falscher Schlüssel' });
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return json_({ ok: false, besetzt: true, error: 'Tabelle gerade beschäftigt, bitte gleich nochmal' });
  try {
    if (d.add) { try { return json_({ ok: true, row: fuegeHinzu_(d.add) }); } catch (err) { return json_({ ok: false, error: err.message }); } }
    if (!Number.isInteger(d.row) || d.row < 2) return json_({ ok: false, error: 'Ungültige Zeile' });
    let sh;
    try { sh = blattFuer_(d.sheet); } catch (err) { return json_({ ok: false, error: err.message }); }
    const o = versatz_(sh);
    const row = findeZeile_(sh, d.row, d.check || {});
    if (!row) return json_({ ok: false, error: 'Tabelle wurde geändert, bitte App neu laden' });
    let kauf = null;
    if (d.buy) { try { kauf = pruefeKauf_(d.buy); } catch (err) { return json_({ ok: false, error: err.message }); } }
    sh.getRange(row, 1 + o).setValue(d.owned ? 'Ja' : ''); // „Habe ich“ beim Kauf setzt die App, hier zählt ihr letzter Stand
    if (kauf) schreibeKauf_(sh, row, kauf);
    if (d.extra) {
      spaltenZusatz_(sh);
      sh.getRange(row, 13 + o, 1, 2).setValues([[d.extra.signed === true ? 'Ja' : '', d.extra.altered === true ? 'Ja' : '']]);
    }
    if (d.qty !== undefined || d.trade !== undefined || !d.owned) {
      spaltenZusatz_(sh);
      const qty = d.owned ? Math.min(999, Math.max(1, Math.floor(Number(d.qty) || 1))) : '';
      const trade = d.owned ? Math.min(qty, Math.max(0, Math.floor(Number(d.trade) || 0))) : 0;
      sh.getRange(row, 15 + o, 1, 2).setValues([[qty, trade > 0 ? trade : '']]);
    }
    leereVerlaufCache_();
    return json_({ ok: true });
  } finally {
    lock.releaseLock();
  }
}

// Zeile der Karte: die gemerkte, wenn Set/Nummer/Variante noch stimmen; sonst (nach dem Sortieren) die eine passende Zeile.
function findeZeile_(sh, row, c) {
  const o = versatz_(sh), n = sh.getLastRow() - 1;
  if (n < 1) return 0;
  const passt = r => String(r[3 + o]) === String(c.code) && String(r[4 + o]) === String(c.num) && (r[5 + o] === 'Ja') === !!c.rh;
  const alle = sh.getRange(2, 1, n, 6 + o).getValues();
  if (row >= 2 && row - 2 < n && passt(alle[row - 2])) return row;
  const treffer = alle.map((r, i) => passt(r) ? i + 2 : 0).filter(Boolean);
  return treffer.length === 1 ? treffer[0] : 0;
}

function schreibeKauf_(sh, row, kauf) {
  const [j, m, t] = kauf[0] ? kauf[0].split('-').map(Number) : [];
  sh.getRange(row, 11 + versatz_(sh), 1, 2).setNumberFormats([['dd.MM.yyyy', '#,##0.00 €']])
    .setValues([[kauf[0] ? new Date(j, m - 1, t) : '', kauf[1]]]);
}

// Spalten M–P (Signiert, Gealtert, Anzahl, Tausch) anlegen, falls das Blatt sie noch nicht hat
function spaltenZusatz_(sh) {
  const o = versatz_(sh), bis = 16 + o;
  if (sh.getMaxColumns() < bis) sh.insertColumnsAfter(sh.getMaxColumns(), bis - sh.getMaxColumns());
  const kopf = sh.getRange(1, 13 + o, 1, 4).getValues()[0];
  const soll = ['Signiert', 'Gealtert', 'Anzahl', 'Tausch'];
  if (soll.some((t, i) => !kopf[i])) sh.getRange(1, 13 + o, 1, 4).setValues([soll.map((t, i) => kopf[i] || t)]);
}

// ---------- Karten sortieren ----------
// Nach Releasedatum alt → neu, dann Name (bei Blättern mit Kategorie-Spalte zuerst nach Kategorie). Ganze Zeilen wandern mit (auch Formate).
function ordnen() {
  const ss = SpreadsheetApp.getActive();
  blaetter_().map(n => ss.getSheetByName(n)).forEach(sh => {
    const n = sh.getLastRow() - 1;
    if (n < 1) return;
    const o = versatz_(sh);
    const kriterien = o
      ? [{ column: 1, ascending: true }, { column: 3, ascending: true }, { column: 4, ascending: true }]
      : [{ column: 2, ascending: true }, { column: 3, ascending: true }];
    sh.getRange(2, 1, n, sh.getLastColumn()).sort(kriterien);
    if (!o) return;
    // Auswahlliste in Spalte A: die festen Kategorien plus alle, die schon in der Tabelle stehen
    const da = sh.getRange(2, 1, n, 1).getValues().map(r => String(r[0]).trim()).filter(Boolean);
    const liste = [...new Set(KATEGORIEN.concat(da))];
    sh.getRange(2, 1, sh.getMaxRows() - 1, 1).setDataValidation(
      SpreadsheetApp.newDataValidation().requireValueInList(liste, true).setAllowInvalid(true).build());
  });
}

// Kategorie oder Releasedatum in der Tabelle von Hand geändert -> gleich neu sortieren.
// Nur bei Zeilen mit Name, damit eine neue Zeile beim Eintippen nicht wegspringt.
function onEdit(e) {
  const r = e && e.range, sh = r && r.getSheet();
  if (!sh || KEINE_KARTEN.indexOf(sh.getName()) >= 0 || r.getNumRows() !== 1 || r.getNumColumns() !== 1 || r.getRow() < 2) return;
  const o = versatz_(sh);
  if ((o ? [1, 3] : [2]).indexOf(r.getColumn()) < 0) return;
  if (sh.getRange(r.getRow(), 3 + o).getValue()) ordnen();
}

// Text aus der App: gekürzt, und nichts, was Google als Formel liest
const text_ = (v, max = 200) => { const s = String(v == null ? '' : v).trim().slice(0, max); return /^[=+\-@]/.test(s) ? "'" + s : s; };

// Gescannte Karte als neue Zeile ans Blatt hängen (In Besitz = Ja). Gibt die Zeilennummer zurück.
// Steht die Karte (Set/Nummer/Variante) schon in der Tabelle, wird nur „In Besitz“ gesetzt und keine zweite Zeile angelegt.
function fuegeHinzu_(a) {
  if (!a) throw new Error('Unbekanntes Blatt');
  const sh = blattFuer_(a.sheet), o = versatz_(sh);
  const check = { code: text_(a.code, 20), num: text_(a.num, 20), rh: a.rh === true };
  const da = findeZeile_(sh, 0, check);
  if (da) {
    const warBesitz = sh.getRange(da, 1 + o).getValue() === 'Ja';
    sh.getRange(da, 1 + o).setValue('Ja');
    spaltenZusatz_(sh);
    const altQty = Number(sh.getRange(da, 15 + o).getValue());
    const neuQty = warBesitz ? Math.min(999, (altQty >= 1 ? Math.floor(altQty) : 1) + 1) : 1;
    sh.getRange(da, 15 + o).setValue(neuQty);
    if (!sh.getRange(da, 12 + o).getValue()) schreibeKauf_(sh, da, pruefeKauf_({ date: a.buyDate, price: a.buyPrice }));
    leereVerlaufCache_();
    return da;
  }
  const name = text_(a.name);
  if (!name) throw new Error('Name fehlt');
  const kauf = pruefeKauf_({ date: a.buyDate, price: a.buyPrice });
  const tag = d => { if (!/^\d{4}-\d{2}-\d{2}$/.test(d || '')) return ''; const [j, m, t] = d.split('-').map(Number); return new Date(j, m - 1, t); };
  const url = u => /^https:\/\/[^\s"<>]+$/.test(String(u || '')) ? String(u).slice(0, 500) : '';
  const preis = typeof a.price === 'number' && a.price > 0 && a.price < 1e6 ? Math.round(a.price * 100) / 100 : '';
  spaltenZusatz_(sh);
  const row = sh.getLastRow() + 1;
  const qty = Math.min(999, Math.max(1, Math.floor(Number(a.qty) || 1)));
  const trade = Math.min(qty, Math.max(0, Math.floor(Number(a.trade) || 0)));
  const zeile = ['Ja', tag(a.date), name, check.code, check.num, check.rh ? 'Ja' : '', preis,
    url(a.link), text_(a.id, 60), url(a.img), tag(kauf[0]), kauf[1], a.signed === true ? 'Ja' : '', a.altered === true ? 'Ja' : '',
    qty, trade > 0 ? trade : ''];
  if (o) zeile.unshift(sh.getName() === a.sheet ? NEUE_KARTEN : text_(a.sheet, 40));
  sh.getRange(row, 1, 1, zeile.length).setValues([zeile]);
  sh.getRange(row, 2 + o).setNumberFormat('dd.MM.yyyy');
  sh.getRange(row, 7 + o).setNumberFormat('#,##0.00 €');
  sh.getRange(row, 11 + o, 1, 2).setNumberFormats([['dd.MM.yyyy', '#,##0.00 €']]);
  leereVerlaufCache_();
  ordnen();
  return findeZeile_(sh, 0, check);
}

const UNBEKANNT = 'unbekannt'; // Kaufpreis: habe ich, aber Preis weiß ich nicht mehr

// Kaufdaten aus der App prüfen: Datum yyyy-MM-dd oder leer, Preis Zahl ≥ 0, „unbekannt“ oder leer. Gibt [datum, preis] zurück.
function pruefeKauf_(b) {
  const datum = b.date == null ? '' : String(b.date);
  if (datum && !/^\d{4}-\d{2}-\d{2}$/.test(datum)) throw new Error('Ungültiges Kaufdatum');
  const preis = b.price === '' || b.price == null ? '' : b.price;
  if (preis === UNBEKANNT) return [datum, UNBEKANNT];
  if (preis !== '' && !(typeof preis === 'number' && isFinite(preis) && preis >= 0 && preis < 1e6)) throw new Error('Ungültiger Kaufpreis');
  return [datum, preis === '' ? '' : Math.round(preis * 100) / 100];
}

function getCards() {
  const ss = SpreadsheetApp.getActive();
  const cards = [];
  blaetter_().forEach(name => {
    const sh = ss.getSheetByName(name);
    const n = sh.getLastRow() - 1;
    if (n < 1) return;
    const game = istMagic_(name) ? 'magic' : 'pokemon', o = versatz_(sh);
    sh.getRange(2, 1, n, Math.min(16 + o, sh.getMaxColumns())).getValues().forEach((z, i) => {
      const r = z.slice(o);
      if (!r[2]) return;
      const owned = r[0] === 'Ja';
      const qty = owned ? (typeof r[14] === 'number' && r[14] >= 1 ? Math.floor(r[14]) : 1) : 0;
      const trade = owned && typeof r[15] === 'number' && r[15] >= 1 ? Math.min(qty, Math.floor(r[15])) : 0;
      cards.push({
        // sheet = Reihe in der App: Kategorie bzw. Blattname
        sheet: o ? String(z[0]).trim() || NEUE_KARTEN : name, game, row: i + 2, owned, qty, trade, name: r[2], code: String(r[3]),
        date: r[1] instanceof Date ? Utilities.formatDate(r[1], Session.getScriptTimeZone(), 'yyyy-MM-dd') : '',
        id: kartenId_(r, game === 'magic'),
        num: String(r[4]), rh: r[5] === 'Ja', price: typeof r[6] === 'number' ? r[6] : 0,
        link: r[7], img: driveImg(String(r[9]).trim()),
        buyDate: tag_(r[10] || ''), buyPrice: typeof r[11] === 'number' || r[11] === UNBEKANNT ? r[11] : null, // null = kein Kauf, 0 = geschenkt
        signed: r[12] === 'Ja', altered: r[13] === 'Ja',
      });
    });
  });
  return cards;
}

// ---------- Eigene Bilder aus Drive ----------
// Bild in den Unterordner mit dem Blattnamen legen, Dateiname "<Set Code> <Nummer>", z. B. "SWSH 287.jpg",
// "SHF SV44.png", "G1.jpg"; Reverse Holo optional "PAF 74 RH.jpg". Das Foto landet dann in Spalte J.
function linkDriveImages() {
  const ss = SpreadsheetApp.getActive();
  const root = DriveApp.getFileById(ss.getId()).getParents().next(); // Ordner, in dem die Tabelle liegt
  const cache = {};
  // Ordner heißt wie die Reihe (Blatt bzw. Kategorie), oder mit/ohne „Pokémon “ davor
  const dateien = reihe => cache[reihe] || (cache[reihe] = (() => {
    const files = {};
    let folders = root.getFoldersByName(reihe);
    if (!folders.hasNext()) folders = root.getFoldersByName(reihe.replace(/^Pokémon\s+/, ''));
    if (!folders.hasNext()) folders = root.getFoldersByName('Pokémon ' + reihe);
    if (!folders.hasNext()) return files;
    const it = folders.next().getFiles();
    while (it.hasNext()) {
      const f = it.next();
      if (f.getMimeType().indexOf('image/') !== 0) continue;
      const link = 'https://drive.google.com/file/d/' + f.getId() + '/view';
      const m = matchFile(f.getName());
      if (m) files[imgKey(m.code, m.num, m.rh)] = link;
      files[idKey(f.getName().replace(/\.[^.]+$/, ''))] = link; // auch "<TCGdex-ID>.jpg", z. B. "swshp-SWSH287.jpg"
    }
    return files;
  })());
  blaetter_().forEach(name => {
    const sh = ss.getSheetByName(name);
    const n = sh.getLastRow() - 1;
    if (n < 1) return;
    const o = versatz_(sh);
    const rows = sh.getRange(2, 1, n, 10 + o).getValues();
    // eigenes Foto gewinnt; Reverse-Zeile nimmt das normale Foto, wenn es kein eigenes RH-Foto gibt
    const out = rows.map(z => {
      const files = dateien(o ? String(z[0]).trim() : name), r = z.slice(o);
      return [files[imgKey(r[3], r[4], r[5] === 'Ja')] || files[imgKey(r[3], r[4], false)] || (r[8] && files[idKey(r[8])]) || r[9]];
    });
    sh.getRange(2, 10 + o, n, 1).setValues(out);
  });
}

function matchFile(fileName) {
  const m = String(fileName).replace(/\.[^.]+$/, '').match(/^\s*([A-Za-z0-9]+)(?:\s+([A-Za-z]*\d+))?(\s+RH)?\s*$/i);
  return m ? { code: m[1].toUpperCase(), num: m[2] || '', rh: !!m[3] } : null;
}

function imgKey(code, num, rh) {
  return String(code).trim().toUpperCase() + '|' + String(num).trim().toUpperCase().replace(/^0+(?=\d)/, '') + '|' + (rh ? 1 : 0);
}

function idKey(id) {
  return 'ID|' + String(id).trim().toLowerCase();
}

// Eigene Fotos: Drive-Link in Spalte J einfügen, er wird zur Vorschau-Adresse umgebaut.
function driveImg(url) {
  const m = url.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?.*id=)([\w-]+)/);
  return m ? 'https://drive.google.com/thumbnail?id=' + m[1] + '&sz=w600' : url;
}

// Kurzer Selbsttest: im Editor ausführen, muss ohne Fehler durchlaufen.
function selfTest() {
  const pm = { trend: 0.1, 'trend-holo': 0.24 };
  if (pickPrice(pm, 'Ja') !== 0.24) throw new Error('Reverse-Preis falsch');
  if (pickPrice(pm, 'Nein') !== 0.1 || pickPrice(pm, '') !== 0.1) throw new Error('Normalpreis falsch');
  if (pickPrice({ trend: 0 }, '') !== null) throw new Error('0 € muss ignoriert werden');
  if (driveImg('https://drive.google.com/file/d/AbC_1-2/view?usp=sharing') !== 'https://drive.google.com/thumbnail?id=AbC_1-2&sz=w600') throw new Error('Drive-Link falsch');
  if (driveImg('https://assets.tcgdex.net/x.webp') !== 'https://assets.tcgdex.net/x.webp') throw new Error('Bild-URL verändert');
  const eq = (a, b, msg) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(msg + ': ' + JSON.stringify(a)); };
  eq(matchFile('SWSH 287.jpg'), { code: 'SWSH', num: '287', rh: false }, 'Dateiname SWSH');
  eq(matchFile('shf SV44.png'), { code: 'SHF', num: 'SV44', rh: false }, 'Dateiname SV44');
  eq(matchFile('PAF 074 RH.jpeg'), { code: 'PAF', num: '074', rh: true }, 'Dateiname RH');
  eq(matchFile('G1.jpg'), { code: 'G1', num: '', rh: false }, 'Dateiname ohne Nummer');
  eq(matchFile('IMG_2024 Kopie.jpg'), null, 'fremde Datei');
  eq(imgKey('PAF', 74, false), imgKey('PAF', '074', false), 'führende Null');
  eq(idKey('swshp-SWSH287'), idKey(' SWSHP-swsh287 '), 'TCGdex-ID als Dateiname');
  eq(tag_('2026-11-29'), '2026-11-29', 'Datum als Text');
  eq([behalten_('2026-11-20', '2026-11-15'), behalten_('2026-11-10', '2026-11-15'), behalten_('2026-11-09', '2026-11-15')], [true, false, true], 'Ausdünnen (09.11. = Montag)');
  eq(pruefeKauf_({ date: '2026-11-30', price: 12.345 }), ['2026-11-30', 12.35], 'Kauf ok');
  eq(pruefeKauf_({ date: '', price: '' }), ['', ''], 'Kauf löschen');
  ['30.11.2026', 'x'].forEach(dd => { try { pruefeKauf_({ date: dd }); throw 0; } catch (e) { if (e === 0) throw new Error('Datum ' + dd + ' durchgelassen'); } });
  [-1, '5', NaN].forEach(pp => { try { pruefeKauf_({ price: pp }); throw 0; } catch (e) { if (e === 0) throw new Error('Preis ' + pp + ' durchgelassen'); } });
  eq(pruefeKauf_({ date: '', price: 'unbekannt' }), ['', 'unbekannt'], 'Kaufpreis unbekannt');
  const sc = { prices: { eur: '0.16', eur_foil: null } };
  eq([scryPrice(sc, ''), scryPrice(sc, 'Ja'), scryPrice({ prices: { eur: '0.00' } }, '')], [0.16, null, null], 'Scryfall-Preis');
  eq(scryPrice({ prices: { eur: null, eur_foil: '4.51' }, finishes: ['foil'] }, ''), 4.51, 'nur Foil');
  eq([kartenId_(['', '', 'Island', 'SLD', 2144, 'Ja', '', '', ''], true), kartenId_(['', '', 'X', 'SLD', 2144, '', '', '', ' neo/58 '], true),
    kartenId_(['', '', 'Glurak', 'TEF', 201, '', '', '', ''], false)], ['sld/2144', 'neo/58', ''], 'Karten-ID');
  eq([istMagic_('Magic'), istMagic_('Magic Commander'), istMagic_('Pokémon Einzelkarten')], [true, true, false], 'Magic-Blatt');
  eq(scryImg({ card_faces: [{ image_uris: { normal: 'v' } }, {}] }), 'v', 'Bild doppelseitige Karte');
  eq(scryUrl(' NEO/123★ '), SCRYFALL + 'neo/123%E2%98%85', 'Scryfall-Adresse');
  eq(cmMagicLink('https://www.cardmarket.com/en/Magic/Products?idProduct=607635&referrer=scryfall&utm_campaign=card_prices&utm_medium=text&utm_source=scryfall'),
    'https://www.cardmarket.com/de/Magic/Products?idProduct=607635', 'Cardmarket-Link Magic');
  eq(cmMagicLink('https://www.cardmarket.com/en/Magic/Products/Search?referrer=scryfall&searchString=Ponder'),
    'https://www.cardmarket.com/de/Magic/Products/Search?searchString=Ponder', 'Cardmarket-Suche Magic');
  eq([text_('=IMPORTXML(1)'), text_(' Island '), text_('-5')], ["'=IMPORTXML(1)", 'Island', "'-5"], 'Text ohne Formel');
  eq(berechnePortfolio_(
    [
      { owned: true, id: 'a-1', rh: false, qty: 2, game: 'pokemon', price: 12 },
      { owned: true, id: 'neo/1', rh: true, qty: 1, game: 'magic', price: 5 },
      { owned: true, id: '', rh: false, qty: 1, game: 'pokemon', price: 20 },
      { owned: false, id: 'b-2', rh: false, qty: 0, game: 'pokemon', price: 99 },
    ],
    [
      ['2026-11-01', 'a-1', '', 10],
      ['2026-11-02', 'a-1', '', 12],
      ['2026-11-02', 'neo/1', 'Ja', 5],
      ['2026-11-02', 'b-2', '', 99],
    ]
  ), {
    all: [['2026-11-01', 45], ['2026-11-02', 49]],
    pokemon: [['2026-11-01', 40], ['2026-11-02', 44]],
    magic: [],
  }, 'Portfolio-Verlauf mit Backfill & Basis');
  Logger.log('Selbsttest ok');
}
