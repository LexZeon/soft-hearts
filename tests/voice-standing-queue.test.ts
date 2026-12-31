// What a voice call of the internal channel may write once its turn comes, and what its 撤回 takes back, while her card still owes a choice made in the
// settings (docs/claude/2026-12-29-voice-queue.md). The real tools, the host's own two stores and its one queue, the real AgentChannelHost with its one
// undo slot; only the files are not there. A card write fails as in the app: it is logged, the choice stays owed. Invented data, no sound, no cost.
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AppSettings } from '../shared/foundation/settings';
import type { CharacterVoice } from '../shared/foundation/character-voice';
import { AgentChannelHost } from '../electron/safety/agent-channel/host';
import { createAppTools } from '../electron/safety/agent-channel/app-tools';
import { AgentToolError, type AgentToolDefinition } from '../electron/safety/agent-channel/registry';
import { FISH, HER, MODEL, fish, system, world } from './helpers/own-voice-pace-world';

const instrument = { provider: 'instrument', voiceId: '' } as const, OTHER_ID = 'b'.repeat(32), PICK = 'SyntheticLocal';
const style = 'set_voice_style', card = 'set_character_voice', WORDS = '换吧';
const bound = (extra: object = {}) => ({ characterId: HER, modelPath: MODEL, voice: 'test', instruction: '', emotion: 'custom' as const, rate: 1, fishVoiceId: FISH, ...extra });
type W = ReturnType<typeof world>;
const pick = (settings: AppSettings) => { settings.voice.voiceURI = PICK; };
const kept = (w: W) => w.settings().tts!.styleBindings?.find(item => item.characterId === HER);
/** The user's own save lands right behind this call's settings save, ahead of its card write. */
const behindOwnSave = (w: W, change: () => unknown) => {
  const save = w.bridge.saveSettings; let once = true;
  w.bridge.saveSettings = (...args) => { const pending = save(...args); if (once) { once = false; void change(); } return pending; };
};
/** With the queue held, the call is planned on what is there now. */
const planned = () => new Promise<void>(done => setImmediate(done));

const root = mkdtempSync(path.join(os.tmpdir(), 'shn-voice-standing-')), hosts: AgentChannelHost[] = [];
after(async () => { for (const host of hosts) await host.dispose(); rmSync(root, { recursive: true, force: true }); });
/** The same world behind the real host: its registry, its own undo_last_action, its one undo slot. */
async function hosted(w: W, more: readonly AgentToolDefinition<any, any>[] = [], limits: { runTimeoutMs?: number } = {}) {
  const host = new AgentChannelHost({ profileDirectory: path.join(root, String(hosts.length)), tools: [...createAppTools(w.bridge as never), ...more], confirm: async () => true });
  hosts.push(host);
  await host.init();
  if (limits.runTimeoutMs) (host.registry as unknown as { options: { runTimeoutMs?: number } }).options.runTimeoutMs = limits.runTimeoutMs;
  return { host, call: (tool: string, args: object = {}) => host.registry.call(tool, args), undo: () => host.view().lastAction?.undo?.label ?? null, last: () => host.view().lastAction?.outcome };
}

// ---- 1. The first card write fails: what this call itself left owed is no change of the user's.
for (const [name, was, patch, now, back] of [
  ['Drama 3 to the system voice', fish, { provider: 'system' }, { provider: 'system', voiceId: '' }, false],
  ['her instrument to the system voice', instrument, { provider: 'system' }, { provider: 'system', voiceId: '' }, true],
  ['another Drama 3 voice', fish, { voiceId: OTHER_ID }, { provider: 'fish', voiceId: OTHER_ID }, true],
] as const) test(`one failed card write: ${name} still gets there in the same call`, async () => {
  const w = world({ voice: was }); w.cardFails(1);
  const done = await w.agent.call(style, patch);
  assert.deepEqual([done.ok, w.owed(), w.undo.length], [true, [], back ? 1 : 0]);
  const { kept: _kept, ...voice } = w.voice()!;
  assert.deepEqual(voice, now);
  if (!back) return;
  await w.undo[0]!.run(() => {});
  assert.deepEqual([w.voice(), w.owed(), kept(w)], [was, [], undefined]);
});

test('one failed card write that nothing else would repeat: said as it is, and what was saved can be taken back', async () => {
  const w = world({ voice: fish }); w.cardFails(1);
  const done = await w.agent.call(style, { rate: 0.8, actingStyle: '轻' });
  assert.equal(done.ok, true);
  if (done.ok) assert.match((done.result as { note: string }).note, /角色卡这次没有写进去/u);
  assert.deepEqual([w.voice(), kept(w)?.fishActingStyle, w.owed(), w.undo.length], [fish, '轻', [], 1]);
  await w.undo[0]!.run(() => {});
  assert.deepEqual([w.voice(), kept(w)], [fish, undefined]);
});

test('both card writes fail: said as it is, owed until the next write, and no way back to paid reading', async () => {
  const w = world({ voice: fish }); w.cardFails(2);
  const done = await w.agent.call(style, { provider: 'system' });
  assert.equal(done.ok, true);
  if (done.ok) { const note = (done.result as { note: string }).note; assert.match(note, /角色卡这次没有写进去/u); assert.match(note, /这一步不能撤回/u); }
  assert.deepEqual([w.voice(), w.owed().map(voice => voice.provider), w.undo.length], [fish, ['system'], 0]);
  // Asked again: the choice is already in the settings, and it is the card that has to be written.
  assert.equal((await w.agent.call(style, { provider: 'system' })).ok, true);
  assert.deepEqual([w.voice()?.provider, w.owed()], ['system', []]);
});

for (const paid of [false, true]) test('both card writes fail and she was free: 撤回 gives up what is owed too, ' + (paid ? 'also once it was written after all' : 'so it cannot come back later'), async () => {
  const w = world({ voice: instrument }); w.cardFails(2);
  assert.equal((await w.agent.call(style, { provider: 'system' })).ok, true);
  assert.deepEqual([w.voice(), w.owed().length, w.undo.length], [instrument, 1, 1]);
  if (paid) { await w.retry(); assert.equal(w.voice()?.provider, 'system'); }
  await w.undo[0]!.run(() => {});
  await w.retry();
  assert.deepEqual([w.voice(), w.owed(), kept(w)], [instrument, [], undefined]);
});

for (const fails of [1, 2]) test('one failed card write, then a voice the user picked: hers is kept' + (fails === 2 ? ', also while the card still owes it' : ''), async () => {
  const w = world({ voice: instrument }); w.cardFails(fails);
  behindOwnSave(w, () => w.save(pick));
  const done = await w.agent.call(style, { provider: 'system' });
  assert.equal(done.ok, false);
  await w.retry();
  assert.deepEqual([w.voice()?.voiceId, w.owed()], [PICK, []]);
});

// ---- 2. Half of it saved, then stopped: 撤回 is this call's half or nothing, never the change before it.
test('half saved and stopped by the user’s own pace: 撤回 takes back the half that was saved, and nothing else', async () => {
  const w = world({ voice: fish, tts: { styleBindings: [bound()] } }), at = await hosted(w);
  await at.call('set_read_aloud', { state: 'off' });
  assert.equal(at.undo(), '重新打开朗读');
  behindOwnSave(w, () => w.bridge.saveCharacterVoice(HER, { ...fish, rate: 0.7 }, () => {}));
  const done = await at.call(style, { rate: 0.85, actingStyle: '轻一点' });
  assert.deepEqual([done.ok, at.last(), kept(w)?.fishActingStyle, at.undo()], [false, 'failed', '轻一点', '把朗读声音的设置改回去']);
  assert.equal((await at.call('undo_last_action')).ok, true);
  assert.deepEqual([kept(w)?.fishActingStyle, w.voice()?.rate, w.settings().voice.enabled, at.undo()], [undefined, 0.7, false, null]);
});

test('half saved and stopped while the user’s own pick is still owed: 撤回 leaves the pick owed or written, never settled away', async () => {
  const w = world({ voice: system, tts: { styleBindings: [bound({ provider: 'instrument' })] } }), at = await hosted(w);
  behindOwnSave(w, () => { w.cardFails(1); return w.save(pick); });
  const done = await at.call(style, { provider: 'instrument', instruction: '轻一点' });
  assert.deepEqual([done.ok, w.voice(), w.owed().map(voice => voice.voiceId), kept(w)?.instruction], [false, system, [PICK], '轻一点']);
  assert.equal((await at.call('undo_last_action')).ok, true);
  await w.retry();
  assert.deepEqual([w.voice()?.voiceId, w.owed(), kept(w)?.instruction], [PICK, [], '']);
});

test('half saved, and the user changed that half as well: nothing of this call is left, and 撤回 does not reach the change before it', async () => {
  const w = world({ voice: fish, tts: { styleBindings: [bound()] } }), at = await hosted(w);
  await at.call('set_read_aloud', { state: 'off' });
  behindOwnSave(w, () => w.save(settings => { settings.tts!.styleBindings!.find(item => item.characterId === HER)!.instruction = '用户写的'; }));
  assert.equal((await at.call(style, { rate: 0.85, instruction: '轻一点' })).ok, false);
  assert.equal(at.undo(), null);
  assert.equal((await at.call('undo_last_action')).ok, false);
  assert.deepEqual([kept(w)?.instruction, w.settings().voice.enabled], ['用户写的', false]);
});

test('half saved and the channel closed before the card: the panel’s 撤回 is still for this call', async () => {
  const w = world({ voice: fish, tts: { styleBindings: [bound()] } }), at = await hosted(w);
  await at.call('set_read_aloud', { state: 'off' });
  behindOwnSave(w, () => w.queue.run(async () => { at.host.registry.revoke(); }));
  const done = await at.call(style, { rate: 0.85, actingStyle: '轻一点' });
  assert.deepEqual([done.ok, !done.ok && done.error.code, at.undo()], [false, 'channel_off', '把朗读声音的设置改回去']);
  await at.host.undo(at.host.view().lastAction!.undo!.id);
  assert.deepEqual([kept(w)?.fishActingStyle, w.settings().voice.enabled], [undefined, false]);
});

test('the settings save itself reports a failure after it was written: 撤回 is for it, not for the change before it', async () => {
  const w = world({ voice: fish, tts: { styleBindings: [bound()] } }), at = await hosted(w), save = w.bridge.saveSettings;
  await at.call('set_read_aloud', { state: 'off' });
  w.bridge.saveSettings = async (...args) => { await save(...args); w.bridge.saveSettings = save; throw new Error('a later step failed'); };
  assert.equal((await at.call(style, { actingStyle: '轻一点' })).ok, false);
  assert.equal(at.undo(), '把朗读声音的设置改回去');
});

test('nothing was saved: the change before it can still be taken back', async () => {
  const w = world({ voice: fish }), at = await hosted(w);
  await at.call('set_read_aloud', { state: 'off' });
  const gate = w.ahead(() => w.wear({ ...fish, rate: 0.7 })), call = at.call(style, { rate: 0.85, actingStyle: '轻一点' });
  await planned(); await gate.land();
  assert.deepEqual([(await call).ok, at.undo()], [false, '重新打开朗读']);
});

/** A made-up tool that ends in each way a call can end after something of it is in. */
const ending = (how: 'refused' | 'refused, taken back' | 'too large' | 'late'): AgentToolDefinition<any, any> => ({ name: 'made_up', title: '试', tier: 'reversible', validate: () => null, run: async (_none, context) => {
  if (how === 'too large') return { text: '字'.repeat(40_000) };
  if (how === 'late') { await new Promise(done => setTimeout(done, 60)); return {}; }
  if (how === 'refused') context.partly(); else context.offerUndo({ label: '改回这一半', run: () => {} });
  throw new AgentToolError('unavailable', '停在一半。');
} });
for (const how of ['refused', 'refused, taken back', 'too large', 'late'] as const) test(`any tool that failed with something of it in (${how}) never leaves the older 撤回 standing`, async () => {
  const w = world({ voice: fish }), at = await hosted(w, [ending(how)], how === 'late' ? { runTimeoutMs: 20 } : {});
  await at.call('set_read_aloud', { state: 'off' });
  assert.equal((await at.call('made_up')).ok, false);
  assert.equal(at.undo(), how === 'refused, taken back' ? '改回这一半' : null);
});

// ---- 3. A choice of the user's own that her card still owes.
for (const queued of [true, false]) test('an old 撤回 of set_voice_style leaves a newer pick alone, ' + (queued ? 'waiting behind it' : 'clicked after its card write failed'), async () => {
  const w = world({ voice: instrument });
  assert.equal((await w.agent.call(style, { provider: 'system' })).ok, true);
  const gate = w.ahead(() => {}); w.cardFails(1);
  const user = w.save(pick), undo = () => w.undo[0]!.run(() => {}).then(() => 'taken back', (error: Error) => error.message);
  const waiting = queued ? undo() : null;
  await planned(); await gate.land(); await user;
  assert.match(await (waiting ?? undo()), /之后又改过了，没有撤回/u);
  assert.deepEqual([w.voice()?.voiceId, w.owed().map(voice => voice.voiceId), kept(w)?.provider], ['', [PICK], 'system']);
  await w.retry();
  assert.deepEqual([w.voice()?.voiceId, w.owed()], [PICK, []]);
});

/** She reads with one voice and the user has just picked another, which did not reach the card. */
async function owing(was: CharacterVoice, choose: (settings: AppSettings) => void, tts: object = {}) {
  const w = world({ voice: was, tts }); w.cardFails(1);
  await w.save(choose);
  assert.deepEqual([w.voice(), w.owed().length], [was, 1]);
  return w;
}

test('a pace asked for while a picked voice is owed: she gets the picked voice at that pace', async () => {
  const w = await owing(fish, settings => { settings.tts!.styleBindings = [bound({ fishVoiceId: OTHER_ID })]; }, { styleBindings: [bound()] });
  assert.equal((await w.agent.call(style, { rate: 0.85 })).ok, true);
  assert.deepEqual([w.voice()?.voiceId, w.voice()?.rate, w.owed()], [OTHER_ID, 0.85, []]);
  await w.undo[0]!.run(() => {});
  assert.deepEqual([w.voice()?.voiceId, w.voice()?.rate], [OTHER_ID, undefined], '撤回 goes back to the voice the user picked, not to the one before it');
});

test('a style asked for while a picked voice is owed: her card takes the pick in the same save, no conflict', async () => {
  const w = await owing(fish, settings => { settings.tts!.styleBindings = [bound({ fishVoiceId: OTHER_ID })]; }, { styleBindings: [bound()] });
  const done = await w.agent.call(style, { rate: 0.85, actingStyle: '轻一点' });
  assert.deepEqual([done.ok, w.voice()?.voiceId, w.voice()?.rate, kept(w)?.fishActingStyle, w.owed()], [true, OTHER_ID, 0.85, '轻一点', []]);
});

test('a picked paid voice is owed: a style call that would write it asks first', async () => {
  const w = await owing(instrument, settings => { settings.tts!.styleBindings = [bound({ provider: 'fish' })]; });
  const done = await w.agent.call(style, { emotion: 'cheerful' });
  assert.deepEqual([done.ok, !done.ok && done.error.code, w.voice()], [false, 'needs_user_words', instrument]);
});

test('set_character_voice for the voice still on her card: a choice like on her page, so what is owed is over; 撤回 brings the pick back', async () => {
  const w = await owing(system, pick);
  const done = await w.agent.call(card, { id: HER, provider: 'system' });
  assert.equal(done.ok, true);
  if (done.ok) { const said = done.result as { note: string; unchanged?: boolean }; assert.match(said.note, /先前选的.*没有写进她的角色卡.*不再写/u); assert.equal(said.unchanged, undefined); }
  await w.retry();
  assert.deepEqual([w.voice()?.voiceId, w.owed(), w.undo.length], ['', [], 1]);
  await w.undo[0]!.run(() => {});
  assert.equal(w.voice()?.voiceId, PICK);
});

test('a free voice is owed: staying with the paid one is a spending choice, asked with the words and the dialog', async () => {
  const w = await owing(fish, settings => { settings.tts!.styleBindings = [bound({ provider: 'instrument' })]; });
  const done = await w.agent.call(card, { id: HER, provider: 'fish' });
  assert.deepEqual([done.ok, !done.ok && done.error.code, w.owed().length], [false, 'needs_user_words', 1]);
  assert.equal((await w.agent.call(card, { id: HER, provider: 'fish', userWords: WORDS })).ok, false, 'the dialog was answered no');
  await w.retry();
  assert.equal(w.voice()?.provider, 'instrument');
});

test('a voice the user picks right behind a call’s own write is theirs: 撤回 of that call leaves it alone', async () => {
  const w = world({ voice: instrument }), save = w.bridge.saveCharacterVoice; let once = true;
  w.bridge.saveCharacterVoice = (...args) => { const pending = save(...args); if (once) { once = false; void save(HER, { ...system, rate: 0.75 }, () => {}); } return pending; };
  assert.equal((await w.agent.call(card, { id: HER, provider: 'system' })).ok, true);
  await w.queue.idle();
  await assert.rejects(async () => w.undo[0]!.run(() => {}), /之后又改过了，没有撤回/u);
  assert.equal(w.voice()?.rate, 0.75);
});

test('a paid voice was owed and a free one is asked for: no 撤回 back to paying', async () => {
  const w = await owing(system, settings => { settings.tts!.styleBindings = [bound({ provider: 'fish' })]; });
  assert.equal((await w.agent.call(card, { id: HER, provider: 'instrument' })).ok, true);
  assert.deepEqual([w.voice()?.provider, w.undo.length], ['instrument', 0]);
});

test('set_character_voice: a voice the user saves right behind its write, before the call hears back, is not taken for its own by the undo', async () => {
  const w = world({ voice: instrument }), save = w.bridge.saveCharacterVoice; let once = true;
  const users = { provider: 'system', voiceId: PICK } as const;
  w.bridge.saveCharacterVoice = async (...args) => { const mine = await save(...args); if (once) { once = false; await save(HER, users, () => {}); } return mine; };
  const done = await w.agent.call(card, { id: HER, provider: 'system' });
  assert.ok(done.ok, JSON.stringify(done));
  assert.deepEqual([w.voice(), w.undo.length], [users, 1]);
  await assert.rejects(w.undo[0]!.run(() => {}), /声音之后又改过了，没有撤回/u);
  assert.deepEqual(w.voice(), users);
});
