'use strict';
import { eur, pz, merke } from './utils.js';

// Dezente Mikro-Animationen (respektiert „Bewegung reduzieren“)
export const ruhig = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
let tabAlt = {};
const letzteZahl = {};

export function resetZahl(...keys) {
  keys.forEach(k => delete letzteZahl[k]);
}

// Position des aktiven Tab-Knopfs merken, bevor die Ansicht neu gezeichnet wird
export function merkeTab(btn) {
  const row = btn?.closest?.('[data-tabs]');
  if (!row || ruhig()) return;
  const aktiv = row.querySelector('.tab-gleiter') || row.querySelector('.chip.on');
  if (!aktiv) return;
  const r = row.getBoundingClientRect(), a = aktiv.getBoundingClientRect();
  tabAlt[row.dataset.tabs] = { x: a.left - r.left, y: a.top - r.top, w: a.width, h: a.height };
}

// Roten Auswahl-Balken flüssig von der alten zur neuen Position gleiten lassen
export function gleiteTabs(wurzel = document) {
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

export const zahlSpan = (key, wert, art) => `<span data-zahl="${key}" data-wert="${wert}" data-art="${art}">${zahlText(wert, art)}</span>`;

export function zaehleZahlen(wurzel = document) {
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
export function weicheBilder(wurzel) {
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
export function funken(anker) {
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
export function wechselDesign(wert, knopf, onAfter) {
  const anwenden = () => {
    merke('design', wert);
    if (wert === 'system') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = wert;
    onAfter?.();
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
