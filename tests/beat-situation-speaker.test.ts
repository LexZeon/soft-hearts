// DeepSeek c598 item 7 (by inspection, reproduced here): her turn line of marker words she cannot use read the arm report of the model shown
// now (the first one's), also for a turn of someone else on stage (I-209 step 3: her own turn, her own page and arms). It now reads the
// report of the model of the one whose turn it is; a model that is not known leaves nothing out, never the first one's report in her place.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { BeatSituation, speakerModelUrl } from '../electron/unbound/beat-situation';
import { ArmAbilityNotes, ARM_GESTURE_POSES } from '../shared/unbound/arm-ability';
import { SpeechBeatsHost } from '../electron/brain/speech-beats/host';

const MAIN = 'asset://first.pmx', OTHER = 'asset://second.vrm';
function world() {
  const notes = new ArmAbilityNotes();
  notes.take({ modelUrl: MAIN, left: [...ARM_GESTURE_POSES], right: [...ARM_GESTURE_POSES] });   // the first one's model can do everything
  notes.take({ modelUrl: OTHER, left: ['wave-small'], right: ['wave-small'] });                   // the other one's cannot put a hand to her face
  const onStage = new Map([['b', OTHER], ['c', null]]);
  const situation = new BeatSituation({ state: () => 'unbound', companionShown: () => true, view: () => null, asleep: () => false, armsHeld: () => false, inCall: () => false,
    arms: speaker => notes.forModel(speakerModelUrl(speaker, { main: () => MAIN, onStage: id => onStage.get(id) ?? null })) });
  return { situation };
}

test('c598 item 7: a turn of someone else on stage reads her own model\'s arms; the first one\'s turn reads the first one\'s', () => {
  const { situation } = world();
  assert.equal(situation.now().armsCannot, undefined, 'the first one can do every arm word: nothing left out');
  assert.deepEqual(situation.speaking('b', () => situation.now()).armsCannot, ['hand-cheek', 'v'], 'her own model cannot');
  assert.equal(situation.now().armsCannot, undefined, 'only inside her turn\'s begin');
  assert.equal(situation.speaking('c', () => situation.now()).armsCannot, undefined, 'her model is not known: unknown, nothing left out');
  assert.equal(situation.speaking(null, () => situation.now()).armsCannot, undefined);
  assert.throws(() => situation.speaking('b', () => { throw new Error('begin failed'); }), /begin failed/);
  assert.equal(situation.now().armsCannot, undefined, 'a failed begin does not leave her as the speaker');
});

test('c598 item 7: speakerModelUrl never answers with the first one\'s model for someone else', () => {
  const reads = { main: () => MAIN, onStage: (id: string) => id === 'b' ? OTHER : null };
  assert.equal(speakerModelUrl(null, reads), MAIN);
  assert.equal(speakerModelUrl('b', reads), OTHER);
  assert.equal(speakerModelUrl('gone', reads), null);
  assert.equal(speakerModelUrl('b', { main: () => MAIN, onStage: () => { throw new Error('x'); } }), null);
});

test('c598 item 7: through the real speech-beats host, her turn\'s sentence names the words her own arms cannot do', t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'sh-beat-speaker-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const { situation } = world();
  const host = new SpeechBeatsHost(dir);
  host.situate(() => situation.now());
  const first = host.begin(true, () => {}).sentence();
  const hers = situation.speaking('b', () => host.begin(true, () => {})).sentence();
  assert.notEqual(hers, first, 'her line differs: her arms');
  assert.equal(hers.split('\n')[0], first, 'the same sentence');
  assert.match(hers.split('\n')[1] ?? '', /hand-cheek、v/, 'then her line of the words her arms cannot do');
});
