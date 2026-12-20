'use strict';
import { lese, merke, setSchluessel } from './utils.js';

export const info = {};                      // Zusatzinfos von TCGdex/Scryfall je Karte
export const setNamen = lese('setNamen') || {}; // Cache für volle Set-Namen
export const setGeprueft = new Set();        // verhindert doppelte Anfragen je Set in dieser Sitzung
export const bildCache = {};                 // Cache für CORS-geladene Kartenbilder (Export)

// Google antwortet manchmal nicht: kurzes Zeitlimit, dann neu versuchen.
export async function holeJson(url, opt = {}) {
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

export const tcg = pfad => fetch('https://api.tcgdex.net/v2/' + pfad, { signal: AbortSignal.timeout(15000) })
  .then(r => r.ok ? r.json() : null).catch(() => null);

export const scry = pfad => fetch('https://api.scryfall.com/' + pfad, { signal: AbortSignal.timeout(15000), headers: { Accept: 'application/json' } })
  .then(r => r.ok ? r.json() : null).catch(() => null);

export function sammleSets(liste) {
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

export function setNameFuer(k) {
  return info[k?.id]?.set || setNamen[setSchluessel(k)] || '';
}

export function setLabel(s) {
  const name = setNameFuer(s.karte);
  return (name ? `${s.code} · ${name}` : s.code) + ` (${s.anzahl})`;
}

export async function ladeSetName(k) {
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

export async function ladeCorsBild(url) {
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
