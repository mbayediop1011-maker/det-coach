// Rapport de séance en Markdown : chiffres bruts, aucun commentaire généré.
import { fmtDate, fmtNum } from './ui.js';
import { ORAL } from './registry.js';

export const ORAL_NOTE = 'Nombre de mots et débit estimés par transcription automatique : valeurs approximatives. Les silences sont mesurés sur l\'audio. La prononciation n\'est pas mesurée par cette application.';

export function fmtDuration(ms) {
  const s = Math.round(ms / 1000);
  const m = Math.floor(s / 60), r = s % 60;
  return m ? `${m} min ${String(r).padStart(2, '0')} s` : `${r} s`;
}

export function objectiveLine(ex, objective, primary) {
  if (!objective) return `- Objectif : pas encore fixé (métrique : ${ex.metric})`;
  const gap = primary == null ? null : primary - Number(objective.objectif);
  const sign = gap == null ? '' : gap >= 0 ? '+' : '−';
  return `- Objectif : ${fmtNum(objective.objectif, 0)} (${objective.metrique || ex.metric}) · Résultat : ${fmtNum(primary, primary % 1 ? 1 : 0)} · Écart : ${gap == null ? '—' : sign + fmtNum(Math.abs(gap), Math.abs(gap) % 1 ? 1 : 0)}`;
}

// session = { type, date, durationMs, score:{text}, primary, reminders:[], sections:[{title, body}] }
export function buildReport(ex, session, objective, objectifs = {}) {
  const L = [];
  L.push(`## ${ex.name}${session.exam ? ' (examen blanc)' : ''}${session.delayedOf ? ' (contrôle différé)' : ''} — ${fmtDate(session.date)}`);
  L.push('');
  if (session.headline) { L.push(`**${session.headline.bad ? '⚠ ' : ''}${session.headline.text}**`); L.push(''); }
  L.push(`- Date : ${fmtDate(session.date)}`);
  L.push(`- Exercice : ${ex.name}`);
  if (session.itemIds && session.itemIds.length) L.push(`- Items : ${session.itemIds.join(', ')}`);
  L.push(`- Durée réelle : ${fmtDuration(session.durationMs)}`);
  L.push(`- Score : ${session.score ? session.score.text : '—'}`);
  L.push(`- Mesure principale (${(objective && objective.metrique) || ex.metric}) : ${fmtNum(session.primary, session.primary % 1 ? 1 : 0)}`);
  L.push(objectiveLine(ex, objective, session.primary));
  if (session.delayedOf) {
    L.push(`- Contrôle différé de la séance du ${fmtDate(session.originalDate)} (contenu jamais vu)`);
    L.push(`- Scores : séance d'origine ${fmtNum(session.originalPrimary, session.originalPrimary % 1 ? 1 : 0)} · contrôle ${fmtNum(session.primary, session.primary % 1 ? 1 : 0)}`);
    L.push(`- ${session.verdict}`);
  }
  const gapTxt = (v, t) => { const g = v - t; return `${g >= 0 ? '+' : '−'}${fmtNum(Math.abs(g), Math.abs(g) % 1 ? 1 : 0)}`; };
  if (objective && objective.objectif_partie_2 != null && session.data && session.data.words2 != null) {
    L.push(`- Partie 2 (${objective.metrique_partie_2 || 'mots en 3 min'}) : ${session.data.words2} · repère ${objective.objectif_partie_2} · écart ${gapTxt(session.data.words2, objective.objectif_partie_2)}`);
  }
  const so = objectifs && objectifs['summarize-the-conversation'];
  if (ex.id === 'interactive-listening' && so && so.objectif != null && session.data && session.data.summaryWords != null) {
    L.push(`- Résumé (${so.metrique || 'mots en 75 s'}) : ${session.data.summaryWords} · repère ${so.objectif} · écart ${gapTxt(session.data.summaryWords, so.objectif)}`);
  }
  for (const r of session.reminders || []) L.push(`- Règle non appliquée : ${r}`);
  for (const s of session.sections || []) {
    if (!s.body || !String(s.body).trim()) continue;
    L.push('');
    L.push(`### ${s.title}`);
    L.push('');
    L.push(s.body);
  }
  if (ORAL.includes(ex.id)) { L.push(''); L.push(`_${ORAL_NOTE}_`); }
  return L.join('\n').trim() + '\n';
}

export function combineReports(sessions, since) {
  const head = `# Travail réalisé depuis le ${fmtDate(since, false)}\n\n${sessions.length} séance(s).\n`;
  return head + '\n' + sessions.map(s => s.report).join('\n---\n\n');
}
