// 2026-12-28 (docs/claude/2026-12-28-voice-follows-face.md): you coax her, her face softens, and the same sentence has to sound it.
// A real mood host, the voice frozen as a turn freezes it, the real follower, and the window's own instrument voice. Made-up lines only.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { completeReading, freezeTurnSpeechStyle, ReplySpeechStyles, voiceFollowsFace } from '../electron/mood';
import { setHurtFeelings } from '../shared/foundation/mood-hurt';
import { DEFAULT_TTS_CONFIG } from '../shared/voice/tts';
import type { SpeechTone } from '../shared/voice/speech-mood-tone';
import { CARD, herMood, readAloud, settings } from './helpers/mood-voice-runs';

const PAID = { ...DEFAULT_TTS_CONFIG, provider: 'bailian' as const, model: 'qwen-audio-3.1-tts-flash' };
// The hurt that holds her face cross until she is coaxed (I-263), on as in the run the user saw.
setHurtFeelings(true);
const soon = () => new Promise<void>(done => setImmediate(done));

/** She is cross with you, and the reply to what you say next has just been accepted. */
async function sulking(t: TestContext, follow = true) {
  const her = await herMood(t);
  her.turn('offense', { C: 4, N: 4, E: -2 }); her.turn('positive');
  const styles = new ReplySpeechStyles(), sent: { id: string; tone: SpeechTone; now?: boolean }[] = [];
  styles.followsFace = follow;
  styles.onTone = (_owner, id, tone, now) => sent.push({ id, tone, ...(now ? { now } : {}) });
  voiceFollowsFace(her.mood, styles);
  const begin = (id: string) => {
    her.mood.event({ type: 'chat', id });
    styles.begin(7, id, 'scope');
    const { context, primary } = her.mood.get().snapshot;
    assert.equal(primary, 'upset');
    assert.equal(freezeTurnSpeechStyle(styles, { owner: 7, replyId: id, scope: 'scope', config: PAID, persona: '', mood: { context, primary } }), true);
  };
  const coaxed = (id: string) => her.mood.event({ type: 'appraisal', id: `appraisal-${id}`, responseTo: id, context: 'positive', delta: { C: -20, N: -20, O: 20, E: 20 } });
  const sentence = (id: string) => (styles.withTone(7, id, 'scope', {}) as { tone?: SpeechTone }).tone;
  return { her, styles, sent, begin, coaxed, sentence };
}

test('the reading of your kind words lands before the first sound: that sentence already sounds the way she looks', async t => {
  const s = await sulking(t);
  s.begin('kind');
  const frozen = s.styles.resolveStyle(7, 'kind', 'scope');
  assert.equal(s.sent.at(-1)?.tone.say, 'upset');
  s.coaxed('kind'); await soon();
  const face = s.her.mood.get().snapshot.primary;
  assert.notEqual(face, 'upset', 'her face has moved');
  assert.deepEqual([s.sent.at(-1)?.tone.say, s.sent.at(-1)?.now], [face, true], 'said at once, by the label her face reads');
  assert.equal(s.sentence('kind')?.say, face);
  assert.notEqual(s.styles.resolveStyle(7, 'kind', 'scope').instruction, frozen.instruction, 'a paid voice not yet asked for takes it too');
  const count = s.sent.length;
  s.sentence('kind'); s.sentence('kind');
  assert.equal(s.sent.length, count, 'an unmoved mood says nothing again');
});

test('a mood moved by something else (a pat) is taken when the sentence is handed out', async t => {
  const s = await sulking(t);
  s.begin('pat');
  s.her.turn('positive', { C: -20, N: -20, O: 20, E: 20 }); // no reading of this reply
  await soon();
  assert.notEqual(s.sentence('pat')?.say, 'upset');
});

test('the switch off keeps the beat of pride; another reply and a line read whole are left alone', async t => {
  const off = await sulking(t, false);
  off.begin('kind'); off.coaxed('kind'); await soon();
  assert.equal(off.sentence('kind')?.say, 'upset');
  const s = await sulking(t);
  s.begin('old'); s.begin('new');
  s.her.turn('positive', { C: -20, N: -20, O: 20, E: 20 }); s.styles.follow('old');
  assert.equal(s.sent.filter(row => row.now).length, 0, 'the reply that is gone is not re-read');
  s.styles.begin(7, 'own-line', 'scope');
  completeReading(s.styles, s.her.mood, { owner: 7, replyId: 'own-line', scope: 'scope', characterId: CARD.id, mood: { context: 'offense', primary: 'upset' }, config: PAID, persona: '' });
  assert.equal(s.sentence('own-line')?.say, 'upset', 'a line with a mood of its own keeps it');
});

test('the wiring\'s own send tells the player to go on in the new tone', async t => {
  const her = await herMood(t);
  her.turn('offense', { C: 4, N: 4, E: -2 }); her.turn('positive');
  const rig = readAloud(her.mood, 'instrument'), id = 'song';
  t.after(() => rig.output.dispose());
  voiceFollowsFace(her.mood, rig.styles);
  her.mood.event({ type: 'chat', id });
  rig.styles.begin(7, id, 'scope');
  const { context, primary } = her.mood.get().snapshot;
  freezeTurnSpeechStyle(rig.styles, { owner: 7, replyId: id, scope: 'scope', config: PAID, persona: '', mood: { context, primary } });
  assert.equal(rig.output.tones.from(id), undefined);
  her.mood.event({ type: 'appraisal', id: 'appraisal-song', responseTo: id, context: 'positive', delta: { C: -20, N: -20, O: 20, E: 20 } });
  await soon();
  assert.equal(rig.output.tones.from(id)?.say, her.mood.get().snapshot.primary, 'the player takes this before the next sentence it makes (I-312 path)');
});

test('the app gives the follower her mood host and her voice (electron/wiring/mood-wiring.ts attachMood)', () => {
  assert.match(readFileSync(new URL('../electron/wiring/mood-wiring.ts', import.meta.url), 'utf8'), /^ {2}voiceFollowsFace\(companion\.mood, needs\.replySpeechStyles\);/m);
});
