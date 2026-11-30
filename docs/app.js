'use strict';
// Pokémon-Sammlung – App. Enthält absichtlich keine Tabellen-ID, Script-Adresse oder Schlüssel:
// beides kommt per QR-Code aus der Tabelle („Pokémon-App → Einrichten“) und wird nur auf diesem Gerät gespeichert.

const $ = q => document.querySelector(q);
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const eur = v => v.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
const pz = v => v.toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' %';
// Gewinn/Verlust gegenüber dem Kaufpreis; null, wenn Kaufpreis oder aktueller Preis fehlt
// buyPrice: null = kein Kaufpreis, 0 = geschenkt. owned schützt vor alten zwischengespeicherten Karten (dort hieß 0 noch „kein Preis“).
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
let st = Object.assign({ blatt: 'Alle', modus: 'Alle', sort: 'Alt → neu' }, lese('ansicht'));
if (!(st.sort in SORTIER)) st.sort = 'Alt → neu';
let ansicht = cfg ? 'liste' : 'setup';
let offen = null;
const info = {};                       // Zusatzinfos von TCGdex je Karte
const verlauf = {};                    // Preisverlauf je "<ID>|<RH>" aus dem Blatt „Preisverlauf“
const SPANNEN = { '1W': 7, '1M': 30, '3M': 91, '1J': 365 };
let spanne = '1M';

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
  warte.forEach(w => { const k = finde(w); if (k) { k.owned = w.owned; if (w.buy) { k.buyDate = w.buy.date; k.buyPrice = w.buy.price === '' ? null : w.buy.price; } } });
  merke('karten', karten);
}

const schluessel = k => k.sheet + '|' + k.row;
const finde = w => karten.find(k => schluessel(k) === schluessel(w));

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
  try { await laden(); if (!offen && ansicht === 'liste') render(); } catch {}
  bilderVorladen();
}

// Alle Kartenbilder einmal laden, damit der Service Worker sie für offline speichert (schon gespeicherte kommen aus dem Cache)
function bilderVorladen() {
  if (!navigator.onLine) return;
  karten.forEach((k, i) => { if (k.img) setTimeout(() => { new Image().src = k.img; }, i * 50); });
}

// Nur der letzte Stand zählt; noch nicht gesendete Kaufdaten bleiben dabei erhalten.
function vormerken(k, buy) {
  merke('karten', karten);
  const alt = warte.find(w => schluessel(w) === schluessel(k));
  warte = warte.filter(w => w !== alt);
  warte.push({ sheet: k.sheet, row: k.row, owned: k.owned, check: { code: k.code, num: k.num, rh: k.rh }, buy: buy || alt?.buy });
  merke('warte', warte);
  render();
  if (offen === k) zeichneDetail();
  sync();
}

// Kaufdaten aus der Kartenseite übernehmen. Kaufpreis eingetragen = Karte gehört mir, Preis gelöscht = fehlt.
function kaufen() {
  const k = offen, datum = $('#kdatum').value, roh = $('#kpreis').value.trim().replace(/\s|€/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
  const preis = roh === '' ? '' : Number(roh);
  if (preis !== '' && !(preis >= 0 && preis < 1e6)) return alert('Bitte einen Preis wie 12,50 eingeben.');
  k.buyDate = datum; k.buyPrice = preis === '' ? null : preis;
  k.owned = preis !== '';
  vormerken(k, { date: datum, price: preis === '' ? '' : Math.round(preis * 100) / 100 });
}

// ---------- Anzeige ----------
function chips(liste, feld) {
  return '<div class="row">' + liste.map(x =>
    `<button class="chip${x === st[feld] ? ' on' : ''}" data-feld="${feld}" data-wert="${esc(x)}">${esc(x)}</button>`).join('');
}

function render() {
  const oben = $('#oben'), main = $('#inhalt');
  if (ansicht === 'setup' || ansicht === 'einst') {
    oben.innerHTML = '';
    main.innerHTML = ansicht === 'setup' ? `<div class="setup">
      <h2>Mit deiner Tabelle verbinden</h2>
      <p class="klein">Öffne die Tabelle „Pokemon Sammlung“, Menü „Pokémon-App → Einrichten“ und scanne den QR-Code. Oder kopiere beide Werte hierher.</p>
      <label>Script-Adresse<textarea id="s-url" rows="3" autocomplete="off">${esc(vorschlag.url)}</textarea></label>
      <label>Schlüssel<input id="s-key" value="${esc(vorschlag.key)}" autocomplete="off"></label>
      <button class="haupt" id="verbinden">Verbinden</button>
      ${cfg ? '<button class="zweit" id="abbrechen">Abbrechen</button>' : ''}</div>`
      : `<div class="setup"><h2>Einstellungen</h2>
      <p class="klein">Verbunden mit deiner Tabelle. ${karten.length} Karten geladen.</p>
      <p class="klein">Aussehen</p>
      <div class="row">${[['system', 'System'], ['light', 'Hell'], ['dark', 'Dunkel']].map(([w, n]) =>
        `<button class="chip${(lese('design') || 'system') === w ? ' on' : ''}" data-design="${w}">${n}</button>`).join('')}</div>
      <button class="zweit" id="neu-verbinden">Neu verbinden (QR-Code)</button>
      <button class="zweit" id="trennen">Verbindung von diesem Handy löschen</button>
      <button class="haupt" id="abbrechen">Fertig</button></div>`;
    return;
  }

  const blaetter = ['Alle', ...new Set(karten.map(k => k.sheet))];
  if (!blaetter.includes(st.blatt)) st.blatt = 'Alle';
  const imBlatt = karten.filter(k => st.blatt === 'Alle' || k.sheet === st.blatt);
  const hab = imBlatt.filter(k => k.owned);
  const summe = (a, f = 'price') => a.reduce((s, k) => s + k[f], 0);
  const gekauft = imBlatt.filter(k => gewinn(k) != null), bezahlt = summe(gekauft, 'buyPrice'), d = summe(gekauft) - bezahlt;
  oben.innerHTML =
    `<div class="stats"><b>${hab.length}</b> von ${imBlatt.length} Karten · <b>${eur(summe(hab))}</b> von ${eur(summe(imBlatt))}</div>` +
    (gekauft.length ? `<div class="stats">Bezahlt ${eur(bezahlt)} · heute ${eur(summe(gekauft))} · ${plusMinus(d, bezahlt ? ' (' + (d < 0 ? '−' : '+') + pz(Math.abs(d / bezahlt * 100)) + ')' : '')}</div>` : '') +
    `<div class="bar"><i style="width:${imBlatt.length ? hab.length / imBlatt.length * 100 : 0}%"></i></div>` +
    chips(blaetter, 'blatt') + '</div>' +
    chips(['Alle', 'Fehlt', 'Habe ich'], 'modus') +
    `<select id="sort" aria-label="Sortierung">${Object.keys(SORTIER).map(s => `<option${s === st.sort ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select></div>`;

  let zeigen = imBlatt.filter(k => st.modus === 'Alle' || (st.modus === 'Fehlt') !== k.owned);
  zeigen = zeigen.slice().sort(SORTIER[st.sort]);
  sichtbar = zeigen;
  main.innerHTML = zeigen.length ? '<div class="grid">' + zeigen.map(k =>
    `<div class="c${k.owned ? '' : ' fehlt'}" data-i="${k.i}"><div class="pic">` +
    (k.img ? `<img loading="lazy" src="${esc(k.img)}" alt="${esc(k.name)}">` : `<div class="ph">${esc(k.name)}<br>${esc(k.code)} ${esc(k.num)}</div>`) +
    (k.rh ? '<span class="rh">RH</span>' : '') +
    '</div>' +
    `<div class="t">${esc(k.name)}</div><div class="s"><span>${esc(k.code)} ${esc(k.num)}</span><span>${gewinn(k) != null ? plusMinus(gewinn(k)) : k.price ? eur(k.price) : ''}</span></div></div>`
  ).join('') + '</div>' : '<p class="setup klein">Keine Karten in dieser Ansicht.</p>';
}

// Wischen auf der Kartenseite blättert durch die Karten in der Reihenfolge der Übersicht.
// Die Liste wird beim Öffnen festgehalten, damit „Habe ich“ im Filter „Fehlt“ nichts durcheinanderbringt.
let sichtbar = [], blaettern = [];

function zeigeDetail(k, richtung) {
  if (!offen) { history.pushState({ detail: 1 }, ''); blaettern = sichtbar.slice(); }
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
    fetch('https://api.tcgdex.net/v2/de/cards/' + encodeURIComponent(k.id))
      .then(r => r.json())
      .then(c => { info[k.id] = { set: c.set?.name, rarity: c.rarity, illustrator: c.illustrator, cm: c.pricing?.cardmarket }; if (offen === k) zeichneDetail(); })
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
    ['Erschienen', deDatum(k.date)],
    ['Reverse Holo', k.rh ? 'Ja' : 'Nein'],
    ['Seltenheit', i.rarity],
    ['Illustration', i.illustrator],
    ['Preis (Trend)', k.price ? eur(k.price) : ''],
    ['Reihe', k.sheet],
  ].filter(z => z[1]);
  $('#dbody').innerHTML =
    `<div class="bigwrap${k.rh ? ' holo' : ''}">` +
    (k.img ? `<img class="big" src="${esc(k.img)}" alt="${esc(k.name)}">` : '<div class="big bigph">Kein Bild</div>') +
    (k.rh ? '<span class="variante rh-gross">Reverse Holo</span>'
      : hatRhVariante(k) ? '<span class="variante normal-gross">Normal</span>' : '') +
    '</div>' +
    '<dl>' + zeilen.map(z => `<dt>${esc(z[0])}</dt><dd>${esc(z[1])}</dd>`).join('') + '</dl>' + kaufBox(k) + preisKurve(k, i.cm) + '<div class="links">' +
    `<a href="${esc(cmLink(k))}" target="_blank" rel="noopener">Auf Cardmarket ansehen<small>Deutschland · Deutsch · ab Excellent</small></a></div>`;
}

function kaufBox(k) {
  const g = gewinn(k);
  return `<div class="kurvebox kauf"><div class="ktitel">Mein Kauf</div>` +
    (g != null ? `<div class="kopfzeile"><span>${plusMinus(g)}</span><span class="${g < 0 ? 'minus' : 'plus'}">${k.buyPrice ? (g < 0 ? '−' : '+') + pz(Math.abs(g / k.buyPrice * 100)) : ''}</span></div>` +
      `<div class="klein">${k.buyPrice ? 'Bezahlt ' + eur(k.buyPrice) : 'Geschenkt'}${k.buyDate ? ' am ' + deDatum(k.buyDate) : ''} · heute ${eur(k.price)}</div>` : '') +
    `<div class="row"><label>Kaufdatum<input type="date" id="kdatum" value="${esc(k.buyDate || '')}"></label>` +
    `<label>Kaufpreis (€)<input id="kpreis" inputmode="decimal" placeholder="z. B. 12,50" value="${hatKauf(k) ? esc(k.buyPrice.toFixed(2).replace('.', ',')) : ''}"></label></div>` +
    `<button class="zweit" id="kspeichern">Kauf speichern</button></div>`;
}

// Cardmarket-Seite der Karte (Spalte H) mit Filtern: Verkäufer aus Deutschland (7), deutsche Karte (3), mindestens Excellent (3).
// Ohne eigenen Link: Suche nach dem Namen.
function cmLink(k) {
  const u = String(k.link || '');
  if (!u.startsWith('https://www.cardmarket.com/')) return 'https://www.cardmarket.com/de/Pokemon/Products/Search?searchString=' + encodeURIComponent(k.name);
  return u + (u.includes('?') ? '&' : '?') + 'sellerCountry=7&language=3&minCondition=3';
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
  const knoepfe = '<div class="row spannen">' + Object.keys(SPANNEN).map(s =>
    `<button class="chip${s === spanne ? ' on' : ''}" data-spanne="${s}">${s}</button>`).join('') + '</div>';
  // Cardmarket-Durchschnitte von TCGdex: sofort da, auch bevor der eigene Verlauf gewachsen ist
  const h = k.rh ? '-holo' : '', avg = cm && [['1 Tag', cm['avg1' + h]], ['7 Tage', cm['avg7' + h]], ['30 Tage', cm['avg30' + h]]].filter(a => a[1] > 0);
  const schnitt = avg && avg.length ? '<div class="schnitt">Ø Cardmarket: ' + avg.map(a => `<span class="nw">${a[0]} <b>${eur(a[1])}</b></span>`).join(' · ') + '</div>' : '';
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
      inhalt = `<div class="kopfzeile"><span>${eur(werte[werte.length - 1])}</span><span class="${diff < 0 ? 'runter' : ''}">${diff >= 0 ? '+' : '−'}${eur(Math.abs(diff))} (${diff >= 0 ? '+' : '−'}${Math.abs(proz).toLocaleString('de-DE', { maximumFractionDigits: 1 })} %)</span></div>` +
        `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Preisverlauf ${spanne}: von ${eur(werte[0])} auf ${eur(werte[werte.length - 1])}" data-punkte='${esc(JSON.stringify(p))}'>` +
        `<line x1="0" x2="${W}" y1="${Y(hi)}" y2="${Y(hi)}" class="gitter"/><line x1="0" x2="${W}" y1="${Y(lo)}" y2="${Y(lo)}" class="gitter"/>` +
        (hatKauf(k) && k.buyPrice >= lo && k.buyPrice <= hi ? `<line x1="0" x2="${W}" y1="${Y(k.buyPrice)}" y2="${Y(k.buyPrice)}" class="kauflinie"/>` : '') +
        `<polygon points="0,${H} ${linie} ${W},${H}" class="flaeche"/><polyline points="${linie}" class="kurve"/>` +
        `<line class="zeiger" y1="0" y2="${H}" hidden/></svg>` +
        `<div class="achse"><span>${deDatum(p[0][0])}</span><span class="wert" aria-live="polite">hoch ${eur(Math.max(...werte))} · tief ${eur(Math.min(...werte))}</span><span>${deDatum(p[p.length - 1][0])}</span></div>`;
    }
  }
  return `<div class="kurvebox"><div class="ktitel">Preisverlauf</div>${inhalt}${knoepfe}${schnitt}</div>`;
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

function schliesseDetail() {
  offen = null;
  $('#detail').classList.remove('offen');
  document.body.style.overflow = '';
}

// ---------- Bedienung ----------
document.addEventListener('click', async e => {
  const t = e.target.closest('button, .c');
  if (!t) return;
  const k = i => karten.find(x => x.i === +i);
  if (t.dataset.design) {
    merke('design', t.dataset.design);
    if (t.dataset.design === 'system') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t.dataset.design;
    leiste();
    return render();
  }
  if (t.dataset.spanne) { spanne = t.dataset.spanne; return zeichneDetail(); }
  if (t.dataset.feld) { st[t.dataset.feld] = t.dataset.wert; merke('ansicht', st); return render(); }
  if (t.classList.contains('c')) return zeigeDetail(k(t.dataset.i));
  switch (t.id) {
    case 'kspeichern': return kaufen();
    case 'zurueck': return history.back();
    case 'einst': if (cfg) { ansicht = 'einst'; render(); } return;
    case 'abbrechen': ansicht = 'liste'; meldung(''); return render();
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
  if (e.target.id === 'sort') { st.sort = e.target.value; merke('ansicht', st); render(); }
});
// Handy-Leiste oben (Uhrzeit, Akku) in der Papierfarbe des gewählten Aussehens färben.
function leiste() { $('meta[name=theme-color]').content = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(); }
leiste();
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', leiste);
addEventListener('popstate', () => { if (offen) schliesseDetail(); });

function blaettere(schritt) {
  const i = blaettern.indexOf(offen) + schritt;
  if (offen && i >= 0 && i < blaettern.length) zeigeDetail(blaettern[i], schritt);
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
    ansicht = 'liste';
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
function nummerieren() { karten.forEach((k, i) => { k.i = i; }); }
nummerieren();

render();
auffrischen();
addEventListener('online', auffrischen);
// App aus dem Hintergrund geholt (z. B. am nächsten Tag): nachsenden und neue Preise holen
document.addEventListener('visibilitychange', () => { if (!document.hidden) auffrischen(); });
setInterval(() => { if (warte.length) sync(); }, 60000);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
