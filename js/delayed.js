// Contrôle différé : vérifier que l'apprentissage tient.
// 48 à 72 h après une séance sous l'objectif, on propose le même type d'exercice
// avec un contenu JAMAIS servi, puis on compare les deux scores.
import { allSessions } from './db.js';
import { byId, loadItems, loadObjectifs, objectiveOf } from './registry.js';
import { servedMap } from './rotation.js';
import { itemLevel } from './levels.js';

export const WINDOW_MIN_H = 48;
export const WINDOW_MAX_H = 72;
const H = 3600 * 1000;

export function targetOf(s, objectifs) {
  if (s.objectiveAtTime != null) return s.objectiveAtTime;
  const o = objectiveOf(objectifs, s.type);
  return o ? Number(o.objectif) : null;
}
export function belowObjective(s, objectifs) {
  const t = targetOf(s, objectifs);
  return t != null && s.primary != null && s.primary < t;
}
export function verdict(original, check) {
  return check.primary != null && original.primary != null && check.primary >= original.primary
    ? 'Transfert confirmé'
    : 'Transfert non confirmé — à retravailler';
}

// Contenus jamais servis pour ce type (au niveau de la séance d'origine pour la dictée).
export async function freshItems(ex, original) {
  let items = await loadItems(ex);
  if (ex.id === 'dictee-longue' && original && original.data && original.data.level) {
    items = items.filter(it => itemLevel(it) === original.data.level);
  }
  const served = await servedMap(ex.id);
  return items.filter(it => !served.has(it.id));
}

// Séances candidates : la plus récente séance sous l'objectif par type, sans contrôle déjà fait.
export async function checkStatus(now = Date.now()) {
  const [sessions, objectifs] = await Promise.all([allSessions(), loadObjectifs()]);
  const done = new Set(sessions.filter(s => s.delayedOf).map(s => s.delayedOf));
  const due = {}, upcoming = {};
  for (const s of sessions) {
    const ex = byId(s.type);
    if (!ex || s.recovered || done.has(s.id) || !belowObjective(s, objectifs)) continue;
    const age = (now - new Date(s.date).getTime()) / H;
    const slot = age < WINDOW_MIN_H ? upcoming : age <= WINDOW_MAX_H ? due : null;
    if (!slot) continue;
    if (!slot[s.type] || slot[s.type].date < s.date) slot[s.type] = s;
  }
  const wrap = s => ({
    original: s, ex: byId(s.type),
    opensAt: new Date(new Date(s.date).getTime() + WINDOW_MIN_H * H),
    closesAt: new Date(new Date(s.date).getTime() + WINDOW_MAX_H * H),
  });
  // Une séance due remplace une séance « à venir » du même type.
  for (const t of Object.keys(due)) delete upcoming[t];
  return { due: Object.values(due).map(wrap), upcoming: Object.values(upcoming).map(wrap) };
}

// Bilan par type pour l'écran « Transferts ».
export async function transferStats() {
  const sessions = await allSessions();
  const byIdMap = new Map(sessions.map(s => [s.id, s]));
  const checks = sessions.filter(s => s.delayedOf && byIdMap.has(s.delayedOf)).map(c => ({ check: c, original: byIdMap.get(c.delayedOf), confirmed: c.verdict === 'Transfert confirmé' }));
  const perType = {};
  for (const c of checks) {
    const t = perType[c.check.type] || (perType[c.check.type] = { type: c.check.type, count: 0, confirmed: 0, last: null, list: [] });
    t.count++;
    if (c.confirmed) t.confirmed++;
    if (!t.last || t.last < c.check.date) t.last = c.check.date;
    t.list.push(c);
  }
  return Object.values(perType);
}
