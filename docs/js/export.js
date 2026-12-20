'use strict';
import {
  $, esc, deDatum, heuteIso, lese, merke,
  besonders, setSchluessel, SPIELE, kartenTrade,
} from './utils.js';
import { info, setNamen, bildCache, setNameFuer, ladeSetName, ladeCorsBild } from './api.js';
import { gleiteTabs } from './anim.js';

let ctx = null;
let exp = null;

export function initExport(context) {
  ctx = context;
}

export function getExport() {
  return exp;
}

export function resetExport() {
  exp = null;
}

function exportEinst() {
  return Object.assign({ spalten: 5, format: 'png', stil: '', untertitel: {} }, lese('export'));
}

export function merkeExport() {
  if (!exp) return;
  const e = exportEinst();
  e.spalten = exp.spalten;
  e.format = exp.format;
  e.stil = exp.stil;
  e.untertitel[exp.spiel + (exp.tausch ? ':tausch' : '')] = exp.untertitel;
  merke('export', e);
}

function standardUntertitel(spiel, tausch) {
  if (tausch) return spiel === 'magic' ? 'Englisch · Zustand auf Anfrage' : 'Deutsch · Zustand auf Anfrage';
  return spiel === 'magic' ? 'Auf Englisch · mindestens Near Mint' : 'Auf Deutsch · mindestens Excellent, lieber Near Mint';
}

function aktuellesDesign() {
  const d = lese('design') || 'system';
  return d === 'dark' || (d === 'system' && matchMedia('(prefers-color-scheme: dark)').matches) ? 'dunkel' : 'hell';
}

function standardTitel(spielName, bereich, tausch) {
  const name = String(lese('exportName') || '').trim();
  const klammer = bereich ? ` (${bereich})` : '';
  if (tausch) {
    return name ? `${name} bietet folgende ${spielName}-Karten zum Tauschen${klammer}`
      : `Tauschliste ${spielName}${klammer}`;
  }
  return name ? `${name} sucht noch folgende ${spielName}-Karten${klammer}`
    : `Gesuchte ${spielName}-Karten${klammer}`;
}

export function oeffneExport() {
  const liste = ctx.getSichtbar().slice();
  if (!liste.length) return;
  if (!ctx.getOffen()) history.pushState({ detail: 1 }, '');
  const st = ctx.getState();
  const tausch = st.modus === 'Tausch';
  const e = exportEinst();
  const blattName = st.blatt === 'Alle' ? '' : st.blatt.replace(/^(Pokémon|Magic)\s+/, '');
  const setName = st.set === 'Alle' ? '' : (setNameFuer(liste[0]) || st.set);
  const bereich = [blattName, setName].filter(Boolean).join(' · ');
  const spielName = SPIELE[st.spiel] || 'Karten';
  const unterKey = st.spiel + (tausch ? ':tausch' : '');
  exp = {
    export: true,
    tausch,
    spiel: st.spiel,
    blatt: bereich,
    liste,
    titel: standardTitel(spielName, bereich, tausch),
    untertitel: e.untertitel?.[unterKey] ?? standardUntertitel(st.spiel, tausch),
    spalten: Math.min(5, Math.max(3, Number(e.spalten) || 5)),
    format: e.format === 'jpeg' ? 'jpeg' : 'png',
    stil: e.stil === 'hell' || e.stil === 'dunkel' ? e.stil : aktuellesDesign(),
    status: 'Lade Kartenbilder …',
    fertig: false,
    canvas: null,
  };
  ctx.setOffen(exp);
  $('#dtitel').textContent = tausch ? 'Tauschliste exportieren' : 'Offene exportieren';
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

async function ladeExportDaten(s) {
  try { await document.fonts.ready; } catch {}
  const mitBild = s.liste.filter(k => k.img);
  let geladen = 0;
  const aktualisiereStatus = txt => {
    s.status = txt;
    const el = $('#exp-status');
    if (ctx.getOffen() === s && el) el.textContent = txt;
  };
  const setAufgaben = [];
  const gesehen = new Set();
  for (const k of s.liste) {
    const key = setSchluessel(k);
    if (key && !info[k.id]?.set && !(key in setNamen) && !gesehen.has(key)) {
      gesehen.add(key);
      setAufgaben.push(ladeSetName(k));
    }
  }
  const bilderAufgaben = mitBild.slice();
  const arbeiter = Array.from({ length: Math.min(6, bilderAufgaben.length) }, async () => {
    while (bilderAufgaben.length && ctx.getOffen() === s) {
      const k = bilderAufgaben.shift();
      await ladeCorsBild(k.img);
      geladen++;
      aktualisiereStatus(`Lade Kartenbilder (${geladen} / ${mitBild.length}) …`);
    }
  });
  await Promise.all([...arbeiter, ...setAufgaben]);
  if (ctx.getOffen() !== s) return;
  s.fertig = true;
  const fehlend = mitBild.filter(k => !bildCache[k.img]).length;
  aktualisiereStatus(fehlend ? `Vorschau bereit (${fehlend} ${fehlend === 1 ? 'Bild' : 'Bilder'} als Platzhalter)` : 'Vorschau bereit');
  zeichneExportBild();
}

function rundeEcke(ctx2, x, y, w, h, r) {
  ctx2.beginPath();
  if (ctx2.roundRect) { ctx2.roundRect(x, y, w, h, r); }
  else {
    ctx2.moveTo(x + r, y); ctx2.arcTo(x + w, y, x + w, y + h, r);
    ctx2.arcTo(x + w, y + h, x, y + h, r); ctx2.arcTo(x, y + h, x, y, r);
    ctx2.arcTo(x, y, x + w, y, r); ctx2.closePath();
  }
}

function umbruch(ctx2, text, maxW) {
  const worte = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (!worte.length) return [];
  const zeilen = [];
  let aktuell = worte[0];
  for (let i = 1; i < worte.length; i++) {
    const test = aktuell + ' ' + worte[i];
    if (ctx2.measureText(test).width <= maxW) aktuell = test;
    else { zeilen.push(aktuell); aktuell = worte[i]; }
  }
  zeilen.push(aktuell);
  return zeilen;
}

function kuerzeText(ctx2, text, maxW) {
  const t = String(text || '');
  if (ctx2.measureText(t).width <= maxW) return t;
  let a = 0, b = t.length;
  while (a < b) {
    const m = (a + b + 1) >> 1;
    if (ctx2.measureText(t.slice(0, m) + '…').width <= maxW) a = m;
    else b = m - 1;
  }
  return t.slice(0, Math.max(1, a)) + '…';
}

export function zeichneExportBild() {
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

  const ctx2 = canvas.getContext('2d');
  ctx2.font = '700 36px "Space Grotesk", system-ui, sans-serif';
  const titelZeilen = umbruch(ctx2, s.titel || (s.tausch ? 'Tauschliste' : 'Offene Karten'), kopfW);
  ctx2.font = '400 19px "Space Mono", ui-monospace, monospace';
  const unterZeilen = umbruch(ctx2, s.untertitel, kopfW);
  const kopfH = 12 + pad + titelZeilen.length * 44 + (unterZeilen.length ? 10 + unterZeilen.length * 28 : 0) + 46;
  const fussH = 66;
  const H = kopfH + rows * cardH + (rows - 1) * gap + fussH + 24;

  const flaeche = W * H;
  const skala = flaeche > 14e6 ? Math.sqrt(14e6 / flaeche) : 1;
  canvas.width = Math.round(W * skala);
  canvas.height = Math.round(H * skala);
  ctx2.setTransform(skala, 0, 0, skala, 0, 0);

  ctx2.fillStyle = pal.bg;
  ctx2.fillRect(0, 0, W, H);
  ctx2.fillStyle = pal.accent;
  ctx2.fillRect(0, 0, W, 10);

  let y = 10 + pad;
  ctx2.fillStyle = pal.text;
  ctx2.textBaseline = 'top';
  ctx2.font = '700 36px "Space Grotesk", system-ui, sans-serif';
  titelZeilen.forEach(z => { ctx2.fillText(z, pad, y); y += 44; });

  if (unterZeilen.length) {
    y += 8;
    ctx2.fillStyle = pal.muted;
    ctx2.font = '400 19px "Space Mono", ui-monospace, monospace';
    unterZeilen.forEach(z => { ctx2.fillText(z, pad, y); y += 28; });
  }

  y += 14;
  ctx2.fillStyle = pal.accent;
  ctx2.font = '700 15px "Space Mono", ui-monospace, monospace';
  const etikett = s.tausch ? (n === 1 ? '1 TAUSCHKARTE' : n + ' TAUSCHKARTEN') : (n === 1 ? '1 OFFENE KARTE' : n + ' OFFENE KARTEN');
  const anzahlTxt = etikett + (s.blatt ? ' · ' + s.blatt.toUpperCase() : '');
  ctx2.fillText(anzahlTxt, pad, y);
  ctx2.fillStyle = pal.muted;
  ctx2.textAlign = 'right';
  ctx2.fillText('STAND ' + deDatum(heuteIso()), W - pad, y);
  ctx2.textAlign = 'left';

  y += 26;
  ctx2.fillStyle = pal.line;
  ctx2.fillRect(pad, y, kopfW, 3);

  const startX = Math.round((W - gridW) / 2);
  const startY = kopfH;
  s.liste.forEach((k, idx) => {
    const col = idx % cols, row = Math.floor(idx / cols);
    const x = startX + col * (cardW + gap);
    const cy = startY + row * (cardH + gap);

    ctx2.fillStyle = pal.card;
    ctx2.fillRect(x, cy, cardW, cardH);
    ctx2.strokeStyle = pal.line;
    ctx2.lineWidth = 2;
    ctx2.strokeRect(x + 1, cy + 1, cardW - 2, cardH - 2);

    const ix = x + cardPad, iy = cy + cardPad;
    if (k.rh) {
      const grad = ctx2.createLinearGradient(ix, iy, ix + imgW, iy + imgH);
      grad.addColorStop(0, '#ff6ec7');
      grad.addColorStop(0.25, '#ffd86e');
      grad.addColorStop(0.5, '#6effa8');
      grad.addColorStop(0.75, '#6ec8ff');
      grad.addColorStop(1, '#b46eff');
      ctx2.fillStyle = grad;
      ctx2.fillRect(ix - 4, iy - 4, imgW + 8, imgH + 8);
    }

    const bild = k.img ? bildCache[k.img] : null;
    ctx2.save();
    rundeEcke(ctx2, ix, iy, imgW, imgH, 8);
    ctx2.clip();
    ctx2.fillStyle = pal.ph;
    ctx2.fillRect(ix, iy, imgW, imgH);
    if (bild) {
      const bw = bild.width, bh = bild.height;
      const ziel = imgW / imgH, quelle = bw / bh;
      let sx = 0, sy = 0, sw = bw, sh = bh;
      if (quelle > ziel) { sw = bh * ziel; sx = (bw - sw) / 2; }
      else { sh = bw / ziel; sy = (bh - sh) / 2; }
      ctx2.drawImage(bild, sx, sy, sw, sh, ix, iy, imgW, imgH);
    } else {
      ctx2.fillStyle = pal.muted;
      ctx2.textAlign = 'center';
      ctx2.textBaseline = 'middle';
      ctx2.font = '700 18px "Space Grotesk", system-ui, sans-serif';
      const pz = umbruch(ctx2, k.name, imgW - 24).slice(0, 3);
      pz.forEach((z, j) => ctx2.fillText(z, ix + imgW / 2, iy + imgH / 2 - (pz.length - 1) * 12 + j * 24 - 14));
      ctx2.font = '400 15px "Space Mono", ui-monospace, monospace';
      ctx2.fillText([k.code, k.num].filter(Boolean).join(' '), ix + imgW / 2, iy + imgH / 2 + pz.length * 14 + 6);
      ctx2.textAlign = 'left';
      ctx2.textBaseline = 'top';
    }
    ctx2.restore();

    const schild = (txt, bx, by, rot, rechts = false) => {
      ctx2.font = '700 13px "Space Mono", ui-monospace, monospace';
      const tw = ctx2.measureText(txt).width;
      const bw = tw + 14, bh = 24;
      const rx = rechts ? bx - bw : bx;
      ctx2.fillStyle = rot ? pal.accent : pal.card;
      ctx2.fillRect(rx, by, bw, bh);
      if (!rot) {
        ctx2.strokeStyle = pal.line;
        ctx2.lineWidth = 2;
        ctx2.strokeRect(rx + 1, by + 1, bw - 2, bh - 2);
      }
      ctx2.fillStyle = rot ? '#FFFFFF' : pal.text;
      ctx2.textBaseline = 'middle';
      ctx2.fillText(txt, rx + 7, by + bh / 2 + 1);
      ctx2.textBaseline = 'top';
    };
    if (k.rh) schild(k.game === 'magic' ? 'FOIL' : 'REVERSE HOLO', ix + 6, iy + 6, true);
    else if (ctx.hatRhVariante(k)) schild('NORMAL', ix + 6, iy + 6, false);
    if (s.tausch && kartenTrade(k) > 1) schild('×' + kartenTrade(k), ix + imgW - 6, iy + 6, false, true);
    if (besonders(k)) schild(besonders(k).toUpperCase(), ix + 6, iy + imgH - 30, true);

    let ty = iy + imgH + 10;
    ctx2.fillStyle = pal.text;
    ctx2.font = '700 19px "Space Grotesk", system-ui, sans-serif';
    ctx2.fillText(kuerzeText(ctx2, k.name, imgW), ix, ty);
    ty += 25;

    const setName = info[k.id]?.set || setNamen[setSchluessel(k)] || '';
    const codeNum = [k.code, k.num].filter(Boolean).join(' ');
    ctx2.fillStyle = pal.muted;
    if (setName) {
      ctx2.font = '400 13px "Space Mono", ui-monospace, monospace';
      ctx2.fillText(kuerzeText(ctx2, setName, imgW), ix, ty);
      ty += 19;
    }
    ctx2.font = '700 14px "Space Mono", ui-monospace, monospace';
    ctx2.fillText(kuerzeText(ctx2, codeNum, imgW), ix, ty);
  });

  const fy = startY + rows * cardH + (rows - 1) * gap + 24;
  ctx2.save();
  ctx2.strokeStyle = pal.line;
  ctx2.lineWidth = 2;
  ctx2.setLineDash([6, 6]);
  ctx2.beginPath();
  ctx2.moveTo(pad, fy);
  ctx2.lineTo(W - pad, fy);
  ctx2.stroke();
  ctx2.restore();

  ctx2.fillStyle = pal.muted;
  ctx2.font = '400 14px "Space Mono", ui-monospace, monospace';
  const links = [SPIELE[s.spiel], s.blatt].filter(Boolean).join(' · ');
  ctx2.fillText(links, pad, fy + 16);
  ctx2.textAlign = 'right';
  ctx2.fillText(heuteIso().split('-').reverse().join('.'), W - pad, fy + 16);
  ctx2.textAlign = 'left';

  s.canvas = canvas;
}

function exportDateiname() {
  const teil = t => String(t || '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const teile = [exp.tausch ? 'tauschliste' : 'suchliste', teil(SPIELE[exp.spiel]), teil(exp.blatt), heuteIso()].filter(Boolean);
  return teile.join('-') + (exp.format === 'jpeg' ? '.jpg' : '.png');
}

function exportBlob() {
  const mime = exp.format === 'jpeg' ? 'image/jpeg' : 'image/png';
  const qual = exp.format === 'jpeg' ? 0.92 : undefined;
  return new Promise((ok, err) => exp.canvas.toBlob(b => b ? ok({ blob: b, mime }) : err(new Error('Bild konnte nicht erzeugt werden.')), mime, qual));
}

export async function speichereExport() {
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

export async function teileExport() {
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
