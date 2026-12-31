// I-128 when one body word cuts another short: a second point, a stop or a turn while her hand is up hands her chest and free arm over without a
// jump; a walk asked while she turns keeps its own place; a model that can never turn says so instead of "you were moving".
import test from 'node:test';
import assert from 'node:assert/strict';
import { SpeechBeatTurn } from '../electron/brain/speech-beats/turn';
import { speechBeatSituationOf } from '../shared/behaviors/speech-beats/availability';
import { filterSpeechBeats } from '../shared/behaviors/speech-beats/choose';
import { bodyActLine, parseBodyActReport } from '../shared/unbound/body-acts';
import { BODY_MOODS, bodyNumbers, bodyStage, type BodyModel } from './helpers/body-acts-stage';

const CUTS: [string, (port: Awaited<ReturnType<typeof bodyStage>>['port'], frame: number) => void][] = [
  ['a second point', (port, i) => { if (i === 0) port.point(80, 30); if (i === 90) port.point(10, 70); }],
  ['a turn', (port, i) => { if (i === 0) port.point(80, 30); if (i === 90) port.spin(); }],
  ['a stop as she begins', (port, i) => { if (i === 0) port.point(80, 30); if (i === 9) port.lower(); }],
  ['a stop halfway up', (port, i) => { if (i === 0) port.point(80, 30); if (i === 30) port.lower(); }],
];

for (const model of ['gene', 'mumi', 'one'] as BodyModel[]) test(`${model}: a point cut short never jumps`, async () => {
  for (const [name, script] of CUTS) {
    const stage = await bodyStage(model);
    try {
      stage.port.mood(BODY_MOODS.base());
      const before = (await stage.run(60, 2)).at(-1)!;
      const frames = await stage.run(60, 12, t => script(stage.port, Math.round(t * 60)));
      const n = bodyNumbers([before, ...frames]);
      assert.ok(n.jolt < 4, `${name}: ${n.jolt.toFixed(1)} degrees at ${n.joltAt}`); // was 16 to 26 at an elbow
      assert.equal(stage.port.busy, false, name);
    } finally { stage.dispose(); }
  }
});

test('a walk asked while she turns, glad and close, ends where it was asked', async () => {
  const stage = await bodyStage('gene');
  try {
    stage.port.mood(BODY_MOODS.happy());
    await stage.run(60, 2);
    await stage.run(60, 12, t => { const i = Math.round(t * 60); if (i === 0) stage.port.spin(); if (i === 70) stage.figure.place({ xM: -0.3, depthM: 7 }); });
    assert.ok(Math.abs(stage.figure.goalM.x + 0.3) < 1e-6 && Math.abs(stage.figure.goalM.z + 7) < 1e-6, JSON.stringify(stage.figure.goalM));
  } finally { stage.dispose(); }
});

test('a model that can never turn or point: the report and the fact say so', async () => {
  const stage = await bodyStage('gene');
  try {
    await stage.run(60, 1);
    Object.defineProperty(stage.figure, 'canTurn', { get: () => false });
    stage.figure.turnAround = () => false;
    stage.figure.hands.noHand = () => 'no-arm' as never;
    assert.equal(stage.port.spin(), false);
    assert.equal(stage.port.point(80, 30), false);
    assert.deepEqual(stage.reports, [{ bodyAct: 'spin', done: false, never: true }, { bodyAct: 'point', done: false, never: true }]);
  } finally { stage.dispose(); }
  assert.deepEqual(parseBodyActReport({ bodyAct: 'spin', done: false, never: true }), { bodyAct: 'spin', done: false, never: true });
  assert.equal(parseBodyActReport({ bodyAct: 'spin', done: true, never: true }), null);
  assert.match(bodyActLine({ bodyAct: 'spin', done: false, never: true, at: 0 }), /这个身体做不了/u);
  assert.match(bodyActLine({ bodyAct: 'spin', done: false, at: 0 }), /正动着/u);
});

test('with the switch off, "[spin]" or 【spin】 in ordinary words stays as written; a turn that offers her body words reads them', () => {
  const words = '类名写成 animate-[spin]，还有【spin】和 [point 80% 30%]。';
  assert.equal(filterSpeechBeats(words).text, words);
  const run = (bodyActs: boolean) => {
    let out = '';
    const turn = new SpeechBeatTurn(true, () => {}, speechBeatSituationOf({ surface: 'full', shown: true, view: null, armsHeld: false, inCall: false, card: null, bodyActs }));
    const push = turn.input<'delta'>((_type, text) => { out += text; });
    push('delta', words);
    void turn.end((_type: 'delta', text) => { out += text; });
    return out;
  };
  assert.equal(run(false), words);
  assert.equal(run(true), '类名写成 animate-，还有和 。');
});
