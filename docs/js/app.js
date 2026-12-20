'use strict';
// Sammlung (Pokémon + Magic) – Hauptmodul.
// Enthält absichtlich keine Tabellen-ID, Script-Adresse oder Schlüssel:
// beides kommt per QR-Code aus der Tabelle („Pokémon-App → Einrichten“) und wird nur auf diesem Gerät gespeichert.

import {
  $, esc, eur, pz, deDatum, flach, debounce,
  lese, merke, hatKauf, gewinn, plusMinus, besonders, varName,
  kartenQty, kartenTrade, cmLink, cmInfo,
  SPIELE, UNBEKANNT, URL_MUSTER, setSchluessel,
} from './utils.js';
import {
  holeJson, info, setNamen, setGeprueft,
  sammleSets, setNameFuer, setLabel, ladeSetName,
} from './api.js';
import {
  merkeTab, gleiteTabs, zahlSpan, zaehleZahlen, resetZahl,
  weicheBilder, funken, wechselDesign,
} from './anim.js';
import { renderKurve, initChartPointer } from './chart.js';
import {
  initScanner, getScan, resetScan, scanne, sucheHand,
  oeffneManuelleSuche, wechselScanSpiel, zeigeAuswahl, zeigeKarte,
  zeichneScan, merkeNeu, starteHinzufuegen, hinzufuegen,
} from './scanner.js';
import {
  initExport, getExport, resetExport, oeffneExport,
  merkeExport, zeichneExportBild, speichereExport, teileExport,
} from './export.js';

// Bei Gleichstand: nach Datum, dann Reihenfolge der Tabelle. Karten ohne Datum/Preis stehen immer hinten.
const nachDatum = (a, b) => (!a.date - !b.date) || (a.date || '').localeCompare(b.date || '') || a.i - b.i;
const ohnePreis = (a, b) => !a.price - !b.price;
const SORTIER = {
  'Alt → neu': nachDatum,
  'Neu → alt': (a, b) => (!a.date - !b.date) || (b.date || '').localeCompare(a.date || '') || a.i - b.i,
  'Preis hoch': (a, b) => ohnePreis(a, b) || b.price - a.price || nachDatum(a, b),
  'Preis niedrig': (a, b) => ohnePreis(a, b) || a.price - b.price || nachDatum(a, b),
  'Gewinn hoch': (a, b) => (gewinn(a) == null) - (gewinn(b) == null) || gewinn(b) - gewinn(a) || nachDatum(a, b),
  'Name A–Z': (a, b) => a.name.localeCompare(b.name, 'de') || nachDatum(a, b),
};

let cfg = lese('cfg');
let karten = lese('karten') || [];
let warte = lese('warte') || [];
const standardFilter = () => ({ blatt: 'Alle', set: 'Alle', modus: 'Alle', sort: 'Alt → neu', spalten: 3 });
const bereinigeFilter = f => {
  const out = Object.assign(standardFilter(), f);
  if (!(out.sort in SORTIER)) out.sort = 'Alt → neu';
  if (![2, 3, 4].includes(Number(out.spalten))) out.spalten = 3;
  return out;
};
const gespeicherteAnsicht = lese('ansicht') || {};
const filterProSpiel = {};
Object.keys(SPIELE).forEach(g => {
  const quelle = gespeicherteAnsicht.spiele?.[g]
    || (!gespeicherteAnsicht.spiele && gespeicherteAnsicht.spiel === g ? gespeicherteAnsicht : null);
  filterProSpiel[g] = bereinigeFilter(quelle);
});
let aktivesSpiel = SPIELE[gespeicherteAnsicht.spiel] ? gespeicherteAnsicht.spiel : '';
const merkeAnsicht = () => merke('ansicht', { spiel: aktivesSpiel, spiele: filterProSpiel });
let st = aktivesSpiel ? filterProSpiel[aktivesSpiel] : standardFilter();
st.spiel = aktivesSpiel;
function waehleSpiel(g) {
  aktivesSpiel = SPIELE[g] ? g : '';
  if (aktivesSpiel && !filterProSpiel[aktivesSpiel]) filterProSpiel[aktivesSpiel] = standardFilter();
  st = aktivesSpiel ? filterProSpiel[aktivesSpiel] : standardFilter();
  st.spiel = aktivesSpiel;
  merkeAnsicht();
}
let filterOffen = false;
let suchbegriff = '';
const merkeOrt = a => { try { sessionStorage.setItem('sammlung.ort', a); } catch {} };
const letzterOrt = (() => { try { return sessionStorage.getItem('sammlung.ort'); } catch { return null; } })();
let ansicht = cfg ? (letzterOrt === 'liste' && SPIELE[st.spiel] ? 'liste' : 'start') : 'setup';
let offen = null;
let feierKarte = null;
let sichtbar = [], blaettern = [];
const verlauf = {};
let spanne = '1M';

// Gesamt-Portfolio-Verlauf (Startseite)
let portfolio = lese('portfolio'); // { all: [...], pokemon: [...], magic: [...] } | null
let portfolioStatus = '';
let portfolioTab = 'all';
let portfolioSpanne = '1M';

let bilderVorgeladen = false;

function meldung(text, fehler) {
  $('#meldung').textContent = text || '';
  $('#meldung').className = fehler ? 'fehler' : '';
}

// ---------- QR-Code-Link: …/#url=…&key=… ----------
const vorschlag = { url: cfg?.url || '', key: '' };
function ausLink() {
  const h = new URLSearchParams(location.hash.slice(1));
  if (!h.has('url')) return false;
  vorschlag.url = h.get('url'); vorschlag.key = h.get('key') || '';
  history.replaceState(null, '', location.pathname);
  ansicht = 'setup';
  meldung('Werte aus dem QR-Code übernommen – tippe auf „Verbinden“.');
  return true;
}
ausLink();
addEventListener('hashchange', () => { if (ausLink()) render(); });

// ---------- Verbindung & Sync ----------
const schluessel = k => k.check ? (k.game ? [k.game, k.check.code, k.check.num, !!k.check.rh].join('|') : k.sheet + '|' + k.row)
  : [k.game, k.code, k.num, !!k.rh].join('|');
const finde = w => karten.find(k => schluessel(k) === schluessel(w) || (!w.game && k.sheet + '|' + k.row === schluessel(w)));

function nummerieren() {
  karten.forEach((k, i) => {
    k.i = i;
    k.game ||= 'pokemon';
    k.qty = k.owned ? Math.max(1, Math.floor(Number(k.qty) || 1)) : 0;
    k.trade = k.owned ? Math.min(k.qty, Math.max(0, Math.floor(Number(k.trade) || 0))) : 0;
  });
}

async function laden(c = cfg) {
  const d = await holeJson(c.url + '?key=' + encodeURIComponent(c.key));
  if (!d.ok) throw new Error(d.error);
  karten = d.cards;
  nummerieren();
  // Noch nicht gesendete Änderungen wieder drüberlegen
  warte.forEach(w => {
    const k = finde(w);
    if (!k) return;
    k.owned = w.owned;
    if (w.qty !== undefined) k.qty = w.qty;
    else k.qty = k.owned ? Math.max(1, k.qty || 1) : 0;
    if (w.trade !== undefined) k.trade = w.trade;
    else if (!k.owned) k.trade = 0;
    if (w.buy) { k.buyDate = w.buy.date; k.buyPrice = w.buy.price === '' ? null : w.buy.price; }
    if (w.extra) { k.signed = w.extra.signed; k.altered = w.extra.altered; }
  });
  merke('karten', karten);
  bereinigeBilderCache();
}

async function ladePortfolio(erzwingen = false) {
  if (!cfg || (portfolioStatus === 'lädt' && !erzwingen)) return;
  portfolioStatus = 'lädt';
  if (ansicht === 'start' && !portfolio) render();
  try {
    const d = await holeJson(cfg.url + '?key=' + encodeURIComponent(cfg.key) + '&portfolio=1');
    if (d.ok && d.portfolio) {
      portfolio = d.portfolio;
      merke('portfolio', portfolio);
    }
    portfolioStatus = '';
  } catch {
    portfolioStatus = 'offline';
  }
  if (ansicht === 'start') render();
}

let sendet = false;
async function sync() {
  zeigeSync();
  if (sendet || !warte.length || !cfg) return;
  sendet = true;
  zeigeSync('Speichere …');
  try {
    while (warte.length) {
      const w = warte[0];
      const d = await holeJson(cfg.url, { method: 'POST', body: JSON.stringify({ key: cfg.key, ...w }) });
      if (!d.ok && (d.error === 'Falscher Schlüssel' || d.besetzt)) { meldung('Nicht gespeichert: ' + d.error + ' – die Änderungen bleiben gemerkt.', true); break; }
      warte.shift(); merke('warte', warte);
      if (!d.ok) { meldung('Nicht gespeichert: ' + d.error, true); await laden(); render(); }
    }
    zeigeSync();
  } catch {
    zeigeSync('Offline');
  } finally {
    sendet = false;
  }
}

function zeigeSync(zustand) {
  const el = $('#sync');
  el.hidden = !warte.length;
  if (!warte.length) return;
  const n = warte.length === 1 ? '1 Änderung wartet' : warte.length + ' Änderungen warten';
  el.innerHTML = `<span>${zustand === 'Offline' ? 'Offline – ' + n + ' aufs Speichern' : zustand || n + ' aufs Speichern'}</span>` +
    (zustand === 'Speichere …' ? '' : '<button id="jetzt-sync">Jetzt senden</button>');
}

async function auffrischen() {
  if (!cfg || offen) return;
  await sync();
  try {
    await laden();
    if (!offen && (ansicht === 'liste' || ansicht === 'start')) render();
  } catch {}
  if (ansicht === 'start') ladePortfolio();
  if (!bilderVorgeladen) bilderVorladen();
}

// Bilder einmal pro Sitzung behutsam für Offline vorladen (nicht bei Daten-Sparmodus)
function bilderVorladen(manuell = false) {
  if (!navigator.onLine) return;
  if (!manuell && navigator.connection?.saveData) return;
  bilderVorgeladen = true;
  const urls = [...new Set(karten.map(k => k.img).filter(Boolean))];
  if (!urls.length) return;
  const starte = async () => {
    let schonDa = new Set();
    if ('caches' in window) {
      try {
        const c = await caches.open('sammlung-bilder');
        const keys = await c.keys();
        schonDa = new Set(keys.map(r => r.url));
      } catch {}
    }
    const offenUrls = urls.filter(u => !schonDa.has(u));
    if (manuell && !offenUrls.length) return meldung('Alle Kartenbilder sind bereits offline gespeichert ✓');
    if (manuell) meldung(`Lade ${offenUrls.length} Kartenbilder für Offline …`);
    let fertig = 0;
    const arbeiter = Array.from({ length: 4 }, async () => {
      while (offenUrls.length) {
        const u = offenUrls.shift();
        await new Promise(ok => {
          const img = new Image();
          img.onload = img.onerror = ok;
          img.src = u;
        });
        fertig++;
      }
    });
    await Promise.all(arbeiter);
    if (manuell) meldung(`${fertig} Kartenbilder offline gespeichert ✓`);
  };
  starte();
}

// Veraltete Bilder aus dem Service-Worker-Cache aufräumen
function bereinigeBilderCache() {
  if (!navigator.serviceWorker?.controller) return;
  const gueltig = karten.map(k => k.img).filter(Boolean);
  if (gueltig.length) navigator.serviceWorker.controller.postMessage({ typ: 'bilder-bereinigen', urls: gueltig });
}

function vormerken(k, buy, extra) {
  merke('karten', karten);
  const alt = warte.find(w => schluessel(w) === schluessel(k));
  warte = warte.filter(w => w !== alt);
  warte.push({
    game: k.game, sheet: k.sheet, row: k.row,
    owned: k.owned, qty: kartenQty(k), trade: kartenTrade(k),
    check: { code: k.code, num: k.num, rh: k.rh },
    buy: buy || alt?.buy, extra: extra || alt?.extra,
  });
  merke('warte', warte);
  render();
  if (offen === k) zeichneDetail();
  sync();
}

// Schnelles Umschalten „Im Besitz / Fehlt“ direkt in der Detailansicht
function schalteBesitz(neuBesitz, knopf) {
  const k = offen;
  if (!k || k.owned === neuBesitz) return;
  k.owned = neuBesitz;
  k.qty = neuBesitz ? Math.max(1, k.qty || 1) : 0;
  if (!neuBesitz) k.trade = 0;
  if (neuBesitz) { feierKarte = k; funken(knopf); }
  vormerken(k);
}

function aendereMenge(feld, delta) {
  const k = offen;
  if (!k || !k.owned) return;
  if (feld === 'qty') {
    const neu = Math.min(999, Math.max(1, kartenQty(k) + delta));
    if (neu === k.qty) return;
    k.qty = neu;
    if (k.trade > k.qty) k.trade = k.qty;
  } else {
    const neu = Math.min(kartenQty(k), Math.max(0, kartenTrade(k) + delta));
    if (neu === k.trade) return;
    k.trade = neu;
  }
  vormerken(k);
}

// Kaufdaten aus der Kartenseite übernehmen
function kaufen(unbekannt, knopf) {
  const k = offen, datum = $('#kdatum').value, warBesitz = !!k.owned;
  if (unbekannt) {
    k.buyDate = datum; k.buyPrice = UNBEKANNT; k.owned = true;
    k.qty = Math.max(1, k.qty || 1);
    if (!warBesitz) { feierKarte = k; funken(knopf); }
    return vormerken(k, { date: datum, price: UNBEKANNT });
  }
  const roh = $('#kpreis').value.trim().replace(/\s|€/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
  const preis = roh === '' ? '' : Number(roh);
  if (preis !== '' && !(preis >= 0 && preis < 1e6)) return alert('Bitte einen Preis wie 12,50 eingeben.');
  k.buyDate = datum; k.buyPrice = preis === '' ? null : preis;
  if (preis !== '') {
    k.owned = true;
    k.qty = Math.max(1, k.qty || 1);
  }
  if (!warBesitz && k.owned) { feierKarte = k; funken(knopf); }
  vormerken(k, { date: datum, price: preis === '' ? '' : Math.round(preis * 100) / 100 });
}

// ---------- Statistik & Anzeige ----------
const summe = (a, f = 'price') => a.reduce((s, k) => s + k[f], 0);
const wertBesitz = a => a.reduce((s, k) => s + (k.owned ? k.price * kartenQty(k) : 0), 0);

function statistik(liste, p = 'st', kompakt = false) {
  const hab = liste.filter(k => k.owned);
  const stueck = hab.reduce((s, k) => s + kartenQty(k), 0);
  const stueckInfo = stueck > hab.length ? ` (${stueck} Stk.)` : '';
  const gekauft = liste.filter(k => gewinn(k) != null), bezahlt = summe(gekauft, 'buyPrice'), d = summe(gekauft) - bezahlt;
  const zeile1 = `<div class="stats">${zahlSpan(p + '-h', hab.length, 'int')} von ${zahlSpan(p + '-n', liste.length, 'int')} Karten${stueckInfo} · ${zahlSpan(p + '-hw', wertBesitz(hab), 'eur')} von ${zahlSpan(p + '-gw', summe(liste), 'eur')}</div>`;
  const zeile2 = !kompakt && gekauft.length
    ? `<div class="stats">Bezahlt ${zahlSpan(p + '-bz', bezahlt, 'eur')} · heute ${zahlSpan(p + '-ht', summe(gekauft), 'eur')} · <span class="${d < 0 ? 'minus' : 'plus'}">${zahlSpan(p + '-df', d, 'pm')}${bezahlt ? ' (' + zahlSpan(p + '-pz', d / bezahlt * 100, 'pz') + ')' : ''}</span></div>`
    : '';
  return zeile1 + zeile2 + `<div class="bar"><i style="width:${liste.length ? hab.length / liste.length * 100 : 0}%"></i></div>`;
}

function chips(liste, feld) {
  return `<div class="row" data-tabs="${feld}">` + liste.map(x =>
    `<button class="chip${x === st[feld] ? ' on' : ''}" data-feld="${feld}" data-wert="${esc(x)}">${esc(x.replace(/^(Pokémon|Magic)\s+/, ''))}</button>`).join('') + '</div>';
}

function aktiveFilterAnzahl() {
  let n = 0;
  if (st.blatt !== 'Alle') n++;
  if (st.modus !== 'Alle') n++;
  if (st.set !== 'Alle') n++;
  if (st.sort !== 'Alt → neu') n++;
  return n;
}

function portfolioBox() {
  if (!cfg) return '';
  const tabs = `<div class="row spannen" data-tabs="port-tab" style="margin:6px 0 8px">` +
    [['all', 'Gesamt'], ['pokemon', 'Pokémon'], ['magic', 'Magic']].map(([w, n]) =>
      `<button class="chip${w === portfolioTab ? ' on' : ''}" data-port-tab="${w}">${n}</button>`).join('') + '</div>';
  const punkte = portfolio ? (portfolio[portfolioTab] || []) : null;
  return renderKurve({
    titel: 'Wertentwicklung',
    punkte,
    ladestatus: portfolioStatus,
    spanne: portfolioSpanne,
    spanneAttr: 'port-spanne',
    tabsKey: 'port-spanne',
    prefix: 'p-' + portfolioTab,
    extraTabs: tabs,
    offlineText: 'Verlauf wird geladen … (oder offline)',
  });
}

function ladeFehlendeSetNamen(liste) {
  if (!navigator.onLine) return;
  const offenSets = [];
  for (const k of liste) {
    const key = setSchluessel(k);
    if (!key || info[k.id]?.set || setNamen[key] || setGeprueft.has(key)) continue;
    setGeprueft.add(key);
    offenSets.push(ladeSetName(k));
  }
  if (!offenSets.length) return;
  Promise.all(offenSets).then(() => {
    const sel = $('#set');
    if (!sel || ansicht !== 'liste' || document.activeElement === sel) return;
    const aktuell = sel.value;
    const imBlatt = karten.filter(k => k.game === st.spiel && (st.blatt === 'Alle' || k.sheet === st.blatt));
    const sets = sammleSets(imBlatt);
    sel.innerHTML = `<option value="Alle">Alle Sets (${sets.length})</option>` + sets.map(s =>
      `<option value="${esc(s.code)}"${s.code === aktuell ? ' selected' : ''}>${esc(setLabel(s))}</option>`).join('');
  });
}

function render() {
  const oben = $('#oben'), main = $('#inhalt');
  if (ansicht === 'setup' || ansicht === 'einst') {
    oben.innerHTML = '';
    const exportName = lese('exportName') || '';
    main.innerHTML = ansicht === 'setup' ? `<div class="setup">
      <h2>Mit deiner Tabelle verbinden</h2>
      <p class="klein">Öffne die Tabelle „Karten Sammlung“, Menü „Pokémon-App → Einrichten“ und scanne den QR-Code. Oder kopiere beide Werte hierher.</p>
      <label>Script-Adresse<textarea id="s-url" rows="3" autocomplete="off">${esc(vorschlag.url)}</textarea></label>
      <label>Schlüssel<input id="s-key" value="${esc(vorschlag.key)}" autocomplete="off"></label>
      <button class="haupt" id="verbinden">Verbinden</button>
      ${cfg ? '<button class="zweit" id="abbrechen">Abbrechen</button>' : ''}</div>`
      : `<div class="setup"><h2>Einstellungen</h2>
      <p class="klein">Verbunden mit deiner Tabelle. ${karten.length} Karten geladen.</p>
      <p class="klein">Aussehen</p>
      <div class="row" data-tabs="design">${[['system', 'System'], ['light', 'Hell'], ['dark', 'Dunkel']].map(([w, n]) =>
        `<button class="chip${(lese('design') || 'system') === w ? ' on' : ''}" data-design="${w}">${n}</button>`).join('')}</div>
      <label>Dein Name (für Such- &amp; Tauschlisten-Export)<input id="einst-name" value="${esc(exportName)}" placeholder="z. B. Jens (leer = ohne Name)" autocomplete="off"></label>
      <button class="zweit" id="bilder-laden">Alle Kartenbilder für Offline laden</button>
      <button class="zweit" id="neu-verbinden">Neu verbinden (QR-Code)</button>
      <button class="zweit" id="trennen">Verbindung von diesem Handy löschen</button>
      <button class="haupt" id="abbrechen">Fertig</button></div>`;
    gleiteTabs(main);
    return;
  }

  if (ansicht === 'start' || !SPIELE[st.spiel]) {
    ansicht = 'start';
    merkeOrt('start');
    $('h1').textContent = 'Sammlung';
    oben.innerHTML = '';
    main.innerHTML = '<div class="setup start"><div class="spiele">' + Object.keys(SPIELE).map(g =>
      `<button class="spiel" data-spiel="${g}"><span>${SPIELE[g]}</span></button>`).join('') + '</div>' +
      '<h2>Gesamt</h2>' + statistik(karten, 'start-all') +
      portfolioBox() +
      Object.keys(SPIELE).map(g => `<h3>${SPIELE[g]}</h3>` + statistik(karten.filter(k => k.game === g), 'start-' + g)).join('') + '</div>';
    gleiteTabs(main);
    zaehleZahlen(main);
    if (!portfolio && !portfolioStatus) ladePortfolio();
    return;
  }

  merkeOrt('liste');
  $('h1').innerHTML = `<button id="start" aria-label="Zurück zur Übersicht">‹ ${SPIELE[st.spiel]}</button>`;
  const imSpiel = karten.filter(k => k.game === st.spiel);
  const blaetter = ['Alle', ...new Set(imSpiel.map(k => k.sheet))];
  if (!blaetter.includes(st.blatt)) st.blatt = 'Alle';
  const imBlatt = imSpiel.filter(k => st.blatt === 'Alle' || k.sheet === st.blatt);
  const sets = sammleSets(imBlatt);
  if (st.set !== 'Alle' && !sets.some(s => s.code === st.set)) st.set = 'Alle';
  const imSet = imBlatt.filter(k => st.set === 'Alle' || String(k.code || '').trim() === st.set);
  const setOptionen = `<option value="Alle">Alle Sets (${sets.length})</option>` + sets.map(s =>
    `<option value="${esc(s.code)}"${s.code === st.set ? ' selected' : ''}>${esc(setLabel(s))}</option>`).join('');
  const anzFilter = aktiveFilterAnzahl();
  const hatTausch = imSpiel.some(k => kartenTrade(k) > 0);
  const modi = hatTausch ? ['Alle', 'Fehlt', 'Habe ich', 'Tausch'] : ['Alle', 'Fehlt', 'Habe ich'];
  if (!modi.includes(st.modus)) st.modus = 'Alle';

  oben.innerHTML =
    `<div class="row suchleiste">` +
    `<input id="suchfeld" type="search" placeholder="Name, Nummer oder Set …" autocomplete="off" spellcheck="false" value="${esc(suchbegriff)}"${suchbegriff ? ' class="aktiv"' : ''}>` +
    `<button type="button" id="suche-weg" aria-label="Suche leeren"${suchbegriff ? '' : ' hidden'}>×</button>` +
    `<button type="button" id="filter-toggle" class="chip${filterOffen || anzFilter ? ' on' : ''}" aria-expanded="${filterOffen}">Filter${anzFilter ? ' (' + anzFilter + ')' : ''} ${filterOffen ? '▴' : '▾'}</button>` +
    `</div>` +
    `<div id="stats"></div>` +
    `<div id="filter-panel"${filterOffen ? '' : ' hidden'}>` +
    (blaetter.length > 2 ? chips(blaetter, 'blatt') : '') +
    chips(modi, 'modus') +
    `<div class="row filter">` +
    (sets.length > 1 ? `<select id="set" aria-label="Set filtern"${st.set !== 'Alle' ? ' class="aktiv"' : ''}>${setOptionen}</select>` : '') +
    `<select id="sort" aria-label="Sortierung">${Object.keys(SORTIER).map(s => `<option${s === st.sort ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select></div>` +
    `<div class="row spalten-wahl" data-tabs="spalten"><span class="klein">Spalten</span>` +
    [2, 3, 4].map(n => `<button class="chip${Number(st.spalten) === n ? ' on' : ''}" data-spalten="${n}">${n}</button>`).join('') +
    `</div></div>`;
  ladeFehlendeSetNamen(imBlatt);

  renderKarten(imSet);
  gleiteTabs(oben);
}

function passtSuche(k, q) {
  if (!q) return true;
  const ql = q.toLowerCase();
  const felder = [k.name, k.code, k.num, `${k.code || ''} ${k.num || ''}`, setNameFuer(k)];
  if (felder.some(f => String(f || '').toLowerCase().includes(ql))) return true;
  const qf = flach(q);
  return !!qf && felder.some(f => flach(f || '').includes(qf));
}

function renderKarten(imSet) {
  const main = $('#inhalt'), statsEl = $('#stats');
  if (!imSet) {
    imSet = karten.filter(k => k.game === st.spiel &&
      (st.blatt === 'Alle' || k.sheet === st.blatt) &&
      (st.set === 'Alle' || String(k.code || '').trim() === st.set));
  }
  const treffer = suchbegriff ? imSet.filter(k => passtSuche(k, suchbegriff)) : imSet;
  if (statsEl) { statsEl.innerHTML = statistik(treffer, 'liste-' + st.spiel, !filterOffen); zaehleZahlen(statsEl); }
  let zeigen = treffer.filter(k => {
    if (st.modus === 'Alle') return true;
    if (st.modus === 'Fehlt') return !k.owned;
    if (st.modus === 'Habe ich') return k.owned;
    if (st.modus === 'Tausch') return kartenTrade(k) > 0;
    return true;
  });
  zeigen = zeigen.slice().sort(SORTIER[st.sort]);
  sichtbar = zeigen;
  const istExportModus = (st.modus === 'Fehlt' || st.modus === 'Tausch') && zeigen.length;
  const exportText = st.modus === 'Tausch'
    ? [zeigen.length === 1 ? '1 Tauschkarte' : zeigen.length + ' Tauschkarten', 'Tauschliste exportieren']
    : [zeigen.length === 1 ? '1 offene Karte' : zeigen.length + ' offene Karten', 'Offene exportieren'];
  const exportLeiste = istExportModus
    ? `<div class="export-leiste"><span class="klein">${exportText[0]}</span><button class="chip" id="offene-export">${exportText[1]}</button></div>`
    : '';
  const spalten = Number(st.spalten) || 3;
  main.innerHTML = zeigen.length ? exportLeiste + `<div class="grid cols-${spalten}">` + zeigen.map(k => {
    const qty = kartenQty(k), tr = kartenTrade(k);
    return `<div class="c${k.owned ? '' : ' fehlt'}" data-i="${k.i}"><div class="pic">` +
      (k.img ? `<img loading="lazy" src="${esc(k.img)}" alt="${esc(k.name)}">` : `<div class="ph">${esc(k.name)}<br>${esc(k.code)} ${esc(k.num)}</div>`) +
      (k.rh ? `<span class="rh">${k.game === 'magic' ? 'Foil' : 'RH'}</span>` : '') +
      (qty > 1 ? `<span class="rh menge">×${qty}</span>` : '') +
      (tr > 0 ? `<span class="rh tausch">⇄${tr}</span>` : '') +
      (besonders(k) ? `<span class="rh sig">${besonders(k)}</span>` : '') +
      '</div>' +
      `<div class="t">${esc(k.name)}</div><div class="s"><span>${esc(k.code)} ${esc(k.num)}</span><span>${gewinn(k) != null ? plusMinus(gewinn(k)) : k.price ? eur(k.price) : ''}</span></div></div>`;
  }).join('') + '</div>' : `<p class="setup klein">${suchbegriff ? `Keine Karte mit „${esc(suchbegriff)}“ gefunden.` : 'Keine Karten in dieser Ansicht.'}</p>`;
  weicheBilder(main);
}

const renderKartenDebounced = debounce(() => renderKarten(), 150);

// ---------- Detailansicht ----------
const hatRhVariante = k => karten.some(x => x.rh && x.sheet === k.sheet && x.code === k.code && x.num === k.num);

function zeigeDetail(k, richtung) {
  if (!offen) { history.pushState({ detail: 1 }, ''); blaettern = sichtbar.slice(); }
  if (offen !== k) resetZahl('v-preis', 'v-diff', 'v-proz');
  offen = k;
  $('#dtitel').textContent = k.name;
  const pos = blaettern.indexOf(k);
  $('#dpos').textContent = pos >= 0 && blaettern.length > 1 ? (pos + 1) + ' / ' + blaettern.length : '';
  $('#detail').classList.add('offen');
  $('#detail').scrollTop = 0;
  document.body.style.overflow = 'hidden';
  zeichneDetail();
  if (richtung) {
    const b = $('#dbody');
    b.classList.remove('von-rechts', 'von-links');
    void b.offsetWidth;
    b.classList.add(richtung > 0 ? 'von-rechts' : 'von-links');
  }
  if (k.id && !info[k.id]) {
    const magic = k.game === 'magic', [set, nr] = k.id.split('/');
    fetch(magic ? 'https://api.scryfall.com/cards/' + encodeURIComponent(set.trim().toLowerCase()) + '/' + encodeURIComponent((nr || '').trim())
      : 'https://api.tcgdex.net/v2/de/cards/' + encodeURIComponent(k.id))
      .then(r => r.json())
      .then(c => {
        info[k.id] = magic ? { set: c.set_name, rarity: c.rarity, illustrator: c.artist, date: c.released_at }
          : { set: c.set?.name, rarity: c.rarity, illustrator: c.illustrator, cm: c.pricing?.cardmarket };
        if (offen === k) zeichneDetail();
      })
      .catch(() => {});
  }
  const vk = k.id + '|' + (k.rh ? 1 : 0);
  if (k.id && cfg && !verlauf[vk]) {
    verlauf[vk] = 'lädt';
    holeJson(cfg.url + '?key=' + encodeURIComponent(cfg.key) + '&verlauf=' + encodeURIComponent(k.id) + '&rh=' + (k.rh ? 1 : 0))
      .then(d => { verlauf[vk] = d.ok ? d.punkte : []; })
      .catch(() => { delete verlauf[vk]; })
      .then(() => { if (offen === k) zeichneDetail(); });
  }
}

function besitzBox(k) {
  const qty = kartenQty(k), tr = kartenTrade(k);
  return `<div class="kurvebox besitzbox">` +
    `<div class="row" data-tabs="besitz">` +
    `<button class="chip${!k.owned ? ' on' : ''}" data-besitz="0">Fehlt</button>` +
    `<button class="chip${k.owned ? ' on' : ''}" data-besitz="1">Im Besitz</button>` +
    `</div>` +
    (k.owned ? `<div class="mengen">` +
      `<div class="menge-zeile"><span class="klein">Anzahl</span><div class="stepper">` +
      `<button class="chip" data-menge="qty" data-delta="-1" aria-label="Anzahl verringern"${qty <= 1 ? ' disabled' : ''}>−</button>` +
      `<b>${qty}</b>` +
      `<button class="chip" data-menge="qty" data-delta="1" aria-label="Anzahl erhöhen">+</button></div></div>` +
      `<div class="menge-zeile"><span class="klein">Zum Tauschen</span><div class="stepper">` +
      `<button class="chip" data-menge="trade" data-delta="-1" aria-label="Tausch-Anzahl verringern"${tr <= 0 ? ' disabled' : ''}>−</button>` +
      `<b>${tr}</b>` +
      `<button class="chip" data-menge="trade" data-delta="1" aria-label="Tausch-Anzahl erhöhen"${tr >= qty ? ' disabled' : ''}>+</button></div></div>` +
      `</div>` : '') +
    `</div>`;
}

function kaufBox(k) {
  const g = gewinn(k);
  return `<div class="kurvebox kauf"><div class="ktitel">Mein Kauf</div>` +
    (g != null ? `<div class="kopfzeile"><span>${plusMinus(g)}</span><span class="${g < 0 ? 'minus' : 'plus'}">${k.buyPrice ? (g < 0 ? '−' : '+') + pz(Math.abs(g / k.buyPrice * 100)) : ''}</span></div>` +
      `<div class="klein">${k.buyPrice ? 'Bezahlt ' + eur(k.buyPrice) : 'Geschenkt'}${k.buyDate ? ' am ' + deDatum(k.buyDate) : ''} · heute ${eur(k.price)}</div>` : '') +
    (k.owned && k.buyPrice === UNBEKANNT ? '<div class="klein">Habe ich · Kaufpreis unbekannt</div>' : '') +
    `<div class="row"><label>Kaufdatum<input type="date" id="kdatum" value="${esc(k.buyDate || '')}"></label>` +
    `<label>Kaufpreis (€)<input id="kpreis" inputmode="decimal" placeholder="z. B. 12,50" value="${hatKauf(k) ? esc(k.buyPrice.toFixed(2).replace('.', ',')) : ''}"></label></div>` +
    `<button class="zweit" id="kspeichern">Kauf speichern</button>` +
    (k.buyPrice === UNBEKANNT ? '' : '<button class="zweit" id="kunbekannt">Habe ich, Preis unbekannt</button>') +
    (k.game === 'magic' ? '<div class="ktitel">Besonderheit</div><div class="row zustand">' + [['signed', 'Signiert'], ['altered', 'Gealtert']].map(([f, n]) =>
      `<button class="chip${k[f] ? ' on' : ''}" data-merkmal="${f}" aria-pressed="${!!k[f]}">${n}</button>`).join('') + '</div>' : '') + '</div>';
}

function zeichneDetail() {
  const k = offen, i = info[k.id] || {};
  const zeilen = [
    ['Set', [i.set, k.code].filter(Boolean).join(' · ')],
    ['Nummer', k.num],
    ['Erschienen', deDatum(k.date || i.date)],
    [varName(k), k.rh ? 'Ja' : 'Nein'],
    ['Seltenheit', i.rarity],
    ['Illustration', i.illustrator],
    ['Preis (Trend)', k.price ? eur(k.price) : ''],
    ['Besonderheit', besonders(k)],
    ['Reihe', k.sheet],
  ].filter(z => z[1]);
  const neuBesitz = feierKarte === k;
  if (neuBesitz) feierKarte = null;
  const vk = k.id ? k.id + '|' + (k.rh ? 1 : 0) : '';
  const v = vk ? verlauf[vk] : null;
  const kurveHtml = k.id ? renderKurve({
    titel: 'Preisverlauf',
    punkte: Array.isArray(v) ? v : null,
    ladestatus: v === 'lädt' ? 'lädt' : '',
    spanne,
    spanneAttr: 'spanne',
    tabsKey: 'spanne',
    prefix: 'v',
    kaufpreis: hatKauf(k) ? k.buyPrice : null,
    offlineText: cfg ? 'Verlauf nicht erreichbar (offline?)' : '',
  }) : '';

  $('#dbody').innerHTML =
    `<div class="bigwrap${k.rh ? ' holo' : ''}${neuBesitz ? ' neu-besitz' : ''}">` +
    (k.img ? `<img class="big" src="${esc(k.img)}" alt="${esc(k.name)}">` : '<div class="big bigph">Kein Bild</div>') +
    (k.rh ? `<span class="variante rh-gross">${varName(k)}</span>`
      : hatRhVariante(k) ? '<span class="variante normal-gross">Normal</span>' : '') +
    (k.owned ? `<span class="ecke" aria-hidden="true"><b>${kartenQty(k) > 1 ? kartenQty(k) + '× Besitz' : 'Im Besitz'}</b></span>` : '') +
    '</div>' +
    besitzBox(k) +
    '<dl>' + zeilen.map(z => `<dt>${esc(z[0])}</dt><dd>${esc(z[1])}</dd>`).join('') + '</dl>' +
    kaufBox(k) + kurveHtml +
    '<div class="links">' +
    `<a href="${esc(cmLink(k))}" target="_blank" rel="noopener">Auf Cardmarket ansehen<small>${esc(cmInfo(k))}</small></a></div>`;
  gleiteTabs($('#dbody'));
  zaehleZahlen($('#dbody'));
  weicheBilder($('#dbody'));
}

function schliesseDetail() {
  offen = null;
  resetExport();
  resetScan();
  $('#detail').classList.remove('offen');
  document.body.style.overflow = '';
}

// ---------- Module initialisieren ----------
initChartPointer();
initScanner({
  getState: () => st,
  getAnsicht: () => ansicht,
  getOffen: () => offen,
  setOffen: v => { offen = v; },
  getCfg: () => cfg,
  getKarten: () => karten,
  laden,
  meldung,
  render,
  zeigeDetail,
  setFeierKarte: k => { feierKarte = k; },
  setBlaettern: b => { blaettern = b; },
});
initExport({
  getState: () => st,
  getSichtbar: () => sichtbar,
  getKarten: () => karten,
  getOffen: () => offen,
  setOffen: v => { offen = v; },
  hatRhVariante,
});

// ---------- Bedienung ----------
function leiste() {
  $('meta[name=theme-color]').content = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
}

document.addEventListener('click', async e => {
  const t = e.target.closest('button, .c');
  if (!t) return;
  const k = i => karten.find(x => x.i === +i);
  const scan = getScan(), exp = getExport();

  if (t.dataset.design) {
    merkeTab(t);
    return wechselDesign(t.dataset.design, t, () => { leiste(); render(); });
  }
  if (t.dataset.spanne) { merkeTab(t); spanne = t.dataset.spanne; return zeichneDetail(); }
  if (t.dataset.portTab) { merkeTab(t); portfolioTab = t.dataset.portTab; return render(); }
  if (t.dataset.portSpanne) { merkeTab(t); portfolioSpanne = t.dataset.portSpanne; return render(); }
  if (t.dataset.spiel) { suchbegriff = ''; filterOffen = false; waehleSpiel(t.dataset.spiel); ansicht = 'liste'; history.pushState({ liste: 1 }, ''); window.scrollTo(0, 0); return render(); }
  if (t.dataset.feld) { merkeTab(t); st[t.dataset.feld] = t.dataset.wert; merkeAnsicht(); return render(); }
  if (t.dataset.spalten) { merkeTab(t); st.spalten = +t.dataset.spalten; merkeAnsicht(); return render(); }
  if (t.dataset.besitz !== undefined) { merkeTab(t); return schalteBesitz(t.dataset.besitz === '1', t); }
  if (t.dataset.menge) return aendereMenge(t.dataset.menge, +t.dataset.delta);
  if (t.dataset.scan) return zeigeKarte(t.dataset.scan);
  if (t.dataset.scanspiel) { merkeTab(t); return wechselScanSpiel(t.dataset.scanspiel === 'magic'); }
  if (t.dataset.meine !== undefined) { const m = k(t.dataset.meine); if (m) { blaettern = [m]; return zeigeDetail(m); } return; }
  if (t.dataset.merkmal) { const m = offen; m[t.dataset.merkmal] = !m[t.dataset.merkmal]; return vormerken(m, null, { signed: !!m.signed, altered: !!m.altered }); }
  if (t.dataset.neu && scan?.neu) { merkeNeu(); scan.neu[t.dataset.neu] = !scan.neu[t.dataset.neu]; return zeichneScan(); }
  if (t.dataset.neublatt && scan?.neu) { merkeTab(t); merkeNeu(); scan.neu.sheet = t.dataset.neublatt; return zeichneScan(); }
  if (t.dataset.zustand && scan) { merkeTab(t); scan.zustand = +t.dataset.zustand; return zeichneScan(); }
  if (t.dataset.expSpalten && exp) {
    merkeTab(t); exp.spalten = +t.dataset.expSpalten; merkeExport();
    t.closest('.row').querySelectorAll('.chip').forEach(b => b.classList.toggle('on', b === t));
    gleiteTabs(t.closest('.row')); return zeichneExportBild();
  }
  if (t.dataset.expStil && exp) {
    merkeTab(t); exp.stil = t.dataset.expStil; merkeExport();
    t.closest('.row').querySelectorAll('.chip').forEach(b => b.classList.toggle('on', b === t));
    gleiteTabs(t.closest('.row')); return zeichneExportBild();
  }
  if (t.dataset.expFormat && exp) {
    merkeTab(t); exp.format = t.dataset.expFormat; merkeExport();
    t.closest('.row').querySelectorAll('.chip').forEach(b => b.classList.toggle('on', b === t));
    gleiteTabs(t.closest('.row')); return;
  }
  if (t.classList.contains('c')) return zeigeDetail(k(t.dataset.i));

  switch (t.id) {
    case 'filter-toggle': filterOffen = !filterOffen; return render();
    case 'offene-export': return oeffneExport();
    case 'exp-speichern': return speichereExport();
    case 'exp-teilen': return teileExport();
    case 'kspeichern': return kaufen(false, t);
    case 'kunbekannt': return kaufen(true, t);
    case 'suche-weg': {
      suchbegriff = '';
      const f = $('#suchfeld');
      if (f) { f.value = ''; f.classList.remove('aktiv'); f.focus(); }
      t.hidden = true;
      return renderKarten();
    }
    case 'start': suchbegriff = ''; filterOffen = false; if (history.state?.liste) return history.back(); ansicht = 'start'; return render();
    case 'manuell-hinzu': return oeffneManuelleSuche();
    case 'scan': case 'nochmal': return $('#foto').click();
    case 'hinzu': return starteHinzufuegen();
    case 'hinzu-ab': if (scan) { scan.neu = null; zeichneScan(); } return;
    case 'hinzufuegen': return hinzufuegen();
    case 'falsch': if (scan) return zeigeAuswahl(scan.liste.length > 1 ? scan.liste : [], scan.liste.length > 1 ? 'Welche ist es? Tipp sie an.' : 'Such die Karte von Hand:'); return;
    case 'zurueck': return history.back();
    case 'einst': if (cfg) { ansicht = 'einst'; render(); } return;
    case 'bilder-laden': return bilderVorladen(true);
    case 'abbrechen': ansicht = SPIELE[st.spiel] && ansicht !== 'setup' ? 'liste' : 'start'; meldung(''); return render();
    case 'neu-verbinden': vorschlag.url = cfg.url; vorschlag.key = ''; ansicht = 'setup'; return render();
    case 'trennen':
      if (warte.length) return alert('Erst warten, bis alle Änderungen gespeichert sind.');
      if (!confirm('Verbindung wirklich von diesem Handy löschen?')) return;
      ['cfg', 'karten', 'warte', 'portfolio'].forEach(x => localStorage.removeItem('sammlung.' + x));
      cfg = null; karten = []; portfolio = null; ansicht = 'setup'; return render();
    case 'neuladen': return neuLaden();
    case 'jetzt-sync': return sync();
    case 'verbinden': return verbinden();
  }
});

document.addEventListener('change', e => {
  if (e.target.id === 'set') { st.set = e.target.value; merkeAnsicht(); render(); }
  if (e.target.id === 'sort') { st.sort = e.target.value; merkeAnsicht(); render(); }
  if (e.target.id === 'foto' && e.target.files[0]) { scanne(e.target.files[0]); e.target.value = ''; }
});

document.addEventListener('input', e => {
  if (e.target.id === 'suchfeld') {
    suchbegriff = e.target.value.trim();
    e.target.classList.toggle('aktiv', !!suchbegriff);
    const weg = $('#suche-weg');
    if (weg) weg.hidden = !suchbegriff;
    return renderKartenDebounced();
  }
  if (e.target.id === 'einst-name') {
    merke('exportName', e.target.value.trim());
    return;
  }
  const exp = getExport();
  if (!exp) return;
  if (e.target.id === 'exp-titel') { exp.titel = e.target.value; zeichneExportBild(); }
  if (e.target.id === 'exp-unter') { exp.untertitel = e.target.value; merkeExport(); zeichneExportBild(); }
});

document.addEventListener('submit', e => {
  e.preventDefault();
  if (e.target.id === 'sform' && $('#sname').value.trim()) sucheHand($('#sname').value);
});

leiste();
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', leiste);
addEventListener('popstate', () => { if (offen) schliesseDetail(); else if (ansicht === 'liste') { ansicht = 'start'; render(); } });

function blaettere(schritt) {
  const i = blaettern.indexOf(offen) + schritt;
  if (offen && !offen.scan && !offen.export && i >= 0 && i < blaettern.length) zeigeDetail(blaettern[i], schritt);
}

let start = null;
$('#detail').addEventListener('touchstart', e => { start = e.touches.length === 1 && !e.target.closest('.kurvebox svg') ? e.touches[0] : null; }, { passive: true });
$('#detail').addEventListener('touchend', e => {
  if (!start) return;
  const dx = e.changedTouches[0].clientX - start.clientX, dy = e.changedTouches[0].clientY - start.clientY;
  start = null;
  if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) blaettere(dx < 0 ? 1 : -1);
});

// Tastatur-Bedienung: Escape schließt Detail; Pfeiltasten ignorieren Eingabefelder!
addEventListener('keydown', e => {
  if (!offen) return;
  if (e.key === 'Escape') { e.preventDefault(); return history.back(); }
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (e.key === 'ArrowRight') blaettere(1);
  if (e.key === 'ArrowLeft') blaettere(-1);
});

async function verbinden() {
  const c = { url: $('#s-url').value.trim(), key: $('#s-key').value.trim() };
  vorschlag.url = c.url; vorschlag.key = c.key;
  if (!URL_MUSTER.test(c.url)) return meldung('Die Script-Adresse muss mit https://script.google.com/macros/s/ beginnen und auf /exec enden.', true);
  if (!c.key) return meldung('Bitte den Schlüssel einfügen.', true);
  meldung('Verbinde … (kann bis zu 1 Minute dauern)');
  $('#verbinden').disabled = true;
  try {
    await laden(c);
    cfg = c; merke('cfg', c);
    ansicht = 'start';
    meldung(`Verbunden ✓ ${karten.length} Karten geladen.`);
    ladePortfolio(true);
  } catch (e) {
    meldung('Verbindung fehlgeschlagen: ' + e.message, true);
  }
  render();
}

async function neuLaden() {
  if (!cfg) return;
  meldung('Lade …');
  try {
    await sync();
    await laden();
    if (ansicht === 'start') ladePortfolio(true);
    meldung('Aktualisiert ✓');
  } catch (e) {
    meldung('Fehler: ' + e.message, true);
  }
  render();
}

nummerieren();
render();
auffrischen();
screen.orientation?.lock?.('portrait')?.catch(() => {});
addEventListener('online', auffrischen);
document.addEventListener('visibilitychange', () => { if (!document.hidden) auffrischen(); });
setInterval(() => { if (warte.length) sync(); }, 60000);
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').then(r => document.addEventListener('visibilitychange', () => { if (!document.hidden) r.update(); }));
  if (navigator.serviceWorker.controller) navigator.serviceWorker.addEventListener('controllerchange', () => { if (!offen) location.reload(); });
}
