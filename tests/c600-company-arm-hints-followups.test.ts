// c600 (Codex T-1314, and points 9 and 10 of the T-1244 recheck) on the company arm hints (docs/claude/2026-12-15-company-arm-hints.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import { BeatSituation, speakerArms } from '../electron/unbound/beat-situation';
import { keepOwnArms, ownArmsConflict, ownArmsNow, type OwnArmsEntry } from '../electron/unbound/company/own-arms';
import { ArmAbilityNotes, type ArmAbilityReport } from '../shared/unbound/arm-ability';
import { unavailableBeatWords } from '../shared/behaviors/speech-beats/availability';

const HERS = 'mmd-asset://h/second.vrm', MAIN = 'mmd-asset://m/first.pmx';
const noFace = (modelUrl: string): ArmAbilityReport => ({ modelUrl, left: ['wave-big', 'wave-small'], right: ['wave-big', 'wave-small'] });
const tick = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };

test('T-1314: two of her own reports that disagree make the hint unknown, not the shared record for the same model', () => {
  const notes = new ArmAbilityNotes();
  notes.take(noFace(HERS)); // the same model measured in another window: restricts the face poses
  const entry: OwnArmsEntry = { modelUrl: HERS, win: {} };
  const reads = (own: ArmAbilityReport | null | 'conflict') => ({ main: () => MAIN, onStage: () => HERS, own: () => own, notes: (url: string) => notes.forModel(url) });
  assert.deepEqual(speakerArms('b', reads(null)), noFace(HERS), 'no own report yet: the shared record still helps');
  keepOwnArms(entry, noFace(HERS));
  keepOwnArms(entry, { modelUrl: HERS, left: [], right: [] });
  assert.equal(ownArmsConflict(entry), true);
  assert.equal(ownArmsNow(entry), null);
  assert.equal(speakerArms('b', reads(ownArmsConflict(entry) ? 'conflict' : ownArmsNow(entry))), null, 'a conflict in this entry: unknown, no fallback');
});

test('T-1314: no conflict before a report, with one report, or in a new window', () => {
  const entry: OwnArmsEntry = { modelUrl: HERS, win: {} };
  assert.equal(ownArmsConflict(entry), false);
  keepOwnArms(entry, noFace(HERS));
  assert.equal(ownArmsConflict(entry), false);
  keepOwnArms(entry, { modelUrl: HERS, left: [], right: [] });
  assert.equal(ownArmsConflict(entry), true);
  entry.win = {}; // another window: forgotten
  assert.equal(ownArmsConflict(entry), false);
});

test('T-1244 points 9, 10: a changed gesture switch is used by her very next turn, with nobody speaking first', async () => {
  const state = { main: 'on' as 'on' | 'off', hers: 'on' as 'on' | 'off' };
  const view = (url: string, gesture: 'on' | 'off') => ({ modelKey: url, modelUrl: url, profile: null, record: { choices: { gesture }, haiku: {} } });
  const situation = new BeatSituation({ state: () => 'unbound', companionShown: () => true, view: () => null, inCall: () => false, asleep: () => false, armsHeld: () => false,
    card: async () => view(MAIN, state.main), speakerModel: id => id === 'b' ? HERS : null, speakerCard: async (_id, url) => view(url, state.hers), others: () => ['b'] });
  const words = (speaker: string | null) => unavailableBeatWords(situation.speaking(speaker, () => situation.now()));
  words(null); words('b'); await tick();
  assert.deepEqual(words('b'), []);
  state.hers = 'off'; state.main = 'off'; // the owner turns the switch off for both models
  situation.choiceChanged(); await tick();
  assert.ok(words('b').length > 0, 'her next turn still used the card read before the change');
  assert.ok(words(null).length > 0, 'the first one too');
  state.hers = 'on'; situation.choiceChanged(); await tick();
  assert.deepEqual(words('b'), [], 'and back on');
});

test('an older card read that answers after a newer one does not overwrite it', async () => {
  let release: (() => void) | null = null; let calls = 0;
  const view = (gesture: 'on' | 'off') => ({ modelKey: MAIN, modelUrl: MAIN, profile: null, record: { choices: { gesture }, haiku: {} } });
  const situation = new BeatSituation({ state: () => 'unbound', companionShown: () => true, view: () => null, inCall: () => false, asleep: () => false, armsHeld: () => false,
    card: () => ++calls === 1 ? new Promise(r => { release = () => r(view('on')); }) : Promise.resolve(view('off')) });
  situation.refresh(); situation.choiceChanged(); await tick();
  release!(); await tick();
  assert.ok(unavailableBeatWords(situation.now()).length > 0, 'the stale "on" read overwrote the newer "off"');
});

test('through the real stage: ownArmsConflictOf is true only after her two reports disagreed, and not after she is sent back and out again', async () => {
  const { stageWorld, flush } = await import('./helpers/stage-world');
  const { UNBOUND_REQUESTS } = await import('../shared/unbound/scene');
  const w = stageWorld();
  await w.enter();
  await w.host.company.set('vrm-a', true); await flush();
  const a = await w.ready();
  const A = 'mmd-asset://tok/a.vrm';
  assert.equal(w.stage.ownArmsConflictOf('vrm-a'), false);
  assert.equal(await w.call(UNBOUND_REQUESTS.herFact, a, 'arm-reach', noFace(A)), true);
  assert.equal(w.stage.ownArmsConflictOf('vrm-a'), false);
  assert.equal(await w.call(UNBOUND_REQUESTS.herFact, a, 'arm-reach', { modelUrl: A, left: [], right: [] }), false);
  assert.equal(w.stage.ownArmsConflictOf('vrm-a'), true);
  assert.equal(w.stage.ownArmsConflictOf('__main'), false);
  w.host.exit(); w.host.quit();
});
