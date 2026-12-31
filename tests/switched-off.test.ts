// I-303 point 4: what is off now and she would else not know (electron/brain/switched-off/). Each sentence has to be true under every other switch: the grid below
// goes through all of them. Made-up names only.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { SwitchedOffHost, type SwitchedOffPorts } from '../electron/brain/switched-off/host';
import { offLine, type OffNow } from '../electron/brain/switched-off/words';
import { CompanionService } from '../electron/brain/companion';
import { factLine } from '../electron/brain/she-hears/in-force';
import { RelationshipHost } from '../electron/memory/relationship/host';
import { relationshipFileName } from '../electron/memory/relationship/store';
import { TURN_FACT_PARTS, turnFactsText } from '../electron/wiring/brain-turn-facts-order-wiring';
import { switchedOff, wireSwitchedOff } from '../electron/wiring/switched-off-wiring';
import { emptyRelationship } from '../shared/memory/relationship';
import { USER_SPEAKING } from '../shared/senses';
import { chatWorld, evaluate } from './helpers/chat-world';
import { steadyClock } from './helpers/steady-clock';
import { until } from './helpers/until';
import { wiringFunction } from './helpers/wiring-source';

steadyClock(1, 15);
const ON: OffNow = { speaksFirst: 'yes', sees: false, hears: false, together: false, recording: true, readAloud: { on: true, before: true, said: false }, screenSeen: null };
const ports = (over: Partial<SwitchedOffPorts> = {}): SwitchedOffPorts => ({ ownSpeech: () => true, expressions: () => true, cardAllows: () => true, sees: () => false,
  hears: () => false, together: () => false, recording: () => true, readAloud: () => true, call: () => false, grave: () => false, sharing: () => false, news: () => null, now: () => Date.now(), ...over });
const line = (over: Partial<SwitchedOffPorts>, said = false) => new SwitchedOffHost(ports(over)).turn('gene', false, 'zh-CN', said).line;

test('nothing is off: not one character', () => {
  for (const language of ['zh-CN', 'en'] as const) assert.equal(offLine(ON, language), '');
  assert.equal(line({}), '');
  assert.equal(line({ recording: () => null, sees: () => true, hears: () => true, together: () => true }), '', 'not known is not off');
});

test('every combination: each sentence is there exactly when it is true', () => {
  let seen = 0;
  for (const ownSpeech of [true, false]) for (const expressions of [true, false]) for (const card of [true, false, null]) for (const sees of [true, false]) for (const together of [true, false])
    for (const hears of [true, false]) for (const recording of [true, false, null]) for (const readAloud of [true, false]) for (const call of [true, false]) for (const said of [true, false]) {
      const text = line({ ownSpeech: () => ownSpeech, expressions: () => expressions, cardAllows: () => card, sees: () => sees, hears: () => hears, together: () => together,
        recording: () => recording, readAloud: () => readAloud, call: () => call }, said), what = JSON.stringify({ ownSpeech, expressions, card, sees, together, hears, recording, readAloud, call, said, text });
      const cannot = !ownSpeech || !expressions || card === false, cues = expressions && card !== false;
      assert.equal(text.includes('你不会自己先开口'), cannot, what);
      assert.equal(text.includes('用户定的提醒不受影响'), cannot && expressions, what);    // the user's reminders do not hang on her own speech,
      assert.equal(text.includes('用户定的提醒现在也不响'), !expressions, what);            // only on 「暂停自动表现」
      const front = card !== null;                                                          // whoever is not in front never speaks of the picture, the sound or a lost share
      assert.equal(text.includes('正看着的画面'), cannot && front && cues && sees, what);
      assert.equal(text.includes('正听着的声音'), cannot && front && cues && hears, what);
      assert.equal(text.includes('一起看断了'), cannot && front && together, what);         // said whatever is off, also while paused
      assert.equal(text.includes('现在的话不记进画像和日记'), recording === false, what);
      assert.equal(text.includes('朗读关着'), !readAloud && !call && !said, what);
      assert.equal(text.split('【现在的设置】').length - 1, text ? 1 : 0, 'one line for all of it');
      assert.ok(!text.includes('\n') && !/他|她|undefined|null/u.test(text), what);
      seen++;
    }
  assert.equal(seen, 2 ** 8 * 9);
});

test('English cards get English, with the same facts', () => {
  const text = new SwitchedOffHost(ports({ ownSpeech: () => false, recording: () => false, readAloud: () => false, sees: () => true, hears: () => true, together: () => true, news: () => ({ untold: () => null, heardOnce: () => true, lastScreen: () => null }) as never })).turn('gene', false, 'en').line;
  assert.equal(text, '[As things are set now] You will not start talking by yourself (except about what you are watching, about what you are listening to, when watching together breaks off; the reminders the user set are not affected); what is said now is not kept in your notes about the user or in your diary; reading aloud is off, it was on before.');
  assert.equal(new SwitchedOffHost(ports({ expressions: () => false })).turn('gene', false, 'en').line, '[As things are set now] You will not start talking by yourself, and the reminders the user set do not go off for now.');
});

test('all three off is one short line: a longer one had her think twice as long and take back promises out of nowhere', () => {
  const heard = { untold: () => null, heardOnce: () => true, lastScreen: () => null } as never;
  assert.equal(line({ ownSpeech: () => false, recording: () => false, readAloud: () => false, news: () => heard }), '【现在的设置】你不会自己先开口（用户定的提醒不受影响）；现在的话不记进画像和日记；朗读关着，以前开过。');
  assert.equal(line({ expressions: () => false, together: () => true }), '【现在的设置】你不会自己先开口（一起看断了除外），用户定的提醒现在也不响。');
});

test('it steps aside: a guest, danger, and what cannot be read', () => {
  const off = { ownSpeech: () => false, recording: () => false, readAloud: () => false };
  assert.notEqual(line(off), '');
  assert.equal(new SwitchedOffHost(ports(off)).turn('gene', true, 'zh-CN').line, '');
  assert.equal(new SwitchedOffHost(ports(off)).turn(null, false, 'zh-CN').line, '');
  assert.equal(line({ ...off, grave: () => true }), '');
  const broken = () => { throw new Error('not made yet'); };
  assert.equal(line({ ...off, grave: broken }), '', 'not known whether the user is in danger: nothing');
  assert.equal(line(Object.fromEntries(Object.keys(ports()).filter(key => key !== 'grave').map(key => [key, broken]))), '', 'a port that throws is not "off"');
});

test('the line that reading aloud is off is said once: the settings side\'s own words are known here', () => {
  assert.ok(factLine([], null, true)?.includes('朗读现在关着'), 'its words changed: electron/wiring/switched-off-wiring.ts looks for them');
  assert.equal(line({ readAloud: () => false }, true), '');
  const news = { untold: () => null, heardOnce: () => true, heard() {}, told() {} } as never;
  assert.equal(line({ readAloud: () => false, news: () => news }, true), '【现在的设置】朗读以前开过。');
  assert.equal(TURN_FACT_PARTS.at(-1), 'off', 'last among the facts');
});

// ---- the names ----
async function herFile(run: (host: RelationshipHost, directory: string, again: () => RelationshipHost) => Promise<void>) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-names-')), hosts: RelationshipHost[] = [];
  const again = () => { const host = new RelationshipHost({ directory } as never); hosts.push(host); return host; };
  try { await run(again(), directory, again); } finally { for (const host of hosts) await host.flush(); await rm(directory, { recursive: true, force: true, maxRetries: 5 }); }
}
const fileOf = (directory: string, name: string) => path.join(directory, 'relationship', name);
const told = (host: RelationshipHost, id = 'gene') => new SwitchedOffHost(ports({ news: () => host.names })).turn(id, false, 'zh-CN');

test('a name taken back is told once, when her reply is done, to her only; the word is nowhere in the file', () => herFile(async (host, directory, again) => {
  await host.setNickname('gene', '小满'); assert.equal(told(host).line, '', 'a first name takes nothing away');
  await host.setNickname('gene', null);
  assert.equal(told(host).line, '【现在的设置】用户撤掉了你对用户的称呼「小满」，没定别的。');
  assert.equal(told(host).line, told(host).line, 'a reply that failed told nothing');
  assert.equal(told(host, 'one').line, '');
  await host.flush(); const file = await readFile(fileOf(directory, relationshipFileName('gene')), 'utf8');
  assert.ok(!file.includes('小满')); assert.deepEqual(JSON.parse(file).renamed, { user: true });
  const next = again(); await next.snapshot('gene');
  assert.equal(told(next).line, '【现在的设置】用户撤掉了你对用户的称呼，没定别的。', 'closed and opened before she was told');
  const turn = told(host); turn.done(); await host.flush();
  assert.equal(told(host).line, ''); assert.equal(JSON.parse(await readFile(fileOf(directory, relationshipFileName('gene')), 'utf8')).renamed, undefined);
}));

test('a name changed says both; set back as it was is nothing; a change between the reply and its end is told next', () => herFile(async host => {
  await host.setNickname('gene', '小满'); await host.setNickname('gene', '阿满');
  assert.equal(told(host).line, '【现在的设置】用户把你对用户的称呼从「小满」改成了「阿满」。');
  await host.setNickname('gene', '小满'); assert.equal(told(host).line, ''); assert.equal((await host.snapshot('gene')).renamed, undefined);
  await host.setNickname('gene', '阿满'); const turn = told(host); assert.notEqual(turn.line, '');
  await host.setNickname('gene', '老满'); turn.done(); await host.flush();
  assert.equal(told(host).line, '【现在的设置】用户把你对用户的称呼从「阿满」改成了「老满」。');
}));

test('the names for her: what is gone and what stays', () => herFile(async host => {
  await host.addHerNickname('gene', '阿吉'); await host.addHerNickname('gene', '小基'); assert.equal(told(host).line, '');
  await host.removeHerNickname('gene', '阿吉');
  assert.equal(told(host).line, '【现在的设置】用户撤掉了给你起的小名「阿吉」，还留着「小基」。');
  await host.removeHerNickname('gene', '小基');
  assert.equal(told(host).line, '【现在的设置】用户撤掉了给你起的小名「阿吉」「小基」，没留别的。');
  told(host).done(); await host.flush(); assert.equal(told(host).line, '');
}));

test('she was heard: kept once, only when reading aloud was on at the end of a reply', () => herFile(async (host, directory) => {
  await host.snapshot('gene'); let aloud = false;
  const turn = () => new SwitchedOffHost(ports({ news: () => host.names, readAloud: () => aloud })).turn('gene', false, 'zh-CN');
  turn().done(); await host.flush(); assert.equal(turn().line, '【现在的设置】朗读关着。');
  aloud = true; turn(); assert.equal(host.names.heardOnce('gene'), false); turn().done(); await host.flush(); aloud = false;
  assert.equal(turn().line, '【现在的设置】朗读关着，以前开过。');
  assert.equal(JSON.parse(await readFile(fileOf(directory, relationshipFileName('gene')), 'utf8')).heard, true);
}));

test('a screen she did see: said while it is not shared now, for a week, to her only, the time and nothing else in the file', () => herFile(async (host, directory, again) => {
  await host.snapshot('gene'); let sharing = false, now = new Date(2026, 11, 30, 8, 5).getTime();
  const made = (from = host) => new SwitchedOffHost(ports({ news: () => from.names, sharing: () => sharing, now: () => now })), line = (id = 'gene', from = host) => made(from).turn(id, false, 'zh-CN').line;
  assert.equal(line(), '', 'never seen: nothing');
  made().sawScreen('gene'); await host.flush(); now += 60_000;
  assert.equal(line(), '【现在的设置】你真的看到过用户的屏幕（12 月 30 日 08:05），现在没共享。'); assert.equal(line('one'), '');
  assert.equal(made().turn('gene', false, 'en').line, "[As things are set now] You really did see the user's screen (December 30, 08:05), it is not shared now.");
  const next = again(); await next.snapshot('gene'); assert.notEqual(line('gene', next), '', 'closed and opened');
  sharing = true; assert.equal(line(), '', 'shared now: "not shared" would not be true'); sharing = false;
  assert.equal(JSON.parse(await readFile(fileOf(directory, relationshipFileName('gene')), 'utf8')).sawScreen, new Date(2026, 11, 30, 8, 5).getTime());
  now += 7 * 86_400_000; assert.equal(line(), ''); now = 0; assert.equal(line(), '', 'a clock set back: not in the future');
}));

test('with 「允许记录」 off, or not known, when she saw the screen is not written: known while the app runs, gone with her relationship', () => herFile(async (host, directory, again) => {
  await host.snapshot('gene'); await host.setNickname('gene', '小满'); let recording: boolean | null = false; const now = new Date(2026, 11, 30, 8, 5).getTime() + 60_000;
  const made = (from = host) => new SwitchedOffHost(ports({ news: () => from.names, recording: () => recording, now: () => now })), line = (from = host) => made(from).turn('gene', false, 'zh-CN').line;
  const file = async () => { await host.flush(); return JSON.parse(await readFile(fileOf(directory, relationshipFileName('gene')), 'utf8')).sawScreen; };
  host.names.sawScreen('gene', now - 60_000, false); assert.equal(await file(), undefined); assert.match(line(), /真的看到过用户的屏幕（12 月 30 日 08:05）/u);
  for (const state of [false, null]) { recording = state; made().sawScreen('gene'); assert.equal(await file(), undefined, String(state)); }
  let next = again(); await next.snapshot('gene'); assert.doesNotMatch(line(next), /屏幕/u, 'closed and opened: not known');
  recording = true; made().sawScreen('gene'); assert.equal(await file(), now); recording = false;
  next = again(); await next.snapshot('gene'); assert.doesNotMatch(new SwitchedOffHost(ports({ news: () => next.names, recording: () => false, now: () => now + 1 })).turn('gene', false, 'zh-CN').line, /屏幕/u, 'what the file has from before is not read while it is off');
  assert.match(new SwitchedOffHost(ports({ news: () => next.names, now: () => now + 1 })).turn('gene', false, 'zh-CN').line, /屏幕/u);
  await host.forget('gene'); assert.equal(host.names.lastScreen('gene', true), null, 'deleted: not from memory either');
}));

test('a chat turn that carried a screen picture counts as seen when her reply is done; a camera picture, a stopped reply or a picture of the user\'s own does not', () => {
  const lines = wiringFunction('afterHerReply').match(/^.*switchedOff\.sawScreen.*$/mu)![0], seen: unknown[] = [];
  const run = (aborted: boolean, sources: string[], owner?: string) => evaluate(`${lines}\nreturn 0;`, { signal: { aborted }, request: { attachments: sources.map(source => ({ source })) }, switchedOff: { sawScreen: (id: string) => seen.push(id) }, owner, ownerCard: () => ({ id: 'front' }) });
  run(false, ['camera', 'image']); run(true, ['screen']); assert.deepEqual(seen, []);
  run(false, ['screen']); run(false, ['image', 'screen'], 'one'); assert.deepEqual(seen, ['front', 'one']);
});

test('the marks do not go to a converted card, and a file with nonsense in them still opens', () => herFile(async (host, directory, again) => {
  await host.setNickname('gene', '小满'); await host.setNickname('gene', null); host.names.heard('gene'); host.names.sawScreen('gene', 5, true); await host.flush();
  await host.adopt('two', await host.snapshot('gene')); const two = await host.snapshot('two'); assert.equal(two.renamed, undefined); assert.equal(two.heard, undefined);
  await mkdir(path.join(directory, 'relationship'), { recursive: true }); await writeFile(fileOf(directory, relationshipFileName('odd')), JSON.stringify({ ...emptyRelationship('2026-12-30'), nickname: '阿满', renamed: { user: 'yes', word: '小满' }, heard: 1, sawScreen: 'today' }));
  assert.equal(two.sawScreen, undefined);
  const next = again(), odd = await next.snapshot('odd'); assert.equal(odd.nickname, '阿满'); assert.equal(odd.renamed, undefined); assert.equal(odd.heard, undefined); assert.equal(odd.sawScreen, undefined);
}));

test('the wiring: each fact comes from its own switch', () => {
  assert.deepEqual(switchedOff.turn('gene', false, null).line, '', 'safe before it is wired');
  const settings = { innerLoop: true, voice: { enabled: true } }, mood = { characterId: 'gene', expressions: true, parameters: { frequency: { speechPerHour: 4, speechWithoutReply: 2 } } };
  const state = { screenSharing: false }, now = { vision: false, frames: false, watching: false, listening: false, call: false, pressing: false, recording: true as boolean | null };
  wireSwitchedOff(() => ({ store: { current: settings }, companion: { mood: { get: () => mood }, relationship: {} }, media: { state, sharesCameraFrames: () => now.frames }, safety: { pressing: () => now.pressing } }) as never,
    { proactiveVision: () => now.vision, watching: () => now.watching, listening: () => now.listening, profiles: () => now.recording === null ? null : { recordingAllowed: () => now.recording === true, diaryTicket: () => null }, call: () => now.call });
  const say = (id = 'gene', card: object | null = null, fact?: string) => switchedOff.turn(id, false, card, fact).line;
  assert.equal(say(), '');
  settings.innerLoop = false; assert.match(say(), /你不会自己先开口/u); assert.doesNotMatch(say(), /画面|声音/u);
  now.vision = true; assert.doesNotMatch(say(), /画面/u); state.screenSharing = true; assert.match(say(), /正看着的画面/u); state.screenSharing = false; now.frames = true; assert.match(say(), /正看着的画面/u); now.vision = now.frames = false;
  now.watching = true; assert.match(say(), /（一起看断了除外；/u); assert.doesNotMatch(say(), /画面/u); state.screenSharing = now.vision = true; assert.doesNotMatch(say('one'), /画面|断了/u, 'on stage beside the one in front: those lines are not hers'); assert.match(say('one'), /不会自己先开口/u); now.watching = now.vision = state.screenSharing = false;
  assert.match(say('gene', { language: 'en', systemPrompt: '', description: '' }), /^\[As things/u);
  settings.innerLoop = true; mood.parameters.frequency.speechPerHour = 0; assert.match(say(), /先开口/u); assert.equal(say('one'), '', 'another card\'s counts are not known'); mood.parameters.frequency.speechPerHour = 4;
  mood.expressions = false; assert.match(say(), /提醒现在也不响/u); mood.expressions = true;
  now.recording = false; assert.match(say(), /不记进画像/u); now.recording = null; assert.equal(say(), '');
  settings.voice.enabled = false; assert.match(say(), /朗读关着/u); assert.equal(say('gene', null, '【设置的事实】朗读现在关着，你说话没有声音'), '');
  now.call = true; assert.equal(say(), ''); now.call = false; now.pressing = true; assert.equal(say(), '');
});

test('the turn itself: last among the facts, told when the reply is done, the guest\'s turn marked, and what the settings side already says handed on', async () => {
  const asked: unknown[][] = []; let done = 0;
  const lines = evaluate<(input: unknown) => Promise<{ text: string; done(): void }>>(`${wiringFunction('turnFactLines').replace(/^export /u, '')}\nreturn turnFactLines;`,
    { hands: undefined, halfGesture: { turnLine: () => '', notTold() {} }, leftWithHer: { turn: async () => ({ line: '', done() {} }) }, herDayHandle: { chat: { lines: () => 'HER DAY' } }, touchedLine: () => '', unseenBehindLock: () => ({ line: '', done() {} }), cardLanguageOf: () => 'zh-CN',
      turnFactsText, USER_SPEAKING, stageIdNow: (card: { id?: string } | null) => card?.id, momentsChatTurn: undefined, momentsNotTold: () => '', milestoneTurnLine: undefined, objectTurnText: undefined, ownTime: undefined, knowsOthers: undefined,
      switchedOff: { turn: (...input: unknown[]) => { asked.push(input); return { line: 'OFF', done: () => { done++; } }; } } });
  const card = { id: 'gene' }, facts = await lines({ text: '在吗', owner: null, card, relationship: {}, settingFact: 'SAID' });
  assert.equal(facts.text, '\n\nHER DAY\n\nOFF'); assert.equal(done, 0); facts.done(); assert.equal(done, 1);
  await lines({ text: '在吗', owner: 'one', card, relationship: {}, speaker: { visitor: true, own: <T>(_read: () => T, none: T): T => none } });
  assert.deepEqual(asked, [['gene', false, card, 'SAID'], ['one', true, card, undefined]]);
  const seen: { settingFact?: string }[] = [], w = chatWorld({ env: { turnFactLines: async (input: { settingFact?: string }) => { seen.push(input); return { text: '', done() {} }; }, chatSettings: { newWords() {}, beginTurn: () => ({ ticket: null, fact: 'SAID' }), offer: () => false } } });
  w.send('m1', '在吗'); await until(() => w.settled('m1'), 'the turn to end');
  assert.equal(seen[0]?.settingFact, 'SAID');
});

test('the app closed and opened again before she was told: the first message already has it (her file is read by then)', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-names-app-')), provider = { kind: 'claude', baseUrl: 'https://fake.invalid/v1', model: 'fixture' } as never;
  const open = async () => { const companion = new CompanionService(directory, () => {}); await companion.load(); await companion.context('gene', provider, 'P'); return companion; };
  try {
    const first = await open(); await first.relationship.setNickname('gene', '小满'); await first.relationship.setNickname('gene', null); await first.flush();
    const second = await open(), turn = await second.begin('m1', '我回来了', 'P', () => {});
    assert.match(told(second.relationship).line, /用户撤掉了你对用户的称呼/u);
    await turn.finish('complete'); told(second.relationship).done(); await second.flush();
    const third = await open(); await (await third.begin('m2', '在吗', 'P', () => {})).finish('complete'); assert.equal(told(third.relationship).line, ''); await third.flush();
  } finally { await rm(directory, { recursive: true, force: true, maxRetries: 5 }); }
});
