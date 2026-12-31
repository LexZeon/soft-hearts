/**
 * I-286 step 3 (docs/claude/2026-12-08-i286-lipsync-plan.md): her mouth shapes itself to the vowel frames the voice output reads from the
 * cloud voice. Frames in the speech-face cue 'vowels' -> the mouth's drive (voice-mouth/) -> the shares the lips make (mouth.ts). What the
 * user asked for: smooth (a shape held 60-80 ms at least, cross-faded, `closed` a continuous amount, lips a little ahead of the sound), and
 * the old mouth back wherever the vowels cannot be trusted (a sentence's first instants, a voice read badly), eased in and out.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { VOICE_MOUTH, VoiceMouthDrive } from '../src/unbound/voice-mouth';
import { UnboundMouth } from '../src/unbound/mouth';
import { mixVoiceVowels } from '../src/unbound/voice-mouth/vowel-mix';
import { talkThroughMouth, NO_MOUTH_BASE } from '../shared/behaviors/part-mix/mouth';
import { VOWELS, type Vowel } from '../shared/behaviors/part-mix/interface';

const HZ = 60, DT = 1 / HZ, ORDER: Vowel[] = ['a', 'i', 'u', 'e', 'o'];
/** One 20 ms frame for vowel `v` (a share of 1 - closed), with the reader's confidence. */
const row = (v: Vowel, closed = 0, confidence = 0.9) => ORDER.flatMap(x => x === v ? [1 - closed] : [0]).concat([closed, confidence]);
const frames = (...parts: [Vowel, number, number?, number?][]) => parts.flatMap(([v, count, closed, confidence]) => Array.from({ length: count }, () => row(v, closed ?? 0, confidence ?? 0.9)).flat());
const levels = (seconds: number, value = 0.3) => ({ kind: 'levels', key: 'r#0', aheadMs: 0, stepMs: 40, levels: new Array(Math.round(seconds / 0.04)).fill(value) });
const vowelsCue = (aheadMs: number, flat: number[], key = 'r#0') => ({ kind: 'vowels', key, aheadMs, stepMs: 20, frames: flat });
const start = (key = 'r#0') => ({ kind: 'start', key, text: 'x', voiced: true });

/** A drive with `seconds` of steady loudness starting now and `flat` vowel frames starting `aheadMs` from now; returns what the drive says each 1/60 s. */
function run(flat: number[], { aheadMs = 0, seconds = 1.5, loud = 0.3, drive = new VoiceMouthDrive(1), cues = true } = {}) {
  let now = 100;
  drive.cue(start(), now);
  drive.cue(levels(seconds + 0.5, loud), now);
  if (cues) drive.cue(vowelsCue(aheadMs, flat), now);
  const out: { t: number; open: number; shares: Record<Vowel, number>; trust: number }[] = [];
  for (let i = 0; i < Math.round(seconds * HZ); i++) {
    now += DT;
    const open = drive.frame(DT, now, true);
    out.push({ t: (i + 1) * DT, open, shares: { ...drive.vowelShares }, trust: drive.vowelTrust });
  }
  return { out, drive };
}
const peak = (list: { shares: Record<Vowel, number> }[], v: Vowel) => list.reduce((m, x) => Math.max(m, x.shares[v]), 0);

test('without vowel frames the mouth is exactly the old one: あ, the loudness opens it', () => {
  const plain = run([], { cues: false }), voiced = run(frames(['i', 75]), { cues: false });
  assert.deepEqual(plain.out.map(x => x.open), voiced.out.map(x => x.open));
  for (const x of plain.out) { assert.equal(x.trust, 0); assert.equal(x.shares.a, 1); }
});

test('the lips take the vowel being heard, and start the change a little before the sound does', () => {
  const { out } = run(frames(['i', 25], ['o', 25]), { seconds: 1 }); // i to 0.5 s, o from 0.5 s, all known from the start
  const at = (t: number) => out[Math.round(t * HZ)];
  assert.ok(at(0.3).shares.i > 0.8, `い in the middle of い: ${at(0.3).shares.i}`);
  assert.ok(at(0.8).shares.o > 0.8, `お in the middle of お: ${at(0.8).shares.o}`);
  const cross = out.find(x => x.t > 0.4 && x.shares.o > x.shares.i)!.t;
  assert.ok(cross > 0.5 - 0.06 && cross <= 0.5, `お passes い at ${cross.toFixed(3)} s for a switch at 0.5 s: the lips are ahead of the sound, by at most about 50 ms`);
  assert.ok(VOICE_MOUTH.vowelLeadS >= 0.03 && VOICE_MOUTH.vowelLeadS <= 0.05);
});

test('a shape is held at least holdMinS: a blip shorter than that is merged into its neighbour, a longer one is shown', () => {
  const blip = (n: number) => run(frames(['a', 20], ['i', n], ['a', 20]), { seconds: 1.2 });
  for (const n of [1, 2, 3]) assert.ok(peak(blip(n).out, 'i') < 0.1, `${n * 20} ms of い is under the hold (${VOICE_MOUTH.holdMinS} s): ${peak(blip(n).out, 'i')}`);
  for (const n of [4, 6]) assert.ok(peak(blip(n).out, 'i') > 0.55, `${n * 20} ms of い is shown: ${peak(blip(n).out, 'i')}`);
  // the blip goes to the side the frames around it lean to
  const between = run(frames(['a', 20], ['i', 2], ['o', 20]), { seconds: 1.2 }).out;
  assert.ok(peak(between, 'i') < 0.1);
});

test('shapes cross-fade: no share moves by more than a third of the range between two drawn frames', () => {
  const { out } = run(frames(['a', 15], ['i', 15], ['u', 15], ['e', 15], ['o', 15]), { seconds: 1.6 });
  for (let n = 1; n < out.length; n++) for (const v of ORDER) assert.ok(Math.abs(out[n].shares[v] - out[n - 1].shares[v]) < 0.36, `${v} jumps at ${out[n].t}`);
  for (const x of out) assert.ok(Math.abs(ORDER.reduce((s, v) => s + x.shares[v], 0) - 1) < 1e-9, 'the mix always adds up to 1');
});

test('frames that come late (a sentence start) leave the old mouth, and the vowels ease in once they cover the moment', () => {
  const { out } = run(frames(['u', 80]), { aheadMs: 300, seconds: 1.5 }); // known from 0.3 s on
  for (const x of out.filter(x => x.t < 0.25)) { assert.equal(x.trust, 0); assert.equal(x.shares.a, 1); }
  const rise = out.filter(x => x.t >= 0.25 && x.t < 0.8).map(x => x.trust);
  for (let n = 1; n < rise.length; n++) { assert.ok(rise[n] >= rise[n - 1] - 1e-9, 'trust only grows here'); assert.ok(rise[n] - rise[n - 1] < 0.3, 'no jump'); }
  assert.ok(out[Math.round(0.9 * HZ)].trust > 0.8, 'fully on in under a second');
  assert.ok(out[Math.round(1.1 * HZ)].shares.u > 0.9);
  // loudness-only opening before the frames: the same as with no frames at all
  const none = run([], { cues: false, seconds: 1.5 }).out;
  for (let n = 0; n < Math.round(0.28 * HZ); n++) assert.equal(out[n].open, none[n].open);
});

test('a voice that cannot be read clearly goes back to あ, eased, and the shape is never wrong in between', () => {
  const clear = run(frames(['u', 60]), { seconds: 1.2 }).out;
  assert.ok(clear[Math.round(0.9 * HZ)].trust > 0.9);
  const murky = run(frames(['u', 60, 0, 0.05]), { seconds: 1.2 }).out;
  assert.ok(murky.every(x => x.trust < 0.05), 'low confidence from the start: nothing of it is followed');
  const fades = run(frames(['u', 25, 0, 0.9], ['u', 35, 0, 0.05]), { seconds: 1.2 }).out;
  const fall = fades.filter(x => x.t > 0.45).map(x => x.trust);
  assert.ok(fall[0] > 0.7 && fall[fall.length - 1] < 0.1, `from ${fall[0]} to ${fall[fall.length - 1]}`);
  for (let n = 1; n < fall.length; n++) assert.ok(fall[n - 1] - fall[n] < 0.25, 'eased, not cut');
});

test('closed is a continuous amount: half shut frames open the lips half as far, between the loudness and shut', () => {
  const open = (closed: number) => { const { out } = run(frames(['a', 60, closed]), { seconds: 1.2 }); return out[Math.round(1.0 * HZ)].open; };
  const o0 = open(0), o5 = open(0.5), o1 = open(1);
  assert.ok(o0 > o5 && o5 > o1, `${o0} > ${o5} > ${o1}`);
  const plain = run([], { cues: false, seconds: 1.2 }).out[Math.round(1.0 * HZ)].open;
  assert.ok(o1 < plain && o1 > 0, 'closed alone does not shut it entirely: closedTrust shares the say with the loudness');
  assert.ok(o5 > 0.05 && o5 < o0 - 0.05, 'not an on-off switch at one half');
});

test('another reply, a cut and a reset forget the frames', () => {
  const drive = new VoiceMouthDrive(1);
  let now = 10;
  drive.cue(start(), now); drive.cue(levels(2), now); drive.cue(vowelsCue(0, frames(['u', 100])), now);
  for (let i = 0; i < 40; i++) { now += DT; drive.frame(DT, now, true); }
  assert.ok(drive.vowelTrust > 0.5);
  drive.cue(start('s#0'), now); // another reply
  now += DT; drive.frame(DT, now, true);
  for (let i = 0; i < 60; i++) { now += DT; drive.frame(DT, now, true); }
  assert.ok(drive.vowelTrust < 0.05 && drive.vowelShares.u < 0.05, 'the old reply\'s vowels are not this reply\'s');
  drive.cue(start('t#0'), now); drive.cue(levels(2), now); drive.cue(vowelsCue(0, frames(['i', 100]), 't#0'), now);
  for (let i = 0; i < 40; i++) { now += DT; drive.frame(DT, now, true); }
  assert.ok(drive.vowelTrust > 0.5);
  drive.cue({ kind: 'stop' }, now);
  for (let i = 0; i < 60; i++) { now += DT; drive.frame(DT, now, true); }
  assert.ok(drive.vowelTrust < 0.05, 'a stop drops what was still ahead');
  drive.cue(start('u#0'), now); drive.cue(levels(2), now); drive.cue(vowelsCue(0, frames(['e', 100]), 'u#0'), now);
  for (let i = 0; i < 40; i++) { now += DT; drive.frame(DT, now, true); }
  drive.reset();
  assert.equal(drive.vowelTrust, 0); assert.equal(drive.vowelShares.a, 1);
});

test('the voice-mouth knobs for the vowels are in range', () => {
  assert.ok(VOICE_MOUTH.holdMinS >= 0.06 && VOICE_MOUTH.holdMinS <= 0.08, 'the user asked for 60-80 ms');
  assert.ok(VOICE_MOUTH.clarityLow < VOICE_MOUTH.clarityHigh);
  assert.ok(VOICE_MOUTH.closedTrust >= 0 && VOICE_MOUTH.closedTrust <= 1 && VOICE_MOUTH.expressionPull >= 0 && VOICE_MOUTH.expressionPull <= 1);
});

// ---- the mix with the expression (I-175) ----

const all: (v: Vowel) => boolean = () => true;
const heard = (v: Vowel) => ({ a: 0, i: 0, u: 0, e: 0, o: 0, [v]: 1 }) as Record<Vowel, number>;

test('trust 0 is the expression untouched; trust 1 with no expression is the voice\'s own mix', () => {
  const base = talkThroughMouth(NO_MOUTH_BASE, all, undefined, null);
  assert.equal(mixVoiceVowels(base, heard('u'), 0, 0.6, all, null), base);
  const mix = mixVoiceVowels(base, heard('u'), 1, 0.6, all, { a: 1, i: 0.1, u: 0.5, e: 0.25, o: 1 });
  assert.ok(mix.vowels.u > 0.3 || mix.floored, 'う, or the floor moving it back toward あ');
  assert.ok(Math.abs(Object.values(mix.vowels).reduce((s, x) => s + x, 0) - 1) < 1e-9);
});

test('a vowel the model lacks goes back to あ; the lips never part less than the floor', () => {
  const base = talkThroughMouth(NO_MOUTH_BASE, all, undefined, null);
  const lacking = mixVoiceVowels(base, heard('e'), 1, 0, v => v !== 'e', null);
  assert.equal(lacking.vowels.e, 0); assert.ok(lacking.vowels.a > 0.99);
  const shut = mixVoiceVowels(base, heard('i'), 1, 0, all, { a: 1, i: 0, u: 0.5, e: 0.25, o: 1 });
  assert.ok(shut.open >= 0.35 - 1e-9, `an い that parts nothing is brought back to あ: open ${shut.open}`);
});

test('the expression bends the voice\'s shape toward its own and keeps discounting the opening', () => {
  const pout = talkThroughMouth({ pucker: 1, smile: 0, strength: 1 }, all, undefined, null);
  const smile = talkThroughMouth({ pucker: 0, smile: 1, strength: 1 }, all, undefined, null);
  const plain = talkThroughMouth(NO_MOUTH_BASE, all, undefined, null);
  const opens = { a: 1, i: 0.5, u: 0.5, e: 0.5, o: 1 };
  const a = (t: typeof plain) => mixVoiceVowels(t, heard('a'), 1, 0.6, all, opens);
  assert.ok(a(pout).vowels.u > a(plain).vowels.u + 0.1, 'a pout while the voice says あ: some う');
  assert.ok(a(smile).vowels.i > a(plain).vowels.i + 0.1, 'a smile: some い');
  assert.ok(a(pout).scale < 1 && a(pout).scale === pout.scale, 'the expression\'s discount of the opening is kept');
  assert.equal(mixVoiceVowels(pout, heard('a'), 1, 0, all, opens).vowels.u, 0, 'pull 0: the voice alone');
  assert.ok(VOWELS.length === 5);
});

// ---- on the model's own morphs (UnboundMouth) ----

let NOW = 0;
function mouthWith(vowels: Partial<Record<Vowel, number>>) {
  const influences = [0, 0, 0, 0, 0];
  const mouth = new UnboundMouth(influences, vowels.a ?? 0, vowels, { clock: () => NOW });
  return { influences, mouth };
}
function say(mouth: UnboundMouth, influences: number[], flat: number[], seconds: number, face: { mouthBase: { pucker: number; smile: number; strength: number }; setMouthTalk(): void } | null = null) {
  NOW = 50;
  mouth.reset(); mouth.speaking(true);
  mouth.voiceCue(start()); mouth.voiceCue(levels(seconds + 1)); mouth.voiceCue(vowelsCue(0, flat));
  const peaks = [0, 0, 0, 0, 0];
  for (let i = 0; i < Math.round(seconds * HZ); i++) {
    NOW += DT; mouth.restore(); mouth.apply(DT, null, face);
    if (i > 15) for (let m = 0; m < 5; m++) peaks[m] = Math.max(peaks[m], influences[m]);
  }
  return peaks;
}

test('on the model: う opens the う morph, お the お morph; a model without them keeps あ', () => {
  const all5 = { a: 0, i: 1, u: 2, e: 3, o: 4 };
  const { influences, mouth } = mouthWith(all5);
  const u = say(mouth, influences, frames(['u', 75]), 1.5);
  assert.ok(u[2] > u[0] && u[2] > 0.1, `う ${u[2]} over あ ${u[0]}`);
  const o = say(mouth, influences, frames(['o', 75]), 1.5);
  assert.ok(o[4] > o[0] && o[4] > 0.1, `お ${o[4]} over あ ${o[0]}`);
  const bare = mouthWith({ a: 0 });
  const only = say(bare.mouth, bare.influences, frames(['u', 75]), 1.5);
  assert.ok(only[0] > 0.1 && only.slice(1).every(x => x === 0), 'a model with only あ: all of it on あ');
});

test('on the model: with no vowel frames her mouth is the old あ', () => {
  const all5 = { a: 0, i: 1, u: 2, e: 3, o: 4 };
  const { influences, mouth } = mouthWith(all5);
  const old = say(mouth, influences, [], 1.5);
  assert.ok(old[0] > 0.1 && old.slice(1).every(x => x === 0), JSON.stringify(old));
});

test('on the model: the expression\'s base is still honoured while the vowels speak', () => {
  const all5 = { a: 0, i: 1, u: 2, e: 3, o: 4 };
  const { influences, mouth } = mouthWith(all5);
  const face = { mouthBase: { pucker: 0, smile: 1, strength: 1 }, setMouthTalk() {} };
  const open = say(mouth, influences, frames(['a', 75]), 1.5);
  const smiling = say(mouth, influences, frames(['a', 75]), 1.5, face);
  assert.ok(smiling[1] > open[1] + 0.02, `a smile brings some い (${smiling[1]} against ${open[1]})`);
  assert.ok(smiling[0] < open[0], 'and the opening is discounted');
});
