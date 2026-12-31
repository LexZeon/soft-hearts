import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMusicForEngine } from '../src/stage';
import { WindowMusic, type WindowMusicEnv } from '../src/unbound/window-mode/window-music';
import { samplesOf, structuredSong } from './helpers/music-fixtures';

const lib = await loadMusicForEngine();
const samples = samplesOf(structuredSong('pop', 77).pcm, { refreshHz: 60, seed: 7 });
type Case = 'stable' | 'switch' | 'before-frame' | 'return' | 'new-token' | 'waiting-beat' | 'stable-beat' | 'lose-view';

async function listen(mode: Case) {
  let frame = 0, asked = 0, sample = 0;
  let owner = 'A', token = 'one';
  const faces: string[] = [], moments: string[] = [], askedBy: string[] = [], learnedBy: string[] = [];
  let finish!: (answer: { id: string }) => void;
  const memory = {
    match: () => new Promise<{ id: string }>(resolve => { askedBy.push(owner); asked = frame; finish = resolve; }),
    learn: async () => { learnedBy.push(owner); },
  };
  const music = new WindowMusic({
    memory: () => memory, hasFace: () => true,
    face: () => ({ setTint() {}, performPick(_action, _timing, tag) {
      if (tag.startsWith('music-recognize-')) faces.push(owner + ':' + tag);
    } }),
    told: intent => { if (intent === 'recognize') moments.push(owner + ':' + frame); },
    now: () => 1000 * frame / 60, wall: () => 1000 * frame / 60,
  });
  music.load({ ...lib, MusicReactStage: class extends lib.MusicReactStage { constructor() { super(undefined, 6); } } });
  music.setSettings({ alwaysDance: false });
  music.setEnabled(true);
  const reply = mode === 'waiting-beat' || mode === 'stable-beat' ? 36 : 6;
  for (frame = 1; frame <= 60 * 16; frame++) {
    while (sample < samples.length && samples[sample]!.time - samples[0]!.time <= frame / 60) music.setSample(samples[sample++]!);
    if (asked) {
      const age = frame - asked;
      if (age === 1 && (mode === 'switch' || mode === 'return')) owner = 'B';
      if (age === 1 && mode === 'new-token') token = 'two';
      if (age === 1 && mode === 'lose-view') owner = '';
      if (age === 4 && (mode === 'return' || mode === 'lose-view')) owner = 'A';
      if (age === reply) {
        finish({ id: 'known-to-A' });
        await Promise.resolve();
        if (mode === 'before-frame') owner = 'B';
      }
      if (age === reply + 1 && mode === 'waiting-beat') owner = 'B';
    }
    const view = owner ? { characterId: owner, token, expressions: true, revision: frame } as WindowMusicEnv['view'] : null;
    music.frame(1 / 60, { view, shown: true, speaking: false, adjusting: false, behaviorBlocked: false, touched: false, manualHead: false, asleep: false });
  }
  music.dispose();
  assert.deepEqual(askedBy, ['A']);
  assert.deepEqual(learnedBy, [], 'the song did not end');
  return { mode, asked, reply: asked + reply, faces, moments };
}

for (const mode of ['stable', 'stable-beat', 'switch', 'before-frame', 'waiting-beat', 'return', 'new-token', 'lose-view'] as const) {
  test(`a song match belongs only to its requesting scope: ${mode}`, async () => {
    const result = await listen(mode);
    const expected = mode === 'stable' || mode === 'stable-beat' ? 1 : 0;
    assert.equal(result.moments.length, expected, JSON.stringify(result));
    assert.equal(result.faces.length, expected, JSON.stringify(result));
    if (mode === 'stable-beat') assert.ok(Number(result.moments[0]!.split(':')[1]) > result.reply);
  });
}
