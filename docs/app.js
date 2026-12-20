'use strict';
// Sammlung (Pokémon + Magic) – App. Enthält absichtlich keine Tabellen-ID, Script-Adresse oder Schlüssel:
// beides kommt per QR-Code aus der Tabelle („Pokémon-App → Einrichten“) und wird nur auf diesem Gerät gespeichert.

const $ = q => document.querySelector(q);
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const eur = v => v.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
const pz = v => v.toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' %';
// Gewinn/Verlust gegenüber dem Kaufpreis; null, wenn Kaufpreis oder aktueller Preis fehlt
// buyPrice: null = kein Kaufpreis, 0 = geschenkt. owned schützt vor alten zwischengespeicherten Karten (dort hieß 0 noch „kein Preis“).
const UNBEKANNT = 'unbekannt'; // Kaufpreis: habe ich, Preis weiß ich nicht mehr (zählt nicht bei Gewinn/Verlust)
const hatKauf = k => k.owned && typeof k.buyPrice === 'number';
const gewinn = k => hatKauf(k) && k.price > 0 ? k.price - k.buyPrice : null;
// „+2,80 €“ grün bzw. „−1,20 €“ rot
const plusMinus = (d, extra = '') => `<span class="${d < 0 ? 'minus' : 'plus'}">${d < 0 ? '−' : '+'}${eur(Math.abs(d))}${extra}</span>`;
const deDatum = iso => iso ? iso.split('-').reverse().join('.') : '';
const URL_MUSTER = /^https:\/\/script\.google\.com\/(a\/[^/]+\/)?macros\/s\/[\w-]+\/exec$/;
// „sammlung.“ davor: Podboard auf derselben Adresse nutzt teils dieselben Namen (z. B. cfg). Umzug alter Werte: index.html.
const lese = k => { try { return JSON.parse(localStorage.getItem('sammlung.' + k)); } catch { return null; } };
const merke = (k, v) => { try { localStorage.setItem('sammlung.' + k, JSON.stringify(v)); } catch {} };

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

let cfg = lese('cfg');                 // { url, key }
let karten = lese('karten') || [];     // letzte Antwort von doGet
let warte = lese('warte') || [];       // Änderungen, die noch nicht in der Tabelle sind
let st = Object.assign({ blatt: 'Alle', set: 'Alle', modus: 'Alle', sort: 'Alt → neu' }, lese('ansicht'));
let suchbegriff = '';                  // Live-Suche nach Kartenname (wird nicht dauerhaft gespeichert)
if (!(st.sort in SORTIER)) st.sort = 'Alt → neu';
let ansicht = cfg ? 'start' : 'setup'; // start = Auswahl Pokémon/Magic + Gesamtstatistik
const SPIELE = { magic: 'Magic', pokemon: 'Pokémon' }; // Reihenfolge = alphabetisch, auch auf der Startseite
const besonders = k => [k.signed && 'Signiert', k.altered && 'Gealtert'].filter(Boolean).join(' · ');
const varName = k => k.game === 'magic' ? 'Foil' : 'Reverse Holo';
let offen = null;
const info = {};                       // Zusatzinfos von TCGdex/Scryfall je Karte
const verlauf = {};                    // Preisverlauf je "<ID>|<RH>" aus dem Blatt „Preisverlauf“
const SPANNEN = { '1W': 7, '1M': 30, '3M': 91, '1J': 365 };
let spanne = '1M';

function meldung(text, fehler) {
  $('#meldung').textContent = text || '';
  $('#meldung').className = fehler ? 'fehler' : '';
}

// ---------- Mikro-Animationen (dezent, respektiert „Bewegung reduzieren“) ----------
const ruhig = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
let tabAlt = {}, letzteZahl = {}, feierKarte = null;

// Position des aktiven Tab-Knopfs merken, bevor die Ansicht neu gezeichnet wird
function merkeTab(btn) {
  const row = btn?.closest?.('[data-tabs]');
  if (!row || ruhig()) return;
  const aktiv = row.querySelector('.tab-gleiter') || row.querySelector('.chip.on');
  if (!aktiv) return;
  const r = row.getBoundingClientRect(), a = aktiv.getBoundingClientRect();
  tabAlt[row.dataset.tabs] = { x: a.left - r.left, y: a.top - r.top, w: a.width, h: a.height };
}

// Roten Auswahl-Balken flüssig von der alten zur neuen Position gleiten lassen
function gleiteTabs(wurzel = document) {
  if (ruhig()) { tabAlt = {}; return; }
  wurzel.querySelectorAll('[data-tabs]').forEach(row => {
    const name = row.dataset.tabs, alt = tabAlt[name];
    if (!alt) return;
    delete tabAlt[name];
    const neu = row.querySelector('.chip.on');
    if (!neu) return;
    const r = row.getBoundingClientRect(), b = neu.getBoundingClientRect();
    const ziel = { x: b.left - r.left, y: b.top - r.top, w: b.width, h: b.height };
    if (Math.abs(alt.x - ziel.x) < 1 && Math.abs(alt.y - ziel.y) < 1 && Math.abs(alt.w - ziel.w) < 1) return;
    const g = document.createElement('span');
    g.className = 'tab-gleiter';
    g.setAttribute('aria-hidden', 'true');
    g.style.cssText = `transform:translate(${alt.x}px,${alt.y}px);width:${alt.w}px;height:${alt.h}px`;
    row.classList.add('gleitet');
    row.prepend(g);
    void g.offsetWidth;
    g.style.transform = `translate(${ziel.x}px,${ziel.y}px)`;
    g.style.width = ziel.w + 'px';
    g.style.height = ziel.h + 'px';
    const ende = () => { if (g.isConnected) g.remove(); row.classList.remove('gleitet'); };
    g.addEventListener('transitionend', ende, { once: true });
    setTimeout(ende, 280);
  });
}

// Zahlen weich mitlaufen lassen (feste Ziffernbreite verhindert Wackeln)
const zahlText = (v, art) => art === 'int' ? String(Math.round(v)) : art === 'eur' ? eur(v)
  : art === 'pm' ? (v < 0 ? '−' : '+') + eur(Math.abs(v)) : (v < 0 ? '−' : '+') + pz(Math.abs(v));
const zahlSpan = (key, wert, art) => `<span data-zahl="${key}" data-wert="${wert}" data-art="${art}">${zahlText(wert, art)}</span>`;

function zaehleZahlen(wurzel = document) {
  wurzel.querySelectorAll('[data-zahl]').forEach(el => {
    const key = el.dataset.zahl, ziel = +el.dataset.wert, art = el.dataset.art, alt = letzteZahl[key];
    letzteZahl[key] = ziel;
    if (ruhig() || alt === undefined || !Number.isFinite(alt) || Math.abs(alt - ziel) < 1e-4) return;
    const t0 = performance.now(), dauer = 280;
    const schritt = t => {
      if (!el.isConnected) return;
      const p = Math.min(1, (t - t0) / dauer), e = 1 - Math.pow(1 - p, 3);
      el.textContent = zahlText(alt + (ziel - alt) * e, art);
      if (p < 1) requestAnimationFrame(schritt);
    };
    requestAnimationFrame(schritt);
  });
}

// Bilder sanft einblenden, wenn sie noch nicht im Cache sind
function weicheBilder(wurzel) {
  if (ruhig() || !wurzel) return;
  wurzel.querySelectorAll('img').forEach(img => {
    if (img.complete) return;
    img.classList.add('laedt');
    const fertig = () => img.classList.remove('laedt');
    img.addEventListener('load', fertig, { once: true });
    img.addEventListener('error', fertig, { once: true });
  });
}

// Dezenter Funken-Effekt, wenn eine Karte neu „Im Besitz“ ist
function funken(anker) {
  if (ruhig()) return;
  const r = anker?.getBoundingClientRect?.();
  const cx = r ? r.left + r.width / 2 : innerWidth / 2, cy = r ? r.top + r.height / 2 : innerHeight / 3;
  for (let i = 0; i < 10; i++) {
    const w = (Math.PI * 2 * i) / 10 + (Math.random() - .5) * .35, d = 28 + Math.random() * 28;
    const f = document.createElement('span');
    f.className = 'funke';
    f.style.left = cx + 'px'; f.style.top = cy + 'px';
    f.style.background = i % 2 ? 'var(--line)' : 'var(--accent)';
    f.style.setProperty('--dx', (Math.cos(w) * d).toFixed(1) + 'px');
    f.style.setProperty('--dy', (Math.sin(w) * d - 8).toFixed(1) + 'px');
    f.style.setProperty('--rot', Math.round((Math.random() - .5) * 160) + 'deg');
    document.body.append(f);
    setTimeout(() => f.remove(), 520);
  }
}

// Kreisförmiger Hell/Dunkel-Wechsel vom angetippten Knopf aus (fällt sonst sauber zurück)
function wechselDesign(wert, knopf) {
  const anwenden = () => {
    merke('design', wert);
    if (wert === 'system') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = wert;
    leiste();
    render();
  };
  if (!document.startViewTransition || ruhig() || !knopf) return anwenden();
  const r = knopf.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
  const rad = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const vt = document.startViewTransition(anwenden);
  vt.ready.then(() => {
    document.documentElement.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${rad}px at ${x}px ${y}px)`] },
      { duration: 380, easing: 'cubic-bezier(.22, 1, .36, 1)', pseudoElement: '::view-transition-new(root)' }
    );
  }).catch(() => {});
}

// ---------- QR-Code-Link: …/#url=…&key=… ----------
const vorschlag = { url: cfg?.url || '', key: '' };
function ausLink() {
  const h = new URLSearchParams(location.hash.slice(1));
  if (!h.has('url')) return false;
  vorschlag.url = h.get('url'); vorschlag.key = h.get('key') || '';
  history.replaceState(null, '', location.pathname); // Schlüssel nicht in der Adresszeile lassen
  ansicht = 'setup';
  meldung('Werte aus dem QR-Code übernommen – tippe auf „Verbinden“.');
  return true;
}
ausLink();
addEventListener('hashchange', () => { if (ausLink()) render(); });

// ---------- Verbindung zum Script ----------
// Google antwortet manchmal nicht: kurzes Zeitlimit, dann neu versuchen.
async function holeJson(url, opt = {}) {
  let r;
  for (let versuch = 1; !r; versuch++) {
    try {
      r = await fetch(url, { ...opt, signal: AbortSignal.timeout(15000) });
    } catch (e) {
      if (e.name !== 'TimeoutError') throw new Error('Keine Verbindung');
      if (versuch === 3) throw new Error('Keine Antwort von Google (Zeitlimit)');
    }
  }
  try { return await r.json(); } catch { throw new Error('Diese Script-Adresse liefert keine Daten – bitte Adresse prüfen'); }
}

async function laden(c = cfg) {
  const d = await holeJson(c.url + '?key=' + encodeURIComponent(c.key));
  if (!d.ok) throw new Error(d.error);
  karten = d.cards;
  nummerieren();
  // noch nicht gesendete Änderungen wieder drüberlegen, sonst springen sie kurz zurück
  warte.forEach(w => { const k = finde(w); if (k) { k.owned = w.owned; if (w.buy) { k.buyDate = w.buy.date; k.buyPrice = w.buy.price === '' ? null : w.buy.price; } if (w.extra) { k.signed = w.extra.signed; k.altered = w.extra.altered; } } });
  merke('karten', karten);
}

// Karte über Spiel/Set/Nummer/Variante wiederfinden, nicht über die Zeile: die Tabelle sortiert sich selbst um.
// Ältere Warteschlangen-Einträge ohne game: wie früher über Reihe + Zeile.
const schluessel = k => k.check ? (k.game ? [k.game, k.check.code, k.check.num, !!k.check.rh].join('|') : k.sheet + '|' + k.row)
  : [k.game, k.code, k.num, !!k.rh].join('|');
const finde = w => karten.find(k => schluessel(k) === schluessel(w) || (!w.game && k.sheet + '|' + k.row === schluessel(w)));

// Änderungen senden. Ohne Content-Type, damit der Browser keine Vorabfrage schickt (die kann Apps Script nicht).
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
      // Falscher Schlüssel oder Tabelle besetzt: nichts verwerfen, später nochmal senden
      if (!d.ok && (d.error === 'Falscher Schlüssel' || d.besetzt)) { meldung('Nicht gespeichert: ' + d.error + ' – die Änderungen bleiben gemerkt.', true); break; }
      warte.shift(); merke('warte', warte);
      if (!d.ok) { meldung('Nicht gespeichert: ' + d.error, true); await laden(); render(); }
    }
    zeigeSync();
  } catch (e) {
    zeigeSync('Offline');
  } finally {
    sendet = false;
  }
}

// Gelber Hinweis, solange Änderungen noch nicht in der Tabelle sind
function zeigeSync(zustand) {
  const el = $('#sync');
  el.hidden = !warte.length;
  if (!warte.length) return;
  const n = warte.length === 1 ? '1 Änderung wartet' : warte.length + ' Änderungen warten';
  el.innerHTML = `<span>${zustand === 'Offline' ? 'Offline – ' + n + ' aufs Speichern' : zustand || n + ' aufs Speichern'}</span>` +
    (zustand === 'Speichere …' ? '' : '<button id="jetzt-sync">Jetzt senden</button>');
}

// Daten im Hintergrund auffrischen, ohne die Ansicht zu stören (offline bleibt der gespeicherte Stand)
async function auffrischen() {
  if (!cfg || offen) return;
  await sync();
  try { await laden(); if (!offen && (ansicht === 'liste' || ansicht === 'start')) render(); } catch {}
  bilderVorladen();
}

// Alle Kartenbilder einmal laden, damit der Service Worker sie für offline speichert (schon gespeicherte kommen aus dem Cache)
function bilderVorladen() {
  if (!navigator.onLine) return;
  karten.forEach((k, i) => { if (k.img) setTimeout(() => { new Image().src = k.img; }, i * 50); });
}

// Nur der letzte Stand zählt; noch nicht gesendete Kaufdaten bleiben dabei erhalten.
function vormerken(k, buy, extra) {
  merke('karten', karten);
  const alt = warte.find(w => schluessel(w) === schluessel(k));
  warte = warte.filter(w => w !== alt);
  warte.push({ game: k.game, sheet: k.sheet, row: k.row, owned: k.owned, check: { code: k.code, num: k.num, rh: k.rh }, buy: buy || alt?.buy, extra: extra || alt?.extra });
  merke('warte', warte);
  render();
  if (offen === k) zeichneDetail();
  sync();
}

// Kaufdaten aus der Kartenseite übernehmen. Kaufpreis eingetragen = Karte gehört mir, Preis gelöscht = fehlt.
function kaufen(unbekannt, knopf) {
  const k = offen, datum = $('#kdatum').value, warBesitz = !!k.owned;
  if (unbekannt) {
    k.buyDate = datum; k.buyPrice = UNBEKANNT; k.owned = true;
    if (!warBesitz) { feierKarte = k; funken(knopf); }
    return vormerken(k, { date: datum, price: UNBEKANNT });
  }
  const roh = $('#kpreis').value.trim().replace(/\s|€/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
  const preis = roh === '' ? '' : Number(roh);
  if (preis !== '' && !(preis >= 0 && preis < 1e6)) return alert('Bitte einen Preis wie 12,50 eingeben.');
  k.buyDate = datum; k.buyPrice = preis === '' ? null : preis;
  k.owned = preis !== '';
  if (!warBesitz && k.owned) { feierKarte = k; funken(knopf); }
  vormerken(k, { date: datum, price: preis === '' ? '' : Math.round(preis * 100) / 100 });
}

// ---------- Anzeige ----------
const summe = (a, f = 'price') => a.reduce((s, k) => s + k[f], 0);
// „46 von 100 Karten · 234 € von 1.000 €“, Bezahlt/Gewinn und Balken für eine Kartenliste
function statistik(liste, p = 'st') {
  const hab = liste.filter(k => k.owned);
  const gekauft = liste.filter(k => gewinn(k) != null), bezahlt = summe(gekauft, 'buyPrice'), d = summe(gekauft) - bezahlt;
  return `<div class="stats">${zahlSpan(p + '-h', hab.length, 'int')} von ${zahlSpan(p + '-n', liste.length, 'int')} Karten · ${zahlSpan(p + '-hw', summe(hab), 'eur')} von ${zahlSpan(p + '-gw', summe(liste), 'eur')}</div>` +
    (gekauft.length ? `<div class="stats">Bezahlt ${zahlSpan(p + '-bz', bezahlt, 'eur')} · heute ${zahlSpan(p + '-ht', summe(gekauft), 'eur')} · <span class="${d < 0 ? 'minus' : 'plus'}">${zahlSpan(p + '-df', d, 'pm')}${bezahlt ? ' (' + zahlSpan(p + '-pz', d / bezahlt * 100, 'pz') + ')' : ''}</span></div>` : '') +
    `<div class="bar"><i style="width:${liste.length ? hab.length / liste.length * 100 : 0}%"></i></div>`;
}

function chips(liste, feld) {
  return `<div class="row" data-tabs="${feld}">` + liste.map(x =>
    `<button class="chip${x === st[feld] ? ' on' : ''}" data-feld="${feld}" data-wert="${esc(x)}">${esc(x.replace(/^(Pokémon|Magic)\s+/, ''))}</button>`).join('');
}

function render() {
  const oben = $('#oben'), main = $('#inhalt');
  if (ansicht === 'setup' || ansicht === 'einst') {
    oben.innerHTML = '';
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
      <button class="zweit" id="neu-verbinden">Neu verbinden (QR-Code)</button>
      <button class="zweit" id="trennen">Verbindung von diesem Handy löschen</button>
      <button class="haupt" id="abbrechen">Fertig</button></div>`;
    gleiteTabs(main);
    return;
  }

  if (ansicht === 'start' || !SPIELE[st.spiel]) {
    ansicht = 'start';
    $('h1').textContent = 'Sammlung';
    oben.innerHTML = '';
    main.innerHTML = '<div class="setup start"><div class="spiele">' + Object.keys(SPIELE).map(g =>
      `<button class="spiel" data-spiel="${g}"><span>${SPIELE[g]}</span></button>`).join('') + '</div>' +
      '<h2>Gesamt</h2>' + statistik(karten, 'start-all') +
      Object.keys(SPIELE).map(g => `<h3>${SPIELE[g]}</h3>` + statistik(karten.filter(k => k.game === g), 'start-' + g)).join('') + '</div>';
    zaehleZahlen(main);
    return;
  }

  // Titel als Zurück-Knopf: in der installierten iPhone-App gibt es keine Zurück-Taste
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
  oben.innerHTML = '<div id="stats"></div>' +
    (blaetter.length > 2 ? chips(blaetter, 'blatt') + '</div>' : '') +
    chips(['Alle', 'Fehlt', 'Habe ich'], 'modus') + '</div>' +
    '<div class="row filter">' +
    (sets.length > 1 ? `<select id="set" aria-label="Set filtern"${st.set !== 'Alle' ? ' class="aktiv"' : ''}>${setOptionen}</select>` : '') +
    `<select id="sort" aria-label="Sortierung">${Object.keys(SORTIER).map(s => `<option${s === st.sort ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select></div>` +
    `<div class="row suchleiste"><input id="suchfeld" type="search" placeholder="Karte nach Name suchen …" autocomplete="off" spellcheck="false" value="${esc(suchbegriff)}"${suchbegriff ? ' class="aktiv"' : ''}>` +
    `<button type="button" id="suche-weg" aria-label="Suche leeren"${suchbegriff ? '' : ' hidden'}>×</button></div>`;
  ladeFehlendeSetNamen(imBlatt);

  renderKarten(imSet);
  gleiteTabs(oben);
}

function passtSuche(k, q) {
  if (!q) return true;
  const n = String(k.name || '');
  if (n.toLowerCase().includes(q.toLowerCase())) return true;
  const qf = flach(q);
  return !!qf && flach(n).includes(qf);
}

// Zeichnet nur Statistik + Kartenliste neu, damit das Suchfeld beim Tippen nie den Fokus verliert
function renderKarten(imSet) {
  const main = $('#inhalt'), statsEl = $('#stats');
  if (!imSet) {
    imSet = karten.filter(k => k.game === st.spiel &&
      (st.blatt === 'Alle' || k.sheet === st.blatt) &&
      (st.set === 'Alle' || String(k.code || '').trim() === st.set));
  }
  const treffer = suchbegriff ? imSet.filter(k => passtSuche(k, suchbegriff)) : imSet;
  if (statsEl) { statsEl.innerHTML = statistik(treffer, 'liste-' + st.spiel); zaehleZahlen(statsEl); }
  let zeigen = treffer.filter(k => st.modus === 'Alle' || (st.modus === 'Fehlt') !== k.owned);
  zeigen = zeigen.slice().sort(SORTIER[st.sort]);
  sichtbar = zeigen;
  const exportLeiste = st.modus === 'Fehlt' && zeigen.length
    ? `<div class="export-leiste"><span class="klein">${zeigen.length === 1 ? '1 offene Karte' : zeigen.length + ' offene Karten'}</span><button class="chip" id="offene-export">Offene exportieren</button></div>`
    : '';
  main.innerHTML = zeigen.length ? exportLeiste + '<div class="grid">' + zeigen.map(k =>
    `<div class="c${k.owned ? '' : ' fehlt'}" data-i="${k.i}"><div class="pic">` +
    (k.img ? `<img loading="lazy" src="${esc(k.img)}" alt="${esc(k.name)}">` : `<div class="ph">${esc(k.name)}<br>${esc(k.code)} ${esc(k.num)}</div>`) +
    (k.rh ? `<span class="rh">${k.game === 'magic' ? 'Foil' : 'RH'}</span>` : '') +
    (besonders(k) ? `<span class="rh sig">${besonders(k)}</span>` : '') +
    '</div>' +
    `<div class="t">${esc(k.name)}</div><div class="s"><span>${esc(k.code)} ${esc(k.num)}</span><span>${gewinn(k) != null ? plusMinus(gewinn(k)) : k.price ? eur(k.price) : ''}</span></div></div>`
  ).join('') + '</div>' : `<p class="setup klein">${suchbegriff ? `Keine Karte mit „${esc(suchbegriff)}“ gefunden.` : 'Keine Karten in dieser Ansicht.'}</p>`;
  weicheBilder(main);
}

// Wischen auf der Kartenseite blättert durch die Karten in der Reihenfolge der Übersicht.
// Die Liste wird beim Öffnen festgehalten, damit „Habe ich“ im Filter „Fehlt“ nichts durcheinanderbringt.
let sichtbar = [], blaettern = [];

function zeigeDetail(k, richtung) {
  if (!offen) { history.pushState({ detail: 1 }, ''); blaettern = sichtbar.slice(); }
  if (offen !== k) { delete letzteZahl['v-preis']; delete letzteZahl['v-diff']; delete letzteZahl['v-proz']; }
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
    void b.offsetWidth; // Animation neu starten
    b.classList.add(richtung > 0 ? 'von-rechts' : 'von-links');
  }
  if (k.id && !info[k.id]) {
    const magic = k.game === 'magic', [set, nr] = k.id.split('/');
    fetch(magic ? 'https://api.scryfall.com/cards/' + encodeURIComponent(set.trim().toLowerCase()) + '/' + encodeURIComponent((nr || '').trim())
      : 'https://api.tcgdex.net/v2/de/cards/' + encodeURIComponent(k.id))
      .then(r => r.json())
      .then(c => {
        // Scryfall hat keine Cardmarket-Durchschnitte (cm), nur den Trendpreis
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

function zeichneDetail() {
  const k = offen, i = info[k.id] || {};
  const zeilen = [
    ['Set', [i.set, k.code].filter(Boolean).join(' · ')],
    ['Nummer', k.num],
    ['Erschienen', deDatum(k.date || i.date)], // Magic: notfalls von Scryfall, bis das Script Spalte B füllt
    [varName(k), k.rh ? 'Ja' : 'Nein'],
    ['Seltenheit', i.rarity],
    ['Illustration', i.illustrator],
    ['Preis (Trend)', k.price ? eur(k.price) : ''],
    ['Besonderheit', besonders(k)],
    ['Reihe', k.sheet],
  ].filter(z => z[1]);
  const neuBesitz = feierKarte === k;
  if (neuBesitz) feierKarte = null;
  $('#dbody').innerHTML =
    `<div class="bigwrap${k.rh ? ' holo' : ''}${neuBesitz ? ' neu-besitz' : ''}">` +
    (k.img ? `<img class="big" src="${esc(k.img)}" alt="${esc(k.name)}">` : '<div class="big bigph">Kein Bild</div>') +
    (k.rh ? `<span class="variante rh-gross">${varName(k)}</span>`
      : hatRhVariante(k) ? '<span class="variante normal-gross">Normal</span>' : '') +
    (k.owned ? '<span class="ecke" aria-hidden="true"><b>Im Besitz</b></span>' : '') +
    '</div>' +
    '<dl>' + zeilen.map(z => `<dt>${esc(z[0])}</dt><dd>${esc(z[1])}</dd>`).join('') + '</dl>' + kaufBox(k) + preisKurve(k, i.cm) + '<div class="links">' +
    `<a href="${esc(cmLink(k))}" target="_blank" rel="noopener">Auf Cardmarket ansehen<small>${esc(cmInfo(k))}</small></a></div>`;
  gleiteTabs($('#dbody'));
  zaehleZahlen($('#dbody'));
  weicheBilder($('#dbody'));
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
    // Magic: von Hand unterschrieben (Signiert) oder bemalt/verändert (Gealtert) – Cardmarket führt beides getrennt
    (k.game === 'magic' ? '<div class="ktitel">Besonderheit</div><div class="row zustand">' + [['signed', 'Signiert'], ['altered', 'Gealtert']].map(([f, n]) =>
      `<button class="chip${k[f] ? ' on' : ''}" data-merkmal="${f}" aria-pressed="${!!k[f]}">${n}</button>`).join('') + '</div>' : '') + '</div>';
}

// Cardmarket-Seite der Karte (Spalte H) mit Filtern: Verkäufer aus Deutschland (7), deutsche Karte (3), mindestens Zustand z (3 = Excellent).
// Ohne eigenen Link: Suche nach dem Namen.
// Pokémon: deutsche Karte (3), ab Excellent (3). Magic: englische Karte (1), ab Near Mint (2), dazu Foil/Signiert/Gealtert wie die eigene Karte.
// Zustand: 2 = Near Mint, 3 = Excellent, … (Cardmarket „minCondition“ = mindestens dieser Zustand)
const cmStandard = k => k.game === 'magic' ? 2 : 3;
function cmLink(k, z = cmStandard(k)) {
  const u = String(k.link || ''), magic = k.game === 'magic';
  if (!u.startsWith('https://www.cardmarket.com/')) return 'https://www.cardmarket.com/de/' + (magic ? 'Magic' : 'Pokemon') + '/Products/Search?searchString=' + encodeURIComponent(k.name);
  return u + (u.includes('?') ? '&' : '?') + 'sellerCountry=7&language=' + (magic ? 1 : 3) + '&minCondition=' + z +
    (magic && k.rh ? '&isFoil=Y' : '') + (k.signed ? '&isSigned=Y' : '') + (k.altered ? '&isAltered=Y' : '');
}
// Kleingedrucktes unter dem Cardmarket-Knopf
const cmInfo = (k, z = cmStandard(k)) => ['Deutschland', k.game === 'magic' ? 'Englisch' : 'Deutsch', 'ab ' + ZUSTAENDE.find(x => x[0] === z)[2],
  k.game === 'magic' && k.rh && 'Foil', k.signed && 'Signiert', k.altered && 'Gealtert'].filter(Boolean).join(' · ');
[[{ game: 'magic', link: 'https://www.cardmarket.com/de/Magic/Products/Singles/X/Y', rh: true, signed: true }, 'https://www.cardmarket.com/de/Magic/Products/Singles/X/Y?sellerCountry=7&language=1&minCondition=2&isFoil=Y&isSigned=Y'],
 [{ game: 'pokemon', link: 'https://www.cardmarket.com/de/Pokemon/Products/Singles/X/Y?x=1', rh: true }, 'https://www.cardmarket.com/de/Pokemon/Products/Singles/X/Y?x=1&sellerCountry=7&language=3&minCondition=3']]
  .forEach(([k, soll]) => console.assert(cmLink(k) === soll, 'cmLink', cmLink(k)));

// ---------- Karte scannen ----------
// Foto → Texterkennung im Handy (Tesseract, das Foto wird nicht hochgeladen) → Nummer unten auf der Karte → deutsche Karte bei TCGdex.
const ZUSTAENDE = [[2, 'NM', 'Near Mint'], [3, 'EX', 'Excellent'], [4, 'GD', 'Good'], [5, 'LP', 'Light Played'], [6, 'PL', 'Played'], [7, 'PO', 'Poor']]; // Cardmarket-minCondition
let scan = null;   // { scan: true, zustand, liste, karte } – steht beim Scannen auch in „offen“
let alleSets;      // TCGdex-Setliste, einmal geladen
const tcg = pfad => fetch('https://api.tcgdex.net/v2/' + pfad, { signal: AbortSignal.timeout(15000) }).then(r => r.ok ? r.json() : null).catch(() => null);
const flach = s => String(s).toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');
const kartenBild = (c, g = 'low') => c.bild || (c.image ? c.image + '/' + g + '.webp' : '');

// ---------- Magic scannen (Scryfall) ----------
const scry = pfad => fetch('https://api.scryfall.com/' + pfad, { signal: AbortSignal.timeout(15000), headers: { Accept: 'application/json' } })
  .then(r => r.ok ? r.json() : null).catch(() => null);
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
function leseMagic(text) {
  const t = String(text).toUpperCase(), nrs = new Set();
  const set = (t.match(/\b([A-Z0-9]{3,5})\s*[^A-Z0-9\s]{1,2}\s*(EN|DE|FR|IT|ES|JA|JP|PT|RU|KO|PH)\b/) || [])[1];
  for (const m of t.matchAll(/\b[CURMLSTP]\s+(\d{1,4})\b/g)) nrs.add(String(+m[1]));
  for (const m of t.matchAll(/\b(\d{1,4})(?:\s*\/\s*\d{1,4})?\s+[CURMLSTP]\b/g)) nrs.add(String(+m[1]));
  const namen = String(text).split('\n').map(z => z.replace(/[^A-Za-zÀ-ÿ' ,-]/g, '').trim()).filter(z => z.replace(/[^A-Za-z]/g, '').length >= 4).slice(0, 3);
  return { set, nrs: [...nrs].filter(n => +n > 0), namen };
}
[['R 2144\nSLD • EN ~ KELOGSLOOPS', 'sld 2144'], ['0058 R\nNEO * EN', 'neo 58'], ['058/302 R\nNEO . EN', 'neo 58'], ['Glurak 4/102', ' ']]
  .forEach(([t, soll]) => { const m = leseMagic(t); console.assert((m.set || '').toLowerCase() + ' ' + m.nrs.join() === soll, 'leseMagic', t, m); });

// Bis zu 5 Drucke: erst Set + Nummer, sonst über den Namen (Scryfall verzeiht Lesefehler) alle Drucke, passende Set/Nummer zuerst.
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

// Aus dem erkannten Text mögliche Nummern: Set-Kürzel + Nummer/Gesamtzahl („TEF DE 201/162“, „4/102“) oder Promo („SVP 123“, „SWSH287“).
// Der schräge Strich wird oft als 7 oder 1 gelesen oder verschluckt („2017162“, „201762“, „201162“): dann alle Deutungen liefern, die TCGdex-Suche siebt aus.
function leseNummer(text) {
  const t = String(text).toUpperCase();
  let m = t.match(/\b(SVP|SWSH)\s*-?\s*(\d{1,3})\b/);
  if (m) return [{ promo: m[1] === 'SVP' ? 'svp/' + +m[2] : 'swshp/SWSH' + m[2].padStart(3, '0') }];
  const abk = (t.match(/\b([A-Z]{3})\s*DE\b/) || t.match(/\b([A-Z]{3})\w{0,2}\W{0,4}(?=\d)/) || [])[1];
  m = t.match(/(?:\b([A-Z]{3})\b[^\d\n]{0,8})?\b(\d{1,3})\s*\/\s*(\d{2,3})\b/);
  if (m) return [{ abk: m[1] || abk, nr: String(+m[2]), gesamt: +m[3] }];
  const out = [], dazu = (nr, g) => { if (+nr > 0 && g.length >= 2 && g.length <= 3) out.push({ abk, nr: String(+nr), gesamt: +g }); };
  for (const z of (t.match(/\d{4,7}/g) || []).filter(z => !/^(19|20)\d\d$/.test(z))) for (let i = 1; i <= 3; i++) { // ohne Jahreszahlen (©2024)
    dazu(z.slice(0, i), z.slice(i));
    if ('71'.includes(z[i])) dazu(z.slice(0, i), z.slice(i + 1));
    if (z[i] === '7') dazu(z.slice(0, i), '1' + z.slice(i + 1)); // „7“ = „/1“
  }
  return out;
}
const kurz = t => JSON.stringify(leseNummer(t).map(n => n.promo || [n.abk, n.nr, n.gesamt].join(' ')));
// Selbsttest: die erwartete Deutung muss dabei sein
[['H TEF DE 201/162', '["TEF 201 162"]'], ['Glurak 4/102', '[" 4 102"]'], ['020/189', '[" 20 189"]'], ['SWSH287', '["swshp/SWSH287"]'],
 ['SVP 85', '["svp/85"]'], ['nichts ©2024', '[]'], ['2017162', '" 201 162"'], ['TEF DE 201762', '"TEF 201 162"'], ['(TEFOE) 201162 x', '"TEF 201 162"']]
  .forEach(([t, soll]) => console.assert(kurz(t).includes(soll), 'leseNummer', t, kurz(t)));

// Texterkennung erst beim ersten Scan laden (einmalig ein paar MB, danach im Browser-Speicher)
let ocr;
function texterkennung() {
  return ocr ||= new Promise((ok, fehler) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/tesseract.min.js';
    s.onload = () => ok(Tesseract.createWorker('deu'));
    s.onerror = () => fehler(new Error('Texterkennung nicht erreichbar (offline?)'));
    document.head.append(s);
  }).catch(e => { ocr = null; throw e; });
}

// Foto (ab Anteil „oben“ bis unten, links Anteil „breite“) auf höchstens 2000 px bringen: schneller, und kleine Schrift wird beim Ausschnitt größer
function leinwand(bild, oben = 0, breite = 1) {
  const y = bild.height * oben, h = bild.height - y, b = bild.width * breite, f = Math.min(oben ? 4 : 2, 2000 / Math.max(b, h));
  const c = document.createElement('canvas');
  c.width = b * f; c.height = h * f;
  c.getContext('2d').drawImage(bild, 0, y, b, h, 0, 0, c.width, c.height);
  return c;
}

function oeffneScan() {
  if (!offen) history.pushState({ detail: 1 }, '');
  offen = scan = { scan: true, zustand: 2, liste: [] };
  $('#dtitel').textContent = 'Karte scannen'; $('#dpos').textContent = '';
  $('#detail').classList.add('offen'); $('#detail').scrollTop = 0;
  document.body.style.overflow = 'hidden';
  return scan;
}

async function scanne(datei) {
  const s = oeffneScan();
  $('#dbody').innerHTML = '<p class="klein">Lese die Karte … (beim ersten Mal lädt die Texterkennung, das dauert etwas)</p>';
  let text = '', n = [];
  s.magic = ansicht === 'liste' && st.spiel === 'magic';
  try {
    const bild = await createImageBitmap(datei), w = await texterkennung();
    // ganzes Foto, dann vergrößert das untere Drittel und die Ecke unten links (dort steht die Nummer; Modus 6 = ein Textblock)
    for (const [oben, breite, modus] of [[0, 1, '3'], [.67, 1, '3'], [.9, .5, '6']]) {
      await w.setParameters({ tessedit_pageseg_mode: modus });
      text += '\n' + (await w.recognize(leinwand(bild, oben, breite))).data.text;
      n = leseNummer(text);
      if (s.magic) continue; // bei Magic alle drei Ausschnitte lesen: Name oben, Set/Nummer unten links
      if (n.length && !n[0].promo && text.includes('/' + n[0].gesamt) || n[0]?.promo) break;
    }
  } catch (e) {
    if (offen === s) zeigeAuswahl([], 'Scan ging nicht: ' + e.message + '. Such die Karte von Hand:');
    return;
  }
  if (offen !== s) return;
  const mg = leseMagic(text);
  if (!s.magic && mg.set && (!n.length || mg.nrs.length)) s.magic = true; // außerhalb von Magic gescannt, sieht aber nach Magic aus
  if (s.magic) {
    $('#dbody').innerHTML = '<p class="klein">Suche die Karte …</p>';
    s.liste = await vorschlaegeMagic(mg);
    if (offen !== s) return;
    if (s.sicher) return zeigeKarte(s.liste[0].id);
    return zeigeAuswahl(s.liste, s.liste.length ? 'Welche ist es? Tipp sie an.' : 'Karte nicht erkannt. Such von Hand:');
  }
  if (!n.length) return zeigeAuswahl([], 'Nummer nicht lesbar. Tipp: Karte nah und scharf fotografieren, ohne Spiegelung. Oder such von Hand:');
  $('#dbody').innerHTML = '<p class="klein">Suche die Karte …</p>';
  s.liste = await vorschlaege(n, text);
  if (offen !== s) return;
  if (!s.liste.length && !(ansicht === 'liste' && st.spiel === 'pokemon')) { // kein Pokémon gefunden: vielleicht eine ältere Magic-Karte („058/302 R“)
    const ml = await vorschlaegeMagic(mg);
    if (offen !== s) return;
    if (ml.length) { s.magic = true; s.liste = ml; if (s.sicher) return zeigeKarte(ml[0].id); return zeigeAuswahl(ml, 'Welche ist es? Tipp sie an.'); }
  }
  if (s.sicher) return zeigeKarte(s.liste[0].id);
  zeigeAuswahl(s.liste, s.liste.length ? 'Welche ist es? Tipp sie an.' : 'Keine passende Karte gefunden (gelesen: ' + n.map(x => x.promo || x.nr + '/' + x.gesamt).join(', ') + '). Such von Hand:');
}

// Bis zu 5 Karten zu den gelesenen Nummern; passende Set-Kürzel und Namen im Text stehen oben.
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

// Suche von Hand: „Glurak“, „Glurak 4“ oder „201/162“
async function sucheHand(q) {
  const s = scan, n = leseNummer(q);
  $('#dbody').innerHTML = '<p class="klein">Suche …</p>';
  if (s.magic) {
    // „SLD 2144“ = Set + Nummer, sonst Name, optional mit Nummer („Island 2144“)
    const sn = q.trim().match(/^([a-z0-9]{3,5})\s+(\d{1,4}\w?)$/i), m = q.trim().match(/^(.+?)(?:\s+(\d{1,4}))?$/);
    const treffer = sn ? [await scry('cards/' + sn[1].toLowerCase() + '/' + sn[2])].filter(Boolean)
      : (await scry('cards/search?unique=prints&q=' + encodeURIComponent(m[1] + (m[2] ? ' cn:' + m[2] : ''))))?.data || [];
    s.liste = treffer.slice(0, 5).map(magicKarte);
  } else if (n.length) s.liste = await vorschlaege(n, q);
  else {
    const m = q.trim().match(/^(.+?)(?:\s+(\d{1,3}))?$/);
    const treffer = m ? await tcg('de/cards?name=' + encodeURIComponent(m[1])) || [] : [];
    s.liste = treffer.filter(c => !m[2] || c.localId.replace(/^0+/, '') === m[2]).slice(0, 5);
  }
  if (offen === s) zeigeAuswahl(s.liste, s.liste.length ? 'Welche ist es? Tipp sie an.' + (s.liste.length === 5 && !n.length ? ' (Nummer dazuschreiben grenzt ein, z. B. „Glurak 4“.)' : '') : 'Nichts gefunden.', q);
}

function zeigeAuswahl(liste, hinweis, q = '') {
  $('#dtitel').textContent = 'Karte scannen';
  $('#dbody').innerHTML = `<p class="klein">${esc(hinweis)}</p>` +
    (liste.length ? '<div class="grid wahl">' + liste.map(c =>
      `<button class="c" data-scan="${esc(c.id)}"><div class="pic">${kartenBild(c) ? `<img src="${esc(kartenBild(c))}" alt="${esc(c.name)}">` : `<div class="ph">${esc(c.name)}</div>`}</div>` +
      `<div class="t">${esc(c.name)}</div><div class="s"><span>${esc(c.set?.name || '')} ${esc(c.localId)}</span></div></button>`).join('') + '</div>' : '') +
    `<form id="sform" class="suche"><input id="sname" value="${esc(q)}" placeholder="${scan?.magic ? 'Name oder Set + Nummer, z. B. SLD 2144' : 'Name oder Nummer, z. B. Glurak 4'}" aria-label="Karte suchen" autocomplete="off">` +
    '<button class="chip">Suchen</button></form><button class="zweit" id="nochmal">Neu scannen</button>';
}

async function zeigeKarte(id) {
  const s = scan;
  $('#dbody').innerHTML = '<p class="klein">Lade Karte …</p>';
  if (s.magic) {
    const [set, nr] = id.split('/'), m = await scry('cards/' + encodeURIComponent(set) + '/' + encodeURIComponent(nr));
    if (offen !== s) return;
    if (!m) return zeigeAuswahl(s.liste, 'Karte konnte nicht geladen werden (offline?).');
    s.karte = { c: magicKarte(m), en: m.name }; s.neu = null;
    return zeichneScan();
  }
  const [c, en] = await Promise.all([tcg('de/cards/' + encodeURIComponent(id)), tcg('en/cards/' + encodeURIComponent(id))]);
  if (offen !== s) return;
  if (!c) return zeigeAuswahl(s.liste, 'Karte konnte nicht geladen werden (offline?).');
  if (!c.image && en?.image) c.image = en.image; // ältere deutsche Karten haben bei TCGdex oft kein Bild
  s.karte = { c, en: en?.name }; s.neu = null;
  zeichneScan();
}

function zeichneScan() {
  const { c, en } = scan.karte, cm = c.pricing?.cardmarket || {}, z = ZUSTAENDE.find(x => x[0] === scan.zustand);
  const meine = karten.find(k => k.id === c.id);
  const game = c.magic ? 'magic' : 'pokemon', n = scan.neu;
  // Cardmarket-Link: bei offener Abfrage mit den gewählten Angaben (Foil/Signiert/Gealtert), sonst wie die eigene Karte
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
    (meine ? `<button class="zweit" id="meine">In meiner Sammlung (${esc(meine.sheet.replace(/^(Pokémon|Magic)\s+/, ''))})${meine.owned ? ' ✓' : ''}</button>` : '') +
    (scan.liste.length > 1 ? '<button class="zweit" id="falsch">Falsche Karte? Andere Vorschläge</button>' : '<button class="zweit" id="falsch">Falsche Karte? Von Hand suchen</button>') +
    '<button class="haupt" id="nochmal">Nächste Karte scannen</button>';
  gleiteTabs($('#dbody'));
  weicheBilder($('#dbody'));
}

// ---------- Gescannte Karte zur Sammlung hinzufügen ----------
// Erst Knopf, dann Abfrage: Blatt, Foil/Reverse Holo, bei Magic Signiert/Gealtert, Kauf (leer = Preis unbekannt).
const heuteIso = () => new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
function neuBox(c) {
  const n = scan.neu;
  if (!n) return `<button class="haupt" id="hinzu">Zur Sammlung hinzufügen</button>`;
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
// Pokémon-Reihe für eine neue Karte: wie die eigene Karte, sonst die Reihe eines Pokémon mit gleichem Namen
// (z. B. „Hisui-Arkani“ → Hundekarten, weil „Arkani“ dort steht), sonst Einzelkarten.
const NAMENSZUSATZ = /^(hisui|alola|galar|paldea|turbo|vmax|vstar|mega|team|union)$/;
const namensTeile = n => String(n).toLowerCase().split(/[\s\-–]+/).filter(w => w.length >= 4 && !NAMENSZUSATZ.test(w));
function vermuteReihe(c) {
  const meine = karten.find(k => k.id === c.id);
  if (meine) return meine.sheet;
  const teile = namensTeile(c.name);
  const k = karten.find(x => x.game === 'pokemon' && x.sheet !== 'Einzelkarten' && namensTeile(x.name).some(w => teile.includes(w)));
  return k ? k.sheet : 'Einzelkarten';
}
console.assert(JSON.stringify(['Hisui-Arkani', 'Morpeko V-UNION', 'Mew'].map(namensTeile)) === '[["arkani"],["morpeko"],[]]', 'namensTeile');

// Eingaben merken, bevor die Ansicht neu gezeichnet wird
function merkeNeu() { if (scan?.neu && $('#ndatum')) { scan.neu.datum = $('#ndatum').value; scan.neu.preis = $('#npreis').value; } }

async function hinzufuegen() {
  merkeNeu();
  const s = scan, { c } = s.karte, n = s.neu;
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
    await laden();
    const k = karten.find(x => x.id === add.id && x.rh === add.rh); // Zeile kann sich durchs Sortieren verschoben haben
    meldung('Zur Sammlung hinzugefügt ✓');
    if (k) feierKarte = k;
    funken($('#hinzufuegen'));
    render();
    if (offen === s && k) { blaettern = [k]; zeigeDetail(k); }
  } catch (e) {
    if (offen === s) { $('#hinzufuegen').disabled = false; $('#hinzufuegen').textContent = 'Hinzufügen'; }
    alert('Nicht gespeichert: ' + e.message);
  }
}

// ---------- Preisverlauf ----------
// Punkte [[yyyy-mm-dd, Preis], …] der gewählten Spanne; heute = letzter Tag.
function punkteIn(punkte, tage, heute = new Date()) {
  const ab = new Date(heute.getTime() - tage * 864e5).toISOString().slice(0, 10);
  return punkte.filter(p => p[0] >= ab);
}

function preisKurve(k, cm) {
  if (!k.id) return '';
  const v = verlauf[k.id + '|' + (k.rh ? 1 : 0)];
  const knoepfe = '<div class="row spannen" data-tabs="spanne">' + Object.keys(SPANNEN).map(s =>
    `<button class="chip${s === spanne ? ' on' : ''}" data-spanne="${s}">${s}</button>`).join('') + '</div>';
  let inhalt;
  if (!Array.isArray(v)) inhalt = `<p class="klein">${v === 'lädt' ? 'Lade Verlauf …' : cfg ? 'Verlauf nicht erreichbar (offline?)' : ''}</p>`;
  else {
    const p = punkteIn(v, SPANNEN[spanne]);
    if (p.length < 2) inhalt = `<p class="klein">Noch zu wenig Daten. Der Preis wird jede Nacht gespeichert${v.length ? ' (seit ' + deDatum(v[0][0]) + ')' : ''} – die Kurve wächst von Tag zu Tag.</p>`;
    else {
      const W = 300, H = 120, werte = p.map(x => x[1]);
      let lo = Math.min(...werte), hi = Math.max(...werte);
      if (hi === lo) { lo -= 0.01; hi += 0.01; }
      // x nach Datum, nicht nach Index: ältere Punkte sind wöchentlich, die letzten 14 Tage täglich
      const t0 = Date.parse(p[0][0]), dt = Date.parse(p[p.length - 1][0]) - t0 || 1;
      const X = i => (Date.parse(p[i][0]) - t0) / dt * W, Y = w => 8 + (1 - (w - lo) / (hi - lo)) * (H - 16);
      const linie = p.map((x, i) => X(i).toFixed(1) + ',' + Y(x[1]).toFixed(1)).join(' ');
      const diff = werte[werte.length - 1] - werte[0], proz = werte[0] ? diff / werte[0] * 100 : 0;
      inhalt = `<div class="kopfzeile"><span>${zahlSpan('v-preis', werte[werte.length - 1], 'eur')}</span><span class="${diff < 0 ? 'runter' : ''}">${zahlSpan('v-diff', diff, 'pm')} (${zahlSpan('v-proz', proz, 'pz')})</span></div>` +
        `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Preisverlauf ${spanne}: von ${eur(werte[0])} auf ${eur(werte[werte.length - 1])}" data-punkte='${esc(JSON.stringify(p))}'>` +
        `<line x1="0" x2="${W}" y1="${Y(hi)}" y2="${Y(hi)}" class="gitter"/><line x1="0" x2="${W}" y1="${Y(lo)}" y2="${Y(lo)}" class="gitter"/>` +
        (hatKauf(k) && k.buyPrice >= lo && k.buyPrice <= hi ? `<line x1="0" x2="${W}" y1="${Y(k.buyPrice)}" y2="${Y(k.buyPrice)}" class="kauflinie"/>` : '') +
        `<polygon points="0,${H} ${linie} ${W},${H}" class="flaeche"/><polyline points="${linie}" class="kurve"/>` +
        `<line class="zeiger" y1="0" y2="${H}" hidden/></svg>` +
        `<div class="achse"><span>${deDatum(p[0][0])}</span><span class="wert" aria-live="polite">hoch ${eur(Math.max(...werte))} · tief ${eur(Math.min(...werte))}</span><span>${deDatum(p[p.length - 1][0])}</span></div>`;
    }
  }
  return `<div class="kurvebox"><div class="ktitel">Preisverlauf</div>${inhalt}${knoepfe}</div>`;
}

// Finger/Maus über der Kurve: Datum und Preis des nächsten Tages zeigen
function zeigePunkt(e) {
  const svg = e.target.closest?.('.kurvebox svg');
  if (!svg) return;
  const p = JSON.parse(svg.dataset.punkte), r = svg.getBoundingClientRect();
  const t0 = Date.parse(p[0][0]), dt = Date.parse(p[p.length - 1][0]) - t0 || 1;
  const ziel = t0 + Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * dt;
  let i = 0;
  p.forEach((q, j) => { if (Math.abs(Date.parse(q[0]) - ziel) < Math.abs(Date.parse(p[i][0]) - ziel)) i = j; });
  const x = (Date.parse(p[i][0]) - t0) / dt * 300, z = svg.querySelector('.zeiger');
  z.setAttribute('x1', x); z.setAttribute('x2', x); z.removeAttribute('hidden');
  svg.parentNode.querySelector('.wert').textContent = deDatum(p[i][0]) + ': ' + eur(p[i][1]);
}
document.addEventListener('pointermove', zeigePunkt);
document.addEventListener('pointerdown', zeigePunkt);

// Gibt es dieselbe Karte auch als Reverse Holo? Dann bekommt die normale Version ein „Normal“-Schild.
const hatRhVariante = k => karten.some(x => x.rh && x.sheet === k.sheet && x.code === k.code && x.num === k.num);

// ---------- Offene Karten als Bild exportieren ----------
let exp = null;
const setNamen = lese('setNamen') || {}; // Cache für volle Set-Namen (z. B. „Paldeas Schicksale“)
const setGeprueft = new Set();           // verhindert doppelte Anfragen je Set in dieser Sitzung
const bildCache = {};  // Cache für CORS-geladene Kartenbilder in dieser Sitzung

function sammleSets(liste) {
  const m = new Map();
  liste.forEach(k => {
    const code = String(k.code || '').trim();
    if (!code) return;
    let e = m.get(code);
    if (!e) { e = { code, anzahl: 0, karte: k }; m.set(code, e); }
    e.anzahl++;
    if (!e.karte.id && k.id) e.karte = k;
  });
  return [...m.values()].sort((a, b) => a.code.localeCompare(b.code, 'de'));
}

function setNameFuer(k) {
  return info[k.id]?.set || setNamen[setSchluessel(k)] || '';
}

function setLabel(s) {
  const name = setNameFuer(s.karte);
  return (name ? `${s.code} · ${name}` : s.code) + ` (${s.anzahl})`;
}

// Fehlende Set-Namen einmalig im Hintergrund nachladen und danach die Auswahl-Beschriftung aktualisieren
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

function exportEinst() {
  return Object.assign({ spalten: 5, format: 'png', stil: '', untertitel: {} }, lese('export'));
}
function merkeExport() {
  if (!exp) return;
  const e = exportEinst();
  e.spalten = exp.spalten;
  e.format = exp.format;
  e.stil = exp.stil;
  e.untertitel[exp.spiel] = exp.untertitel;
  merke('export', e);
}

function standardUntertitel(spiel) {
  return spiel === 'magic' ? 'Auf Englisch · mindestens Near Mint' : 'Auf Deutsch · mindestens Excellent, lieber Near Mint';
}

function aktuellesDesign() {
  const d = lese('design') || 'system';
  return d === 'dark' || (d === 'system' && matchMedia('(prefers-color-scheme: dark)').matches) ? 'dunkel' : 'hell';
}

function oeffneExport() {
  const liste = sichtbar.slice();
  if (!liste.length) return;
  if (!offen) history.pushState({ detail: 1 }, '');
  const e = exportEinst();
  const blattName = st.blatt === 'Alle' ? '' : st.blatt.replace(/^(Pokémon|Magic)\s+/, '');
  const setName = st.set === 'Alle' ? '' : (setNameFuer(liste[0]) || st.set);
  const bereich = [blattName, setName].filter(Boolean).join(' · ');
  const spielName = SPIELE[st.spiel] || 'Karten';
  exp = {
    export: true,
    spiel: st.spiel,
    blatt: bereich,
    liste,
    titel: bereich ? `Jens sucht noch folgende ${spielName}-Karten (${bereich})` : `Jens sucht noch folgende ${spielName}-Karten`,
    untertitel: e.untertitel?.[st.spiel] ?? standardUntertitel(st.spiel),
    spalten: Math.min(5, Math.max(3, Number(e.spalten) || 5)),
    format: e.format === 'jpeg' ? 'jpeg' : 'png',
    stil: e.stil === 'hell' || e.stil === 'dunkel' ? e.stil : aktuellesDesign(),
    status: 'Lade Kartenbilder …',
    fertig: false,
    canvas: null,
  };
  offen = exp;
  $('#dtitel').textContent = 'Offene exportieren';
  $('#dpos').textContent = liste.length + (liste.length === 1 ? ' Karte' : ' Karten');
  $('#detail').classList.add('offen');
  $('#detail').scrollTop = 0;
  document.body.style.overflow = 'hidden';
  zeichneExportMaske();
  ladeExportDaten(exp);
}

function kannDateienTeilen() {
  try {
    return !!navigator.canShare && navigator.canShare({ files: [new File([''], 'test.png', { type: 'image/png' })] });
  } catch { return false; }
}

function zeichneExportMaske() {
  const s = exp;
  const maxSpalten = Math.min(5, s.liste.length);
  const spaltenZeile = maxSpalten >= 3
    ? `<label>Karten nebeneinander</label><div class="row" data-tabs="exp-spalten">${[3, 4, 5].filter(n => n <= Math.max(3, maxSpalten)).map(n =>
        `<button class="chip${s.spalten === n ? ' on' : ''}" data-exp-spalten="${n}">${n} Spalten</button>`).join('')}</div>`
    : '';
  $('#dbody').innerHTML = `<div class="export-form">
    <div class="export-vorschau"><canvas id="exp-canvas"></canvas><div class="export-status klein" id="exp-status">${esc(s.status)}</div></div>
    <label>Überschrift<input id="exp-titel" value="${esc(s.titel)}" autocomplete="off"></label>
    <label>Hinweis (Sprache, Zustand …)<input id="exp-unter" value="${esc(s.untertitel)}" autocomplete="off"></label>
    ${spaltenZeile}
    <div class="export-optionen">
      <div><label>Aussehen</label><div class="row" data-tabs="exp-stil">${[['hell', 'Hell'], ['dunkel', 'Dunkel']].map(([w, n]) =>
        `<button class="chip${s.stil === w ? ' on' : ''}" data-exp-stil="${w}">${n}</button>`).join('')}</div></div>
      <div><label>Format</label><div class="row" data-tabs="exp-format">${[['png', 'PNG'], ['jpeg', 'JPEG']].map(([w, n]) =>
        `<button class="chip${s.format === w ? ' on' : ''}" data-exp-format="${w}">${n}</button>`).join('')}</div></div>
    </div>
    <button class="haupt" id="exp-speichern">In Galerie speichern</button>
    ${kannDateienTeilen() ? '<button class="zweit" id="exp-teilen">Direkt teilen</button>' : ''}
    <p class="klein export-hinweis" id="exp-hinweis"></p>
  </div>`;
  gleiteTabs($('#dbody'));
  zeichneExportBild();
}

function setSchluessel(k) {
  if (!k.id) return '';
  return k.game === 'magic' ? 'magic:' + (k.id.split('/')[0] || '').trim().toLowerCase()
    : 'pokemon:' + k.id.replace(/-[^-]+$/, '');
}

async function ladeCorsBild(url) {
  if (!url) return null;
  if (url in bildCache) return bildCache[url];
  try {
    const r = await fetch(url, { mode: 'cors', signal: AbortSignal.timeout(12000) });
    if (!r.ok) { bildCache[url] = null; return null; }
    const blob = await r.blob();
    let img = null;
    if (typeof createImageBitmap === 'function') {
      try { img = await createImageBitmap(blob); } catch {}
    }
    if (!img) {
      img = await new Promise((ok, err) => {
        const i = new Image(), u = URL.createObjectURL(blob);
        i.onload = () => { URL.revokeObjectURL(u); ok(i); };
        i.onerror = () => { URL.revokeObjectURL(u); err(); };
        i.src = u;
      });
    }
    bildCache[url] = img;
    return img;
  } catch {
    bildCache[url] = null;
    return null;
  }
}

async function ladeSetName(k) {
  if (info[k.id]?.set) return info[k.id].set;
  const key = setSchluessel(k);
  if (!key) return '';
  if (setNamen[key]) return setNamen[key];
  const [spiel, sid] = key.split(':');
  if (!sid) return '';
  try {
    const res = spiel === 'magic' ? await scry('sets/' + encodeURIComponent(sid)) : await tcg('de/sets/' + encodeURIComponent(sid));
    if (res?.name) { setNamen[key] = res.name; merke('setNamen', setNamen); }
  } catch {}
  return setNamen[key] || '';
}

async function ladeExportDaten(s) {
  try { await document.fonts.ready; } catch {}
  const mitBild = s.liste.filter(k => k.img);
  let geladen = 0;
  const aktualisiereStatus = txt => {
    s.status = txt;
    const el = $('#exp-status');
    if (offen === s && el) el.textContent = txt;
  };
  // Set-Namen einmal pro Set nachladen
  const setAufgaben = [];
  const gesehen = new Set();
  for (const k of s.liste) {
    const key = setSchluessel(k);
    if (key && !info[k.id]?.set && !(key in setNamen) && !gesehen.has(key)) {
      gesehen.add(key);
      setAufgaben.push(ladeSetName(k));
    }
  }
  // Bilder in kleinen Gruppen laden, damit die Verbindung flüssig bleibt
  const bilderAufgaben = mitBild.slice();
  const arbeiter = Array.from({ length: Math.min(6, bilderAufgaben.length) }, async () => {
    while (bilderAufgaben.length && offen === s) {
      const k = bilderAufgaben.shift();
      await ladeCorsBild(k.img);
      geladen++;
      aktualisiereStatus(`Lade Kartenbilder (${geladen} / ${mitBild.length}) …`);
    }
  });
  await Promise.all([...arbeiter, ...setAufgaben]);
  if (offen !== s) return;
  s.fertig = true;
  const fehlend = mitBild.filter(k => !bildCache[k.img]).length;
  aktualisiereStatus(fehlend ? `Vorschau bereit (${fehlend} ${fehlend === 1 ? 'Bild' : 'Bilder'} als Platzhalter)` : 'Vorschau bereit');
  zeichneExportBild();
}

function rundeEcke(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) { ctx.roundRect(x, y, w, h, r); }
  else {
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
}

function umbruch(ctx, text, maxW) {
  const worte = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (!worte.length) return [];
  const zeilen = [];
  let aktuell = worte[0];
  for (let i = 1; i < worte.length; i++) {
    const test = aktuell + ' ' + worte[i];
    if (ctx.measureText(test).width <= maxW) aktuell = test;
    else { zeilen.push(aktuell); aktuell = worte[i]; }
  }
  zeilen.push(aktuell);
  return zeilen;
}

function kuerzeText(ctx, text, maxW) {
  const t = String(text || '');
  if (ctx.measureText(t).width <= maxW) return t;
  let a = 0, b = t.length;
  while (a < b) {
    const m = (a + b + 1) >> 1;
    if (ctx.measureText(t.slice(0, m) + '…').width <= maxW) a = m;
    else b = m - 1;
  }
  return t.slice(0, Math.max(1, a)) + '…';
}

function zeichneExportBild() {
  const s = exp, canvas = $('#exp-canvas');
  if (!s || !canvas) return;
  const pal = s.stil === 'dunkel'
    ? { bg: '#111111', card: '#111111', line: '#FFFFFF', text: '#FFFFFF', muted: '#CCCCCC', accent: '#E5483B', ph: '#2A2A2A' }
    : { bg: '#FFFFFF', card: '#FFFFFF', line: '#111111', text: '#111111', muted: '#444444', accent: '#D7372B', ph: '#EEEEEE' };
  const n = s.liste.length;
  const cols = Math.max(1, Math.min(s.spalten, n));
  const rows = Math.ceil(n / cols);
  const pad = 44, gap = 18, cardW = 260, cardPad = 10, imgW = cardW - cardPad * 2;
  const imgH = Math.round(imgW * 88 / 63);
  const textH = 88, cardH = cardPad + imgH + textH;
  const gridW = cols * cardW + (cols - 1) * gap;
  const W = Math.max(760, pad * 2 + gridW);
  const kopfW = W - pad * 2;

  const ctx = canvas.getContext('2d');
  // Kopfzeilen-Höhe anhand umgebrochener Texte berechnen
  ctx.font = '700 36px "Space Grotesk", system-ui, sans-serif';
  const titelZeilen = umbruch(ctx, s.titel || 'Offene Karten', kopfW);
  ctx.font = '400 19px "Space Mono", ui-monospace, monospace';
  const unterZeilen = umbruch(ctx, s.untertitel, kopfW);
  const kopfH = 12 + pad + titelZeilen.length * 44 + (unterZeilen.length ? 10 + unterZeilen.length * 28 : 0) + 46;
  const fussH = 66;
  const H = kopfH + rows * cardH + (rows - 1) * gap + fussH + 24;

  // Sicherheitsgrenze für mobile Browser (max. ~14 Megapixel)
  const flaeche = W * H;
  const skala = flaeche > 14e6 ? Math.sqrt(14e6 / flaeche) : 1;
  canvas.width = Math.round(W * skala);
  canvas.height = Math.round(H * skala);
  ctx.setTransform(skala, 0, 0, skala, 0, 0);

  // Hintergrund & roter Akzentbalken oben
  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = pal.accent;
  ctx.fillRect(0, 0, W, 10);

  // Kopfzeile
  let y = 10 + pad;
  ctx.fillStyle = pal.text;
  ctx.textBaseline = 'top';
  ctx.font = '700 36px "Space Grotesk", system-ui, sans-serif';
  titelZeilen.forEach(z => { ctx.fillText(z, pad, y); y += 44; });

  if (unterZeilen.length) {
    y += 8;
    ctx.fillStyle = pal.muted;
    ctx.font = '400 19px "Space Mono", ui-monospace, monospace';
    unterZeilen.forEach(z => { ctx.fillText(z, pad, y); y += 28; });
  }

  // Zähler + Trennlinie
  y += 14;
  ctx.fillStyle = pal.accent;
  ctx.font = '700 15px "Space Mono", ui-monospace, monospace';
  const anzahlTxt = (n === 1 ? '1 OFFENE KARTE' : n + ' OFFENE KARTEN') + (s.blatt ? ' · ' + s.blatt.toUpperCase() : '');
  ctx.fillText(anzahlTxt, pad, y);
  ctx.fillStyle = pal.muted;
  ctx.textAlign = 'right';
  ctx.fillText('STAND ' + deDatum(heuteIso()), W - pad, y);
  ctx.textAlign = 'left';

  y += 26;
  ctx.fillStyle = pal.line;
  ctx.fillRect(pad, y, kopfW, 3);

  // Karten-Raster (zentriert, falls weniger Karten als Mindestbreite)
  const startX = Math.round((W - gridW) / 2);
  const startY = kopfH;
  s.liste.forEach((k, idx) => {
    const col = idx % cols, row = Math.floor(idx / cols);
    const x = startX + col * (cardW + gap);
    const cy = startY + row * (cardH + gap);

    // Kartenkachel (eckig, 2px Rahmen wie in der App)
    ctx.fillStyle = pal.card;
    ctx.fillRect(x, cy, cardW, cardH);
    ctx.strokeStyle = pal.line;
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 1, cy + 1, cardW - 2, cardH - 2);

    const ix = x + cardPad, iy = cy + cardPad;
    // Holo-Rahmen bei Reverse Holo / Foil
    if (k.rh) {
      const grad = ctx.createLinearGradient(ix, iy, ix + imgW, iy + imgH);
      grad.addColorStop(0, '#ff6ec7');
      grad.addColorStop(0.25, '#ffd86e');
      grad.addColorStop(0.5, '#6effa8');
      grad.addColorStop(0.75, '#6ec8ff');
      grad.addColorStop(1, '#b46eff');
      ctx.fillStyle = grad;
      ctx.fillRect(ix - 4, iy - 4, imgW + 8, imgH + 8);
    }

    // Kartenbild oder Platzhalter
    const bild = k.img ? bildCache[k.img] : null;
    ctx.save();
    rundeEcke(ctx, ix, iy, imgW, imgH, 8);
    ctx.clip();
    ctx.fillStyle = pal.ph;
    ctx.fillRect(ix, iy, imgW, imgH);
    if (bild) {
      const bw = bild.width, bh = bild.height;
      const ziel = imgW / imgH, quelle = bw / bh;
      let sx = 0, sy = 0, sw = bw, sh = bh;
      if (quelle > ziel) { sw = bh * ziel; sx = (bw - sw) / 2; }
      else { sh = bw / ziel; sy = (bh - sh) / 2; }
      ctx.drawImage(bild, sx, sy, sw, sh, ix, iy, imgW, imgH);
    } else {
      ctx.fillStyle = pal.muted;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '700 18px "Space Grotesk", system-ui, sans-serif';
      const pz = umbruch(ctx, k.name, imgW - 24).slice(0, 3);
      pz.forEach((z, j) => ctx.fillText(z, ix + imgW / 2, iy + imgH / 2 - (pz.length - 1) * 12 + j * 24 - 14));
      ctx.font = '400 15px "Space Mono", ui-monospace, monospace';
      ctx.fillText([k.code, k.num].filter(Boolean).join(' '), ix + imgW / 2, iy + imgH / 2 + pz.length * 14 + 6);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
    }
    ctx.restore();

    // Varianten-Schild oben links (Reverse Holo / Foil / Normal)
    const schild = (txt, bx, by, rot) => {
      ctx.font = '700 13px "Space Mono", ui-monospace, monospace';
      const tw = ctx.measureText(txt).width;
      const bw = tw + 14, bh = 24;
      ctx.fillStyle = rot ? pal.accent : pal.card;
      ctx.fillRect(bx, by, bw, bh);
      if (!rot) {
        ctx.strokeStyle = pal.line;
        ctx.lineWidth = 2;
        ctx.strokeRect(bx + 1, by + 1, bw - 2, bh - 2);
      }
      ctx.fillStyle = rot ? '#FFFFFF' : pal.text;
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, bx + 7, by + bh / 2 + 1);
      ctx.textBaseline = 'top';
    };
    if (k.rh) schild(k.game === 'magic' ? 'FOIL' : 'REVERSE HOLO', ix + 6, iy + 6, true);
    else if (hatRhVariante(k)) schild('NORMAL', ix + 6, iy + 6, false);
    if (besonders(k)) schild(besonders(k).toUpperCase(), ix + 6, iy + imgH - 30, true);

    // Beschriftung unter dem Bild: Name, Set-Name, Set-Kürzel + Nummer
    let ty = iy + imgH + 10;
    ctx.fillStyle = pal.text;
    ctx.font = '700 19px "Space Grotesk", system-ui, sans-serif';
    ctx.fillText(kuerzeText(ctx, k.name, imgW), ix, ty);
    ty += 25;

    const setName = info[k.id]?.set || setNamen[setSchluessel(k)] || '';
    const codeNum = [k.code, k.num].filter(Boolean).join(' ');
    ctx.fillStyle = pal.muted;
    if (setName) {
      ctx.font = '400 13px "Space Mono", ui-monospace, monospace';
      ctx.fillText(kuerzeText(ctx, setName, imgW), ix, ty);
      ty += 19;
    }
    ctx.font = '700 14px "Space Mono", ui-monospace, monospace';
    ctx.fillText(kuerzeText(ctx, codeNum, imgW), ix, ty);
  });

  // Fußzeile
  const fy = startY + rows * cardH + (rows - 1) * gap + 24;
  ctx.save();
  ctx.strokeStyle = pal.line;
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 6]);
  ctx.beginPath();
  ctx.moveTo(pad, fy);
  ctx.lineTo(W - pad, fy);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = pal.muted;
  ctx.font = '400 14px "Space Mono", ui-monospace, monospace';
  const links = [SPIELE[s.spiel], s.blatt].filter(Boolean).join(' · ');
  ctx.fillText(links, pad, fy + 16);
  ctx.textAlign = 'right';
  ctx.fillText(heuteIso().split('-').reverse().join('.'), W - pad, fy + 16);
  ctx.textAlign = 'left';

  s.canvas = canvas;
}

function exportDateiname() {
  const teil = t => String(t || '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const teile = ['suchliste', teil(SPIELE[exp.spiel]), teil(exp.blatt), heuteIso()].filter(Boolean);
  return teile.join('-') + (exp.format === 'jpeg' ? '.jpg' : '.png');
}

function exportBlob() {
  const mime = exp.format === 'jpeg' ? 'image/jpeg' : 'image/png';
  const qual = exp.format === 'jpeg' ? 0.92 : undefined;
  return new Promise((ok, err) => exp.canvas.toBlob(b => b ? ok({ blob: b, mime }) : err(new Error('Bild konnte nicht erzeugt werden.')), mime, qual));
}

async function speichereExport() {
  if (!exp?.canvas) return;
  const hinweis = $('#exp-hinweis');
  try {
    const { blob } = await exportBlob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = exportDateiname();
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 15000);
    if (hinweis) hinweis.textContent = 'Gespeichert ✓ Zu finden in deiner Galerie / Downloads.';
  } catch (e) {
    if (hinweis) hinweis.textContent = 'Speichern fehlgeschlagen: ' + e.message;
  }
}

async function teileExport() {
  if (!exp?.canvas) return;
  const hinweis = $('#exp-hinweis');
  try {
    const { blob, mime } = await exportBlob();
    const datei = new File([blob], exportDateiname(), { type: mime });
    await navigator.share({ files: [datei], title: exp.titel });
  } catch (e) {
    if (e.name !== 'AbortError' && hinweis) hinweis.textContent = 'Teilen ging nicht: ' + e.message;
  }
}

function schliesseDetail() {
  offen = null;
  exp = null;
  $('#detail').classList.remove('offen');
  document.body.style.overflow = '';
}

// ---------- Bedienung ----------
document.addEventListener('click', async e => {
  const t = e.target.closest('button, .c');
  if (!t) return;
  const k = i => karten.find(x => x.i === +i);
  if (t.dataset.design) {
    merkeTab(t);
    return wechselDesign(t.dataset.design, t);
  }
  if (t.dataset.spanne) { merkeTab(t); spanne = t.dataset.spanne; return zeichneDetail(); }
  if (t.dataset.spiel) { suchbegriff = ''; st.spiel = t.dataset.spiel; merke('ansicht', st); ansicht = 'liste'; history.pushState({ liste: 1 }, ''); window.scrollTo(0, 0); return render(); }
  if (t.dataset.feld) { merkeTab(t); st[t.dataset.feld] = t.dataset.wert; merke('ansicht', st); return render(); }
  if (t.dataset.scan) return zeigeKarte(t.dataset.scan);
  if (t.dataset.merkmal) { const m = offen; m[t.dataset.merkmal] = !m[t.dataset.merkmal]; return vormerken(m, null, { signed: !!m.signed, altered: !!m.altered }); }
  if (t.dataset.neu) { merkeNeu(); scan.neu[t.dataset.neu] = !scan.neu[t.dataset.neu]; return zeichneScan(); }
  if (t.dataset.neublatt) { merkeTab(t); merkeNeu(); scan.neu.sheet = t.dataset.neublatt; return zeichneScan(); }
  if (t.dataset.zustand) { merkeTab(t); scan.zustand = +t.dataset.zustand; return zeichneScan(); }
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
    case 'start': suchbegriff = ''; if (history.state?.liste) return history.back(); ansicht = 'start'; return render();
    case 'scan': case 'nochmal': return $('#foto').click();
    case 'hinzu': {
      // Karten, die es nur als Foil gibt, sind gleich als Foil vorgewählt
      const c = scan.karte.c;
      scan.neu = { sheet: c.magic ? (st.spiel === 'magic' && st.blatt !== 'Alle' ? st.blatt : '') : vermuteReihe(c), rh: !!c.magic && c.finishes?.length === 1 && c.finishes[0] === 'foil',
        signed: false, altered: false, datum: heuteIso(), preis: '' };
      zeichneScan(); return $('.neu')?.scrollIntoView({ behavior: 'smooth' });
    }
    case 'hinzu-ab': scan.neu = null; return zeichneScan();
    case 'hinzufuegen': return hinzufuegen();
    case 'falsch': return zeigeAuswahl(scan.liste.length > 1 ? scan.liste : [], scan.liste.length > 1 ? 'Welche ist es? Tipp sie an.' : 'Such die Karte von Hand:');
    case 'meine': { const m = karten.find(x => x.id === scan.karte.c.id); blaettern = [m]; return zeigeDetail(m); }
    case 'zurueck': return history.back();
    case 'einst': if (cfg) { ansicht = 'einst'; render(); } return;
    case 'abbrechen': ansicht = SPIELE[st.spiel] && ansicht !== 'setup' ? 'liste' : 'start'; meldung(''); return render();
    case 'neu-verbinden': vorschlag.url = cfg.url; vorschlag.key = ''; ansicht = 'setup'; return render();
    case 'trennen':
      if (warte.length) return alert('Erst warten, bis alle Änderungen gespeichert sind.');
      if (!confirm('Verbindung wirklich von diesem Handy löschen?')) return;
      ['cfg', 'karten', 'warte'].forEach(x => localStorage.removeItem('sammlung.' + x));
      cfg = null; karten = []; ansicht = 'setup'; return render();
    case 'neuladen': return neuLaden();
    case 'jetzt-sync': return sync();
    case 'verbinden': return verbinden();
  }
});
document.addEventListener('change', e => {
  if (e.target.id === 'set') { st.set = e.target.value; merke('ansicht', st); render(); }
  if (e.target.id === 'sort') { st.sort = e.target.value; merke('ansicht', st); render(); }
  if (e.target.id === 'foto' && e.target.files[0]) { scanne(e.target.files[0]); e.target.value = ''; }
});
document.addEventListener('input', e => {
  if (e.target.id === 'suchfeld') {
    suchbegriff = e.target.value.trim();
    e.target.classList.toggle('aktiv', !!suchbegriff);
    const weg = $('#suche-weg');
    if (weg) weg.hidden = !suchbegriff;
    return renderKarten();
  }
  if (!exp) return;
  if (e.target.id === 'exp-titel') { exp.titel = e.target.value; zeichneExportBild(); }
  if (e.target.id === 'exp-unter') { exp.untertitel = e.target.value; merkeExport(); zeichneExportBild(); }
});
document.addEventListener('submit', e => { e.preventDefault(); if (e.target.id === 'sform' && $('#sname').value.trim()) sucheHand($('#sname').value); });
// Handy-Leiste oben (Uhrzeit, Akku) in der Papierfarbe des gewählten Aussehens färben.
function leiste() { $('meta[name=theme-color]').content = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(); }
leiste();
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', leiste);
// Zurück (Handy-Taste/Wischgeste): erst Kartenseite schließen, dann von der Liste zur Startseite
addEventListener('popstate', () => { if (offen) schliesseDetail(); else if (ansicht === 'liste') { ansicht = 'start'; render(); } });

function blaettere(schritt) {
  const i = blaettern.indexOf(offen) + schritt;
  if (offen && !offen.scan && !offen.export && i >= 0 && i < blaettern.length) zeigeDetail(blaettern[i], schritt);
}
let start = null;
// Wischen über der Kurve liest Preise ab und blättert nicht weiter
$('#detail').addEventListener('touchstart', e => { start = e.touches.length === 1 && !e.target.closest('.kurvebox svg') ? e.touches[0] : null; }, { passive: true });
$('#detail').addEventListener('touchend', e => {
  if (!start) return;
  const dx = e.changedTouches[0].clientX - start.clientX, dy = e.changedTouches[0].clientY - start.clientY;
  start = null;
  if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) blaettere(dx < 0 ? 1 : -1); // nach links wischen = nächste Karte
});
addEventListener('keydown', e => { if (offen && e.key === 'ArrowRight') blaettere(1); if (offen && e.key === 'ArrowLeft') blaettere(-1); });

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
  } catch (e) {
    meldung('Verbindung fehlgeschlagen: ' + e.message, true);
  }
  render();
}

async function neuLaden() {
  if (!cfg) return;
  meldung('Lade …');
  try { await sync(); await laden(); meldung('Aktualisiert ✓'); } catch (e) { meldung('Fehler: ' + e.message, true); }
  render();
}

// Laufende Nummer für Sortierung bei Gleichstand und zum Wiederfinden beim Antippen
// game fehlt bei Karten, die noch vom alten Script zwischengespeichert sind: das waren alles Pokémon
function nummerieren() { karten.forEach((k, i) => { k.i = i; k.game ||= 'pokemon'; }); }
nummerieren();

render();
auffrischen();
// Hochformat sofort sperren; das Manifest allein wirkt bei schon installierter App erst nach Neuinstallation. Im Browser-Tab nicht erlaubt, dann still ignorieren.
screen.orientation?.lock?.('portrait')?.catch(() => {});
addEventListener('online', auffrischen);
// App aus dem Hintergrund geholt (z. B. am nächsten Tag): nachsenden und neue Preise holen
document.addEventListener('visibilitychange', () => { if (!document.hidden) auffrischen(); });
setInterval(() => { if (warte.length) sync(); }, 60000);
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').then(r => document.addEventListener('visibilitychange', () => { if (!document.hidden) r.update(); }));
  // Neue App-Version übernommen: einmal neu laden, damit sie gleich sichtbar ist (nicht beim allerersten Start;
  // nicht mitten in einer offenen Karte). Noch nicht gesendete Änderungen liegen im Handy-Speicher und gehen nicht verloren.
  if (navigator.serviceWorker.controller) navigator.serviceWorker.addEventListener('controllerchange', () => { if (!offen) location.reload(); });
}
