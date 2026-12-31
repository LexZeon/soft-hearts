import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMusicForEngine } from '../src/stage';
import { WindowMusic, type WindowMusicEnv } from '../src/unbound/window-mode/window-music';
import { samplesOf, structuredSong } from './helpers/music-fixtures';

const lib = await loadMusicForEngine();
const samples = samplesOf(structuredSong('pop', 77).pcm, { refreshHz: 60, seed: 7 });

function play(mode: 'auto' | 'brief' | 'until-after' | 'unrelated' | 'same-frame' | 'switch' | 'token' | 'aba' | 'lost' | 'refresh') {
  let react!: InstanceType<typeof lib.MusicReactStage>;
  const owners: string[] = [];
  const starts: number[] = [], faces: string[] = [];
  let owner = 'A', token = 'one', t = 0, sample = 0, cut = 0;
  const music = new WindowMusic({
    face: () => ({ setTint() {}, performPick(_pick, _when, tag) { faces.push(tag); owners.push(owner); } }), hasFace: () => true,
    told: () => { starts.push(t); }, now: () => t * 1000, wall: () => t * 1000,
  });
  music.load({ ...lib, MusicReactStage: class extends lib.MusicReactStage {
    constructor() { super(() => 0.1); react = this; }
  } });
  music.setSettings({ alwaysDance: false });
  music.setEnabled(true);
  const env: WindowMusicEnv = {
    view: null,
    shown: true, speaking: false, adjusting: false, behaviorBlocked: false, touched: false, manualHead: false, asleep: false,
  };
  for (let frame = 1; frame <= 60 * 33; frame++) {
    t = frame / 60;
    while (sample < samples.length && samples[sample]!.time - samples[0]!.time <= t) music.setSample(samples[sample++]!);
    if (!cut && react.getState().pending) {
      cut = frame;
      if (mode === 'unrelated') music.setSettings({ strength: 0.5 });
      else if (mode === 'brief' || mode === 'until-after' || mode === 'same-frame') music.setSettings({ alwaysDance: true });
    }
    if (cut && (mode === 'brief' || mode === 'until-after' || mode === 'same-frame') && frame === cut + (mode === 'same-frame' ? 0 : mode === 'brief' ? 30 : 90))
      music.setSettings({ alwaysDance: false });
    if (cut) {
      if (mode === 'switch') owner = 'B';
      if (mode === 'token') token = 'two';
      if (mode === 'aba') owner = frame - cut < 6 ? 'B' : 'A';
      if (mode === 'lost') owner = frame - cut < 6 ? '' : 'A';
    }
    if (!cut || mode !== 'auto') env.view = owner
      ? { expressions: true, characterId: owner, token, revision: frame } as WindowMusicEnv['view'] : null;
    music.frame(1 / 60, env);
  }
  const ledger = [...react.ledger];
  music.dispose();
  assert.ok(cut > 0, 'a reaction was waiting for its beat');
  return { cut: cut / 60, faces, owners, starts, ledger };
}

test('the queued music reaction starts normally, including across an unrelated strength change', () => {
  const ref = play('auto');
  assert.ok(ref.starts.some(t => t > ref.cut + 0.5 && t < ref.cut + 1.5));
  assert.ok(ref.faces.length >= 2);
  assert.deepEqual(play('unrelated').faces, ref.faces);
});

for (const mode of ['brief', 'same-frame', 'until-after'] as const) {
  test(`entering always-dance retires the queued choice even if auto returns: ${mode}`, () => {
    const out = play(mode);
    assert.equal(out.starts.length, 1, 'only the earlier reaction should reach the host');
    assert.equal(out.faces.length, 1, 'do not issue its old face command');
    assert.equal(out.ledger.filter(e => e.outcome === 'dropped').length, 1);
  });
}

test('an ordinary update does not cancel the next section reaction', () => {
  const out = play('refresh');
  assert.deepEqual(out.owners, ['A', 'A']);
  assert.deepEqual(out.starts, play('auto').starts);
});

for (const mode of ['switch', 'token', 'aba', 'lost'] as const) {
  test(`a pending section reaction cannot restart after the original scope ends: ${mode}`, () => {
    const out = play(mode);
    assert.deepEqual(out.owners, ['A'], JSON.stringify({ faces: out.faces, owners: out.owners, starts: out.starts }));
    assert.equal(out.starts.length, 1);
    assert.equal(out.ledger.filter(e => e.outcome === 'dropped').length, 1);
  });
}
