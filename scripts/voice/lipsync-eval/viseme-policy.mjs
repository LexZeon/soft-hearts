// I-286 general calibration: what to do with SAPI viseme 1.
// SAPI files ae (cat), ah (cup) and ax (the schwa in "the", "a", "of") under one viseme and the legacy table calls all of them a wide-open あ.
// Acoustically ax is a middle sound that the reader cannot (and, for a mouth, should not) call あ, which pulled the English vowel score
// down (59.1 -> 66.2 without viseme 1). Two readings of the same timelines are reported side by side:
//   legacy: viseme 1 = OPEN vowel (what every earlier number used).
//   strict: ax is not scored (a reduced vowel has no mouth shape of its own); ah -> OPEN (open, unrounded, back-central: close to あ);
//           ae -> OPEN (the rule is jaw height, which is what a mouth shows: aa, ae and ah are all low vowels). The first draft sent ae
//           to SPREAD (front vowel); in the first leave-one-voice-out run 954 of the 5.5k English "SPREAD" frames were then read as OPEN,
//           which is the signal that the jaw-height rule describes the sound better. Both versions are in docs/claude/2026-12-08-i286-general-calibration.md.
//           For the Chinese voice, whose viseme 1 comes with no phoneme in the event stream, viseme 1 is not scored either (an unlabelled mid vowel).
// The split needs the phoneme stream of the same recording (phoneme ids 11 ae, 12 ah, 15 ax in SAPI's US English set), matched by start time.
import { visemeClass } from './score-core.mjs';

export const AE = 101, AH = 102, AX = 103, ZH_MID = 104;
const PH_AE = 11, PH_AH = 12; // everything else under viseme 1 (ax = 15) is the schwa

/** Viseme events with viseme 1 split into ae / ah / ax (en) or the zh mid vowel, using the phoneme events of the same recording. */
export function refineSapiVisemes(visemes, phonemes, lang) {
  const ph = new Map();
  for (const p of phonemes ?? []) { const [s, , c] = String(p).split('|'); if (c) ph.set(Number(s), c.codePointAt(0)); }
  return visemes.map((v) => {
    if (v[1] !== 1) return v;
    if (lang !== 'en') return [v[0], ZH_MID, v[2], v[3]];
    const c = ph.get(v[0]);
    return [v[0], c === PH_AE ? AE : c === PH_AH ? AH : AX, v[2], v[3]];
  });
}

export const POLICIES = Object.freeze(['legacy', 'strict']);

/** id -> { cls, vowel } for a policy. */
export function classOfPolicy(policy = 'legacy') {
  if (policy === 'legacy') return visemeClass;
  if (policy !== 'strict') throw new Error(`unknown viseme policy ${policy}`);
  return (id) => {
    if (id === AE) return { cls: 'OPEN', vowel: true };
    if (id === AH) return { cls: 'OPEN', vowel: true };
    if (id === AX || id === ZH_MID) return { cls: null, vowel: false };
    return visemeClass(id);
  };
}

/** id -> vowel letter (a i u e o) for fitting the five prototypes; undefined for ids that are not a single vowel under the policy. */
export function vowelLetterOf(policy = 'legacy') {
  const base = { 2: 'a', 3: 'o', 4: 'e', 6: 'i', 7: 'u', 8: 'o' };
  const extra = policy === 'strict' ? { [AE]: 'a', [AH]: 'a' } : { 1: 'a', [AE]: 'a', [AH]: 'a', [AX]: 'a', [ZH_MID]: 'a' };
  return (id) => ({ ...base, ...extra })[id];
}
