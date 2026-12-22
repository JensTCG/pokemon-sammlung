'use strict';

export const $ = q => document.querySelector(q);
export const esc = t => String(t ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
export const eur = v => v.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
export const pz = v => v.toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' %';
export const deDatum = iso => iso ? iso.split('-').reverse().join('.') : '';
export const heuteIso = () => new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
export const flach = s => String(s).toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');

export function debounce(fn, ms = 150) {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}

export const UNBEKANNT = 'unbekannt';
export const ZUSTAENDE = [[2, 'NM', 'Near Mint'], [3, 'EX', 'Excellent'], [4, 'GD', 'Good'], [5, 'LP', 'Light Played'], [6, 'PL', 'Played'], [7, 'PO', 'Poor']];
export const URL_MUSTER = /^https:\/\/script\.google\.com\/(a\/[^/]+\/)?macros\/s\/[\w-]+\/exec$/;

// „sammlung.“ davor: Podboard auf derselben Adresse nutzt teils dieselben Namen (z. B. cfg). Umzug alter Werte: index.html.
export const lese = k => { try { return JSON.parse(localStorage.getItem('sammlung.' + k)); } catch { return null; } };
export const merke = (k, v) => { try { localStorage.setItem('sammlung.' + k, JSON.stringify(v)); } catch {} };

// Stückzahl & Tausch-Helfer (rückwärtskompatibel zu alten zwischengespeicherten Karten ohne qty/trade)
export const kartenQty = k => k.owned ? Math.max(1, Math.floor(Number(k.qty) || 1)) : 0;
export const kartenTrade = k => k.owned ? Math.min(kartenQty(k), Math.max(0, Math.floor(Number(k.trade) || 0))) : 0;

// Gewinn/Verlust gegenüber dem Kaufpreis; null, wenn Kaufpreis oder aktueller Preis fehlt
export const hatKauf = k => k.owned && typeof k.buyPrice === 'number';
export const gewinn = k => hatKauf(k) && k.price > 0 ? k.price - k.buyPrice : null;
export const plusMinus = (d, extra = '') => `<span class="${d < 0 ? 'minus' : 'plus'}">${d < 0 ? '−' : '+'}${eur(Math.abs(d))}${extra}</span>`;

export const besonders = k => [k.signed && 'Signiert', k.altered && 'Gealtert'].filter(Boolean).join(' · ');
export const kartenBild = c => c.bild || '';

export function setSchluessel(k) {
  if (!k?.id) return '';
  return 'magic:' + (k.id.split('/')[0] || '').trim().toLowerCase();
}

// Cardmarket-Link mit Filtern: Verkäufer aus Deutschland (7), Englisch (1), Mindestzustand
export function cmLink(k, z = 2) {
  const u = String(k.link || '');
  if (!u.startsWith('https://www.cardmarket.com/')) return 'https://www.cardmarket.com/de/Magic/Products/Search?searchString=' + encodeURIComponent(k.name);
  return u + (u.includes('?') ? '&' : '?') + 'sellerCountry=7&language=1&minCondition=' + z +
    (k.rh ? '&isFoil=Y' : '') + (k.signed ? '&isSigned=Y' : '') + (k.altered ? '&isAltered=Y' : '');
}
export const cmInfo = (k, z = 2) => ['Deutschland', 'Englisch', 'ab ' + ZUSTAENDE.find(x => x[0] === z)[2],
  k.rh && 'Foil', k.signed && 'Signiert', k.altered && 'Gealtert'].filter(Boolean).join(' · ');
