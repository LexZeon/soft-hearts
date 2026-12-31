// Lines of one turn that are written in different places must not deny each other (docs/claude/2026-12-25-night-prompt.md): how sleepy she
// is comes from her state line, the perception line's tail and the watching block; whether she can see a video from the perception line and
// the "what to turn on" line. The real mood host, its real sleep model and the real lines; no Claude.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MoodHost } from '../electron/mood/mood';
import { DEFAULT_MOOD_PARAMETERS } from '../shared/foundation/mood';
import type { FatiguePhase } from '../shared/mood/fatigue';
import { createTurnAwareness } from '../electron/brain/turn-awareness-host';
import { LastReplyReading } from '../electron/voice/last-reply-reading';
import { CANNOT_PERCEIVE_MEDIA_LINE } from '../shared/brain/turn-awareness';
import { SCREEN_OFF_ASKED_LINE, perceptionTurnLine } from '../shared/brain/perception-rule';
import { createWatchBeside } from '../electron/wiring/watch-together-wiring';
import { besideTurn } from '../electron/senses/listen-together/beside';
import { setWatchTogetherOn } from '../shared/behaviors/watch-together/knobs';
import { companionMemoryBlock } from '../electron/brain/conversation-context';
import { timeMarker } from '../electron/brain/long-chat/history';
import { todayLine } from '../shared/memory/relationship';

const T0 = Date.UTC(2026, 11, 25, 18, 0, 0);
async function withHost(seed: { A: number; F: number; W: number; phase: FatiguePhase }, run: (host: MoodHost, clock: { now: number }) => void) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-one-truth-')), clock = { now: T0 };
  await writeFile(path.join(directory, 'fatigue-state.json'), JSON.stringify({ version: 1, profiles: [{ characterId: 'gene', ...seed, wallMs: T0 }] }));
  const host = new MoodHost(directory, () => {}, () => clock.now, { fatigueClock: { monotonicMs: () => clock.now - T0 + 1_000_000, wallMs: () => clock.now, localMinute: () => 1_200 } });
  try { await host.load(); host.activate('gene', structuredClone(DEFAULT_MOOD_PARAMETERS)); host.setExpressions(true); run(host, clock); }
  finally { await host.flush().catch(() => {}); await rm(directory, { recursive: true, force: true }); }
}
const DENIES = /你不困|困意：清醒/u;
/** The end of the perception line as electron/main.ts wires it. */
const awareOf = (host: MoodHost, text = '早呀') => createTurnAwareness({ mood: () => host, characterId: () => 'gene', reading: new LastReplyReading(), now: () => T0 })
  .line({ text, listening: false, screenSharing: false, scope: 's1' });

test('woken before she slept enough: the turn that says she is groggy does not also say she is not sleepy', async () => {
  await withHost({ A: 0.9, F: 0.86, W: 0, phase: 'asleep' }, (host, clock) => {
    assert.equal(host.wakeByWords('gene', 'm1'), true);
    assert.match(host.chatContext(), /没睡够、还有点迷糊/u);
    const line = awareOf(host);
    assert.doesNotMatch(line, DENIES); assert.match(line, /你现在的困意：刚被叫醒，没睡够，还有点迷糊。/u);
    clock.now += 4 * 60_000; // no longer "just woken": both go by the phase again
    assert.doesNotMatch(host.chatContext(), /迷糊/u); assert.doesNotMatch(awareOf(host), /迷糊/u);
  });
  // Woken after a full rest there is nothing to be groggy about: awake, as before.
  await withHost({ A: 0.2, F: 0.5, W: 0, phase: 'asleep' }, host => { assert.equal(host.wakeByWords('gene', 'm1'), true); assert.match(awareOf(host), /困意：清醒/u); });
});

test('watching together: the block says she is sleepy only when the turn does not say she is wide awake', async () => {
  const read = (host: MoodHost): string => {
    const beside = createWatchBeside({ mood: () => host.get(), note: () => null, characterId: () => 'gene', entries: () => null, now: () => T0 });
    return besideTurn(beside.port()!, { character: 'gene', now: T0, watching: true, talking: false, text: '嗯', playing: true, words: true, gist: null, heard: '海边的灯灭了。' });
  };
  const SLEEPY = /你有点困|你犯困/u;
  setWatchTogetherOn(true);
  try {
    // The user keeps talking to her: that holds her awake (W) while the day has made her tired (A).
    await withHost({ A: 0.5, F: 0.37, W: 0.3, phase: 'awake' }, host => {
      assert.match(awareOf(host), DENIES); assert.doesNotMatch(read(host), SLEEPY);
    });
    await withHost({ A: 0.6, F: 0.5, W: 0, phase: 'light-drowsy' }, host => {
      assert.doesNotMatch(awareOf(host), DENIES); assert.match(read(host), SLEEPY);
    });
  } finally { setWatchTogetherOn(null); }
});

test('screen sharing off: nobody is told that asking her to look would be enough', () => {
  const text = '你看看这个视频怎么样', off = { screen: false, camera: 'off' as const, attached: { screen: false, camera: false } };
  assert.ok(perceptionTurnLine({ ...off, asked: 'screen' }).includes(SCREEN_OFF_ASKED_LINE), 'asked, and there is no picture');
  const line = createTurnAwareness({ mood: () => null, characterId: () => 'gene', reading: new LastReplyReading(), now: () => T0 }).line({ text, listening: false, screenSharing: false, scope: 's1' });
  assert.equal(line, CANNOT_PERCEIVE_MEDIA_LINE);
  assert.doesNotMatch(line, /或叫你看/u); assert.match(line, /开屏幕共享/u);
});

test('a recalled conversation carries this computer\'s date, the one the date line and the chat window use', () => {
  const before = process.env.TZ;
  process.env.TZ = 'America/Los_Angeles';
  try {
    const said = new Date(2026, 11, 24, 20, 5).getTime(); // eight in the evening here, already the 25th in UTC
    assert.ok(new Date(said).getUTCDate() === 25 && todayLine(said).includes('12 月 24 日') && timeMarker(said) === '【12月24日 20:05】', 'the zone took hold');
    const block = companionMemoryBlock([{ title: '晚饭', createdAt: said, excerpt: '用户：吃了面。' }]);
    assert.doesNotMatch(block, /12-25|T\d\d:|\d\dZ/u, 'not a day ahead of today');
    assert.ok(block.includes('"createdAt":"2026-12-24 20:05"'), block);
  } finally { if (before === undefined) delete process.env.TZ; else process.env.TZ = before; }
});
