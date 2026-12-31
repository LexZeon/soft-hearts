import assert from 'node:assert/strict';
import test from 'node:test';
import { LidReader } from '../src/stage/deform/eyes/eyes-lids';
import { EyesDrive } from '../src/stage/deform/eyes/eyes-drive';
import type { PartSource } from '../src/stage/deform/parts/types';

function source(morphNames: string[], weights: number[]): PartSource {
  return { meshes: [{ morphNames, mesh: { morphTargetInfluences: weights } }], bones: [], bone: () => -1 } as unknown as PartSource;
}

// primary: the first-named shape is the one driven; otherwise only the second alias of the same side is.
function trace(side: 0 | 1, primary = false, fps = 60) {
  const weights = [0, 0];
  const names = side === 0 ? ['wink_l', 'Fcl_EYE_Close_L'] : ['wink_r', 'Fcl_EYE_Close_R'];
  const reader = new LidReader(source(names, weights));
  const drive = new EyesDrive();
  const frames = [];
  for (let i = -fps; i <= fps; i++) {
    const t = i / fps;
    const lid = Math.min(1, Math.max(0, (t - .2) * 5), Math.max(0, (.8 - t) * 5));
    weights[primary ? 0 : 1] = lid;
    const open = reader.read();
    const yaw = .055 * Math.sin(2 * Math.PI * (t - .5));
    drive.step({ dt: 1 / fps, gaze: [[0, yaw, 0], [0, yaw, 0]], open, sad: .6, surprise: .7 },
      { amount: .5, lag: 1, shiver: 1, pupil: 1 },
      { carried: [1, 1], highlightRadius: [.27, .27], irisRadius: [.3, .3] }, [.012, .012]);
    if (i >= 0) frames.push({ t, lid, open, yaw, eyes: [0, 1].map(e => ({
      swing: drive.shown.swing[e][1], dx: drive.shown.swing[e][1] * .27 + drive.shown.shiver[e][0],
      dy: drive.shown.shiver[e][1], shrink: drive.shown.shrink[e],
    })) });
  }
  return frames;
}

test('a second same-side wink shape tracks the first at closing, reversal and reopening without changing the other eye', () => {
  for (const side of [0, 1] as const) for (const fps of [30, 60, 144]) {
    const second = trace(side, false, fps), first = trace(side, true, fps);
    const mid = fps / 2;
    assert.equal(second[mid].open[side], 0, 'the eye reads closed when only the second alias is driven');
    assert.ok(Math.abs(second[mid].eyes[1 - side].swing) > .001);
    assert.deepEqual(second, first);
    second.forEach(frame => { if (frame.lid >= .85) assert.ok(Object.values(frame.eyes[side]).every(v => v === 0)); });
  }
});

test('same-side weights use max, including normalization collisions, and the shared blink reads its largest alias too', () => {
  const weights = [.6, .5, .2, .3, .9];
  const reader = new LidReader(source(['wink_l', 'Wink.L', 'blink', 'eyesclosed', 'unknown'], weights));
  assert.deepEqual(reader.read(), [.4, .7]);
  weights[0] = NaN;
  assert.deepEqual(reader.read(), [.5, .7]);
});
