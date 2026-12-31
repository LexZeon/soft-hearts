// Round 3E (DeepSeek c613 §2; docs/claude/2026-12-20-one-wrist-one-owner.md): every mood view that reaches a window names her conversation.
// Round 3D added the key in the wiring to the publish and to getMood only; the replies of developer mode, 自动表现, the mood parameters, a
// touch from the companion window and a touch from full screen went out without it. The windows apply those replies to the stage, which took
// them for another conversation and withdrew the current reply's actions on every touch. Now the mood host stamps the key where it makes a
// view (electron/mood/view-scope.ts). The real CompanionService (a temporary folder) and the real handlers (their text in the wiring, evaluated
// over that service), then a real WindowMotions on the shipped Gene for what the user would see.
// Reads as text (test-affected selects this test when they change): 'electron/wiring/mood-wiring.ts', 'electron/wiring/unbound-wiring.ts'.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { CompanionService } from '../electron/brain/companion';
import { wireConversationKey } from '../electron/wiring/conversation-key-wiring';
import { MoodViewScope } from '../electron/mood/view-scope';
import { DEFAULT_MOOD_PARAMETERS, validateMoodParameters } from '../shared/foundation/mood';
import { HER_ACTION_DETAILS } from '../shared/actions/her-actions';
import type { ProviderConfig } from '../shared/foundation/settings';
import type { MoodView } from '../shared/mood';
import { WIRING_PRELUDE, wiringFunction, wiringHandler, wiringSources } from './helpers/wiring-source';
import { motionsStage } from './helpers/window-motions-stage';
import { steadyClock } from './helpers/steady-clock';

steadyClock(); // the steps of a test here belong to one moment, however busy the computer is

const provider: ProviderConfig = { kind: 'claude', baseUrl: 'http://127.0.0.1:11434/v1', model: '' };
const GENE = '角色名称：Gene';

function evaluate<T>(body: string, env: Record<string, unknown>): T {
  const code = ts.transpileModule(`${WIRING_PRELUDE}\n${body}`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  return new Function(...Object.keys(env), code)(...Object.values(env)) as T;
}
const handler = <T>(name: string, env: Record<string, unknown>): T => evaluate<T>(`return (${wiringHandler(name)});`, env);
/** Full screen's mood.interaction (electron/wiring/unbound-wiring.ts: the mood port next to get, card, blush). */
function unboundInteraction(): string {
  const file = wiringSources().find(source => source.file.endsWith('unbound-wiring.ts'))!;
  let text = '';
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAssignment(node) && node.name.getText(file.ast) === 'interaction' && ts.isObjectLiteralExpression(node.parent)) {
      const names = node.parent.properties.map(property => property.name?.getText(file.ast));
      if (names.includes('get') && names.includes('card')) text = node.initializer.getText(file.ast);
    }
    ts.forEachChild(node, visit);
  };
  visit(file.ast);
  assert.ok(text, 'fixture: found the full-screen mood.interaction port');
  return text;
}

async function withService(run: (service: CompanionService, env: Record<string, unknown>) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-3e-key-'));
  const service = new CompanionService(directory, () => {});
  const store = { current: { model: { url: 'mmd-asset://m/model.pmx' } } };
  const env = { companion: service, store, noteVisionUserActivity: () => {}, petWindowDrag: { active: false }, // no-pet-ok: the wiring's own name for the companion window (needs.pet)
    pet: { webContents: { id: 1 }, isVisible: () => true, isMinimized: () => false, isDestroyed: () => false }, // no-pet-ok: the wiring's own name for the companion window (needs.pet)
    mutate: <T>(operation: () => Promise<T>) => operation(), validateMoodParameters, publishCharacters: () => {},
    characterCards: { getActive: () => ({ id: service.mood.get().characterId }), saveMoodParameters: async () => ({}) } };
  try { await service.load(); wireConversationKey(service); await service.context('gene', provider, GENE); await run(service, env); }
  finally { await service.flush().catch(() => {}); await rm(directory, { recursive: true, force: true }); }
}

/** Each reply a window can get, in the order a user could cause them (every handler that returns a mood view). */
async function replies(service: CompanionService, env: Record<string, unknown>): Promise<[string, MoodView][]> {
  const out: [string, MoodView][] = [];
  out.push(['getMood', handler<() => MoodView>('getMood', { ...env, withBodyPose: (view: MoodView) => view })()]);
  out.push(['setMoodDeveloperMode', handler<(on: boolean) => MoodView>('setMoodDeveloperMode', env)(true)]);
  out.push(['setMoodExpressions', handler<(on: boolean) => MoodView>('setMoodExpressions', env)(true)]);
  const save = evaluate<(value: unknown, expected: unknown) => Promise<MoodView>>(`${wiringFunction('saveActiveMoodParameters')}\nreturn saveActiveMoodParameters;`, env);
  const identity = () => { const view = service.mood.get(); return { characterId: view.characterId, token: view.token }; };
  out.push(['setMoodParameters', await save(structuredClone(DEFAULT_MOOD_PARAMETERS), identity())]);
  out.push(['restoreMoodParameters', await save(DEFAULT_MOOD_PARAMETERS, identity())]);
  const touch = handler<(sender: number, value: unknown) => MoodView>('moodInteraction', env);
  out.push(['moodInteraction', touch(1, { token: service.mood.get().token, sessionId: 'pat-1', type: 'phase', phase: 'rua' })]);
  out.push(['moodInteraction (end)', touch(1, { token: service.mood.get().token, sessionId: 'pat-1', type: 'phase', phase: 'idle' })]);
  const code = ts.transpileModule(`return (${unboundInteraction()});`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  const full = new Function('needs', code)(() => env) as (value: unknown) => MoodView; // its own needs(): the unbound wiring's getter
  out.push(['full-screen mood.interaction', full({ token: service.mood.get().token, sessionId: 'pat-2', type: 'phase', phase: 'rua' })]);
  out.push(['full-screen mood.interaction (end)', full({ token: service.mood.get().token, sessionId: 'pat-2', type: 'phase', phase: 'idle' })]);
  out.push(['setMoodExpressions off', handler<(on: boolean) => MoodView>('setMoodExpressions', env)(false)]);
  out.push(['setMoodDeveloperMode off', handler<(on: boolean) => MoodView>('setMoodDeveloperMode', env)(false)]);
  return out;
}

test('every handler that answers a window with her mood names her conversation (DeepSeek c613 §2)', async () => {
  await withService(async (service, env) => {
    const key = service.mood.get().conversation;
    assert.match(key ?? '', /^[0-9a-f]{32}$/, 'fixture: she is in a conversation');
    for (const [name, view] of await replies(service, env)) assert.equal(view.conversation, key, `${name}: the reply names her conversation`);
  });
});

test('a touch, a switch or a parameter saved never withdraws the current reply\'s action (the stage sees no other conversation)', async () => {
  await withService(async (service, env) => {
    const stage = await motionsStage(service.mood.get());
    try {
      stage.motions.speechBeatsReleased('new', 'first'); // her reply began on the page
      await stage.wave('cue-first', 'first');
      assert.deepEqual(stage.asked, ['cue-first'], 'fixture: her wave is loading');
      for (const [, view] of await replies(service, env)) stage.mood(view); // each reply applied to the stage, as the windows do
      assert.equal(stage.reports.length, 0, 'nothing answered: her wave is still on its way');
      // The control: a new conversation does withdraw it, once.
      await service.newConversation();
      stage.mood(service.mood.get());
      assert.deepEqual(stage.reports.map(r => `${r.status}/${r.how}/${r.detail}`), [`busy/dropped/${HER_ACTION_DETAILS.turnGone}`]);
    } finally { stage.close(); }
  });
});

test('one revision never names two conversations; after a change the windows are told only when they hold another', () => {
  let key: string | null = 'k1';
  const scope = new MoodViewScope();
  scope.setSource(() => key);
  assert.deepEqual(scope.stamp('a', 't', 5), { revision: 5, conversation: 'k1' });
  assert.deepEqual(scope.stamp('a', 't', 5), { revision: 5, conversation: 'k1' }, 'the same context: the same revision');
  key = 'k2';
  assert.deepEqual(scope.stamp('a', 't', 5), { revision: 6, conversation: 'k2' }, 'another conversation at the same revision: past it');
  scope.publish({ characterId: 'a', token: 't', conversation: 'k1' });
  assert.equal(scope.stale('a'), true, 'the windows hold k1, she is in k2');
  scope.publish({ characterId: 'a', token: 't', conversation: 'k2' });
  assert.equal(scope.stale('a'), false);
  key = null;
  assert.equal(scope.stale('a'), false, 'not known: never stale (its own end asks again)');
  scope.setSource(() => { throw new Error('not ready'); });
  assert.deepEqual(scope.stamp('a', 't', 6), { revision: 7, conversation: null }, 'a failing source: no key (and another context)');
});
