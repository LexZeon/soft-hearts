import test from 'node:test';
import assert from 'node:assert/strict';
import { Skeleton, SkinnedMesh } from 'three';
import { bubbleLink } from '../src/unbound/bubble-link';
import { SpeechBeat, SpeechBubbleGate } from '../src/unbound/director/speech-beat';
import { UnboundSpeechBeats } from '../src/unbound/speech-beat-player';
import { ProceduralGenerator } from '../src/unbound/motion/procedural';
import { IntentLayer } from '../src/unbound/intent-layer';
import { REST_TARGETS, type PoseTargets } from '../src/unbound/motion/generator';

function run(event: 'error' | 'late' | 'done' | 'cancel' | 'next' | 'playing' | 'latePlaying' | 'restart') {
  let drops = 0;
  const player = new UnboundSpeechBeats(new ProceduralGenerator(), () => { drops++; });
  const gate = new SpeechBubbleGate(new SpeechBeat(), b => player.receive(b));
  const send = bubbleLink({ gate, beats: player, director: { setCue() {} } as never, her: { replyMoved() {} } as never });
  const delta = (id: string) => send({ type: 'delta', id, text: 'a' });
  function start(id: string) {
    send({ type: 'beats', id, text: '', speechBeats: { beats: [{ word: 'smile-warm', at: 0 }] } });
    delta(id);
  }
  const mesh = new SkinnedMesh();
  mesh.skeleton = new Skeleton([]);
  const layer = new IntentLayer(mesh);
  const body = { sense: { root: { x: 0, z: -0.85, heading: 0 }, moving: false, head: null, eyes: { left: null, right: null },
    frame: null, offsets: { lateral: 0, forward: 0, up: 0 }, eyeSizeM: null, tiptoeRise: 0 },
    setPoseTargets: (targets: PoseTargets) => layer.set(targets) };
  const lens = { camera: { x: 0, y: 1.6, z: 0.55 }, axis: { x: 0, y: 0, z: -1 } };
  const active = event === 'playing' || event === 'latePlaying';
  delta('old'); start('now');
  const rows = [];
  for (let f = 0; f <= 180; f++) {
    if (f === 24) {
      if (event === 'cancel') player.cancel();
      else if (event === 'next') delta('new');
      else send({ type: event === 'done' ? 'done' : 'error', id: event.startsWith('late') ? 'old' : 'now', text: '' });
    }
    if (event === 'restart' && f === 60) start('new');
    layer.set(REST_TARGETS);
    player.frame(1 / 60, lens, { x: 0, z: -0.85 }, body, active || f >= 36);
    layer.advance(1 / 60);
    const spring = layer['slotSprings'].get('mouthSmile');
    rows.push({ f, drops, waiting: player['waiting'].map(w => w.play.replyId).join(), id: player['replyId'],
      schedule: player['schedule'].replyId, span: player['span'].replyId, hold: player['span'].hold(),
      held: player['held'].any, plays: player.played.length, target: spring?.target ?? 0, value: spring?.value ?? 0 });
  }
  return rows;
}

test('current error discards the due beat before permission returns', () => {
  const r = run('error');
  assert.equal(r[23].waiting, 'now');
  assert.equal(r[24].hold, false);
  assert.equal(r[24].schedule, null);
  assert.equal(r[24].waiting, '');
  assert.equal(r[180].plays, 0);
  assert.equal(r[180].value, 0);
});
test('old error leaves current waiting, mouth callback and span alone', () => {
  const r = run('late');
  assert.equal(r[24].waiting, 'now');
  assert.equal(r[24].span, 'now');
  assert.equal(r[24].hold, true);
  assert.equal(r[24].drops, r[23].drops);
  assert.equal(r[36].plays, 1);
});
test('old error cannot release a newer held beat', () => {
  const r = run('latePlaying');
  assert.ok(r[23].held && r[24].held);
});
test('current error releases an active beat without snapping the slot spring', () => {
  const r = run('playing');
  assert.ok(r[23].held && !r[24].held && r[24].value > 0);
  assert.ok(r[180].value < 0.001);
});
test('done keeps a due beat, cancel and a new reply drop it', () => {
  assert.equal(run('done')[36].plays, 1);
  for (const event of ['cancel', 'next'] as const) assert.equal(run(event)[180].plays, 0);
});
test('a new reply after failure may perform its own beat', () => {
  const r = run('restart');
  assert.equal(r[59].plays, 0);
  assert.equal(r[60].plays, 1);
  assert.equal(r[60].span, 'new');
});
