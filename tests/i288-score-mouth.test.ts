// I-288 (docs/claude/2026-12-11-i288-score-mouth.md): in her instrument voice her mouth follows the score, note by note, instead of a vowel
// guessed from a square wave. The product's own path on one fake clock and sound device (tests/helpers/instrument-mouth-world.ts): the
// reading, the player's real start times, the speech-face cues, the mouth drawn 60 times a second. Cases: every note, rests and the end,
// a pause, a slow device, output latency, stop, a new reply, a change of instrument, a preview cut short, mouths with five, one or no
// shapes, and the cloud voices, which must stay exactly as they were.
import assert from 'node:assert/strict';
import test from 'node:test';
import { VOWEL_STRIDE, type SpeechFaceCue } from '../shared/voice/speech-face-cue';
import { SpeechFaceSender } from '../src/voice/face-timeline';
import { instrumentSegments } from '../src/voice/instrument/reply-voice';
import { SCORE_FRAME_MS, scoreVowels } from '../src/voice/instrument/score-mouth';
import { INSTRUMENTS, PSEUDO_VOWELS, type Instrument as InstrumentName, type SpokenNote } from '../src/voice/instrument/types';
import { UnboundMouth } from '../src/unbound/mouth';
import { instrumentConfig, instrumentMouthWorld, readNotes, speechOf, strongest, until, type DrawnFrame, type NoteRead } from './helpers/instrument-mouth-world';

const LINE = '你回来啦！今天过得怎么样？';
const LONG = '早上好呀，昨天晚上睡得好不好？外面下雨了，记得带伞哦。……I was waiting for you, really!';
type World = ReturnType<typeof instrumentMouthWorld>;
const misses = (reads: NoteRead[]) => reads.filter(read => !read.match).map(read => `${read.note.vowel}->${read.shown} at ${read.note.startSec.toFixed(2)} s`);
const between = (frames: readonly DrawnFrame[], from: number, to: number) => frames.filter(frame => frame.t >= from && frame.t <= to);
const widest = (frames: readonly DrawnFrame[]) => Math.max(0, ...frames.map(frame => frame.open));

/** Every note of the sentences against what her mouth showed, each sentence at the start the device really gave it. */
function readReply(world: World, parts: readonly string[], instrument: InstrumentName, tone: never | null = null, first = 0): NoteRead[] {
  const sounds = world.sounds().slice(first);
  return parts.flatMap((part, i) => readNotes(world.frames, speechOf(part, instrument, tone).notes, sounds[i].at));
}
async function drawUntilDone(world: World, reading: Promise<void>, most = 40): Promise<void> {
  let done = false; void reading.then(() => { done = true; });
  for (let i = 0; i < most && !done; i++) await world.draw(500);
  assert.ok(done, 'the reading played out');
}

test('the score as frames: one vowel or shut lips at every moment, the later attack owns an overlap, rests and the end are shut', () => {
  const note = (startSec: number, endSec: number, vowel: SpokenNote['vowel']): SpokenNote => ({ startSec, endSec, freq: 440, vowel, text: 'x' });
  const { stepMs, frames } = scoreVowels({ notes: [note(0.05, 0.3, 'a'), note(0.2, 0.4, 'o'), note(0.6, 0.678, 'i')], durationSec: 1 });
  assert.equal(stepMs, SCORE_FRAME_MS);
  const shown: string[] = [];
  for (let i = 0; i < frames.length; i += VOWEL_STRIDE) {
    const frame = frames.slice(i, i + VOWEL_STRIDE);
    assert.equal(frame.slice(0, 6).reduce((sum, value) => sum + value, 0), 1, 'exactly one thing at a time');
    assert.equal(frame[6], 1, 'the score is certain');
    shown.push(frame[5] ? '-' : PSEUDO_VOWELS[frame.indexOf(1)]);
  }
  assert.equal(shown.length * stepMs, 1000, 'the whole sound is covered');
  assert.equal(shown.join(''), '-'.repeat(5) + 'a'.repeat(15) + 'o'.repeat(20) + '-'.repeat(20) + 'i'.repeat(8) + '-'.repeat(32));
  assert.deepEqual(scoreVowels({ notes: [], durationSec: 0.03 }).frames.length, 3 * VOWEL_STRIDE, 'a silent sentence is shut lips, not a gap');
});

for (const instrument of INSTRUMENTS) {
  test(`${instrument}: every note's vowel is on her lips, calm, happy and sad, whatever the text; the reader's guess was not`, async t => {
    for (const [text, tone] of [[LINE, null], [LONG, null], [LONG, { rate: 1, pitch: 1 }], [LONG, { rate: -1, pitch: -1 }]] as const) {
      const world = instrumentMouthWorld(t, { instrument }), parts = instrumentSegments(text);
      await drawUntilDone(world, world.reply('r1', parts, tone));
      const reads = readReply(world, parts, instrument, tone as never);
      assert.ok(reads.length >= 11);
      assert.deepEqual(misses(reads), [], `${text.slice(0, 4)} ${JSON.stringify(tone)}`);
      assert.ok(Math.min(...reads.map(read => read.open)) > 0.2, 'and her mouth is open on each of them');
      assert.deepEqual(world.errors, []);
    }
    const guessed = instrumentMouthWorld(t, { instrument, guess: true }), parts = instrumentSegments(LINE);
    await drawUntilDone(guessed, guessed.reply('r1', parts));
    const hits = readReply(guessed, parts, instrument).filter(read => read.match).length;
    console.log(`${instrument}: the reader's guess ${hits}/11, the score 11/11`);
    assert.ok(hits <= 8, `without the score the reader names only some (${hits}/11): this test can tell the two apart`);
  });
}

test('30 frames a second, and a Bluetooth headset 200 ms late: still every note, at the moment it is heard', async t => {
  for (const options of [{ fps: 30 }, { latency: 0.2 }, { fps: 30, latency: 0.2, instrument: 'square' as const }]) {
    const world = instrumentMouthWorld(t, { instrument: 'ocarina', ...options }), parts = instrumentSegments(LONG);
    await drawUntilDone(world, world.reply('r1', parts));
    assert.deepEqual(misses(readReply(world, parts, options.instrument ?? 'ocarina')), [], JSON.stringify(options));
  }
});

test('a rest and the end of a sentence shut her mouth', async t => {
  for (const instrument of INSTRUMENTS) {
    const world = instrumentMouthWorld(t, { instrument }), parts = ['早上好呀，昨天晚上睡得好不好？', '我在等你。'];
    await drawUntilDone(world, world.reply('r1', parts));
    const sounds = world.sounds();
    for (const [i, part] of parts.entries()) {
      const { notes, durationSec } = speechOf(part, instrument), at = sounds[i].at;
      let rests = 0;
      notes.forEach((note, n) => {
        const next = notes[n + 1]?.startSec ?? durationSec;
        if (next - note.endSec < 0.17) return;
        rests++;
        // 150 ms for the lips to close, and they may open 60 ms early for the next note.
        const rest = between(world.frames, at + note.endSec * 1000 + 150, at + next * 1000 - 60);
        assert.ok(widest(rest) < 0.06, `${instrument} rest after note ${n}: ${widest(rest).toFixed(3)}`);
      });
      assert.ok(rests >= 1);
    }
    await world.draw(400);
    assert.equal(world.frames.at(-1)!.open, 0);
  }
});

test('a feed pause in mid-sentence: her mouth shuts with the sound, and the rest of the score comes back on the sound\'s new time', async t => {
  const world = instrumentMouthWorld(t, { instrument: 'ocarina' }), parts = instrumentSegments(LONG).slice(0, 2);
  const reading = world.reply('r1', parts);
  await world.draw(900);
  const start = world.sounds()[0].at, cut = world.now() + 40; // the player's fade
  world.output.pause();
  await world.draw(3_000);
  assert.ok(widest(between(world.frames, cut + 400, world.now())) < 0.01, 'nothing is mouthed while the reading is held');
  world.output.resume();
  await drawUntilDone(world, reading);
  const again = world.sounds().find(sound => sound.offset > 0)!;
  assert.ok(again, 'the held sentence continued from where it was cut');
  const moved = again.at - (start + again.offset * 1000), { notes } = speechOf(parts[0], 'ocarina');
  assert.ok(moved > 2_900);
  const later = notes.filter(note => note.startSec > again.offset + 0.05);
  assert.ok(later.length >= 4);
  assert.deepEqual(misses(readNotes(world.frames, later, start + moved)), [], 'the notes after the cut, on the moved time');
  assert.deepEqual(misses(readNotes(world.frames, speechOf(parts[1], 'ocarina').notes, world.sounds().at(-1)!.at)), [], 'and the next sentence');
});

test('a sound device that opens late: the score waits for the sound, it never runs ahead of it', async t => {
  const world = instrumentMouthWorld(t, { instrument: 'square', deviceMs: 1_800 }), parts = instrumentSegments(LINE);
  const reading = world.reply('r1', parts);
  await world.draw(1_700);
  assert.equal(widest(world.frames), 0, 'the sound was made long ago, but nothing is heard yet');
  await drawUntilDone(world, reading);
  assert.ok(world.sounds()[0].at > 2_700);
  assert.deepEqual(misses(readReply(world, parts, 'square')), []);
});

test('stopped in mid-sentence: what was still to come never moves her mouth again, and the next reading is followed from its first note', async t => {
  const world = instrumentMouthWorld(t, { instrument: 'ocarina' }), parts = instrumentSegments(LONG);
  void world.reply('r1', parts);
  await world.draw(700);
  assert.ok(widest(world.frames) > 0.3);
  world.output.stop('stop');
  const stopped = world.now();
  await world.draw(3_000);
  const after = between(world.frames, stopped, world.now());
  assert.ok(after.every((frame, i) => i === 0 || frame.open <= after[i - 1].open), 'her lips only close: no last flap');
  assert.ok(widest(between(after, stopped + 250, world.now())) < 0.01, 'the old score is gone');
  // Another character's instrument (a new reply, frozen with it): her notes, not the old ones.
  Object.assign(world.config, instrumentConfig('square'));
  const before = world.sounds().length, next = instrumentSegments(LINE);
  await drawUntilDone(world, world.reply('r2', next));
  assert.deepEqual(misses(readReply(world, next, 'square', null, before)), []);
});

test('a new reply takes over while the old one sounds: only the new score moves her mouth', async t => {
  const world = instrumentMouthWorld(t, { instrument: 'hum' }), next = instrumentSegments(LINE);
  void world.reply('r1', instrumentSegments(LONG));
  await world.draw(900);
  const before = world.sounds().length;
  await drawUntilDone(world, world.reply('r2', next));
  assert.deepEqual(misses(readReply(world, next, 'hum', null, before)), []);
});

test('a late end of an old sound leaves the new one alone: a stop with a key only ends the turn it names', async t => {
  const world = instrumentMouthWorld(t, { instrument: 'ocarina' }), parts = instrumentSegments(LINE);
  const reading = world.reply('r2', parts);
  await world.draw(400);
  world.hear({ kind: 'stop', key: 'preview:old#0' });
  world.hear({ kind: 'stop', key: 'r1#0' });
  world.hear({ kind: 'stop', key: '' } as never); // malformed: ignored, never read as "everything"
  await drawUntilDone(world, reading);
  assert.deepEqual(misses(readReply(world, parts, 'ocarina')), []);
});

test('a preview cut short takes its score along: the system voice tried next moves her lips on its own beat', async t => {
  const world = instrumentMouthWorld(t, { instrument: 'ocarina' });
  void world.output.preview(LONG).catch(() => {});
  await until(() => world.cues.length > 0);
  await world.draw(900);
  assert.ok(widest(world.frames) > 0.3, 'her mouth moves during a preview');
  world.output.stop('stop');
  const cue = world.cues.at(-1)!.cue;
  assert.ok(cue.kind === 'stop' && cue.key?.startsWith('preview:'), 'it ends by its own key: a reply heard in another window is not touched');
  await world.draw(700);
  assert.equal(world.frames.at(-1)!.open, 0);
  // A voice that sends no data: without the stop, the old loudness would cover this moment and hold or move her lips.
  world.mouth.speaking(true);
  const from = world.frames.length;
  await world.draw(1_200);
  assert.ok(world.frames.slice(from + 1).every(frame => frame.source === 'beat'), 'the beat, not what is left of the preview');
});

test('whatever the mouth has: five shapes, only an open mouth, or none at all', async t => {
  const parts = instrumentSegments(LINE);
  const five = instrumentMouthWorld(t, { instrument: 'square' });
  await drawUntilDone(five, five.reply('r1', parts));
  for (let v = 0; v < 5; v++) if (readReply(five, parts, 'square').some(read => read.note.vowel === PSEUDO_VOWELS[v])) assert.ok(Math.max(...five.frames.map(frame => frame.morphs[v])) > 0.2, `${PSEUDO_VOWELS[v]} moves`);
  const one = instrumentMouthWorld(t, { instrument: 'square', has: ['a'] });
  await drawUntilDone(one, one.reply('r1', parts));
  assert.ok(readReply(one, parts, 'square').every(read => read.open > 0.1), 'one open mouth still opens on every note');
  assert.ok(Math.max(...one.frames.map(frame => frame.morphs[0])) > 0.3);
  assert.ok(one.frames.every(frame => frame.morphs.slice(1).every(value => value === 0)), 'nothing else is written');
  // No mouth shape at all: no mouth is made (a half-made one would write into some other morph), and the same cues change nothing.
  assert.equal(UnboundMouth.forMesh({ morphTargetInfluences: [0, 0], morphTargetDictionary: { blink: 0, smile: 1 } } as never), null);
});

/** A cloud sentence as PCM16 (a plain 220 Hz tone with a gap), in the host's chunks. */
function cloudChunks(): { data: string; samples: Float32Array }[] {
  const rate = 24_000, chunks: { data: string; samples: Float32Array }[] = [];
  for (let c = 0; c < 4; c++) {
    const pcm = Buffer.alloc(rate / 2 * 2), samples = new Float32Array(rate / 2);
    for (let i = 0; i < samples.length; i++) {
      const at = (c * samples.length + i) / rate, value = Math.round((at % 0.7 < 0.5 ? Math.sin(2 * Math.PI * 220 * at) + 0.5 * Math.sin(2 * Math.PI * 880 * at) : 0) * 9000);
      pcm.writeInt16LE(value, i * 2); samples[i] = value / 32768;
    }
    chunks.push({ data: pcm.toString('base64'), samples });
  }
  return chunks;
}

test('the cloud voices are as they were: read by the vowel reader, stopped without a key (an audition by its own key), and never given a score', async t => {
  const world = instrumentMouthWorld(t, { provider: 'bailian' }), chunks = cloudChunks();
  const reading = world.reply('r1', ['你回来啦！']);
  await until(() => world.requests.length > 0);
  for (const chunk of chunks) world.deliver({ id: world.requests[0].id, type: 'audio', data: chunk.data, format: 'pcm_s16le', sampleRate: 24000, channels: 1 });
  await world.draw(300);
  world.deliver({ id: world.requests[0].id, type: 'done', firstAudioMs: 10, audioBytes: 96_000 });
  await drawUntilDone(world, reading);
  const sent = world.cues.map(item => item.cue).filter(cue => cue.kind === 'levels' || cue.kind === 'vowels');
  assert.ok(sent.some(cue => cue.kind === 'vowels') && sent.some(cue => cue.kind === 'levels'));
  // What the reader alone says about the same chunks at the same times, the way this code did it before I-288.
  const alone: SpeechFaceCue[] = [], at = world.cues[0].at, reader = new SpeechFaceSender({ now: () => at, emit: cue => alone.push(cue), timers: () => world.timers });
  const levels = sent.filter(cue => cue.kind === 'levels');
  chunks.forEach((chunk, i) => reader.chunk(`bailian|${(world as never as { voiceId?: string }).voiceId ?? ''}`, 'r1#0', { aheadMs: levels[i].aheadMs, stepMs: levels[i].stepMs, levels: levels[i].levels, pcm: chunk.samples, sampleRate: 24000 }));
  reader.end();
  const frames = (cues: SpeechFaceCue[]) => cues.flatMap(cue => cue.kind === 'vowels' ? cue.frames : []);
  assert.deepEqual(frames(sent as SpeechFaceCue[]), frames(alone), 'the same frames, number for number');
  assert.ok(sent.every(cue => cue.kind !== 'vowels' || cue.stepMs !== SCORE_FRAME_MS));
  // Cut: an ordinary stop for a reply; a cloud preview still sends none.
  void world.reply('r3', ['还在吗？']);
  await until(() => world.requests.length > 1);
  const beforeReply = world.cues.length;
  world.output.stop('stop');
  assert.deepEqual(world.cues.slice(beforeReply).map(item => item.cue), [{ kind: 'stop' }], 'a reply is cut by one unkeyed stop');
  const before = world.cues.length;
  void world.output.preview('你好。').catch(() => {});
  await until(() => world.requests.length > 2);
  world.output.stop('stop');
  // c602: a cloud audition is ended by its own key (never an unkeyed stop: that would be taken for a reading's), so its levels are forgotten and the lips close.
  const added = world.cues.slice(before).map(item => item.cue);
  assert.equal(added.length, 1, 'one stop for the stopped audition');
  assert.ok(added[0]!.kind === 'stop' && typeof added[0]!.key === 'string' && added[0]!.key.startsWith('preview:'), 'keyed by the audition');
});

test('the colour her mouth shows is the note\'s, not just any opening: the strongest shape changes from note to note', async t => {
  const world = instrumentMouthWorld(t, { instrument: 'hum' }), parts = instrumentSegments(LONG);
  await drawUntilDone(world, world.reply('r1', parts));
  const seen = new Set(world.frames.map(strongest));
  for (const vowel of PSEUDO_VOWELS) assert.ok(seen.has(vowel), vowel);
});
