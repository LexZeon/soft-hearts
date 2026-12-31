// Several on stage (review of the thirteen prototypes, 2026-12-24): what the two of you agreed is with the one on the desktop. A line sent to someone
// else beside her neither carries it nor uses it up, and nothing in that one's reply is agreed on her behalf. The wiring functions are the real ones,
// over the real hosts. Made-up words only.
import { orUnheard } from '../electron/initiative/moments/by-ear/words';
import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import { SecretSignalHost } from '../electron/initiative/secret-signal/host';
import { SecretSignalStore } from '../electron/initiative/secret-signal/store';
import { wiringFunction, wiringSource } from './helpers/wiring-source';

const MARK = 'signal|when=tap2|do=hush-pinky|feel=tired|means=今天有点累|say=收到。过来。';
const js = (name: string) => ts.transpileModule(wiringFunction(name), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;

async function rig() {
  const store = new SecretSignalStore(() => '', async () => {});
  const signals = new SecretSignalHost({ on: () => true, store: Object.assign(store, { load: async () => {} }), characterId: () => 'her-a', now: () => null, free: () => false, play: async () => true, answered: () => {}, mood: () => {}, clock: () => 1_000_000 });
  (store as unknown as { state: string }).state = 'ready';
  const wiring = Function('secretSignals', 'poseUsesChatTurn', 'parseAlarmCancel', 'moments', 'herAlarms', 'waits', 'watchContinuity', 'ALARM_GREY_LINE', 'orUnheard', 'byEarDeaf',
    `${js('momentsChatTurn')}\n${js('momentsReplyDone')}\nreturn { momentsChatTurn, momentsReplyDone };`.replace(/^export /gmu, ''))(signals, () => '', () => null, null, null, null, null, '', orUnheard, () => '') as {
      momentsChatTurn(text: unknown, owner?: string | null): string; momentsReplyDone(markers: readonly string[], owner?: string | null): string | null };
  signals.takeMarkers([MARK]);
  await signals.knocks(2);
  return { signals, wiring };
}

test('a line sent to someone else does not hand her the signals you have with the one on the desktop, nor use up what she is told next', async () => {
  const { wiring } = await rig();
  assert.equal(wiring.momentsChatTurn('你好', 'her-b'), '');
  assert.equal(wiring.momentsReplyDone([], 'her-b'), null);
  assert.match(wiring.momentsChatTurn('在吗', 'her-a'), /对了你们的暗号/u);
  wiring.momentsReplyDone([], 'her-a');
  assert.doesNotMatch(wiring.momentsChatTurn('在吗', 'her-a'), /对了你们的暗号/u, 'told once');
});

test('marks in someone else\'s reply agree nothing and drop nothing for the one on the desktop', async () => {
  const { wiring, signals } = await rig();
  assert.equal(wiring.momentsReplyDone(['signal|drop=1', 'signal|when=tap3|do=nod|feel=happy|means=开心|say=好呀'], 'her-b'), null);
  assert.deepEqual(signals.view().items.map(item => item.input), ['tap2']);
  assert.match(wiring.momentsReplyDone(['signal|when=tap3|do=nod|feel=happy|means=开心|say=好呀'], 'her-a')!, /敲三下/u);
  assert.equal(signals.view().items.length, 2);
  assert.match(wiring.momentsReplyDone(['signal|when=tap4|do=nod|feel=happy|means=想你|say=我也是'])!, /敲四下/u, 'a call is with her');
});

test('the chat turn says whose reply it was', () => { assert.match(wiringSource(), /momentsReplyDone\(beatTurn\.alarmMarkers\(\), owner \?\? null, \{ id: request\.id, scope: turn\.scope \}\)/u); });
