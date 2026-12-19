// Write About the Photo — une photo, 1 minute, aucune préparation. 3 photos par séance (3 par test). (Guide 2026 §4.2)
import { h, fmtNum, photoEl, writePhase, writingMetricsView, writingReportLines, writingClaudeMeasures, sleep } from './common.js';

export async function run(ctx, items) {
  const t0 = performance.now();
  const res = [];
  for (let i = 0; i < items.length; i++) {
    if (ctx.aborted) return null;
    ctx.setProgress(`Photo ${i + 1} / ${items.length}`);
    const area = h('div', {});
    ctx.root.replaceChildren(h('div', { class: 'panel' }, h('div', { class: 'instruction' }, 'Write one or more sentences that describe the image.'), photoEl(items[i]), area));
    const w = await writePhase(ctx, area, 60, { label: 'Temps restant', placeholder: 'Your response…' });
    res.push({ item: items[i], w });
    await sleep(300);
  }
  if (ctx.aborted) return null;
  const avg = res.reduce((a, r) => a + r.w.words, 0) / res.length;
  for (const r of res) r.m = scanMeasures(r.w);
  const reminders = [];
  const early = res.filter(r => r.w.unusedSec >= 15);
  const shortScan = res.filter(r => r.m.scanSec != null && r.m.scanSec < SCAN_MIN);
  const cut = res.filter(r => r.m.cut);
  const aLot = res.filter(r => r.m.aLotOf);
  const lowI = res.filter(r => r.m.lowerI);
  // La pause mesurée ici exclut le balayage final : seules comptent les pauses pendant l'écriture.
  const stalls = res.filter(r => r.w.maxMidPauseSec != null && r.w.maxMidPauseSec >= 5);
  if (shortScan.length) reminders.push(`Balayage de moins de ${SCAN_MIN} s sur ${shortScan.length} photo(s) sur ${res.length} (${shortScan.map(r => fmtNum(r.m.scanSec, 1) + ' s').join(', ')}). Arrêt d'écriture à 53 s, sans exception.`);
  if (cut.length) reminders.push(`Texte coupé en plein mot sur ${cut.length} photo(s) sur ${res.length}.`);
  if (stalls.length) reminders.push(`Pause d'écriture de 5 s ou plus sur ${stalls.length} photo(s) (${stalls.map(r => fmtNum(r.w.maxMidPauseSec, 1) + ' s').join(', ')}).`);
  if (aLot.length) reminders.push(`« a lot of » employé sur ${aLot.length} photo(s) : un chiffre approximatif à la place (about twenty, around thirty).`);
  if (lowI.length) reminders.push(`« i » minuscule sur ${lowI.length} photo(s) (${lowI.map(r => r.m.lowerI + ' fois').join(', ')}).`);
  if (early.length) reminders.push(`Validé avec du temps restant sur ${early.length} photo(s) (${early.map(r => Math.round(r.w.unusedSec) + ' s').join(', ')}).`);
  const view = h('div', {}, res.map((r, i) => h('div', {},
    h('div', { class: 'panel mt' }, h('img', { class: 'photo', src: 'content/photos/' + r.item.file, alt: '', style: { maxHeight: '220px' } })),
    h('div', { class: 'panel mt scan-line' + (r.m.scanSec != null && r.m.scanSec < SCAN_MIN ? ' bad' : '') },
      h('div', {}, scanText(r.m)),
      h('div', {}, `Texte coupé en plein mot : ${r.m.cut ? 'oui' : 'non'}`)),
    writingMetricsView(r.w, { title: `Photo ${i + 1} — ${r.w.words} mots` }))));
  return {
    durationMs: performance.now() - t0,
    score: { text: `${fmtNum(avg, 1)} mots en moyenne par photo (${res.map(r => r.w.words).join(' / ')})`, pct: null },
    primary: Math.round(avg * 10) / 10,
    reminders,
    sections: res.map((r, i) => ({ title: `Photo ${i + 1} (${r.item.file})`, body: `- ${scanText(r.m)}${r.m.scanSec != null && r.m.scanSec < SCAN_MIN ? ` — ⚠ BALAYAGE INFÉRIEUR À ${SCAN_MIN} S` : ''}\n- Texte coupé en plein mot : ${r.m.cut ? 'oui' : 'non'}\n- Plus longue pause pendant l'écriture (balayage final exclu) : ${r.w.maxMidPauseSec == null ? '—' : fmtNum(r.w.maxMidPauseSec, 1) + ' s'}\n` + writingReportLines(r.w) })),
    view,
    claude: res.map((r, i) => ({ exerciseName: `Write About the Photo (1 min) — photo ${i + 1}`, kind: 'writing', prompt: `Décrire la photo en 1 minute. Description de la photo (pour toi, correcteur) : ${r.item.title}${r.item.description ? ' — ' + r.item.description : ''}`, response: r.w.text, measures: writingClaudeMeasures(r.w) })),
    data: { words: avg, scanSec: res.map(r => r.m.scanSec), cut: cut.length, shortScan: shortScan.length },
  };
}

// Balayage : temps entre la dernière frappe d'écriture (ajout en fin de texte) et la fin du temps.
// Les retouches faites pendant ce temps (curseur déplacé, effacement) ne comptent pas comme écriture.
const SCAN_MIN = 5;
function scanMeasures(w) {
  const text = w.text || '';
  // Coupé en plein mot : le chrono a interrompu la frappe (dernière lettre tapée moins de 1,5 s avant la fin),
  // et le texte s'arrête sur une lettre, sans espace ni ponctuation finale.
  const cut = !!(w.timedOut && w.scanSec != null && w.scanSec < 1.5 && /[A-Za-z]$/.test(text));
  return {
    scanSec: w.scanSec, lastAppendSec: w.lastAppendSec, scanEdits: w.scanEdits || 0, cut,
    aLotOf: /\ba lot of\b/i.test(text),
    lowerI: (text.match(/(^|[^A-Za-z'’])i(?=$|[^A-Za-z'’]|['’](?:m|ve|ll|d)\b)/g) || []).length,
  };
}
function scanText(m) {
  if (m.lastAppendSec == null) return 'Rien écrit — balayage : —';
  return `Dernière frappe à ${fmtNum(m.lastAppendSec, 1)} s — balayage : ${fmtNum(m.scanSec, 1)} s${m.scanEdits ? ` (${m.scanEdits} retouche(s) pendant le balayage)` : ''}`;
}
