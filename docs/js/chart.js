'use strict';
import { esc, eur, deDatum } from './utils.js';
import { zahlSpan } from './anim.js';

export const SPANNEN = { '1W': 7, '1M': 30, '3M': 91, '1J': 365 };

// Punkte [[yyyy-mm-dd, Preis], …] der gewählten Spanne; heute = letzter Tag.
export function punkteIn(punkte, tage, heute = new Date()) {
  const ab = new Date(heute.getTime() - tage * 864e5).toISOString().slice(0, 10);
  return punkte.filter(p => p[0] >= ab);
}

// Wiederverwendbare Preis- bzw. Portfolio-Kurve
export function renderKurve({
  titel = 'Preisverlauf',
  punkte,
  ladestatus = '',
  spanne = '1M',
  spanneAttr = 'spanne',
  tabsKey = 'spanne',
  prefix = 'v',
  kaufpreis = null,
  extraTabs = '',
  offlineText = 'Verlauf nicht erreichbar (offline?)',
}) {
  const knoepfe = `<div class="row spannen" data-tabs="${tabsKey}">` + Object.keys(SPANNEN).map(s =>
    `<button class="chip${s === spanne ? ' on' : ''}" data-${spanneAttr}="${s}">${s}</button>`).join('') + '</div>';
  let inhalt;
  if (!Array.isArray(punkte)) {
    inhalt = `<p class="klein">${ladestatus === 'lädt' ? 'Lade Verlauf …' : offlineText}</p>`;
  } else {
    const p = punkteIn(punkte, SPANNEN[spanne]);
    if (p.length < 2) {
      inhalt = `<p class="klein">Noch zu wenig Daten. Der Preis wird jede Nacht gespeichert${punkte.length ? ' (seit ' + deDatum(punkte[0][0]) + ')' : ''} – die Kurve wächst von Tag zu Tag.</p>`;
    } else {
      const W = 300, H = 120, werte = p.map(x => x[1]);
      let lo = Math.min(...werte), hi = Math.max(...werte);
      if (hi === lo) { lo -= 0.01; hi += 0.01; }
      const t0 = Date.parse(p[0][0]), dt = Date.parse(p[p.length - 1][0]) - t0 || 1;
      const X = i => (Date.parse(p[i][0]) - t0) / dt * W, Y = w => 8 + (1 - (w - lo) / (hi - lo)) * (H - 16);
      const linie = p.map((x, i) => X(i).toFixed(1) + ',' + Y(x[1]).toFixed(1)).join(' ');
      const diff = werte[werte.length - 1] - werte[0], proz = werte[0] ? diff / werte[0] * 100 : 0;
      inhalt = `<div class="kopfzeile"><span>${zahlSpan(prefix + '-preis', werte[werte.length - 1], 'eur')}</span><span class="${diff < 0 ? 'runter' : ''}">${zahlSpan(prefix + '-diff', diff, 'pm')} (${zahlSpan(prefix + '-proz', proz, 'pz')})</span></div>` +
        `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${esc(titel)} ${spanne}: von ${eur(werte[0])} auf ${eur(werte[werte.length - 1])}" data-punkte='${esc(JSON.stringify(p))}'>` +
        `<line x1="0" x2="${W}" y1="${Y(hi)}" y2="${Y(hi)}" class="gitter"/><line x1="0" x2="${W}" y1="${Y(lo)}" y2="${Y(lo)}" class="gitter"/>` +
        (typeof kaufpreis === 'number' && kaufpreis >= lo && kaufpreis <= hi ? `<line x1="0" x2="${W}" y1="${Y(kaufpreis)}" y2="${Y(kaufpreis)}" class="kauflinie"/>` : '') +
        `<polygon points="0,${H} ${linie} ${W},${H}" class="flaeche"/><polyline points="${linie}" class="kurve"/>` +
        `<line class="zeiger" y1="0" y2="${H}" hidden/></svg>` +
        `<div class="achse"><span>${deDatum(p[0][0])}</span><span class="wert" aria-live="polite">hoch ${eur(Math.max(...werte))} · tief ${eur(Math.min(...werte))}</span><span>${deDatum(p[p.length - 1][0])}</span></div>`;
    }
  }
  return `<div class="kurvebox"><div class="ktitel">${esc(titel)}</div>${extraTabs}${inhalt}${knoepfe}</div>`;
}

// Finger/Maus über der Kurve: Datum und Preis des nächsten Tages zeigen
function zeigePunkt(e) {
  const svg = e.target.closest?.('.kurvebox svg');
  if (!svg || !svg.dataset.punkte) return;
  const p = JSON.parse(svg.dataset.punkte), r = svg.getBoundingClientRect();
  const t0 = Date.parse(p[0][0]), dt = Date.parse(p[p.length - 1][0]) - t0 || 1;
  const ziel = t0 + Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * dt;
  let i = 0;
  p.forEach((q, j) => { if (Math.abs(Date.parse(q[0]) - ziel) < Math.abs(Date.parse(p[i][0]) - ziel)) i = j; });
  const x = (Date.parse(p[i][0]) - t0) / dt * 300, z = svg.querySelector('.zeiger');
  z.setAttribute('x1', x); z.setAttribute('x2', x); z.removeAttribute('hidden');
  svg.parentNode.querySelector('.wert').textContent = deDatum(p[i][0]) + ': ' + eur(p[i][1]);
}

export function initChartPointer() {
  document.addEventListener('pointermove', zeigePunkt);
  document.addEventListener('pointerdown', zeigePunkt);
}
