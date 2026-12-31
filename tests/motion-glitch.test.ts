/**
 * 动作跳变记录 (on her own model; tests never use it). The companion window's stage reports a guard catch
 * or a physics kick (src/stage/motion-glitch.ts); the host journals it while 体验记录 is on, through the journal's whitelist
 * (shared/memory/journal.ts `motion`). These tests hold: what a line carries (and nothing else), the rate limit, the physics kick rule,
 * and the real stage reporting a real catch with what she was doing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Bone, Quaternion, Vector3 } from 'three';
import { buildJournalEntry, describeJournalEntry } from '../shared/memory/journal';
import { MOTION_GLITCH_REPEAT_MS, MotionGlitchWatch, PHYSICS_KICK_DEG, type MotionGlitchReport } from '../src/stage/motion-glitch';
import { AppJournal } from '../electron/memory/journal/app-journal';

const state = (jumps: number, property: string, size: number, resets = 0) => ({ active: 1, maxAngleDeg: 0, maxPosition: 0, maxMorph: 0, jumps, lastJump: { property, size },
  resets, lastReset: 'x', baseTrusted: true, properties: 10 });

test('a line: the bone or morph, how far, what she was doing, the frame; refused if anything is outside the whitelist', () => {
  const at = Date.UTC(2026, 10, 3, 20, 0, 0);
  const entry = buildJournalEntry({ type: 'motion', characterId: 'mira_1', kind: 'physics', part: 'bone', name: '左胸', size: 14.8392, activities: ['chat-gesture', 'speaking'],
    fps: 60, frameMs: 16.71, text: '秘密', message: '我今天很难过' }, at)!;
  assert.deepEqual({ ...entry, time: undefined }, { v: 1, at, time: undefined, type: 'motion', characterId: 'mira_1', kind: 'physics', part: 'bone', name: '左胸', size: 14.84,
    activities: ['chat-gesture', 'speaking'], fps: 60, frameMs: 16.7, reason: '物理骨骼一帧里跳了一下' });
  assert.ok(!JSON.stringify(entry).includes('秘密') && !JSON.stringify(entry).includes('难过'), 'unknown fields never reach the line');
  assert.equal(describeJournalEntry(entry, (s, ...v) => s.replace(/\{(\d)\}/g, (_, i) => String(v[Number(i)]))).slice(6), '物理骨骼一帧里跳了一下：左胸 14.8°（说话手势、说话）');
  for (const bad of [{ name: 'C:\\Users\\x\\model.pmx' }, { name: '../secret' }, { name: 'x'.repeat(41) }, { activities: ['chat'] }, { kind: 'teleport' }, { size: -1 }, { part: 'mesh' }])
    assert.equal(buildJournalEntry({ type: 'motion', characterId: 'mira_1', kind: 'guard', part: 'bone', name: '右手首', size: 3, activities: [], fps: 60, frameMs: 16, ...bad }, at), null, JSON.stringify(bad));
});

test('the host passes on only the report fields, while the switch is on', () => {
  const lines: unknown[] = [];
  const journal = Object.create(AppJournal.prototype) as AppJournal;
  (journal as unknown as { writer: { record(input: unknown): unknown } }).writer = { record: input => { lines.push(input); return buildJournalEntry(input, 1); } };
  assert.equal(journal.motionGlitch({ kind: 'guard', part: 'bone', name: '右手首', size: 3.1, activities: ['idle'], fps: 30, frameMs: 33, chat: '你好' }, 'gene'), true);
  assert.equal(journal.motionGlitch({ kind: 'guard', part: 'bone', name: '右手首', size: 3.1, activities: ['idle'], fps: 30, frameMs: 33 }, null), false, 'no character, no line');
  assert.ok(!JSON.stringify(lines).includes('你好'));
});

test('the watch: one line per new guard catch, per bone at most every couple of seconds; a morph by its name', () => {
  let now = 0;
  const lines: MotionGlitchReport[] = [], watch = new MotionGlitchWatch(line => lines.push(line), () => now);
  const mesh = { morphTargetDictionary: { 笑い: 89 } } as never, idle = () => ['idle' as const];
  watch.guard(mesh, state(0, '.bones[右手首].quaternion', 0), idle, 60, 16.7);
  watch.guard(mesh, state(1, '.bones[右手首].quaternion', 3.15), idle, 60, 16.7);
  now = 100; watch.guard(mesh, state(2, '.bones[右手首].quaternion', 4.6), idle, 60, 16.7);
  now = 200; watch.guard(mesh, state(3, '.morphTargetInfluences[89]', 0.24), idle, 60, 16.7);
  now = MOTION_GLITCH_REPEAT_MS + 150; watch.guard(mesh, state(4, '.bones[右手首].quaternion', 2.3), idle, 60, 16.7);
  watch.guard(mesh, state(0, '.bones[右手首].quaternion', 9, 1), idle, 60, 16.7); // a reset guard starts over: not a catch
  assert.deepEqual(lines.map(l => [l.kind, l.part, l.name, l.size]), [['guard', 'bone', '右手首', 3.15], ['guard', 'morph', '笑い', 0.24], ['guard', 'bone', '右手首', 2.3]]);
});

test('the watch: a physics bone that kicks within one frame is a line; one that swings smoothly is not', () => {
  const lines: MotionGlitchReport[] = [], watch = new MotionGlitchWatch(line => lines.push(line), () => 0);
  const root = new Bone(), chest = new Bone(); chest.name = '左胸'; root.add(chest);
  const mesh = { skeleton: { bones: [root, chest] } } as never, idle = () => ['chat-gesture' as const];
  const axis = new Vector3(1, 0, 0);
  for (let i = 0; i < 120; i++) { chest.quaternion.setFromAxisAngle(axis, 0.3 * Math.sin(i / 10)); root.updateMatrixWorld(true); watch.physics(mesh, [1], idle, 60, 16.7); }
  assert.equal(lines.length, 0, 'a smooth swing');
  chest.quaternion.multiply(new Quaternion().setFromAxisAngle(axis, (PHYSICS_KICK_DEG + 5) / 180 * Math.PI)); root.updateMatrixWorld(true);
  watch.physics(mesh, [1], idle, 60, 16.7);
  assert.equal(lines.length, 1); assert.equal(lines[0].kind, 'physics'); assert.equal(lines[0].name, '左胸'); assert.ok(lines[0].size >= PHYSICS_KICK_DEG);
  assert.deepEqual(lines[0].activities, ['chat-gesture']);
});

// Codex T-928 (12-14 evening): the window hung for 10 s (GPU process restarted) and the journal said head 150°, neck 81° — the last
// 100 ms step scaled up 100 times, on a pose that never moved. A stall has no velocity to carry; the frame's own turn is what counts.
test('after a stall a pose that did not move is quiet; a real snap across the stall or just after it is still reported', async () => {
  const { Skeleton, SkinnedMesh } = await import('three');
  const { MOTION_GLITCH_STALL_MS } = await import('../src/stage/motion-glitch');
  const measure = (gapMs: number, across: number, after = 0) => {
    const neck = new Bone(), head = new Bone(), mesh = new SkinnedMesh();
    neck.name = 'neck'; head.name = 'head'; neck.add(head);
    mesh.skeleton = new Skeleton([neck, head]);
    const reports: [string, number][] = [];
    let now = 0;
    const watch = new MotionGlitchWatch(r => reports.push([r.name, Math.round(r.size)]), () => (now += 5_000));
    const sample = (ms: number) => watch.physics(mesh, [0, 1], () => [], 10, ms);
    sample(100);
    neck.rotation.y = 0.81 * Math.PI / 180; head.rotation.y = 0.69 * Math.PI / 180;
    sample(100);
    head.rotation.y += across * Math.PI / 180;
    sample(gapMs);
    if (after) { head.rotation.y += after * Math.PI / 180; sample(100); }
    return reports;
  };
  assert.deepEqual(measure(10_000, 0), [], 'a 10 s stall on a still pose is not a 150° jump');
  assert.deepEqual(measure(MOTION_GLITCH_STALL_MS, 0), [], 'the stall threshold itself counts as a stall');
  assert.deepEqual(measure(10_000, 18), [['head', 18]], 'a real 18° snap across the stall is reported at its own size');
  assert.deepEqual(measure(10_000, 0, 18), [['head', 18]], 'a real 18° snap on the frame after the stall is reported');
  assert.deepEqual(measure(10_000, 0, 1.5), [], 'moving on at an ordinary pace after the stall is quiet');
  // A slower pace that is not a stall still scales the last step (stage-pace P1): 200 ms after 100 ms is twice the step, not a kick.
  assert.deepEqual(measure(200, 1.5), []);
});

// DeepSeek c591 item 4 (12-14 night): a 249 ms frame after 16.7 ms frames sat just under the 250 ms stall line, so the 1° step was scaled
// by 14.9 and a still pose reported a 14.9° kick. A frame far longer than the one before it is a stall too (relative, not only 250 ms).
test('a frame far longer than the last, just under the stall line, does not turn an ordinary step into a fake kick', async () => {
  const { Skeleton, SkinnedMesh } = await import('three');
  const { MOTION_GLITCH_STALL_MS } = await import('../src/stage/motion-glitch');
  const measure = (gapMs: number, across: number) => {
    const neck = new Bone(), head = new Bone(), mesh = new SkinnedMesh();
    neck.name = 'neck'; head.name = 'head'; neck.add(head);
    mesh.skeleton = new Skeleton([neck, head]);
    const reports: [string, number][] = [];
    const watch = new MotionGlitchWatch(r => reports.push([r.name, Math.round(r.size)]), () => 0);
    const sample = (ms: number) => watch.physics(mesh, [0, 1], () => [], 60, ms);
    sample(16.7);
    head.rotation.y = 1.0 * Math.PI / 180; // an ordinary 1 degree step
    sample(16.7);
    head.rotation.y += across * Math.PI / 180;
    sample(gapMs);
    return reports;
  };
  assert.deepEqual(measure(MOTION_GLITCH_STALL_MS - 1, 0), [], 'a still pose across a 249 ms frame is quiet');
  assert.deepEqual(measure(100, 0), [], 'a still pose across a 100 ms frame is quiet (6 times the last frame)');
  assert.deepEqual(measure(MOTION_GLITCH_STALL_MS - 1, 18), [['head', 18]], 'a real 18° turn across a 249 ms frame is still reported at its own size');
  assert.deepEqual(measure(33.4, 0), [], 'twice as long (a slower pace) is still scaled, not a kick');
});

// DeepSeek c592 item 1: the constant says a frame "this many times longer" is a stall, but the test was `>`: a frame exactly 4x the last
// one was scaled like a pace change. Still pose after an 8 degree step was reported as a fake 32 degree kick; a real 12 degree turn was missed.
test('a frame exactly MOTION_GLITCH_STALL_RATIO times the last is a stall (the line itself counts)', async () => {
  const { Skeleton, SkinnedMesh } = await import('three');
  const { MOTION_GLITCH_STALL_RATIO } = await import('../src/stage/motion-glitch');
  const measure = (priorStepDeg: number, across: number, factor: number) => {
    const neck = new Bone(), head = new Bone(), mesh = new SkinnedMesh();
    neck.name = 'neck'; head.name = 'head'; neck.add(head);
    mesh.skeleton = new Skeleton([neck, head]);
    const reports: [string, number][] = [];
    const watch = new MotionGlitchWatch(r => reports.push([r.name, Math.round(r.size)]), () => 0);
    const sample = (ms: number) => watch.physics(mesh, [0, 1], () => ['idle'], 60, ms);
    sample(16.7);
    head.rotation.y = priorStepDeg * Math.PI / 180;
    sample(16.7);
    head.rotation.y += across * Math.PI / 180;
    sample(16.7 * factor);
    return reports;
  };
  assert.deepEqual(measure(8, 0, MOTION_GLITCH_STALL_RATIO), [], 'a still pose across the 4x frame has no velocity to carry on');
  assert.deepEqual(measure(1, 12, MOTION_GLITCH_STALL_RATIO), [['head', 12]], 'a real 12° turn across it is reported at its own size');
  assert.deepEqual(measure(1, 0, MOTION_GLITCH_STALL_RATIO - 0.5), [], 'just under the line it is still a pace change, scaled');
});
