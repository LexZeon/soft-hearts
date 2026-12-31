/**
 * I-304 「她会等你回答」 as a setting (AppSettings.waitForAnswer): off by default, one switch on the user profile page in Chinese and English, listed by the agent
 * channel (turning it on spends the user's Claude quota: their own words), and the window's "all of it is on screen" report reaches the waits only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { validateSettings } from '../electron/settings/validation';
import { validateSettingsSave } from '../electron/settings/save-form';
import { AGENT_SETTINGS } from '../shared/safety';
import { CAPABILITIES } from '../shared/settings/capabilities';
import { settingDetail, settingValue } from '../electron/safety/agent-channel/tools/setting-values';
import { AgentToolRegistry } from '../electron/safety/agent-channel/registry';
import { createAppTools } from '../electron/safety/agent-channel/app-tools';
import { createHostBridge, type IpcHandler } from '../electron/safety/agent-channel/bridge';
import { registerReplyFacts } from '../electron/wiring/reading-settlement-wiring';
import { WaitForAnswerSection } from '../src/memory/WaitForAnswerSection';
import { setUiLanguage } from '../src/foundation/ui-language';

const ID = 'wait_for_answer', NAME = '她会等你回答';

test('off by default; a profile saved before it existed has it off; only an explicit true turns it on, and it stays', () => {
  assert.equal(DEFAULT_SETTINGS.waitForAnswer, false);
  const read = (value: unknown) => validateSettings({ ...DEFAULT_SETTINGS, waitForAnswer: value } as never, DEFAULT_SETTINGS as never).waitForAnswer;
  const { waitForAnswer: _absent, ...older } = structuredClone(DEFAULT_SETTINGS);
  assert.equal(validateSettings(older as never, DEFAULT_SETTINGS as never).waitForAnswer, false, 'an older file');
  for (const value of ['yes', 1, null, {}, false]) assert.equal(read(value), false, String(value));
  assert.equal(read(true), true);
  const saved = JSON.parse(JSON.stringify(validateSettings({ ...DEFAULT_SETTINGS, waitForAnswer: true } as never, DEFAULT_SETTINGS as never)));
  assert.equal(validateSettings(saved, DEFAULT_SETTINGS as never).waitForAnswer, true, 'read back at the next start');
  assert.equal(validateSettingsSave({ ...DEFAULT_SETTINGS, waitForAnswer: undefined }, saved).waitForAnswer, true, 'a save without it keeps it');
  assert.equal(validateSettingsSave({ ...DEFAULT_SETTINGS, waitForAnswer: 'x' }, saved).waitForAnswer, true, 'nonsense keeps it');
  assert.equal(validateSettingsSave({ ...DEFAULT_SETTINGS, waitForAnswer: false }, saved).waitForAnswer, false);
});

test('listed for the owner\'s own Claude: a boolean, off, turning it on is a spending question; never in her own prompt', () => {
  assert.ok(CAPABILITIES.some(entry => entry.id === ID));
  const spec = AGENT_SETTINGS.find(entry => entry.id === ID)! as unknown as { kind: string; chat: unknown; label: string; confirmWhen: unknown; consent: string; description: string };
  assert.deepEqual([spec.kind, spec.chat, spec.label, spec.consent], ['boolean', false, NAME, 'spending'], 'chat:false keeps what is sent to Claude as it was');
  assert.deepEqual(spec.confirmWhen, [true]);
  const read = (waitForAnswer: boolean | undefined) => settingValue(ID as never, { ...DEFAULT_SETTINGS, waitForAnswer } as never, undefined as never, undefined as never);
  assert.deepEqual([read(undefined), read(true), read(false)], [false, true, false]);
  assert.match(settingDetail(ID as never, true) ?? '', /占用量/u); assert.equal(settingDetail(ID as never, false), undefined);
});

function channel() {
  let settings = structuredClone(DEFAULT_SETTINGS);
  const handlers: Record<string, (...args: any[]) => unknown> = {
    getSettings: () => structuredClone(settings),
    saveSettings: next => { settings = validateSettings(structuredClone(next), settings); return settings; },
    getCharacterCards: () => ({ activeId: 'c', cards: [{ id: 'c', name: 'Test' }] }),
  };
  const operations = new Map<string, IpcHandler>(Object.entries(handlers).map(([name, run]) => [name, (_event: any, ...args: unknown[]) => run(...args)]));
  const window = (id: number) => ({ isDestroyed: () => false, isVisible: () => true, isMinimized: () => false, webContents: { id, isDestroyed: () => false, send() {} } });
  // no-pet-ok: the host bridge's own key
  const bridge = createHostBridge({ version: () => '0', controls: () => window(11), pet: () => window(12), operations,
    admit: (guard, run) => { guard(); return run(); }, importCharacterCard: async () => { throw new Error('x'); },
    // no-pet-ok: the host bridge's own port name (commitPetBoolean)
    loadModel: async () => { throw new Error('x'); }, commitPetBoolean: async () => { throw new Error('x'); }, commitReadoutVolume: async () => { throw new Error('x'); },
    commitBreath: async () => { throw new Error('x'); }, replyLatency: () => [], broadcast: () => {}, interconnected: () => true });
  const asked: unknown[] = []; let allow = true;
  const registry = new AgentToolRegistry(createAppTools({ ...bridge, now: () => 0 }), { enabled: () => true, interconnect: () => true, confirm: async request => { asked.push(request); return allow; }, notice: () => {} });
  return { call: (name: string, args: unknown): Promise<any> => registry.call(name, args), settings: () => settings, asked, allow: (value: boolean) => { allow = value; } };
}

test('the owner\'s own Claude: on only with the owner\'s words and the dialog, off directly', async () => {
  const h = channel(), read = async () => (await h.call('list_settings', {})).result.settings.find((item: any) => item.id === ID).value;
  assert.equal(await read(), false);
  assert.equal((await h.call('set_setting', { id: ID, value: true })).ok, false, 'no words');
  assert.equal(h.settings().waitForAnswer, false);
  h.allow(false); await h.call('set_setting', { id: ID, value: true, userWords: '让她等我回答' });
  assert.equal(h.settings().waitForAnswer, false, 'refused in the dialog'); assert.equal(h.asked.length, 1);
  h.allow(true); const on = await h.call('set_setting', { id: ID, value: true, userWords: '让她等我回答' });
  assert.equal(on.ok, true, JSON.stringify(on)); assert.equal(h.settings().waitForAnswer, true); assert.equal(await read(), true); assert.equal(h.asked.length, 2);
  assert.equal((await h.call('set_setting', { id: ID, value: false })).ok, true); assert.equal(h.settings().waitForAnswer, false); assert.equal(h.asked.length, 2);
});

/** Just enough of a document for one small section. */
const fakeDoc = () => { const node = (tag: string): any => ({ tag, children: [] as any[], attributes: {} as Record<string, string>, setAttribute(name: string, value: string) { this.attributes[name] = value; }, append(...items: any[]) { this.children.push(...items); } }); return { createElement: node } as unknown as Document; };
const parts = (section: WaitForAnswerSection) => { const [label, hint] = (section.element as any).children; const [check, title] = label.children; return { check, title: title.textContent as string, hint: hint.textContent as string }; };

test('the switch on the user profile page: Chinese and English words, shows what the settings say, hands the click over', () => {
  let on = false; const clicks: boolean[] = [];
  const make = () => new WaitForAnswerSection(fakeDoc(), { get: () => on, set: value => { clicks.push(value); } });
  const section = make(), { check, title, hint } = parts(section);
  assert.equal(title, NAME); assert.match(hint, /30 秒到 30 分钟/u); assert.match(hint, /她每回你一句，多半会多用一次小的/u, 'seen in the real app: almost every typed reply asks once more'); assert.equal(check.checked, false);
  assert.equal(check.id, 'wait-for-answer', 'where 带我去 points');
  check.checked = true; check.onchange(); assert.deepEqual(clicks, [true]);
  section.refresh(); assert.equal(check.checked, false, 'the settings did not take it: the switch says so');
  on = true; section.refresh(); assert.equal(check.checked, true);
  setUiLanguage('en');
  try { const english = parts(make()); assert.equal(english.title, 'She waits for your answer'); assert.match(english.hint, /30 seconds to 30 minutes/u); assert.match(english.hint, /most of her replies use one more small call/u); assert.doesNotMatch(english.title + english.hint, /\p{Script=Han}/u); }
  finally { setUiLanguage('zh-CN'); }
});

test('"all of it is on screen" from a window: only from her own windows, well formed, and it says nothing about her voice', () => {
  const handlers = new Map<string, (...args: any[]) => unknown>(), touched: string[] = [], shown: string[] = [];
  const watch = (name: string) => new Proxy({}, { get: (_target, key) => { if (typeof key === 'string') touched.push(`${name}.${key}`); return () => undefined; } });
  registerReplyFacts({ scopedHost: (name: string, run: any) => { handlers.set(name, run); } } as never, { needs: { store: { current: {} }, pet: null, unbound: watch('unbound'), journalExtras: { readingLedger: watch('ledger') } }, // no-pet-ok: the wiring's own name
    completedReplySpeech: watch('plan'), windows: () => [{ webContents: { id: 1 } }], voiceCall: watch('call'), speechScope: () => '', shown: (id: string) => { shown.push(id); } } as never);
  const report = handlers.get('noteReplySpeechHeard')!;
  report(1, 'reply-1', -1, 'shown'); report(9, 'reply-2', -1, 'shown'); report(1, 'bad id!', -1, 'shown'); report(1, 'reply-3', -1, 'painted');
  assert.deepEqual(shown, ['reply-1']); assert.deepEqual(touched, []);
});
