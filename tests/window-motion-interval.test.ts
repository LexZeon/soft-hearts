import assert from 'node:assert/strict';
import test from 'node:test';
import { Bone, PerspectiveCamera, Scene, Skeleton, SkinnedMesh } from 'three';
import { acceptStageFrame } from '../src/stage/frame-clock';
import { WindowStageTools, type WindowToolsFrame } from '../src/unbound/window-mode/window-stage-tools';
import { buildStageJournalEntry } from '../shared/stage/journal-entries';

const surface = { hostVisible: true, documentHidden: false, width: 640, height: 896 };

function reportAfter(gapMs: number) {
  const bone = new Bone(), mesh = new SkinnedMesh();
  bone.name = '頭'; // ui-zh-ok: synthetic MMD bone name
  mesh.add(bone);
  mesh.bind(new Skeleton([bone]));
  const reports: { kind: string; fps: number | null; frameMs: number | null }[] = [];
  const tools = new WindowStageTools(new Scene(), null, null as never, value => {
    const entry = buildStageJournalEntry('motion', { ...value }, 'test');
    assert.ok(entry?.type === 'motion');
    reports.push({ kind: entry.kind, fps: entry.fps, frameMs: entry.frameMs });
  }, () => false);
  let previous = 0, due = 0;
  for (const now of [100, 120, 120 + gapMs]) {
    const frame = acceptStageFrame(previous, now, 60, surface, due);
    assert.ok(frame.render);
    previous = frame.previous;
    due = frame.due;
    if (now > 120) bone.rotation.x = Math.PI / 6;
    const sample = {
      mesh, camera: new PerspectiveCamera(), height: 1, physicsBones: [0],
      gl: { isContextLost: () => true } as WebGL2RenderingContext, canvas: {} as HTMLCanvasElement,
      env: {} as WindowToolsFrame['env'], props: () => [],
      playing: { chat: false, action: false, body: false, herLife: false, transition: false },
      // Simulate the former caller too. A value based on bounded animation time must not win.
      fps: Math.round(1 / frame.delta), frameMs: frame.physicsDelta * 1000,
    };
    tools.afterRender(sample);
  }
  assert.deepEqual(reports.map(r => r.kind).sort(), ['guard', 'physics']);
  return reports;
}

test('companion motion reports use the accepted frame interval, even when the animation step stops growing', () => {
  for (const [gap, fps] of [[20, 50], [100, 10], [200, 5], [467, 2], [1000, 1], [2000, 1], [10000, null]] as const) {
    for (const row of reportAfter(gap)) {
      assert.equal(row.frameMs, gap);
      assert.equal(row.fps, fps, row.kind + ' after ' + gap + ' ms');
    }
  }
});
