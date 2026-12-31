// 2026-12-15 (docs/claude/2026-12-15-company-arm-hints.md; Codex T-1238, T-1241, T-1242, T-1244, T-1253): with two on the full-screen stage, the
// second one's turn line read the FIRST one's model check-up and gesture switch, and her own page's arm report never reached the host. Her turn
// now reads her own model's check-up and your choice for that model, and her own page's arm report (this entry, this model only). Unknown leaves
// nothing out (never the first one's in its place); asleep, hands held, a hug that cannot walk up and your own "off" for her model still hold.
// Model-general (handbook「补充原则：模型通用」): the second one may be a model the user brought that we never saw: one with missing arm bones,
// one whose check-up cannot be read, one that is the same file as the first one's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { BeatSituation, beatCardOf, speakerArms, speakerModelUrl } from '../electron/unbound/beat-situation';
import { ArmAbilityNotes, ARM_GESTURE_POSES, type ArmAbilityReport } from '../shared/unbound/arm-ability';
import { unavailableBeatWords } from '../shared/behaviors/speech-beats/availability';
import { SPEECH_BEAT_WORDS } from '../shared/behaviors/speech-beats/interface';
import { SpeechBeatsHost } from '../electron/brain/speech-beats/host';
import { ModelCapabilityHost } from '../electron/stage/model-capability-host';
import { keepOwnArms, ownArmsNow, withOwnArmFacts, type OwnArmsEntry } from '../electron/unbound/company/own-arms';
import { MAIN_KEY } from '../electron/unbound/company/stage';
import { ArmTell } from '../src/unbound/her/arm-tell';
import { StagePage } from '../src/unbound/company/stage-page';
import { stageWorld, flush } from './helpers/stage-world';
import { UNBOUND_REQUESTS } from '../shared/unbound/scene';
import { UNBOUND_STAGE_REQUESTS } from '../shared/unbound/company';

const ARM_BONES = ['armLeft', 'armRight', 'elbowLeft', 'elbowRight', 'wristLeft', 'wristRight'] as const;
/** A model's check-up view: its bones (all six arm bones unless some are left out) and the user's gesture choice. */
const view = (modelUrl: string, opts: { without?: string[]; gesture?: 'on' | 'off'; profile?: false } = {}) => ({
  modelKey: `key:${modelUrl}`, modelUrl,
  profile: opts.profile === false ? null : { morphs: {}, bones: { map: Object.fromEntries(ARM_BONES.filter(b => !opts.without?.includes(b)).map((b, i) => [b, i + 1])) } },
  record: { choices: opts.gesture ? { gesture: opts.gesture } : {}, haiku: {} },
});
const everything = (modelUrl: string): ArmAbilityReport => ({ modelUrl, left: [...ARM_GESTURE_POSES], right: [...ARM_GESTURE_POSES] });
const noFace = (modelUrl: string): ArmAbilityReport => ({ modelUrl, left: ['wave-big', 'wave-small'], right: ['wave-big', 'wave-small'] }); // the poses' own order (parseArmAbilityReport)
const tick = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };

const MAIN = 'mmd-asset://m/first.pmx', HERS = 'mmd-asset://h/second.vrm';
/** Both wrists missing: a model that cannot (finger ownership round 4: with only the right one missing, her left hand takes the V and the cheek rest). */
const NO_WRISTS = ['wristRight', 'wristLeft'];

/** A stage of two: the first one's card and the second one's, each by model URL (null: that model's check-up cannot be read). */
function stageOfTwo(o: { main: ReturnType<typeof view> | null; cards: Map<string, ReturnType<typeof view> | null>; hersUrl?: string | null;
  asleep?: boolean; armsHeld?: boolean; own?: ArmAbilityReport | null; notes?: ArmAbilityNotes }) {
  const state = { hersUrl: o.hersUrl === undefined ? HERS : o.hersUrl, asleep: !!o.asleep, armsHeld: !!o.armsHeld, own: o.own ?? null };
  const notes = o.notes ?? new ArmAbilityNotes();
  const asked: string[] = [];
  const situation = new BeatSituation({ state: () => 'unbound', companionShown: () => true, view: () => null, inCall: () => false,
    asleep: () => state.asleep, armsHeld: () => state.armsHeld,
    card: async () => o.main,
    arms: speaker => speakerArms(speaker, { main: () => MAIN, onStage: id => id === 'b' ? state.hersUrl : null, own: () => state.own, notes: url => notes.forModel(url) }),
    speakerModel: id => id === 'b' ? state.hersUrl : null,
    speakerCard: async (_id, url) => { asked.push(url); return o.cards.get(url) ?? null; },
    others: () => ['b'],
  });
  const words = (speaker: string | null) => unavailableBeatWords(situation.speaking(speaker, () => situation.now()));
  return { situation, state, words, asked, notes };
}
/** Two turns (the card is read in the background: the second one uses it). */
async function settled(s: ReturnType<typeof stageOfTwo>) { s.words(null); s.words('b'); await tick(); }

test('primary missing a wrist, the second one able: her turn leaves nothing out; the first one\'s still lists the arm words', async () => {
  const s = stageOfTwo({ main: view(MAIN, { without: NO_WRISTS }), cards: new Map([[HERS, view(HERS)]]) });
  await settled(s);
  assert.deepEqual(s.words(null), ['hand-cheek', 'v', 'hug'], 'the first one\'s own model cannot');
  assert.deepEqual(s.words('b'), [], 'hers can: never the first one\'s missing wrist');
});

test('primary gestures off, the second one\'s model on: only the first one is told', async () => {
  const s = stageOfTwo({ main: view(MAIN, { gesture: 'off' }), cards: new Map([[HERS, view(HERS)]]) });
  await settled(s);
  assert.deepEqual(s.words(null), ['hand-cheek', 'v', 'hug']);
  assert.deepEqual(s.words('b'), []);
});

test('the second one unknown (a model we never saw, its check-up cannot be read, or her model not known): nothing extra, never the first one\'s', async () => {
  for (const unknown of [
    stageOfTwo({ main: view(MAIN, { without: NO_WRISTS }), cards: new Map([[HERS, null]]) }),                 // check-up unreadable
    stageOfTwo({ main: view(MAIN, { gesture: 'off' }), cards: new Map([[HERS, view(HERS, { profile: false })]]) }), // read, no profile, no choice
    stageOfTwo({ main: view(MAIN, { gesture: 'off' }), cards: new Map(), hersUrl: null }),                         // her model not known
  ]) {
    await settled(unknown);
    assert.deepEqual(unknown.words('b'), [], 'unknown removes nothing');
    assert.deepEqual(unknown.words(null), ['hand-cheek', 'v', 'hug'], 'the first one keeps hers');
  }
});

test('the second one\'s own wrist missing, or your own "off" for her model: her turn lists the arm words (the first one able)', async () => {
  const missing = stageOfTwo({ main: view(MAIN), cards: new Map([[HERS, view(HERS, { without: NO_WRISTS })]]) });
  await settled(missing);
  assert.deepEqual(missing.words('b'), ['hand-cheek', 'v', 'hug']);
  assert.deepEqual(missing.words(null), []);
  const off = stageOfTwo({ main: view(MAIN), cards: new Map([[HERS, view(HERS, { gesture: 'off' })]]) });
  await settled(off);
  assert.deepEqual(off.words('b'), ['hand-cheek', 'v', 'hug'], 'your choice for her model');
  const offNoProfile = stageOfTwo({ main: view(MAIN), cards: new Map([[HERS, view(HERS, { gesture: 'off', profile: false })]]) });
  await settled(offNoProfile);
  assert.deepEqual(offNoProfile.words('b'), ['hand-cheek', 'v', 'hug'], 'your "off" holds even before her bones were read');
});

test('the second one on the same file as the first one: the same check-up and the same switch (one model, one choice)', async () => {
  const s = stageOfTwo({ main: view(MAIN, { gesture: 'off' }), cards: new Map([[MAIN, view(MAIN, { gesture: 'off' })]]), hersUrl: MAIN });
  await settled(s);
  assert.deepEqual(s.words('b'), ['hand-cheek', 'v', 'hug']);
  const able = stageOfTwo({ main: view(MAIN), cards: new Map([[MAIN, view(MAIN)]]), hersUrl: MAIN, notes: (() => { const n = new ArmAbilityNotes(); n.take(noFace(MAIN)); return n; })() });
  await settled(able);
  assert.deepEqual(able.words('b'), ['hand-cheek', 'v'], 'the notes\' report for that one file');
  assert.deepEqual(able.words(null), ['hand-cheek', 'v']);
});

test('what already restricts her still does: asleep, hands held, with her model able', async () => {
  const s = stageOfTwo({ main: view(MAIN), cards: new Map([[HERS, view(HERS)]]), asleep: true });
  await settled(s);
  assert.equal(s.words('b').length, SPEECH_BEAT_WORDS.length, 'asleep: every word');
  s.state.asleep = false; s.state.armsHeld = true;
  assert.deepEqual(s.words('b'), ['hand-cheek', 'v', 'hug'], 'hands held');
});

test('a stale card is never used: she came back with another model; a late read of the old one does not overwrite', async () => {
  const OTHER = 'mmd-asset://h/third.pmx';
  let release!: () => void;
  const slow = new Promise<void>(resolve => { release = resolve; });
  const cards = new Map([[HERS, view(HERS, { gesture: 'off' })], [OTHER, view(OTHER)]]);
  const s = stageOfTwo({ main: view(MAIN), cards });
  await settled(s);
  assert.deepEqual(s.words('b'), ['hand-cheek', 'v', 'hug']);
  s.state.hersUrl = OTHER;
  assert.deepEqual(s.words('b'), [], 'her new model\'s card not read yet: unknown, not the old model\'s "off"');
  await tick();
  assert.deepEqual(s.words('b'), []);
  // An older read answering after a newer one changes nothing.
  const late = new BeatSituation({ state: () => 'unbound', companionShown: () => true, view: () => null, inCall: () => false, asleep: () => false, armsHeld: () => false,
    speakerModel: () => HERS, speakerCard: async () => { if (!late2) { late2 = true; await slow; return view(HERS, { gesture: 'off' }); } return view(HERS); } });
  let late2 = false;
  late.speaking('b', () => late.now()); late.speaking('b', () => late.now()); await tick();
  release(); await tick();
  assert.deepEqual(unavailableBeatWords(late.speaking('b', () => late.now())), [], 'the newer read stands');
  // A view of another model than asked is not hers.
  const wrong = new BeatSituation({ state: () => 'unbound', companionShown: () => true, view: () => null, inCall: () => false, asleep: () => false, armsHeld: () => false,
    speakerModel: () => HERS, speakerCard: async () => view(MAIN, { gesture: 'off' }) });
  wrong.speaking('b', () => wrong.now()); await tick();
  assert.deepEqual(unavailableBeatWords(wrong.speaking('b', () => wrong.now())), []);
});

test('her own arm report: hers first, for her model only; a stale one (another model) falls back to the notes for her model', () => {
  const notes = new ArmAbilityNotes();
  notes.take(everything(MAIN));
  const reads = (own: ArmAbilityReport | null) => ({ main: () => MAIN, onStage: (id: string) => id === 'b' ? HERS : null, own: () => own, notes: (url: string) => notes.forModel(url) });
  assert.deepEqual(speakerArms('b', reads(noFace(HERS))), noFace(HERS));
  assert.equal(speakerArms('b', reads(noFace('mmd-asset://old/model.pmx'))), null, 'a report of another model is never hers');
  assert.equal(speakerArms('b', reads(noFace(MAIN))), null, 'nor the first one\'s model');
  assert.deepEqual(speakerArms(null, reads(noFace(HERS))), everything(MAIN), 'the first one never reads hers');
  assert.equal(speakerArms('gone', reads(noFace(HERS))), null);
  notes.take(everything(HERS));
  assert.deepEqual(speakerArms('b', reads(null)), everything(HERS), 'no own report: her model\'s notes');
  assert.equal(speakerModelUrl('b', reads(null)), HERS);
});

test('ModelCapabilityHost.viewOfModel reads that model\'s record by its own key, never the current model\'s; unknown is null', async () => {
  const records = new Map([['k-main', { choices: { gesture: 'off' }, haiku: {} }], ['k-hers', { choices: {}, haiku: {} }]]);
  const profiles = new Map([['k-main', view(MAIN).profile], ['k-hers', view(HERS, { without: ['wristLeft'] }).profile]]);
  const host = new ModelCapabilityHost({ current: async () => ({ modelKey: 'k-main', modelUrl: MAIN }), profile: async key => profiles.get(key) as never ?? null,
    store: { get: key => (key ? records.get(key) : undefined) as never ?? null, update: async () => { throw new Error('no writes'); } }, available: () => false,
    ask: async () => ({ text: '' }), developerMode: () => false, broadcast: () => {},
    keyOf: async url => url === HERS ? 'k-hers' : url === 'mmd-asset://x/throws.pmx' ? (() => { throw new Error('unreadable'); })() : null });
  const hers = await host.viewOfModel(HERS);
  assert.equal(hers?.modelKey, 'k-hers'); assert.equal(hers?.modelUrl, HERS);
  // Finger ownership round 3 (T-1916): her left wrist missing, her right arm whole: her words can play. Round 4 (T-1921's full-screen half): her right
  // wrist missing, her left arm whole: they can too (both stages give her hand words to the hand that can draw them); both arms out: they cannot.
  assert.deepEqual(beatCardOf(hers), { gesture: { enabled: true } }, 'her own missing left wrist: the right hand is whole');
  assert.deepEqual(beatCardOf(view(HERS, { without: ['wristRight'] })), { gesture: { enabled: true }, rightOutFor: HERS }, 'her own missing right wrist: the left hand takes them once her model\'s report says it can');
  assert.deepEqual(beatCardOf(view(HERS, { without: ['wristRight', 'wristLeft'] })), { gesture: { enabled: false } }, 'both wrists missing');
  assert.equal(await host.viewOfModel('mmd-asset://x/unknown.pmx'), null);
  assert.equal(await host.viewOfModel('mmd-asset://x/throws.pmx'), null);
  assert.equal(await host.viewOfModel(''), null);
  assert.equal((await host.view()).modelKey, 'k-main', 'the current model\'s read is as before');
});

test('own-arms: only her model\'s report, from the window she is in; a disagreement makes it unknown until she comes out again', () => {
  const win = {}, entry: OwnArmsEntry = { modelUrl: HERS, win };
  assert.equal(keepOwnArms(entry, noFace(MAIN)), false, 'another model');
  assert.equal(keepOwnArms(entry, { modelUrl: HERS, left: ['nope'], right: [] }), false, 'not a report');
  assert.equal(keepOwnArms({ modelUrl: HERS, win: null }, noFace(HERS)), false, 'no window');
  assert.equal(keepOwnArms(entry, noFace(HERS)), true);
  assert.deepEqual(ownArmsNow(entry), noFace(HERS));
  assert.equal(keepOwnArms(entry, noFace(HERS)), true, 'the same report again');
  entry.win = {};
  assert.equal(ownArmsNow(entry), null, 'another window: forgotten');
  assert.equal(keepOwnArms(entry, everything(HERS)), true, 'the new window\'s report');
  assert.equal(keepOwnArms(entry, noFace(HERS)), false, 'two that disagree');
  assert.equal(ownArmsNow(entry), null, 'unknown');
  assert.equal(keepOwnArms(entry, everything(HERS)), false, 'until she comes out again');
  const facts: unknown[] = [];
  const ports = withOwnArmFacts({ get: () => null, interaction: () => null, senses: () => ({ poseSensing: () => false, fact: () => false }) }, value => { facts.push(value); return true; });
  const senses = ports!.senses!()!;
  assert.equal(senses.fact('stage-state', noFace(HERS)), false, 'every other fact stays refused');
  assert.equal(senses.fact('gaze', noFace(HERS)), false);
  assert.equal(facts.length, 0);
  assert.equal(senses.fact('arm-reach', noFace(HERS)), true);
  assert.equal(facts.length, 1);
  const bare = { get: () => null, interaction: () => null };
  assert.equal(withOwnArmFacts(bare, () => true), bare, 'no senses port: unchanged');
});

/** The real stage (buildUnboundStage, the real fanout and hosts), her real herFact request from her own window. */
test('through the real stage: her report is refused before she is shown, taken after, kept on this entry only; other facts, models and windows refused', async () => {
  const w = stageWorld();
  const main = await w.enter();
  await w.host.company.set('vrm-a', true); await flush();
  const early = w.windows.at(-1)!;
  const A = 'mmd-asset://tok/a.vrm';
  assert.equal(await w.call(UNBOUND_REQUESTS.herFact, early, 'arm-reach', noFace(A)), false, 'entering: not shown yet (as before)');
  const a = await w.ready();
  assert.equal(a, early);
  assert.equal(w.stage.modelUrlOf('vrm-a'), A);
  assert.equal(await w.call(UNBOUND_REQUESTS.herFact, a, 'stage-state', noFace(A)), false, 'another kind stays refused');
  assert.equal(w.stage.ownArmsOf('vrm-a'), null);
  assert.equal(await w.call(UNBOUND_REQUESTS.herFact, a, 'arm-reach', noFace('mmd-asset://tok/b.pmx')), false, 'another model');
  assert.equal(await w.call(UNBOUND_REQUESTS.herFact, main, 'arm-reach', noFace(A)), false, 'the first one\'s window is not hers (and has no senses port here)');
  assert.equal(w.stage.ownArmsOf('vrm-a'), null);
  assert.equal(await w.call(UNBOUND_REQUESTS.herFact, a, 'arm-reach', noFace(A)), true, 'shown: her own report is taken');
  assert.deepEqual(w.stage.ownArmsOf('vrm-a'), noFace(A));
  assert.equal(w.stage.ownArmsOf(MAIN_KEY), null, 'never the first one\'s');
  const foreign = { ipcMain: { handle() {}, removeHandler() {} }, own() {}, disown() {} } as never;
  assert.equal(w.stage.takeOwnArms('vrm-a', foreign, everything(A)), false, 'only through the port made for this entry');
  assert.deepEqual(w.stage.ownArmsOf('vrm-a'), noFace(A));
  // She is sent back and comes out again: the old report and the old window are gone.
  await w.host.company.set('vrm-a', false); await flush();
  assert.equal(w.stage.ownArmsOf('vrm-a'), null, 'leaving: not read');
  await w.call(UNBOUND_STAGE_REQUESTS.left, a);
  a.destroy(); await flush();
  const again = await w.bringOut('vrm-a');
  assert.notEqual(again, a);
  assert.equal(w.stage.ownArmsOf('vrm-a'), null, 'a new entry starts empty');
  await assert.rejects(async () => { const r = await w.call(UNBOUND_REQUESTS.herFact, a, 'arm-reach', noFace(A)); if (r !== true) throw new Error('refused'); }, 'the old window is refused');
  assert.equal(w.stage.ownArmsOf('vrm-a'), null);
  assert.equal(await w.call(UNBOUND_REQUESTS.herFact, again, 'arm-reach', everything(A)), true);
  assert.deepEqual(w.stage.ownArmsOf('vrm-a'), everything(A));
  w.host.exit(); w.host.quit();
});

test('her page tells her arm report again on her stage views until taken; a new figure starts again; the first one\'s views never ask', async () => {
  const answers: boolean[] = [false, true];
  const sent: ArmAbilityReport[] = [];
  const tell = new ArmTell(async report => { sent.push(report); return answers.shift() ?? true; });
  let asks = 0;
  const page = new StagePage({ shownOnStage: () => { asks++; tell.tell(); } } as never);
  tell.attach(noFace(HERS)); await tick();
  assert.equal(sent.length, 1); assert.equal(tell.told, false, 'refused: not shown yet');
  page.receive({ self: 'vrm-a', present: 2, others: [] }, 1); await tick();
  assert.equal(sent.length, 2); assert.equal(tell.told, true);
  page.receive({ self: 'vrm-a', present: 2, others: [] }, 2); await tick();
  assert.equal(sent.length, 2, 'taken: not again');
  page.receive({ self: 'vrm-a', present: 2, others: [], leave: true }, 3);
  assert.equal(asks, 2, 'a leaving view does not ask');
  const first = new StagePage({ shownOnStage: () => { asks++; } } as never);
  first.receive({ self: MAIN_KEY, present: 2, others: [] }, 1);
  assert.equal(asks, 2, 'the first one\'s page does not');
  // A late answer for an earlier figure changes nothing.
  let resolveOld!: (v: boolean) => void;
  const slow = new ArmTell(report => report.modelUrl === HERS ? new Promise<boolean>(r => { resolveOld = r; }) : Promise.resolve(false));
  slow.attach(noFace(HERS)); slow.attach(noFace('mmd-asset://h/new.pmx')); resolveOld(true); await tick();
  assert.equal(slow.told, false);
  const none = new ArmTell(null); none.attach(noFace(HERS)); none.tell(); assert.equal(none.told, false);
});

test('through the real speech-beats host: her turn\'s sentence follows her own model, the first one\'s follows the first one\'s', async t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'sh-company-arms-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const s = stageOfTwo({ main: view(MAIN, { without: NO_WRISTS }), cards: new Map([[HERS, view(HERS)]]) });
  await settled(s);
  const host = new SpeechBeatsHost(dir);
  host.situate(() => s.situation.now());
  const first = host.begin(true, () => {}).sentence();
  const hers = s.situation.speaking('b', () => host.begin(true, () => {})).sentence();
  assert.match(first.split('\n')[1] ?? '', /hand-cheek、v、hug/);
  assert.equal(hers.split('\n')[1] ?? '', '', 'her own model can: no line');
  s.state.own = noFace(HERS);
  const hersNoFace = s.situation.speaking('b', () => host.begin(true, () => {})).sentence();
  assert.match(hersNoFace.split('\n')[1] ?? '', /hand-cheek、v/, 'her own page\'s report');
  assert.doesNotMatch(hersNoFace.split('\n')[1] ?? '', /hug/);
});

test('quitting takes the others on stage with the first one, at once (c643 23)', async t => {
  const w = stageWorld();
  t.after(() => w.host.exit());
  const main = await w.enter();
  await w.host.company.set('vrm-a', true); await flush();
  const extra = await w.ready();
  w.host.quit();
  assert.equal(main.isDestroyed(), true);
  assert.equal(extra.isDestroyed(), true, 'her window went during the quit, not after its waits');
  assert.deepEqual(w.stage.keys(), []);
});
