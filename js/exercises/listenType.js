// Listen and Type — une phrase, jusqu'à 3 écoutes, 1 minute. Le texte n'apparaît qu'après validation. (Guide 2026 §3.4)
import { h, Timer, fmtNum, listenButton, speak, cancelSpeech, sleep, accentControl, newItemAccent, accentFor, ACC_SHORT } from './common.js';
import { alignWords, diffHtml, diffText, canonWords } from '../compare.js';
import { getRate, setRate } from '../speech.js';

export async function run(ctx, items) {
  const results = [];
  const t0 = performance.now();
  for (let i = 0; i < items.length; i++) {
    if (ctx.aborted) return null;
    ctx.setProgress(`${i + 1} / ${items.length}`);
    results.push(await one(ctx, items[i]));
    await sleep(300);
  }
  const exact = results.filter(r => r.al.exact).length;
  const wordsOk = results.reduce((a, r) => a + r.al.correct, 0);
  const wordsTot = results.reduce((a, r) => a + r.al.total, 0);
  const omitted = results.reduce((a, r) => a + r.al.omitted, 0);
  const omittedWords = results.flatMap(r => r.al.ops.filter(o => o.op === 'miss').map(o => o.e.show));
  const notAll = results.filter(r => r.plays < 3);
  // Où sont les omissions ? (début / milieu / dernier tiers de la phrase)
  const thirds = [0, 0, 0];
  for (const r of results) for (const o of r.al.ops) if (o.op === 'miss') thirds[Math.min(2, Math.floor(o.ei / r.al.total * 3))]++;
  const lastThirdShare = omitted ? thirds[2] / omitted : 0;
  const firstThirdShare = omitted ? thirds[0] / omitted : 0;
  let thanTot = 0, thanOk = 0;
  for (const r of results) for (const o of r.al.ops) if (o.e && o.e.n === 'than') { thanTot++; if (o.op === 'ok') thanOk++; }
  const fewPlays = results.map((r, i) => ({ ...r, i })).filter(r => r.plays < 3);
  // Le -s dans les deux sens : oublié (sales → sale) ou ajouté (several → severals).
  const sErr = { missing: [], extra: [] };
  for (const r of results) for (const o of r.al.ops) if (o.op === 'sub') {
    if (o.g.n + 's' === o.e.n) sErr.missing.push(`${o.g.show} → ${o.e.show}`);
    else if (o.e.n + 's' === o.g.n) sErr.extra.push(`${o.g.show} → ${o.e.show}`);
  }
  const endNotFirst = results.filter(r => r.endFirst === false);
  // Nouveau protocole : écoute 1 sans toucher au clavier ; ne jamais valider avant la fin du chrono.
  const during = results.filter(r => r.typedDuring === true);
  const early = results.filter(r => r.leftSec >= 1);
  // Rappels de méthode, seulement quand c'est mécaniquement détectable.
  const reminders = [];
  if (notAll.length) reminders.push(`Moins de 3 écoutes sur ${notAll.length} phrase(s) sur ${results.length} (${notAll.map(r => r.plays).join(', ')} écoute(s)).`);
  if (endNotFirst.length) reminders.push(`Fin de phrase pas écrite en premier après l'écoute 1 sur ${endNotFirst.length} phrase(s) sur ${results.length}.`);
  if (omitted >= 2 && firstThirdShare >= 0.5) reminders.push(`${thirds[0]} omission(s) sur ${omitted} dans le premier tiers de la phrase.`);
  if (thanTot > thanOk) reminders.push(`THAN perdu ${thanTot - thanOk} fois sur ${thanTot}.`);
  if (omitted >= 2 && lastThirdShare >= 0.5) reminders.push(`${thirds[2]} omission(s) sur ${omitted} dans le dernier tiers de la phrase.`);
  if (sErr.missing.length + sErr.extra.length) reminders.push(`Erreurs de -s : ${sErr.missing.length} oublié(s), ${sErr.extra.length} en trop.`);
  if (during.length) reminders.push(`Saisie commencée pendant la première écoute sur ${during.length} phrase(s) sur ${results.length}.`);
  if (early.length) reminders.push(`Validé avant la fin du chrono sur ${early.length} phrase(s) sur ${results.length} (${early.map(r => Math.round(r.leftSec) + ' s restantes').join(', ')}).`);

  const view = h('div', { class: 'panel' }, h('h3', {}, 'Correction'),
    h('p', { class: 'small muted' }, 'Barré rouge : ce que tu as écrit de faux · vert : le mot attendu · souligné jaune : mot oublié.'),
    h('div', { class: 'items' }, results.map(r => h('div', { class: 'item ' + (r.al.exact ? 'ok' : r.text.trim() ? 'bad' : 'empty') + (r.plays < 3 ? ' few-plays' : '') },
      r.plays < 3 ? h('div', { class: 'few-plays-tag' }, `⚠ Validée avec ${r.plays} écoute${r.plays > 1 ? 's' : ''} seulement — les trois écoutes, sans exception`) : null,
      h('div', { class: 'lbl' }, `${r.al.exact ? 'phrase exacte' : `${r.al.correct}/${r.al.total} mots`}${r.al.omitted ? ` · ${r.al.omitted} omis` : ''}${r.accent ? ` · accent ${ACC_SHORT[r.accent]}` : ''} · ${r.plays} écoute(s) · ${fmtNum(r.secs, 0)} s · ${r.plays === 0 ? 'aucune écoute' : r.typedDuring == null ? 'rien écrit' : r.typedDuring ? 'écrit pendant l’audio' : 'écrit après l’audio'}`),
      h('div', { class: 'diff', html: diffHtml(r.al.ops) }),
      r.al.exact ? null : h('div', { class: 'small muted' }, 'Attendu : ' + r.sentence)))));

  return {
    durationMs: performance.now() - t0,
    score: { text: `${exact} / ${results.length} phrases exactes · ${wordsOk}/${wordsTot} mots`, pct: results.length ? exact / results.length : 0 },
    primary: exact,
    reminders,
    sections: [
      { title: 'Synthèse', body: `- Phrases exactes : ${exact}/${results.length} · mots justes : ${wordsOk}/${wordsTot} (${fmtNum(wordsTot ? wordsOk / wordsTot * 100 : 0, 1)} %)\n- Omissions : ${omitted}${omittedWords.length ? ` (${omittedWords.join(', ')})` : ''}\n- Omissions par tiers de phrase : début ${thirds[0]} · milieu ${thirds[1]} · fin ${thirds[2]}${omitted ? ` (${Math.round(lastThirdShare * 100)} % dans le dernier tiers)` : ''}\n- Comparatifs dans la phrase : ${thanTot} — THAN restitué : ${thanOk}/${thanTot}\n- Phrases validées avec moins de trois écoutes : ${fewPlays.length}${fewPlays.length ? ' (' + fewPlays.map(r => `phrase ${r.i + 1} : ${r.plays}`).join(', ') + ')' : ''}\n- Erreurs de -s : ${sErr.missing.length} oublié(s)${sErr.missing.length ? ' (' + sErr.missing.join(', ') + ')' : ''} · ${sErr.extra.length} en trop${sErr.extra.length ? ' (' + sErr.extra.join(', ') + ')' : ''}\n- Fin de phrase écrite en premier après l'écoute 1 : ${results.filter(r => r.endFirst).length}/${results.filter(r => r.endFirst != null).length}\n- Écoutes utilisées : ${results.map(r => r.plays).join(', ')}\n- Saisie commencée pendant la première écoute : ${results.filter(r => r.typedDuring).length}/${results.length}\n- Temps restant à la validation : ${results.map(r => Math.round(r.leftSec) + ' s').join(', ')}` },
      { title: 'Détail par phrase', body: results.map((r, i) => `${i + 1}. ${r.plays < 3 ? '⚠ MOINS DE TROIS ÉCOUTES — ' : ''}${r.al.exact ? 'EXACTE' : `${r.al.correct}/${r.al.total} mots`} — ${r.al.omitted} omis — accent ${r.accent ? ACC_SHORT[r.accent] : '—'} — ${r.plays} écoute(s) — ${r.plays === 0 ? 'aucune écoute' : r.typedDuring == null ? 'rien écrit' : r.typedDuring ? 'écrit pendant l’audio' : 'écrit après l’audio'} — ${fmtNum(r.secs, 1)} s\n   - Attendu : ${r.sentence}\n   - Donné : ${r.text.trim() || '(vide)'}${r.al.exact ? '' : `\n   - Écarts : ${diffText(r.al.ops)}`}`).join('\n') },
    ],
    view,
    data: { wordsPct: wordsTot ? wordsOk / wordsTot * 100 : 0, omitted, omitThirds: thirds, thanTot, thanOk, fewPlays: fewPlays.length, sMissing: sErr.missing.length, sExtra: sErr.extra.length },
  };
}

function one(ctx, item) {
  return new Promise(async resolve => {
    const timer = new Timer({ seconds: 60, label: 'Temps restant' });
    const ta = h('textarea', { class: 'answer', placeholder: 'Type the statement that you heard.', spellcheck: 'false', autocorrect: 'off', autocapitalize: 'sentences', lang: 'en', style: { minHeight: '110px' } });
    // On note si la saisie commence pendant la première écoute (règle de méthode).
    let firstPlayEnd = null, firstInput = null, usedAcc = null, firstChunk = null, chunkTimer = null;
    const itemAcc = await newItemAccent();
    const lb = listenButton({ maxPlays: 3, onPlay: async n => {
      if (n === 2 && firstChunk == null && firstPlayEnd != null) firstChunk = ta.value; // instantané pris au plus tard au début de l'écoute 2
      const p = accentFor(itemAcc).then(acc => { usedAcc = usedAcc || acc; return speak(item.sentence, { accent: acc }); }).then(a => { usedAcc = a; });
      await p;
      if (n === 1) { firstPlayEnd = performance.now(); ta.focus(); }
    } });
    ta.addEventListener('input', () => {
      if (firstInput == null) firstInput = performance.now();
      // Ce qui est écrit dans les 5 s qui suivent la première frappe après l'écoute 1 : la fin y est-elle ?
      if (firstPlayEnd != null && chunkTimer == null && firstChunk == null) chunkTimer = setTimeout(() => { if (firstChunk == null) firstChunk = ta.value; }, 5000);
    });
    const submit = h('button', { class: 'btn go', html: '<span>Valider</span> <kbd>Ctrl+Entrée</kbd>' });
    const rate = await getRate();
    const slider = h('input', { type: 'range', min: '0.7', max: '1.2', step: '0.05', value: String(rate) });
    slider.addEventListener('input', () => setRate(+slider.value));
    ctx.root.replaceChildren(h('div', { class: 'panel' },
      h('div', { class: 'instruction' }, 'Type the statement that you hear.'),
      timer.el, lb.el, ta,
      h('div', { class: 'row mt' }, h('div', { class: 'speed' }, 'Vitesse', slider), accentControl(), h('span', { class: 'spacer' }), submit),
      h('p', { class: 'kbd-hint' }, 'Espace (hors zone de texte) : écouter')));
    const start = performance.now();
    let done = false;
    const finish = () => {
      if (done) return; done = true;
      timer.stop(); cancelSpeech();
      const text = ta.value;
      // null = pas mesurable (rien écrit, ou aucune écoute lancée).
      const typedDuring = firstInput == null || lb.used === 0 ? null : (firstPlayEnd == null || firstInput < firstPlayEnd);
      clearTimeout(chunkTimer);
      if (firstChunk == null && firstPlayEnd != null && firstInput != null) firstChunk = text;
      // Fin écrite en premier : au moins 2 des 4 derniers mots attendus dans ce premier jet.
      const E = canonWords(item.sentence).map(t => t.n);
      const last = new Set(E.slice(-4));
      const endFirst = firstChunk == null ? null : canonWords(firstChunk).filter(t => last.has(t.n)).length >= Math.min(2, last.size);
      resolve({ sentence: item.sentence, text, plays: lb.used, accent: usedAcc, endFirst, firstChunk, secs: (performance.now() - start) / 1000, leftSec: timer.remaining, typedDuring, al: alignWords(item.sentence, text) });
    };
    submit.addEventListener('click', finish);
    timer.onEnd = finish;
    ctx.onCleanup(() => timer.stop());
    ctx.setKeys({ Enter: finish, Space: () => lb.play() });
    timer.start();
  });
}
