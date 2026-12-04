// Choix des voix anglaises (fonctions pures, testables sans navigateur).
// Priorité à la clarté : on écarte les voix robotiques ou « fantaisie » d'Apple et les vieilles voix
// de synthèse, et on préfère les voix naturelles (Premium, Enhanced, Natural, Google, Microsoft Online).
// Deux accents : américain (US) et britannique (GB).

// Voix à ne jamais utiliser : effets, voix « Eloquence » et anciennes voix MacinTalk, mot à mot et peu intelligibles.
const ROBOTIC = /\b(Fred|Ralph|Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Good News|Jester|Junior|Kathy|Organ|Pipe Organ|Superstar|Trinoids|Whisper|Wobble|Zarvox|Eddy|Flo|Grandma|Grandpa|Reed|Rocko|Sandy|Shelley|Hysterical|Deranged|Princess|Agnes|Bruce|Vicki|Victoria|eSpeak|espeak)\b/i;

// Voix naturelles connues (iOS, macOS, Windows/Edge, Chrome, Android).
const GOOD_FEMALE = ['Ava', 'Samantha', 'Allison', 'Susan', 'Zoe', 'Joelle', 'Noelle', 'Nicky', 'Aria', 'Jenny', 'Michelle', 'Emma', 'Ana', 'Google US English',
  'Kate', 'Serena', 'Martha', 'Stephanie', 'Libby', 'Sonia', 'Hazel', 'Maisie', 'Google UK English Female'];
const GOOD_MALE = ['Evan', 'Nathan', 'Tom', 'Aaron', 'Alex', 'Guy', 'Christopher', 'Eric', 'Andrew', 'Brian', 'Davis', 'Roger', 'Steffan', 'Tony',
  'Daniel', 'Arthur', 'Oliver', 'George', 'Ryan', 'Thomas', 'Google UK English Male'];

const LANG = { US: /^en[-_]US/i, GB: /^en[-_]GB/i };
const has = (v, list) => list.some(n => new RegExp(`\\b${n}\\b`, 'i').test(v.name));

export function voiceScore(v) {
  if (ROBOTIC.test(v.name)) return -1000;
  let s = 0;
  if (/premium/i.test(v.name)) s += 100;
  if (/enhanced|natural|neural|online/i.test(v.name)) s += 80;
  if (/^google/i.test(v.name)) s += 60;
  if (has(v, GOOD_FEMALE) || has(v, GOOD_MALE)) s += 40;
  if (/compact/i.test(v.name)) s -= 20;
  return s;
}

function chooseIn(pool) {
  const ok = pool.filter(v => voiceScore(v) > -1000);
  const ranked = ok.slice().sort((x, y) => voiceScore(y) - voiceScore(x) || (y.localService - x.localService));
  const a = ranked[0] || null;
  // Seconde voix seulement si elle est de qualité supérieure (Premium, Enhanced, Natural, Google) :
  // les voix standard masculines restent souvent hachées. Sinon, même voix claire pour tout le monde.
  const others = ranked.filter(v => v !== a && v.name !== (a && a.name) && voiceScore(v) >= 80);
  const male = others.filter(v => has(v, GOOD_MALE));
  const b = male[0] || others[0] || a;
  return { a, b };
}

// accent : 'US' ou 'GB'. Si aucune voix correcte n'existe pour cet accent, on retombe sur l'américain
// (fallback = true) plutôt que d'utiliser une voix inintelligible.
export function chooseVoices(all, accent = 'US') {
  const wanted = all.filter(v => LANG[accent].test(v.lang));
  let { a, b } = chooseIn(wanted);
  let used = accent, fallback = false;
  if (!a || voiceScore(a) < 40) {
    if (accent !== 'US') {
      const us = chooseIn(all.filter(v => LANG.US.test(v.lang)));
      if (us.a) { ({ a, b } = us); used = 'US'; fallback = true; }
    }
    if (!a) {
      const anyEn = chooseIn(all.filter(v => /^en/i.test(v.lang)));
      ({ a, b } = anyEn);
    }
  }
  return { a, b, sameVoice: !b || b === a, accent: used, fallback, hasUS: all.some(v => LANG.US.test(v.lang)), hasGB: all.some(v => LANG.GB.test(v.lang) && voiceScore(v) >= 40) };
}
