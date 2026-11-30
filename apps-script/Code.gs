// Pokémon-Sammlung: Preise von TCGdex (Cardmarket-Trend in EUR) + private Web-App.
// Spalten je Blatt: A In Besitz | B Releasedatum | C Name | D Set Code | E Kartennummer
//                   F Reverse Holo | G Aktueller Preis | H Cardmarket-Link | I TCGdex-ID | J Bild
//                   K Kaufdatum | L Kaufpreis (trägt der Nutzer über die App ein)

const SHEETS = ['Einzelkarten', 'Hundekarten', 'Jens', 'Morpeko'];
const API = 'https://api.tcgdex.net/v2/de/cards/';

// ---------- Preise ----------

function updatePrices() {
  const ss = SpreadsheetApp.getActive();
  const heute = {}; // "<TCGdex-ID>|<RH 0/1>" -> Preis, für den Preisverlauf
  SHEETS.forEach(name => {
    const sh = ss.getSheetByName(name);
    const n = sh.getLastRow() - 1;
    if (n < 1) return;
    const rows = sh.getRange(2, 1, n, 10).getValues();
    const ids = [...new Set(rows.map(r => String(r[8]).trim()).filter(Boolean))];
    const cards = fetchCards(ids);
    const prices = rows.map(r => {
      const c = cards[String(r[8]).trim()];
      const pm = c && c.pricing && c.pricing.cardmarket;
      const p = pm ? pickPrice(pm, r[5]) : null;
      if (p != null) heute[String(r[8]).trim() + '|' + (r[5] === 'Ja' ? 1 : 0)] = p;
      return [p == null ? r[6] : p]; // kein neuer Preis -> alten behalten
    });
    sh.getRange(2, 7, n, 1).setValues(prices);
    // leere Bild-Zellen mit dem TCGdex-Bild füllen, eigene Links bleiben unangetastet
    const imgs = rows.map(r => {
      const c = cards[String(r[8]).trim()];
      return [!r[9] && c && c.image ? c.image + '/high.webp' : r[9]];
    });
    sh.getRange(2, 10, n, 1).setValues(imgs);
  });
  speichereVerlauf_(heute);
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

// Liest das ganze Blatt; durch das Ausdünnen bleiben es ~66 Zeilen pro Karte und Jahr.
function getVerlauf(id, rh) {
  const sh = SpreadsheetApp.getActive().getSheetByName(VERLAUF);
  if (!sh || sh.getLastRow() < 2) return [];
  id = String(id).trim().toLowerCase();
  return sh.getRange(2, 1, sh.getLastRow() - 1, 4).getValues()
    .filter(r => String(r[1]).toLowerCase() === id && (r[2] === 'Ja') === rh && typeof r[3] === 'number')
    .map(r => [tag_(r[0]), r[3]]);
}

// Reverse Holo = Ja -> Cardmarket-Trend der Holo-/Reverse-Variante, sonst normaler Trend.
function pickPrice(pm, rh) {
  const v = rh === 'Ja' ? pm['trend-holo'] : pm.trend;
  return typeof v === 'number' && v > 0 ? v : null;
}

// TCGdex drosselt bei zu vielen parallelen Abrufen, darum Päckchen à 8 mit Pause.
function fetchCards(ids) {
  const out = {};
  for (let i = 0; i < ids.length; i += 8) {
    const chunk = ids.slice(i, i + 8);
    const res = UrlFetchApp.fetchAll(chunk.map(id => ({ url: API + encodeURIComponent(id), muteHttpExceptions: true })));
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
  return json_({ ok: true, cards: getCards() });
}

// Body: {key, sheet, row, owned, check: {code, num, rh}, buy?: {date, price}}. check schützt davor, dass nach Sortieren
// der Tabelle die falsche Zeile abgehakt wird.
function doPost(e) {
  let d;
  try { d = JSON.parse(e.postData.contents); } catch (_) { return json_({ ok: false, error: 'Ungültige Daten' }); }
  if (!d || d.key !== eigenschaften_().getProperty('KEY')) return json_({ ok: false, error: 'Falscher Schlüssel' });
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (SHEETS.indexOf(d.sheet) < 0 || !Number.isInteger(d.row) || d.row < 2) return json_({ ok: false, error: 'Ungültige Zeile' });
    const sh = SpreadsheetApp.getActive().getSheetByName(d.sheet);
    const r = sh.getRange(d.row, 1, 1, 6).getValues()[0];
    const c = d.check || {};
    if (String(r[3]) !== String(c.code) || String(r[4]) !== String(c.num) || (r[5] === 'Ja') !== !!c.rh) {
      return json_({ ok: false, error: 'Tabelle wurde geändert, bitte App neu laden' });
    }
    let kauf = null;
    if (d.buy) { try { kauf = pruefeKauf_(d.buy); } catch (err) { return json_({ ok: false, error: err.message }); } }
    setOwned(d.sheet, d.row, !!d.owned); // „Habe ich“ beim Kauf setzt die App, hier zählt ihr letzter Stand
    if (kauf) {
      const [j, m, t] = kauf[0] ? kauf[0].split('-').map(Number) : [];
      sh.getRange(d.row, 11, 1, 2).setNumberFormats([['dd.MM.yyyy', '#,##0.00 €']])
        .setValues([[kauf[0] ? new Date(j, m - 1, t) : '', kauf[1]]]);
    }
    return json_({ ok: true });
  } finally {
    lock.releaseLock();
  }
}

// Kaufdaten aus der App prüfen: Datum yyyy-MM-dd oder leer, Preis Zahl ≥ 0 oder leer. Gibt [datum, preis] zurück.
function pruefeKauf_(b) {
  const datum = b.date == null ? '' : String(b.date);
  if (datum && !/^\d{4}-\d{2}-\d{2}$/.test(datum)) throw new Error('Ungültiges Kaufdatum');
  const preis = b.price === '' || b.price == null ? '' : b.price;
  if (preis !== '' && !(typeof preis === 'number' && isFinite(preis) && preis >= 0 && preis < 1e6)) throw new Error('Ungültiger Kaufpreis');
  return [datum, preis === '' ? '' : Math.round(preis * 100) / 100];
}

function getCards() {
  const ss = SpreadsheetApp.getActive();
  const cards = [];
  SHEETS.forEach(name => {
    const sh = ss.getSheetByName(name);
    const n = sh.getLastRow() - 1;
    if (n < 1) return;
    sh.getRange(2, 1, n, 12).getValues().forEach((r, i) => {
      if (!r[2]) return;
      cards.push({
        sheet: name, row: i + 2, owned: r[0] === 'Ja', name: r[2], code: String(r[3]),
        date: r[1] instanceof Date ? Utilities.formatDate(r[1], Session.getScriptTimeZone(), 'yyyy-MM-dd') : '',
        id: String(r[8]).trim(),
        num: String(r[4]), rh: r[5] === 'Ja', price: typeof r[6] === 'number' ? r[6] : 0,
        link: r[7], img: driveImg(String(r[9]).trim()),
        buyDate: tag_(r[10] || ''), buyPrice: typeof r[11] === 'number' ? r[11] : null, // null = kein Kauf, 0 = geschenkt
      });
    });
  });
  return cards;
}

function setOwned(sheet, row, owned) {
  if (SHEETS.indexOf(sheet) < 0 || !Number.isInteger(row) || row < 2) throw new Error('Ungültige Zeile');
  SpreadsheetApp.getActive().getSheetByName(sheet).getRange(row, 1).setValue(owned ? 'Ja' : '');
}

// ---------- Eigene Bilder aus Drive ----------
// Bild in den Unterordner mit dem Blattnamen legen, Dateiname "<Set Code> <Nummer>", z. B. "SWSH 287.jpg",
// "SHF SV44.png", "G1.jpg"; Reverse Holo optional "PAF 74 RH.jpg". Das Foto landet dann in Spalte J.
function linkDriveImages() {
  const ss = SpreadsheetApp.getActive();
  const root = DriveApp.getFileById(ss.getId()).getParents().next(); // Ordner, in dem die Tabelle liegt
  SHEETS.forEach(name => {
    const folders = root.getFoldersByName(name);
    if (!folders.hasNext()) return;
    const files = {};
    const it = folders.next().getFiles();
    while (it.hasNext()) {
      const f = it.next();
      if (f.getMimeType().indexOf('image/') !== 0) continue;
      const link = 'https://drive.google.com/file/d/' + f.getId() + '/view';
      const m = matchFile(f.getName());
      if (m) files[imgKey(m.code, m.num, m.rh)] = link;
      files[idKey(f.getName().replace(/\.[^.]+$/, ''))] = link; // auch "<TCGdex-ID>.jpg", z. B. "swshp-SWSH287.jpg"
    }
    if (!Object.keys(files).length) return;
    const sh = ss.getSheetByName(name);
    const n = sh.getLastRow() - 1;
    if (n < 1) return;
    const rows = sh.getRange(2, 1, n, 10).getValues();
    // eigenes Foto gewinnt; Reverse-Zeile nimmt das normale Foto, wenn es kein eigenes RH-Foto gibt
    const out = rows.map(r => [files[imgKey(r[3], r[4], r[5] === 'Ja')] || files[imgKey(r[3], r[4], false)] ||
      (r[8] && files[idKey(r[8])]) || r[9]]);
    sh.getRange(2, 10, n, 1).setValues(out);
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
  Logger.log('Selbsttest ok');
}
