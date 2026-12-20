'use strict';
import {
  $, esc, eur, flach, heuteIso, kartenBild,
  cmLink, cmInfo, ZUSTAENDE, UNBEKANNT,
} from './utils.js';
import { holeJson, tcg, scry } from './api.js';
import { gleiteTabs, weicheBilder, funken } from './anim.js';

let ctx = null;
let scan = null;
let alleSets = null;
let ocr = null;

export function initScanner(context) {
  ctx = context;
}

export function getScan() {
  return scan;
}

export function resetScan() {
  scan = null;
}

// Scryfall-Karte in die Form bringen, die Auswahl und Kartenansicht beim Scannen erwarten (wie TCGdex)
function magicKarte(c) {
  const u = c.image_uris || c.card_faces?.[0]?.image_uris || {}, p = c.prices || {};
  return {
    magic: true, id: c.set + '/' + c.collector_number, name: c.name, date: c.released_at, finishes: c.finishes || [], localId: c.collector_number, set: { name: c.set_name },
    rarity: c.rarity, illustrator: c.artist, bild: u.normal || '', pricing: { cardmarket: { trend: +p.eur, 'trend-holo': +p.eur_foil } },
    link: String(c.purchase_uris?.cardmarket || '').replace(/[?&](referrer|utm_\w+)=[^&]*/g, '').replace(/^([^?]*)&/, '$1?').replace('cardmarket.com/en/', 'cardmarket.com/de/'),
  };
}

// Unten links auf neueren Magic-Karten: „R 2144“ bzw. „0058 R“ und darunter „SLD • EN“. Oben steht der Name.
export function leseMagic(text) {
  const t = String(text).toUpperCase(), nrs = new Set();
  const set = (t.match(/\b([A-Z0-9]{3,5})\s*[^A-Z0-9\s]{1,2}\s*(EN|DE|FR|IT|ES|JA|JP|PT|RU|KO|PH)\b/) || [])[1];
  for (const m of t.matchAll(/\b[CURMLSTP]\s+(\d{1,4})\b/g)) nrs.add(String(+m[1]));
  for (const m of t.matchAll(/\b(\d{1,4})(?:\s*\/\s*\d{1,4})?\s+[CURMLSTP]\b/g)) nrs.add(String(+m[1]));
  const namen = String(text).split('\n').map(z => z.replace(/[^A-Za-zÀ-ÿ' ,-]/g, '').trim()).filter(z => z.replace(/[^A-Za-z]/g, '').length >= 4).slice(0, 3);
  return { set, nrs: [...nrs].filter(n => +n > 0), namen };
}

// Aus dem erkannten Text mögliche Nummern: Set-Kürzel + Nummer/Gesamtzahl („TEF DE 201/162“, „4/102“) oder Promo („SVP 123“, „SWSH287“).
export function leseNummer(text) {
  const t = String(text).toUpperCase();
  let m = t.match(/\b(SVP|SWSH)\s*-?\s*(\d{1,3})\b/);
  if (m) return [{ promo: m[1] === 'SVP' ? 'svp/' + +m[2] : 'swshp/SWSH' + m[2].padStart(3, '0') }];
  const abk = (t.match(/\b([A-Z]{3})\s*DE\b/) || t.match(/\b([A-Z]{3})\w{0,2}\W{0,4}(?=\d)/) || [])[1];
  m = t.match(/(?:\b([A-Z]{3})\b[^\d\n]{0,8})?\b(\d{1,3})\s*\/\s*(\d{2,3})\b/);
  if (m) return [{ abk: m[1] || abk, nr: String(+m[2]), gesamt: +m[3] }];
  const out = [], dazu = (nr, g) => { if (+nr > 0 && g.length >= 2 && g.length <= 3) out.push({ abk, nr: String(+nr), gesamt: +g }); };
  for (const z of (t.match(/\d{4,7}/g) || []).filter(z => !/^(19|20)\d\d$/.test(z))) for (let i = 1; i <= 3; i++) {
    dazu(z.slice(0, i), z.slice(i));
    if ('71'.includes(z[i])) dazu(z.slice(0, i), z.slice(i + 1));
    if (z[i] === '7') dazu(z.slice(0, i), '1' + z.slice(i + 1));
  }
  return out;
}

const NAMENSZUSATZ = /^(hisui|alola|galar|paldea|turbo|vmax|vstar|mega|team|union)$/;
export const namensTeile = n => String(n).toLowerCase().split(/[\s\-–]+/).filter(w => w.length >= 4 && !NAMENSZUSATZ.test(w));

function vermuteReihe(c) {
  const karten = ctx.getKarten();
  const meine = karten.find(k => k.id === c.id);
  if (meine) return meine.sheet;
  const teile = namensTeile(c.name);
  const k = karten.find(x => x.game === 'pokemon' && x.sheet !== 'Einzelkarten' && namensTeile(x.name).some(w => teile.includes(w)));
  return k ? k.sheet : 'Einzelkarten';
}

// Texterkennung erst beim ersten Scan laden
function texterkennung() {
  return ocr ||= new Promise((ok, fehler) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/tesseract.min.js';
    s.onload = () => ok(window.Tesseract.createWorker('deu'));
    s.onerror = () => fehler(new Error('Texterkennung nicht erreichbar (offline?)'));
    document.head.append(s);
  }).catch(e => { ocr = null; throw e; });
}

function leinwand(bild, oben = 0, breite = 1) {
  const y = bild.height * oben, h = bild.height - y, b = bild.width * breite, f = Math.min(oben ? 4 : 2, 2000 / Math.max(b, h));
  const c = document.createElement('canvas');
  c.width = b * f; c.height = h * f;
  c.getContext('2d').drawImage(bild, 0, y, b, h, 0, 0, c.width, c.height);
  return c;
}

function oeffneScan(titel = 'Karte scannen') {
  if (!ctx.getOffen()) history.pushState({ detail: 1 }, '');
  const st = ctx.getState();
  scan = { scan: true, zustand: 2, liste: [], magic: ctx.getAnsicht() === 'liste' && st.spiel === 'magic' };
  ctx.setOffen(scan);
  $('#dtitel').textContent = titel;
  $('#dpos').textContent = '';
  $('#detail').classList.add('offen');
  $('#detail').scrollTop = 0;
  document.body.style.overflow = 'hidden';
  return scan;
}

// Direktes Hinzufügen per Handsuche ohne Kamera-Umweg
export function oeffneManuelleSuche() {
  const s = oeffneScan('Karte hinzufügen');
  zeigeAuswahl([], 'Suche nach Name oder Kartennummer, um eine Karte hinzuzufügen:', '');
  const inp = $('#sname');
  if (inp) setTimeout(() => inp.focus(), 60);
  return s;
}

export function wechselScanSpiel(istMagic) {
  if (!scan) return;
  scan.magic = !!istMagic;
  scan.liste = [];
  const q = $('#sname')?.value || '';
  zeigeAuswahl([], 'Suche nach Name oder Kartennummer:', q);
}

async function vorschlaegeMagic(mg) {
  let liste = [];
  if (mg.set) liste = (await Promise.all(mg.nrs.map(nr => scry('cards/' + mg.set.toLowerCase() + '/' + nr)))).filter(Boolean);
  if (!liste.length) for (const nm of mg.namen) {
    const c = await scry('cards/named?fuzzy=' + encodeURIComponent(nm));
    if (!c) continue;
    liste = (await scry('cards/search?unique=prints&q=' + encodeURIComponent('!"' + c.name + '"')))?.data || [c];
    break;
  }
  const punkte = c => (mg.set && c.set === mg.set.toLowerCase() ? 2 : 0) + (mg.nrs.includes(String(parseInt(c.collector_number))) ? 2 : 0);
  liste = liste.map(c => Object.assign(magicKarte(c), { punkte: punkte(c) })).sort((a, b) => b.punkte - a.punkte).slice(0, 5);
  scan.sicher = liste.length === 1 || (liste.length > 1 && liste[0].punkte > liste[1].punkte);
  return liste;
}

async function vorschlaege(nummern, text) {
  const p = nummern.find(n => n.promo);
  if (p) { const c = await tcg('de/sets/' + p.promo); scan.sicher = !!c; return c ? [c] : []; }
  alleSets ||= await tcg('de/sets');
  const liste = (await Promise.all(nummern.flatMap(n => (alleSets || []).filter(x => x.cardCount?.official === n.gesamt && +n.nr <= n.gesamt + 150)
    .map(async x => {
      const c = await tcg('de/sets/' + x.id + '/' + n.nr);
      if (!c) return null;
      const abk = n.abk && (await tcg('de/sets/' + x.id))?.abbreviation?.official === n.abk;
      const name = flach(c.name.split(/[ -]/)[0]);
      c.punkte = (abk ? 2 : 0) + (name.length > 3 && flach(text).includes(name) ? 2 : 0);
      return c;
    })))).filter((c, i, alle) => c && alle.findIndex(x => x?.id === c.id) === i).sort((a, b) => b.punkte - a.punkte).slice(0, 5);
  scan.sicher = liste.length === 1 || (liste.length > 1 && liste[0].punkte > liste[1].punkte);
  return liste;
}

export async function scanne(datei) {
  const s = oeffneScan('Karte scannen');
  $('#dbody').innerHTML = '<p class="klein">Lese die Karte … (beim ersten Mal lädt die Texterkennung, das dauert etwas)</p>';
  let text = '', n = [];
  const st = ctx.getState();
  try {
    const bild = await createImageBitmap(datei), w = await texterkennung();
    for (const [oben, breite, modus] of [[0, 1, '3'], [.67, 1, '3'], [.9, .5, '6']]) {
      await w.setParameters({ tessedit_pageseg_mode: modus });
      text += '\n' + (await w.recognize(leinwand(bild, oben, breite))).data.text;
      n = leseNummer(text);
      if (s.magic) continue;
      if (n.length && !n[0].promo && text.includes('/' + n[0].gesamt) || n[0]?.promo) break;
    }
  } catch (e) {
    if (ctx.getOffen() === s) zeigeAuswahl([], 'Scan ging nicht: ' + e.message + '. Such die Karte von Hand:');
    return;
  }
  if (ctx.getOffen() !== s) return;
  const mg = leseMagic(text);
  if (!s.magic && mg.set && (!n.length || mg.nrs.length)) s.magic = true;
  if (s.magic) {
    $('#dbody').innerHTML = '<p class="klein">Suche die Karte …</p>';
    s.liste = await vorschlaegeMagic(mg);
    if (ctx.getOffen() !== s) return;
    if (s.sicher) return zeigeKarte(s.liste[0].id);
    return zeigeAuswahl(s.liste, s.liste.length ? 'Welche ist es? Tipp sie an.' : 'Karte nicht erkannt. Such von Hand:');
  }
  if (!n.length) return zeigeAuswahl([], 'Nummer nicht lesbar. Tipp: Karte nah und scharf fotografieren, ohne Spiegelung. Oder such von Hand:');
  $('#dbody').innerHTML = '<p class="klein">Suche die Karte …</p>';
  s.liste = await vorschlaege(n, text);
  if (ctx.getOffen() !== s) return;
  if (!s.liste.length && !(ctx.getAnsicht() === 'liste' && st.spiel === 'pokemon')) {
    const ml = await vorschlaegeMagic(mg);
    if (ctx.getOffen() !== s) return;
    if (ml.length) { s.magic = true; s.liste = ml; if (s.sicher) return zeigeKarte(ml[0].id); return zeigeAuswahl(ml, 'Welche ist es? Tipp sie an.'); }
  }
  if (s.sicher) return zeigeKarte(s.liste[0].id);
  zeigeAuswahl(s.liste, s.liste.length ? 'Welche ist es? Tipp sie an.' : 'Keine passende Karte gefunden (gelesen: ' + n.map(x => x.promo || x.nr + '/' + x.gesamt).join(', ') + '). Such von Hand:');
}

export async function sucheHand(q) {
  const s = scan, n = leseNummer(q);
  $('#dbody').innerHTML = '<p class="klein">Suche …</p>';
  if (s.magic) {
    const sn = q.trim().match(/^([a-z0-9]{3,5})\s+(\d{1,4}\w?)$/i), m = q.trim().match(/^(.+?)(?:\s+(\d{1,4}))?$/);
    const treffer = sn ? [await scry('cards/' + sn[1].toLowerCase() + '/' + sn[2])].filter(Boolean)
      : (await scry('cards/search?unique=prints&q=' + encodeURIComponent(m[1] + (m[2] ? ' cn:' + m[2] : ''))))?.data || [];
    s.liste = treffer.slice(0, 6).map(magicKarte);
  } else if (n.length) s.liste = await vorschlaege(n, q);
  else {
    const m = q.trim().match(/^(.+?)(?:\s+(\d{1,3}))?$/);
    const treffer = m ? await tcg('de/cards?name=' + encodeURIComponent(m[1])) || [] : [];
    s.liste = treffer.filter(c => !m[2] || c.localId.replace(/^0+/, '') === m[2]).slice(0, 6);
  }
  if (ctx.getOffen() === s) {
    zeigeAuswahl(s.liste, s.liste.length ? 'Welche ist es? Tipp sie an.' + (s.liste.length === 6 && !n.length ? ' (Nummer dazuschreiben grenzt ein, z. B. „Glurak 4“.)' : '') : 'Nichts gefunden.', q);
  }
}

export function zeigeAuswahl(liste, hinweis, q = '') {
  $('#dtitel').textContent = 'Karte finden';
  const spielTabs = `<div class="row zustand" data-tabs="scanspiel" style="margin-bottom:10px">` +
    `<button class="chip${!scan?.magic ? ' on' : ''}" data-scanspiel="pokemon">Pokémon</button>` +
    `<button class="chip${scan?.magic ? ' on' : ''}" data-scanspiel="magic">Magic</button></div>`;
  $('#dbody').innerHTML = spielTabs + `<p class="klein">${esc(hinweis)}</p>` +
    `<form id="sform" class="suche"><input id="sname" value="${esc(q)}" placeholder="${scan?.magic ? 'Name oder Set + Nummer, z. B. SLD 2144' : 'Name oder Nummer, z. B. Glurak 4'}" aria-label="Karte suchen" autocomplete="off">` +
    '<button class="chip">Suchen</button></form>' +
    (liste.length ? '<div class="grid wahl">' + liste.map(c =>
      `<button class="c" data-scan="${esc(c.id)}"><div class="pic">${kartenBild(c) ? `<img src="${esc(kartenBild(c))}" alt="${esc(c.name)}">` : `<div class="ph">${esc(c.name)}</div>`}</div>` +
      `<div class="t">${esc(c.name)}</div><div class="s"><span>${esc(c.set?.name || '')} ${esc(c.localId)}</span></div></button>`).join('') + '</div>' : '') +
    '<button class="zweit" id="nochmal">Mit Kamera scannen</button>';
  gleiteTabs($('#dbody'));
}

export async function zeigeKarte(id) {
  const s = scan;
  $('#dbody').innerHTML = '<p class="klein">Lade Karte …</p>';
  if (s.magic) {
    const [set, nr] = id.split('/'), m = await scry('cards/' + encodeURIComponent(set) + '/' + encodeURIComponent(nr));
    if (ctx.getOffen() !== s) return;
    if (!m) return zeigeAuswahl(s.liste, 'Karte konnte nicht geladen werden (offline?).');
    s.karte = { c: magicKarte(m), en: m.name }; s.neu = null;
    return zeichneScan();
  }
  const [c, en] = await Promise.all([tcg('de/cards/' + encodeURIComponent(id)), tcg('en/cards/' + encodeURIComponent(id))]);
  if (ctx.getOffen() !== s) return;
  if (!c) return zeigeAuswahl(s.liste, 'Karte konnte nicht geladen werden (offline?).');
  if (!c.image && en?.image) c.image = en.image;
  s.karte = { c, en: en?.name }; s.neu = null;
  zeichneScan();
}

function neuBox(c) {
  const n = scan.neu;
  if (!n) return `<button class="haupt" id="hinzu">Zur Sammlung hinzufügen</button>`;
  const karten = ctx.getKarten();
  const game = c.magic ? 'magic' : 'pokemon';
  const blaetterSpiel = [...new Set(karten.filter(k => k.game === game).map(k => k.sheet))];
  if (!c.magic && !blaetterSpiel.includes('Einzelkarten')) blaetterSpiel.push('Einzelkarten');
  if (!blaetterSpiel.length) blaetterSpiel.push('Magic');
  if (!blaetterSpiel.includes(n.sheet)) n.sheet = blaetterSpiel[0];
  const schalter = [['rh', c.magic ? 'Foil' : 'Reverse Holo'], ...(c.magic ? [['signed', 'Signiert'], ['altered', 'Gealtert']] : [])];
  return '<div class="kurvebox kauf neu"><div class="ktitel">Zur Sammlung hinzufügen</div>' +
    (blaetterSpiel.length > 1 ? '<div class="klein">In welche Reihe?</div><div class="row zustand" data-tabs="neublatt">' + blaetterSpiel.map(b =>
      `<button class="chip${b === n.sheet ? ' on' : ''}" data-neublatt="${esc(b)}">${esc(b.replace(/^(Pokémon|Magic)\s+/, ''))}</button>`).join('') + '</div>' : '') +
    '<div class="klein">Was trifft zu? (antippen = ja)</div><div class="row zustand">' + schalter.map(([f, name]) =>
      `<button class="chip${n[f] ? ' on' : ''}" data-neu="${f}" aria-pressed="${!!n[f]}">${name}</button>`).join('') + '</div>' +
    `<div class="row"><label>Kaufdatum<input type="date" id="ndatum" value="${esc(n.datum)}"></label>` +
    `<label>Kaufpreis (€)<input id="npreis" inputmode="decimal" placeholder="leer = unbekannt" value="${esc(n.preis)}"></label></div>` +
    '<button class="haupt" id="hinzufuegen">Hinzufügen</button><button class="zweit" id="hinzu-ab">Abbrechen</button></div>';
}

export function zeichneScan() {
  const { c, en } = scan.karte, cm = c.pricing?.cardmarket || {}, z = ZUSTAENDE.find(x => x[0] === scan.zustand);
  const karten = ctx.getKarten();
  const meineListe = karten.filter(k => k.id === c.id);
  const meine = meineListe.find(k => !k.rh) || meineListe[0];
  const game = c.magic ? 'magic' : 'pokemon', n = scan.neu;
  const ziel = Object.assign({ name: en || c.name, game, link: c.link }, meine ? { link: meine.link || c.link, rh: meine.rh, signed: meine.signed, altered: meine.altered } : {},
    n ? { rh: n.rh, signed: n.signed, altered: n.altered } : {});
  const zeilen = [
    ['Set', c.set?.name],
    ['Nummer', c.localId + (c.set?.cardCount?.official ? '/' + c.set.cardCount.official : '')],
    ['Seltenheit', c.rarity],
    ['Illustration', c.illustrator],
  ].filter(x => x[1]);
  const preise = [['Trend', cm.trend], [c.magic ? 'Trend Foil' : 'Trend Reverse Holo', cm['trend-holo']], ['Ø 1 Tag', cm.avg1], ['Ø 7 Tage', cm.avg7], ['Ø 30 Tage', cm.avg30]].filter(x => x[1] > 0);
  $('#dtitel').textContent = c.name;
  $('#dbody').innerHTML =
    `<div class="bigwrap">${kartenBild(c) ? `<img class="big" src="${esc(kartenBild(c, 'high'))}" alt="${esc(c.name)}">` : '<div class="big bigph">Kein Bild</div>'}</div>` +
    '<dl>' + zeilen.map(x => `<dt>${esc(x[0])}</dt><dd>${esc(x[1])}</dd>`).join('') + '</dl>' +
    `<div class="kurvebox"><div class="ktitel">Cardmarket</div>` +
    (preise.length ? `<div class="kopfzeile"><span>${eur(preise[0][1])}</span><span>${esc(preise[0][0])}</span></div>` +
      '<div class="schnitt">' + preise.slice(1).map(x => `<span class="nw">${esc(x[0])} <b>${eur(x[1])}</b></span>`).join(' · ') + '</div>'
      : '<p class="klein">Kein Preis bekannt.</p>') +
    `<p class="klein">Durchschnitt über alle Sprachen. Was die ${c.magic ? 'englische' : 'deutsche'} Karte im gewählten Zustand kostet, zeigt Cardmarket.</p>` +
    '<div class="ktitel">Zustand</div><div class="row zustand" data-tabs="zustand">' + ZUSTAENDE.map(x =>
      `<button class="chip${x[0] === scan.zustand ? ' on' : ''}" data-zustand="${x[0]}" aria-label="${x[2]}">${x[1]}</button>`).join('') + '</div></div>' +
    '<div class="links">' +
    `<a href="${esc(cmLink(ziel, z[0]))}" target="_blank" rel="noopener">Auf Cardmarket ansehen<small>${esc(cmInfo(ziel, z[0]))}</small></a></div>` +
    neuBox(c) +
    meineListe.map(m => `<button class="zweit" data-meine="${m.i}">In meiner Sammlung (${esc(m.sheet.replace(/^(Pokémon|Magic)\s+/, ''))}${m.rh ? ' · ' + (m.game === 'magic' ? 'Foil' : 'RH') : ''})${m.owned ? ' ✓' + (m.qty > 1 ? ' ×' + m.qty : '') : ''}</button>`).join('') +
    (scan.liste.length > 1 ? '<button class="zweit" id="falsch">Falsche Karte? Andere Vorschläge</button>' : '<button class="zweit" id="falsch">Falsche Karte? Von Hand suchen</button>') +
    '<button class="haupt" id="nochmal">Nächste Karte scannen</button>';
  gleiteTabs($('#dbody'));
  weicheBilder($('#dbody'));
}

export function merkeNeu() {
  if (scan?.neu && $('#ndatum')) {
    scan.neu.datum = $('#ndatum').value;
    scan.neu.preis = $('#npreis').value;
  }
}

export function starteHinzufuegen() {
  const c = scan.karte.c, st = ctx.getState();
  scan.neu = {
    sheet: c.magic ? (st.spiel === 'magic' && st.blatt !== 'Alle' ? st.blatt : '') : vermuteReihe(c),
    rh: !!c.magic && c.finishes?.length === 1 && c.finishes[0] === 'foil',
    signed: false, altered: false, datum: heuteIso(), preis: '',
  };
  zeichneScan();
  $('.neu')?.scrollIntoView({ behavior: 'smooth' });
}

export async function hinzufuegen() {
  merkeNeu();
  const s = scan, { c } = s.karte, n = s.neu, cfg = ctx.getCfg();
  const roh = n.preis.trim().replace(/\s|€/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
  const preis = roh === '' ? UNBEKANNT : Number(roh);
  if (preis !== UNBEKANNT && !(preis >= 0 && preis < 1e6)) return alert('Bitte einen Preis wie 12,50 eingeben (oder leer lassen).');
  if (!cfg) return alert('Erst mit der Tabelle verbinden.');
  $('#hinzufuegen').disabled = true; $('#hinzufuegen').textContent = 'Speichere …';
  let code = c.id.split('/')[0].toUpperCase(), date = c.date;
  if (!c.magic) { const set = await tcg('de/sets/' + c.set?.id); code = set?.abbreviation?.official || String(c.set?.id || '').toUpperCase(); date = set?.releaseDate; }
  const cm = c.pricing?.cardmarket || {};
  const add = {
    sheet: n.sheet, id: c.id, name: c.name, code, num: c.localId, rh: !!n.rh, signed: !!n.signed, altered: !!n.altered, date: date || '',
    img: kartenBild(c, 'high'), link: c.link || '', price: (n.rh ? cm['trend-holo'] : cm.trend) || '',
    buyDate: n.datum || '', buyPrice: preis === UNBEKANNT ? UNBEKANNT : Math.round(preis * 100) / 100,
  };
  try {
    const d = await holeJson(cfg.url, { method: 'POST', body: JSON.stringify({ key: cfg.key, add }) });
    if (!d.ok) throw new Error(d.error);
    await ctx.laden();
    const k = ctx.getKarten().find(x => x.id === add.id && x.rh === add.rh);
    ctx.meldung('Zur Sammlung hinzugefügt ✓');
    if (k) ctx.setFeierKarte(k);
    funken($('#hinzufuegen'));
    ctx.render();
    if (ctx.getOffen() === s && k) { ctx.setBlaettern([k]); ctx.zeigeDetail(k); }
  } catch (e) {
    if (ctx.getOffen() === s) { $('#hinzufuegen').disabled = false; $('#hinzufuegen').textContent = 'Hinzufügen'; }
    alert('Nicht gespeichert: ' + e.message);
  }
}
