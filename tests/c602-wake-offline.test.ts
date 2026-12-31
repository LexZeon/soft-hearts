// Codex T-1493/T-1496/T-1499 + DeepSeek review c602: the falling-asleep -> drowsy clamp under a blocker on the offline paths (switching
// characters, a long pause, a profile loaded at startup) is just as held back as the active one: wake words still work; ordinary drowsiness refuses them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { FatigueHost } from '../electron/mood/fatigue-host';
import { wakeWordsApply } from '../shared/mood/sleep-wake-words';

const channels = { D: 50, O: 50, E: 50, N: 50, C: 50 };
const active = { chat: false, tts: false, manualMotion: false };

function fixture() {
  let mono = 0, wall = 1_790_000_000_000;
  const clock = { monotonicMs: () => mono, wallMs: () => wall, localMinute: () => 900 };
  return { clock, step(ms: number) { mono += ms; wall += ms; } };
}

test('switching characters while falling asleep under a voice blocker still marks the held-back drowsy', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'soft-hearts-repro-wake-'));
  const c = fixture();
  try {
    await writeFile(path.join(dir, 'fatigue-state.json'), JSON.stringify({ version: 1,
      profiles: [{ characterId: 'gene', A: .95, F: .85, W: 0, phase: 'falling-asleep', wallMs: c.clock.wallMs() }] }));
    const host = new FatigueHost(dir, c.clock);
    await host.load();
    host.setBlockers(active);
    assert.equal(host.activate('gene', channels, channels).phase, 'falling-asleep');
    // A voice (her read-aloud, or another window's) is busy when we switch to another character and back.
    host.setBlockers({ ...active, tts: true });
    host.activate('other', channels, channels);
    const back = host.activate('gene', channels, channels);
    assert.equal(back.phase, 'drowsy', 'the offline advance clamped falling-asleep to drowsy under the blocker');
    const real = host.realPhase('gene');
    assert.equal(wakeWordsApply(real?.phase, real?.heldBack === true), true,
      `a wake word must still wake her held-back drowsy (heldBack=${String(real?.heldBack)})`);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('a long pause while falling asleep under a voice blocker still marks the held-back drowsy', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'soft-hearts-repro-wake-pause-'));
  const c = fixture();
  try {
    await writeFile(path.join(dir, 'fatigue-state.json'), JSON.stringify({ version: 1,
      profiles: [{ characterId: 'gene', A: .95, F: .85, W: 0, phase: 'falling-asleep', wallMs: c.clock.wallMs() }] }));
    const host = new FatigueHost(dir, c.clock);
    await host.load();
    host.setBlockers(active);
    assert.equal(host.activate('gene', channels, channels).phase, 'falling-asleep');
    host.setBlockers({ ...active, tts: true });
    c.step(120_000); // both clocks moved past maxActiveGapMs (60 s): update takes the offline pause branch
    const view = host.update('gene', channels, channels)!;
    assert.equal(view.phase, 'drowsy');
    const real = host.realPhase('gene');
    assert.equal(wakeWordsApply(real?.phase, real?.heldBack === true), true,
      `a wake word must still wake her held-back drowsy (heldBack=${String(real?.heldBack)})`);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('a profile loaded as falling-asleep under a voice blocker at startup is held-back drowsy', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'soft-hearts-wake-start-'));
  const c = fixture();
  try {
    await writeFile(path.join(dir, 'fatigue-state.json'), JSON.stringify({ version: 1,
      profiles: [{ characterId: 'gene', A: .95, F: .85, W: 0, phase: 'falling-asleep', wallMs: c.clock.wallMs() }] }));
    const host = new FatigueHost(dir, c.clock);
    await host.load();
    host.setBlockers({ ...active, tts: true });
    assert.equal(host.activate('gene', channels, channels).phase, 'drowsy');
    const real = host.realPhase('gene');
    assert.equal(wakeWordsApply(real?.phase, real?.heldBack === true), true);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('ordinary drowsiness (never falling asleep) still refuses wake words after the same switch', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'soft-hearts-wake-ordinary-'));
  const c = fixture();
  try {
    await writeFile(path.join(dir, 'fatigue-state.json'), JSON.stringify({ version: 1,
      profiles: [{ characterId: 'gene', A: .6, F: .5, W: 0, phase: 'drowsy', wallMs: c.clock.wallMs() }] }));
    const host = new FatigueHost(dir, c.clock);
    await host.load();
    host.setBlockers({ ...active, tts: true });
    host.activate('gene', channels, channels); host.activate('other', channels, channels);
    const back = host.activate('gene', channels, channels);
    const real = host.realPhase('gene');
    assert.equal(back.phase, 'drowsy');
    assert.equal(wakeWordsApply(real?.phase, real?.heldBack === true), false);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
