// ENTRAÎNEMENT CIBLÉ — « Les mots-outils » (hors test).
// Remédiation : l'utilisateur perd des blocs entiers de petits mots non accentués.
// Mode 1 « Reconnaître » : phrase affichée, mots-outils masqués, on ne tape que les trous.
// Mode 2 « Transcrire » : chaînes seules (niveaux 1 et 2), puis insérées dans une phrase (niveau 3).
// Contrôle différé : une chaîne travaillée revient 48 à 72 h plus tard dans une phrase différente.
import { h, icon, fmtNum, fmtDate, sleep, toast, shuffle } from './ui.js';
import { Timer } from './timer.js';
import { loadJSON, byId } from './registry.js';
import { saveSession, sessionsOf, getPref, setPref } from './db.js';
import { pickItems, markServed, servedMap } from './rotation.js';
import { buildReport } from './report.js';
import { alignWords, diffHtml, canonWords } from './compare.js';
import { speak, cancelSpeech, getRate, setRate } from './speech.js';
import { listenButton, accentControl, newItemAccent, accentFor, ACC_SHORT } from './exercises/common.js';

export const EX_ID = 'mots-outils';
export const PER_SERIES = 8;
export const LEVEL_UP_PCT = 90;
const WINDOW_MIN_H = 48, WINDOW_MAX_H = 72, H = 3600 * 1000;
const TIME = { m1: 90, m2: 45 };

let DATA = null;
async function data() {
  if (!DATA) {
    DATA = await loadJSON('content/mots-outils.json');
    DATA.lex = new Map();
    for (const [key, c] of Object.entries(DATA.categories)) for (const w of c.words) DATA.lex.set(w, key);
    DATA.chainById = new Map(DATA.chains.map(c => [c.id, c]));
    DATA.sentById = new Map(DATA.sentences.map(s => [s.id, s]));
  }
  return DATA;
}
const catLabel = (d, k) => (d.categories[k] ? d.categories[k].label : k);

// Catégorie d'un mot (null = mot porteur de sens). Les contractions sont développées (doesn't → does not).
function classify(d, word) {
  const first = canonWords(word)[0];
  return first ? d.lex.get(first.n) || null : null;
}
const norm = s => canonWords(String(s || '')).map(t => t.n).join(' ');
const toks = s => String(s).toLowerCase().replace(/[’`]/g, "'").replace(/[^a-z' ]/g, ' ').split(/\s+/).filter(Boolean);
function findSpan(list, chainText) {
  const c = toks(chainText);
  for (let i = 0; i + c.length <= list.length; i++) if (c.every((w, k) => list[i + k] === w)) return [i, i + c.length - 1];
  return null;
}

// ---------- Niveau du mode 2 (recalculé depuis l'historique) ----------
export async function moLevel() {
  const list = (await sessionsOf(EX_ID)).filter(s => s.data && s.data.mode === 2 && !s.data.delayed);
  let level = 1, lastPct = null;
  for (const s of list) {
    if (s.data.level !== level) continue;
    lastPct = s.data.pct;
    if (s.data.pct >= LEVEL_UP_PCT && level < 3) { level++; lastPct = null; }
  }
  return { level, lastPct };
}
const LEVEL_TEXT = { 1: 'chaînes de 3 à 4 mots, seules', 2: 'chaînes de 5 à 7 mots, seules', 3: 'chaînes insérées dans une phrase complète' };

// ---------- Contrôle différé des chaînes ----------
export async function chainChecks(now = Date.now()) {
  const sessions = (await sessionsOf(EX_ID)).filter(s => s.data);
  const checked = new Set();
  for (const s of sessions) for (const c of s.data.checks || []) checked.add(c.chain + '|' + c.origSession);
  const due = new Map(), upcoming = new Map();
  for (const s of sessions) {
    if (s.data.delayed || !s.data.chainsWorked) continue;
    const t = new Date(s.date).getTime();
    const age = (now - t) / H;
    for (const w of s.data.chainsWorked) {
      if (checked.has(w.chain + '|' + s.id)) continue;
      const entry = { ...w, origSession: s.id, origDate: s.date, opensAt: new Date(t + WINDOW_MIN_H * H), closesAt: new Date(t + WINDOW_MAX_H * H) };
      if (age >= WINDOW_MIN_H && age <= WINDOW_MAX_H) { if (!due.has(w.chain) || due.get(w.chain).origDate < s.date) due.set(w.chain, entry); }
      else if (age < WINDOW_MIN_H) { if (!upcoming.has(w.chain) || upcoming.get(w.chain).opensAt > entry.opensAt) upcoming.set(w.chain, entry); }
    }
  }
  for (const k of due.keys()) upcoming.delete(k);
  return { due: [...due.values()].sort((a, b) => a.closesAt - b.closesAt), upcoming: [...upcoming.values()].sort((a, b) => a.opensAt - b.opensAt) };
}

// ---------- Écran d'explication ----------
const WEAK_FORMS = [
  ['of', '« əv » ou juste « ə »', 'part of town → par-tov-town'],
  ['the', '« ðə »', 'in the old → in-ðə-old'],
  ['and', '« ən »', 'bread and butter → bread-ən-butter'],
  ['to', '« tə »', 'I want to go → I wanna go'],
  ['for', '« fə »', 'for a while → fə-ra-while'],
  ['have', '« əv »', 'have doubled → əv-doubled'],
  ['than', '« ðən »', 'cheaper than in → cheaper-ðən-in'],
];
export async function explainView({ mount, go, setKeys }, next = null) {
  await setPref('moExplained', true);
  const view = h('section', { class: 'brief sk-target' },
    h('div', { class: 'brief-head' }, h('div', { class: 'ico', html: icon('mo') }), h('div', {}, h('div', { class: 'muted small', style: { fontWeight: 800 } }, 'Entraînement ciblé · Les mots-outils'), h('h1', {}, 'Pourquoi tu ne les entends pas'))),
    h('div', { class: 'blocks' },
      h('div', { class: 'block' }, h('p', { style: { margin: 0 } }, 'En anglais parlé, les petits mots ne sont pas prononcés comme on les écrit. Ils prennent leur ', h('b', {}, 'FORME FAIBLE'), ' et se collent aux mots voisins.')),
      h('div', { class: 'block' }, h('div', { class: 'weak-table' }, WEAK_FORMS.map(([w, f, ex]) => h('div', { class: 'weak-row' }, h('b', { class: 'ww' }, w), h('span', {}, 'se dit ' + f), h('span', { class: 'wex' }, ex))))),
      h('div', { class: 'block' }, h('p', { style: { margin: 0 } }, 'Tu n’entends pas des mots séparés, tu entends un seul bloc sonore. Ton travail n’est pas de mieux écouter : c’est d’apprendre à découper ce bloc.')),
      h('div', { class: 'block trap' }, h('div', { class: 'bt' }, 'Repère pratique'), h('p', { style: { margin: 0 } }, 'Quand tu entends un mot plein (un nom, un verbe, un adjectif), demande-toi toujours s’il y avait un petit mot collé devant ou derrière. Il y en a presque toujours un.'))),
    h('div', { class: 'brief-actions' },
      next ? h('button', { class: 'btn go big', onclick: () => go(next), html: `${icon('play')}<span>J’ai compris — commencer</span> <kbd>Entrée</kbd>` }) : null,
      h('button', { class: 'btn ghost', onclick: () => go('mo') }, next ? 'Retour' : 'Retour à l’exercice')));
  mount(view);
  setKeys({ Enter: () => go(next || 'mo'), Escape: () => go('mo'), forceEnter: true });
}

// ---------- Écran d'accueil de l'exercice ----------
export async function hubView({ mount, go, setKeys }) {
  const d = await data();
  const [L, sessions, checks, mode] = await Promise.all([moLevel(), sessionsOf(EX_ID), chainChecks(), getPref('moMode', 1)]);
  const seen = async (pool, items) => { const m = await servedMap(pool); return items.filter(i => m.has(i.id)).length; };
  const lastOf = pred => sessions.filter(s => s.data && pred(s.data)).pop();
  const last1 = lastOf(x => x.mode === 1 && !x.delayed), last2 = lastOf(x => x.mode === 2 && !x.delayed);
  const pool1 = d.sentences, pool2 = L.level === 3 ? d.sentences.filter(s => s.level3) : d.chains.filter(c => c.level === L.level);
  const [s1, s2] = await Promise.all([seen('mo-m1', pool1), seen('mo-m2-' + L.level, pool2)]);
  const startRoute = m => getPref('moExplained', false).then(ok => go(ok ? `mo-run/${m}` : `mo-explain/mo-run/${m}`));
  const start = async m => { await setPref('moMode', m); startRoute(m); };
  const view = h('section', { class: 'sk-target' });
  view.append(h('div', { class: 'brief-head' }, h('div', { class: 'ico', html: icon('mo') }),
    h('div', {}, h('div', { class: 'muted small', style: { fontWeight: 800 } }, 'Entraînement ciblé · hors test'), h('h1', {}, 'Les mots-outils'))));
  view.append(h('p', { class: 'muted' }, 'Pour les blocs de petits mots non accentués (in the, of the, have, than…) que tu perds d’un seul coup en dictée. Séries de 8 items.'));
  if (checks.due.length) {
    view.append(h('div', { class: 'banner info' }, h('span', { style: { fontSize: '26px' } }, '🔁'),
      h('div', { class: 'spacer' }, h('b', {}, `Contrôle différé : ${checks.due.length} chaîne(s) à revoir`),
        h('div', { class: 'small muted' }, `Travaillées il y a 2 à 3 jours : elles reviennent dans une phrase différente. ${checks.due.slice(0, 4).map(c => '« ' + (d.chainById.get(c.chain) || {}).text + ' »').join(', ')}${checks.due.length > 4 ? '…' : ''}`)),
      h('button', { class: 'btn go', onclick: () => go('mo-check') }, 'Lancer')));
  }
  const modeCard = (m, title, desc, extra, lastS, seenTxt) => h('div', { class: 'panel mode-card' + (mode === m ? ' on' : '') },
    h('div', { class: 'row' }, h('h2', { style: { margin: 0 } }, title), mode === m ? h('span', { class: 'chip-mini' }, sessions.length ? 'mode en cours' : 'recommandé pour commencer') : null),
    h('p', { class: 'muted' }, desc), extra,
    h('div', { class: 'small muted' }, `${lastS ? `Dernière série : ${fmtNum(lastS.data.pct)} % de mots-outils justes (${fmtDate(lastS.date)})` : 'Pas encore fait'} · ${seenTxt}`),
    h('div', { class: 'row mt' }, h('button', { class: 'btn ' + (mode === m ? 'go' : ''), onclick: () => start(m), html: `${icon('play')}<span>Commencer le mode ${m}</span>` })));
  const steps = h('div', { class: 'lvl-steps', style: { margin: '6px 0 8px' } }, [1, 2, 3].map(k => h('div', { class: 'lvl-step' + (k < L.level ? ' done' : k === L.level ? ' on' : '') }, h('b', {}, `Niveau ${k}`), h('span', {}, LEVEL_TEXT[k]))));
  view.append(h('div', { class: 'mode-grid' },
    modeCard(1, '1 · Reconnaître', 'La phrase s’affiche, les mots-outils sont remplacés par des cases vides. Tu écoutes (3 écoutes, 90 s) et tu ne tapes que les petits mots. Entraîne la perception, sans la charge de la frappe.', null, last1, `${s1} phrases vues sur ${pool1.length}`),
    modeCard(2, '2 · Transcrire', 'Rien ne s’affiche : tu écris tout ce que tu entends. 3 écoutes, 45 s par item.', h('div', {}, steps,
      h('p', { class: 'small', style: { margin: 0, fontWeight: 700 } }, L.level < 3 ? `Pour passer au niveau ${L.level + 1} : ${LEVEL_UP_PCT} % de mots-outils justes sur une série.${L.lastPct != null ? ` Dernière série à ce niveau : ${fmtNum(L.lastPct)} %.` : ''}` : 'Niveau maximal.')), last2, `${s2} items vus sur ${pool2.length} au niveau ${L.level}`)));
  if (checks.upcoming.length) view.append(h('p', { class: 'small muted mt' }, `Prochain contrôle différé : ${checks.upcoming.length} chaîne(s), à partir du ${fmtDate(checks.upcoming[0].opensAt.toISOString())}.`));
  view.append(h('div', { class: 'row mt' },
    h('button', { class: 'btn', onclick: () => go('mo-explain'), html: '<span>📖 Pourquoi tu ne les entends pas</span>' }),
    h('button', { class: 'btn ghost', 'data-nav': 'history/' + EX_ID }, 'Historique de l’exercice'),
    h('button', { class: 'btn ghost', 'data-nav': 'home' }, 'Accueil')));
  mount(view);
  setKeys({ Enter: () => start(mode), Escape: () => go('home'), forceEnter: true });
}

// ---------- Déroulement d'une série ----------
export async function runSeries(deps, { mode, check = false }) {
  const { mount, go, exerciseShell, onCleanup, setKeys } = deps;
  const d = await data();
  const ex = byId(EX_ID);
  let items = [], level = null, pool = null, impossible = [];
  if (check) {
    const { due } = await chainChecks();
    // Regroupement : une phrase neuve peut contrôler plusieurs chaînes dues à la fois.
    // Jamais la phrase où la chaîne a été travaillée ; on évite aussi les phrases de la série d'origine.
    const origItems = new Map();
    for (const s of await sessionsOf(EX_ID)) origItems.set(s.id, new Set(s.itemIds || []));
    const remaining = due.slice();
    const used = new Set();
    while (remaining.length && items.length < PER_SERIES) {
      const c = remaining[0];
      const ok = (snt, x) => snt.chains.includes(x.chain) && snt.id !== x.sentence;
      let cands = d.sentences.filter(snt => ok(snt, c) && !used.has(snt.id));
      const fresh = cands.filter(snt => !(origItems.get(c.origSession) || new Set()).has(snt.id));
      if (fresh.length) cands = fresh;
      if (!cands.length) { impossible.push(remaining.shift()); continue; }
      const cover = snt => remaining.filter(x => ok(snt, x));
      cands = shuffle(cands).sort((a, b) => cover(b).length - cover(a).length);
      const snt = cands[0];
      const covered = cover(snt);
      for (const x of covered) remaining.splice(remaining.indexOf(x), 1);
      used.add(snt.id);
      items.push({ kind: c.via === 'm1' ? 'm1' : 'm2', id: snt.id, text: snt.text, chains: covered.map(x => x.chain),
        checks: covered.map(x => ({ chain: x.chain, origSession: x.origSession, origSentence: x.sentence || null, origDate: x.origDate })) });
    }
    if (!items.length) {
      mount(h('section', { class: 'panel' }, h('h2', {}, '🔁 Contrôle différé impossible'),
        h('p', {}, impossible.length ? `Aucune phrase différente disponible pour : ${impossible.map(c => '« ' + (d.chainById.get(c.chain) || {}).text + ' »').join(', ')}. Ajoute des phrases qui contiennent ces chaînes (puis lance tools/build-mo.py).` : 'Aucune chaîne à contrôler pour l’instant.'),
        h('button', { class: 'btn', onclick: () => go('mo') }, 'Retour')));
      return;
    }
    mode = items.every(i => i.kind === 'm1') ? 1 : 2;
  } else if (mode === 1) {
    pool = 'mo-m1';
    items = (await pickItems(pool, d.sentences, PER_SERIES)).map(s => ({ kind: 'm1', id: s.id, text: s.text, chains: s.chains }));
  } else {
    level = (await moLevel()).level;
    pool = 'mo-m2-' + level;
    const src = level === 3 ? d.sentences.filter(s => s.level3) : d.chains.filter(c => c.level === level);
    items = (await pickItems(pool, src, PER_SERIES)).map(x => level === 3 ? { kind: 'm2', id: x.id, text: x.text, chains: x.chains } : { kind: 'm2', id: x.id, text: x.text, chains: [x.id], isChain: true });
  }
  if (pool) await markServed(pool, items.map(i => ({ id: i.id, tags: [] })));

  let quit = false;
  const { shell, body, progress, tryQuit } = exerciseShell(ex, { onQuit: () => { quit = true; go('mo'); } });
  mount(shell, { exercise: true });
  const ctx = { body, onCleanup, setKeys: m => setKeys({ Escape: tryQuit, ...m }), aborted: () => quit };
  onCleanup(() => { quit = true; cancelSpeech(); });
  const t0 = Date.now();
  const results = [];
  for (let i = 0; i < items.length; i++) {
    if (quit) return;
    progress.textContent = `${check ? 'Contrôle différé · ' : mode === 1 ? 'Reconnaître · ' : `Transcrire niveau ${level} · `}${i + 1} / ${items.length}`;
    const it = items[i];
    results.push(it.kind === 'm1' ? await itemRecognize(ctx, d, it) : await itemTranscribe(ctx, d, it));
    if (quit) return;
  }
  const session = await buildSession(d, ex, { mode, level, check, items, results, impossible, t0 });
  go('result/' + session.id);
}

function feedbackRow(ctx, it, accRef) {
  const again = h('button', { class: 'btn', type: 'button', html: '<span>🔊 Réécouter</span>' });
  again.addEventListener('click', async () => { again.disabled = true; try { await speak(it.text, { accent: accRef() }); } catch {} again.disabled = false; });
  const next = h('button', { class: 'btn go', type: 'button', html: '<span>Suivant</span> <kbd>Entrée</kbd>' });
  return { el: h('div', { class: 'row mt' }, again, h('span', { class: 'spacer' }), next), next };
}

// Mode 1 : la phrase est affichée, les mots-outils sont des cases vides.
async function itemRecognize(ctx, d, it) {
  const parts = it.text.match(/[A-Za-z’']+|[^A-Za-z’']+/g) || [];
  const blanks = [];
  const wordToks = [];
  const line = h('div', { class: 'passage mo-line' });
  for (const p of parts) {
    if (!/[A-Za-z]/.test(p)) { line.append(document.createTextNode(p)); continue; }
    const cat = classify(d, p);
    const idx = wordToks.length;
    wordToks.push(p.toLowerCase().replace(/[’`]/g, "'"));
    if (cat) {
      const inp = h('input', { class: 'mo-blank', autocomplete: 'off', autocorrect: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'mot manquant' });
      blanks.push({ word: p, cat, idx, inp });
      line.append(inp);
    } else line.append(h('span', { class: 'mo-word' }, p));
  }
  const timer = new Timer({ seconds: TIME.m1, label: 'Temps restant' });
  const itemAcc = await newItemAccent();
  let usedAcc = null;
  const lb = listenButton({ maxPlays: 3, onPlay: async () => { const acc = await accentFor(itemAcc); usedAcc = usedAcc || acc; usedAcc = await speak(it.text, { accent: acc }); } });
  const submit = h('button', { class: 'btn go', html: '<span>Valider</span> <kbd>Ctrl+Entrée</kbd>' });
  const area = h('div', {});
  ctx.body.replaceChildren(h('div', { class: 'panel' },
    h('div', { class: 'instruction' }, 'Écoute la phrase et écris seulement les petits mots qui manquent.'),
    timer.el, lb.el, line, area, speedRow(), h('div', { class: 'row end mt' }, submit)));
  blanks.forEach((b, k) => b.inp.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !(e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopPropagation(); const n = blanks[k + 1]; if (n) n.inp.focus(); else finish(); }
  }));
  let resolveDone; const done = new Promise(r => { resolveDone = r; });
  let finished = false;
  const finish = () => { if (finished) return; finished = true; timer.stop(); cancelSpeech(); resolveDone(); };
  submit.addEventListener('click', finish);
  timer.onEnd = finish;
  ctx.onCleanup(() => timer.stop());
  ctx.setKeys({ Enter: e => { if (e && (e.ctrlKey || e.metaKey)) finish(); } });
  timer.start();
  setTimeout(() => blanks[0] && blanks[0].inp.focus(), 80);
  await done;
  // Correction.
  for (const b of blanks) {
    b.given = b.inp.value.trim();
    b.status = !b.given ? 'empty' : norm(b.given) === norm(b.word) ? 'ok' : 'bad';
    b.inp.disabled = true;
    b.inp.classList.add(b.status);
    if (b.status !== 'ok') b.inp.insertAdjacentElement('afterend', h('span', { class: 'fix' }, b.word));
  }
  const chains = it.chains.map(cid => {
    const ch = d.chainById.get(cid); const span = ch && findSpan(wordToks, ch.text);
    const inSpan = span ? blanks.filter(b => b.idx >= span[0] && b.idx <= span[1]) : [];
    return { chain: cid, passed: !!span && inSpan.length > 0 && inSpan.every(b => b.status === 'ok') };
  });
  submit.remove();
  const fb = feedbackRow(ctx, it, () => usedAcc || 'US');
  area.replaceChildren(h('div', { class: 'small muted mt' }, `${blanks.filter(b => b.status === 'ok').length} / ${blanks.length} mots-outils justes`), fb.el);
  await new Promise(r => { fb.next.addEventListener('click', r); ctx.setKeys({ Enter: r, forceEnter: true }); setTimeout(() => fb.next.focus(), 50); });
  return {
    kind: 'm1', it, accent: usedAcc, plays: lb.used,
    fw: blanks.map(b => ({ word: b.word, cat: b.cat, given: b.given, status: b.status })),
    chains,
  };
}

// Mode 2 : rien n'est affiché, on transcrit tout.
async function itemTranscribe(ctx, d, it) {
  const timer = new Timer({ seconds: TIME.m2, label: 'Temps restant' });
  const itemAcc = await newItemAccent();
  let usedAcc = null;
  const ta = h('textarea', { class: 'answer', placeholder: 'Écris tout ce que tu entends…', spellcheck: 'false', autocorrect: 'off', autocapitalize: 'sentences', lang: 'en', style: { minHeight: '100px' } });
  const lb = listenButton({ maxPlays: 3, onPlay: async n => { const acc = await accentFor(itemAcc); usedAcc = usedAcc || acc; const p = speak(it.text, { accent: acc }); if (n === 1) setTimeout(() => ta.focus(), 100); usedAcc = await p; } });
  const submit = h('button', { class: 'btn go', html: '<span>Valider</span> <kbd>Ctrl+Entrée</kbd>' });
  const area = h('div', {});
  ctx.body.replaceChildren(h('div', { class: 'panel' },
    h('div', { class: 'instruction' }, it.isChain ? 'Écris le groupe de mots que tu entends.' : 'Écris la phrase que tu entends.'),
    timer.el, lb.el, ta, area, speedRow(), h('div', { class: 'row end mt' }, submit)));
  let resolveDone; const done = new Promise(r => { resolveDone = r; });
  let finished = false;
  const finish = () => { if (finished) return; finished = true; timer.stop(); cancelSpeech(); resolveDone(); };
  submit.addEventListener('click', finish);
  timer.onEnd = finish;
  ctx.onCleanup(() => timer.stop());
  ctx.setKeys({ Enter: finish });
  timer.start();
  await done;
  const given = ta.value;
  ta.disabled = true;
  const al = alignWords(it.text, given);
  const E = canonWords(it.text, given);
  const status = new Array(E.length).fill('empty');
  for (const o of al.ops) {
    if (o.op === 'ok') status[o.ei] = 'ok';
    else if (o.op === 'sub' || o.op === 'split') status[o.ei] = 'bad';
    else if (o.op === 'merge') { status[o.ei] = 'bad'; status[o.ei0] = 'bad'; }
  }
  const givenFor = new Array(E.length).fill('');
  for (const o of al.ops) if (o.ei != null && o.g) givenFor[o.ei] = o.g.show;
  const fw = [];
  E.forEach((t, i) => { const cat = d.lex.get(t.n); if (cat) fw.push({ word: t.n, cat, given: givenFor[i], status: status[i] }); });
  const En = E.map(t => t.n);
  const chains = it.chains.map(cid => {
    const ch = d.chainById.get(cid); const span = ch && findSpan(En, norm(ch.text));
    return { chain: cid, passed: !!span && status.slice(span[0], span[1] + 1).every(s => s === 'ok') };
  });
  submit.remove();
  const fb = feedbackRow(ctx, it, () => usedAcc || 'US');
  area.replaceChildren(h('div', { class: 'diff mt' , html: diffHtml(al.ops) }),
    h('div', { class: 'small muted' }, `Attendu : ${it.text} · ${fw.filter(f => f.status === 'ok').length} / ${fw.length} mots-outils justes`), fb.el);
  await new Promise(r => { fb.next.addEventListener('click', r); ctx.setKeys({ Enter: r, forceEnter: true }); setTimeout(() => fb.next.focus(), 50); });
  return { kind: 'm2', it, accent: usedAcc, plays: lb.used, given, al, fw, chains };
}

function speedRow() {
  const slider = h('input', { type: 'range', min: '0.7', max: '1.2', step: '0.05' });
  getRate().then(r => { slider.value = String(r); });
  slider.addEventListener('input', () => setRate(+slider.value));
  return h('div', { class: 'row mt' }, h('div', { class: 'speed' }, 'Vitesse', slider), accentControl());
}

// ---------- Rapport de série ----------
async function buildSession(d, ex, { mode, level, check, items, results, impossible, t0 }) {
  const fw = results.flatMap(r => r.fw);
  const ok = fw.filter(f => f.status === 'ok').length;
  const pct = fw.length ? Math.round(ok / fw.length * 1000) / 10 : 0;
  const cats = {};
  for (const f of fw) { const c = cats[f.cat] || (cats[f.cat] = { ok: 0, tot: 0, missed: [] }); c.tot++; if (f.status === 'ok') c.ok++; else c.missed.push(f); }
  const catList = Object.entries(cats).map(([k, c]) => ({ k, ...c, pct: c.ok / c.tot * 100 }));
  const weakest = catList.filter(c => c.tot - c.ok > 0).sort((a, b) => a.pct - b.pct || b.tot - a.tot)[0] || null;
  const missed = fw.filter(f => f.status !== 'ok');
  const prev = (await sessionsOf(EX_ID)).filter(s => s.data && s.data.mode === mode && (s.data.level || null) === (level || null) && !!s.data.delayed === !!check).pop();
  const delta = prev ? pct - prev.data.pct : null;
  const chainsWorked = check ? [] : results.flatMap(r => r.chains.map(c => ({ chain: c.chain, sentence: r.it.isChain ? null : r.it.id, via: r.kind, passed: c.passed })));
  const checks = check ? results.flatMap(r => r.it.checks.map(c => ({ ...c, sentence: r.it.id, passed: (r.chains.find(x => x.chain === c.chain) || {}).passed }))) : null;
  const levelUp = mode === 2 && !check && level < 3 && pct >= LEVEL_UP_PCT;

  // Vue.
  const metric = (v, k) => h('div', { class: 'metric' }, h('div', { class: 'v' }, v), h('div', { class: 'k' }, k));
  const view = h('div', {},
    levelUp ? h('div', { class: 'cover-note', style: { fontWeight: 800, color: 'var(--ok)', marginBottom: '12px' } }, `⬆️ Niveau ${level} validé avec ${fmtNum(pct, 1)} % : prochaine série au niveau ${level + 1} (${LEVEL_TEXT[level + 1]}).`) : null,
    mode === 2 && !check && !levelUp && level < 3 ? h('div', { class: 'cover-note', style: { marginBottom: '12px' } }, `Niveau ${level} : il faut ${LEVEL_UP_PCT} % pour passer au niveau ${level + 1}.`) : null,
    h('div', { class: 'panel' }, h('div', { class: 'metrics' },
      metric(`${ok}/${fw.length}`, 'mots-outils justes'),
      metric(`${fmtNum(pct, 1)} %`, 'mots-outils justes'),
      metric(weakest ? catLabel(d, weakest.k) : '—', 'catégorie la plus faible'),
      metric(prev ? `${delta >= 0 ? '+' : '−'}${fmtNum(Math.abs(delta), 1)}` : '—', prev ? `vs série précédente (${fmtNum(prev.data.pct, 1)} %)` : 'pas de série précédente')),
      h('div', { class: 'cat-bars' }, catList.map(c => h('div', { class: 'cat-bar' }, h('span', { class: 'cl' }, catLabel(d, c.k)),
        h('span', { class: 'track' }, h('i', { style: { width: c.pct + '%' } })), h('span', { class: 'cv' }, `${c.ok}/${c.tot}`))))),
    check ? h('div', { class: 'panel mt' }, h('h3', {}, '🔁 Chaînes revues dans une phrase différente'),
      h('div', { class: 'items' }, checks.map(c => h('div', { class: 'item ' + (c.passed ? 'ok' : 'bad') }, h('div', { class: 'lbl' }, c.passed ? 'passée' : 'non passée'),
        h('b', {}, '« ' + d.chainById.get(c.chain).text + ' »'), h('div', { class: 'small muted' }, `Travaillée le ${fmtDate(c.origDate)}${c.origSentence ? ' dans « ' + d.sentById.get(c.origSentence).text + ' »' : ' (seule)'} · revue dans « ${d.sentById.get(c.sentence).text} »`)))),
      impossible.length ? h('p', { class: 'small', style: { color: 'var(--bad)' } }, `Pas de phrase différente disponible pour : ${impossible.map(c => '« ' + d.chainById.get(c.chain).text + ' »').join(', ')}.`) : null) : null,
    h('div', { class: 'panel mt' }, h('h3', {}, 'Mots-outils manqués'),
      missed.length ? h('div', {}, catList.filter(c => c.missed.length).map(c => h('div', { class: 'mb' }, h('div', { class: 'lbl-row bad' }, `${catLabel(d, c.k)} (${c.missed.length})`),
        h('div', { class: 'wchips' }, c.missed.map(m => h('span', { class: 'wchip ' + (m.status === 'empty' ? 'empty' : 'bad') }, m.status === 'empty' ? h('b', {}, m.word) : [h('s', {}, m.given || '?'), ' → ', h('b', {}, m.word)])))))) : h('p', { class: 'muted' }, 'Aucun. Bravo !')),
    h('div', { class: 'panel mt' }, h('h3', {}, 'Correction item par item'),
      h('div', { class: 'items' }, results.map((r, i) => h('div', { class: 'item ' + (r.fw.every(f => f.status === 'ok') ? 'ok' : 'bad') },
        h('div', { class: 'lbl' }, `${i + 1} · ${r.fw.filter(f => f.status === 'ok').length}/${r.fw.length} mots-outils${r.accent ? ` · accent ${ACC_SHORT[r.accent]}` : ''} · ${r.plays} écoute(s)`),
        r.kind === 'm1'
          ? h('div', {}, r.it.text, h('div', { class: 'small muted' }, 'Tes réponses : ' + r.fw.map(f => `${f.given || '_'}${f.status === 'ok' ? '' : ' (' + f.word + ')'}`).join(' · ')))
          : h('div', {}, h('div', { class: 'diff', html: diffHtml(r.al.ops) }), h('div', { class: 'small muted' }, 'Attendu : ' + r.it.text)))))));

  // Rapport.
  const mLabel = check ? 'Contrôle différé' : mode === 1 ? 'Mode 1 — Reconnaître' : `Mode 2 — Transcrire, niveau ${level} (${LEVEL_TEXT[level]})`;
  const sections = [
    { title: 'Synthèse', body: [
      `- ${mLabel}`,
      `- Mots-outils justes : ${ok}/${fw.length} (${fmtNum(pct, 1)} %)`,
      `- Catégorie la plus faible : ${weakest ? `${catLabel(d, weakest.k)} (${weakest.ok}/${weakest.tot})` : '—'}`,
      `- Par catégorie : ${catList.map(c => `${catLabel(d, c.k)} ${c.ok}/${c.tot}`).join(' · ')}`,
      `- Comparaison avec la série précédente (même mode${level ? ', même niveau' : ''}) : ${prev ? `${fmtNum(prev.data.pct, 1)} % → ${fmtNum(pct, 1)} % (${delta >= 0 ? '+' : '−'}${fmtNum(Math.abs(delta), 1)})` : 'aucune'}`,
      levelUp ? `- Niveau ${level} validé : prochaine série au niveau ${level + 1}` : null,
    ].filter(Boolean).join('\n') },
    { title: 'Mots-outils manqués', body: missed.length ? catList.filter(c => c.missed.length).map(c => `- ${catLabel(d, c.k)} : ${c.missed.map(m => m.status === 'empty' ? `${m.word} (vide)` : `${m.word} (écrit « ${m.given} »)`).join(', ')}`).join('\n') : 'Aucun.' },
  ];
  if (check) sections.push({ title: 'Contrôle différé des chaînes', body: checks.map(c => `- « ${d.chainById.get(c.chain).text} » : ${c.passed ? 'PASSÉE' : 'NON PASSÉE'} — travaillée le ${fmtDate(c.origDate)}${c.origSentence ? ` dans « ${d.sentById.get(c.origSentence).text} »` : ' (seule)'}, revue dans « ${d.sentById.get(c.sentence).text} »`).join('\n') + (impossible.length ? `\n- Sans phrase différente disponible : ${impossible.map(c => '« ' + d.chainById.get(c.chain).text + ' »').join(', ')}` : '') });
  sections.push({ title: 'Détail par item', body: results.map((r, i) => `${i + 1}. ${r.it.text} — accent ${r.accent ? ACC_SHORT[r.accent] : '—'} — ${r.plays} écoute(s) — ${r.fw.filter(f => f.status === 'ok').length}/${r.fw.length}\n   - ${r.kind === 'm1' ? 'Réponses : ' + r.fw.map(f => `${f.given || '_'}${f.status === 'ok' ? '' : ' [' + f.word + ']'}`).join(' · ') : 'Écrit : ' + (r.given.trim() || '(vide)')}`).join('\n') });

  const session = {
    type: EX_ID, date: new Date(t0).toISOString(), durationMs: Date.now() - t0,
    itemIds: items.map(i => i.id),
    score: { text: `${mLabel} · ${ok}/${fw.length} mots-outils justes (${fmtNum(pct, 1)} %)`, pct: pct / 100 },
    primary: pct, reminders: [], sections, audio: [], claude: [],
    data: { mode, level, delayed: !!check, pct, ok, total: fw.length, cats: Object.fromEntries(catList.map(c => [c.k, { ok: c.ok, tot: c.tot }])), weakest: weakest && weakest.k, missed: missed.map(m => ({ word: m.word, cat: m.cat, status: m.status, given: m.given })), chainsWorked, checks, levelUp },
    viewHtml: view.outerHTML,
  };
  session.report = buildReport(ex, session, null);
  session.id = await saveSession(session);
  return session;
}
