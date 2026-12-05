// Éléments concrets : le seul indicateur de CONTENU de l'application.
// On compte, dans le texte écrit ou la transcription :
//  - les noms propres (mot à majuscule en milieu de phrase ; « Google Maps » compte pour un) ;
//  - les nombres en chiffres ou en lettres, avec « per cent » / « percent » / « % » ;
//  - les années (1900 à 2100) ;
//  - les durées (minutes, hours, days, weeks, months, years), rattachées au nombre qui les précède ;
//    seules, elles ne comptent qu'au pluriel (« for years » oui, « every day » non).
// Chaque groupe compte pour un élément : « fifty per cent », « two hours », « Lyon », « 2021 ».

const NUM_WORDS = new Set(('zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen ' +
  'twenty thirty forty fifty sixty seventy eighty ninety hundred thousand million billion dozen half').split(' '));
const DURATIONS = new Set('second seconds minute minutes hour hours day days week weeks month months year years decade decades'.split(' '));
const PERCENT = new Set(['percent', '%']);
const NOT_PROPER = new Set(["i", "i'm", "i've", "i'd", "i'll", "ok", "okay"]);

// Objectif : au moins un élément par bloc de l'ossature (3 min → 4, 90 s → 3, réponse courte → 1).
export function concreteTarget(seconds) {
  if (seconds >= 150) return 4;
  if (seconds >= 60) return 3;
  return 1;
}

export function concreteElements(text) {
  const src = String(text || '').replace(/[’`]/g, "'");
  const re = /[A-Za-zÀ-ÿ]+(?:['-][A-Za-zÀ-ÿ]+)*|\d+(?:[.,]\d+)*%?|[.!?;:]/g;
  const toks = [];
  let m;
  while ((m = re.exec(src))) toks.push(m[0]);
  const out = [];
  let i = 0;
  let sentenceStart = true;
  const isNum = t => /^\d/.test(t) || NUM_WORDS.has(t.toLowerCase());
  const lower = t => t.toLowerCase();
  while (i < toks.length) {
    const t = toks[i];
    if (/^[.!?]$/.test(t)) { sentenceStart = true; i++; continue; }
    if (/^[;:]$/.test(t)) { i++; continue; }
    // Année.
    if (/^\d{4}$/.test(t) && +t >= 1900 && +t <= 2100) { out.push({ kind: 'année', text: t }); i++; sentenceStart = false; continue; }
    // Nombre (groupe), avec « per cent » et une durée éventuelle.
    if (isNum(t) && !(lower(t) === 'one' && oneIsPronoun(toks, i))) {
      let j = i, parts = [];
      while (j < toks.length && (isNum(toks[j]) || (lower(toks[j]) === 'and' && j + 1 < toks.length && isNum(toks[j + 1]) && j > i))) { parts.push(toks[j]); j++; }
      if (j < toks.length && PERCENT.has(lower(toks[j]))) { parts.push(toks[j]); j++; }
      else if (j + 1 < toks.length && lower(toks[j]) === 'per' && lower(toks[j + 1]) === 'cent') { parts.push('per cent'); j += 2; }
      if (j < toks.length && DURATIONS.has(lower(toks[j]))) { parts.push(toks[j]); j++; }
      else if (j < toks.length && /^[a-z]/i.test(toks[j]) && !/^\d/.test(toks[j]) && /^(dollars?|euros?|pounds?|francs?|people|km|kilometres?|kilometers?|times)$/i.test(toks[j])) { parts.push(toks[j]); j++; }
      out.push({ kind: 'nombre', text: parts.join(' ') });
      i = j; sentenceStart = false; continue;
    }
    // Durée seule.
    if (DURATIONS.has(lower(t)) && /s$/i.test(t)) { out.push({ kind: 'durée', text: t }); i++; sentenceStart = false; continue; }
    // Nom propre : majuscule hors début de phrase (une suite de majuscules compte pour un).
    if (/^[A-ZÀ-Ý]/.test(t) && !sentenceStart && !NOT_PROPER.has(lower(t))) {
      let j = i, parts = [];
      while (j < toks.length && /^[A-ZÀ-Ý]/.test(toks[j]) && !NOT_PROPER.has(lower(toks[j]))) { parts.push(toks[j]); j++; }
      out.push({ kind: 'nom propre', text: parts.join(' ') });
      i = j; sentenceStart = false; continue;
    }
    sentenceStart = false;
    i++;
  }
  return out;
}

// « one of them », « the one », « no one », « this one »… ne sont pas des chiffres.
function oneIsPronoun(toks, i) {
  const next = (toks[i + 1] || '').toLowerCase(), prev = (toks[i - 1] || '').toLowerCase();
  return next === 'of' || ['the', 'no', 'this', 'that', 'which', 'every', 'any', 'each', 'another', 'a', 'new', 'only', 'last', 'first', 'next', 'other', 'right', 'good', 'big'].includes(prev);
}

export const VAGUE_MSG = 'Réponse trop vague. Tu as rempli le temps sans nommer quoi que ce soit.';
export function concreteLine(text, target) {
  const els = concreteElements(text);
  return { n: els.length, els, target, vague: els.length <= 1,
    line: `Éléments concrets détectés : ${els.length}${target ? ` (repère : au moins ${target})` : ''}${els.length ? ' — ' + els.map(e => e.text).join(', ') : ''}` };
}
