// The app's own chat turn (electron/wiring/brain-chat-wiring.ts), the real companion, archive, consent store and register, a fake Claude. The canary is in every
// word of the other one's chat, its title, her diary, a sealed letter's place and the help-card turn. Made-up words only.
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, test } from 'node:test';
import { CompanionService } from '../electron/brain/companion';
import { UserProfileStore } from '../electron/memory/user-profile';
import { turnFactsText } from '../electron/wiring/brain-turn-facts-order-wiring';
import { knowsOthers, wireKnowsOthers } from '../electron/wiring/knows-others-wiring';
import { hearsLow, wireWants } from '../electron/wiring/wants-you-wiring';
import { setEarlyOn } from '../shared/foundation/early-features';
import { USER_SPEAKING } from '../shared/senses';
import { chatWorld, evaluate } from './helpers/chat-world';
import { steadyClock } from './helpers/steady-clock';
import { until } from './helpers/until';
import { wiringFunction } from './helpers/wiring-source';

steadyClock(1, 15);
const SECRET = 'ZQXJ7暗号', provider = { kind: 'claude', baseUrl: 'https://fake.invalid/v1', model: 'fixture' } as never;
afterEach(() => setEarlyOn([]));
const files = async (dir: string): Promise<string[]> => (await Promise.all((await readdir(dir, { withFileTypes: true })).map(e => e.isDirectory() ? files(path.join(dir, e.name)) : [path.join(dir, e.name)]))).flat();

async function world(on = true, names = { gene: 'Gene', mumi: 'Mumi' } as Record<string, string>) {
  setEarlyOn(on ? ['knows-others'] : []);
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-others-wired-')), rows: unknown[] = [];
  const companion = new CompanionService(directory, () => {}, { journal: { record: (row: unknown) => { rows.push(row); } } as never });
  await companion.load();
  const profiles = new UserProfileStore(path.join(directory, 'user-profiles'), {});
  let who = 'gene', danger = false;
  const card = (id: string) => ({ id, name: names[id], language: 'zh-CN', systemPrompt: '', description: '', personality: 'P', scenario: '', examples: '' });
  const go = async (id: string) => { who = id; await companion.context(id, provider, 'P'); await profiles.activate(companion.currentScope()); };
  await go('gene'); profiles.setEnabled(true); await profiles.settled();
  const characterCards = { getActive: () => card(who), getCard: card, publicState: () => ({ cards: Object.keys(names).map(card) }) };
  const safety = { yielding: () => danger ? {} : null };
  wireWants({ characterCards, safety, companion } as never);
  companion.setSafety(hearsLow({ read() {}, before: async (_id: string, text: string) => { if (text.includes('危险')) danger = true; } } as never, companion.mood) as never);
  const since = new Map<string, number>();
  let asked = 0; const real = companion.memory.talkTimes.bind(companion.memory); companion.memory.talkTimes = at => { asked++; return real(at); };
  let shift = 0;
  const host = wireKnowsOthers({ companion: () => companion, characterCards: () => characterCards, profiles: () => profiles, onStage: () => [], early: { onSince: id => since.get(id) ?? null, bind() {} }, clock: () => Date.now() + shift });
  const none = { turnLine: () => '', notTold() {} };
  const turnFactLines = evaluate<(input: unknown) => Promise<unknown>>(`${wiringFunction('turnFactLines').replace(/^export /u, '')}\nreturn turnFactLines;`,
    { hands: undefined, halfGesture: none, leftWithHer: { turn: async () => ({ line: '', done() {} }) }, switchedOff: { turn: () => ({ line: '', done() {} }) }, herDayHandle: {}, touchedLine: () => '', unseenBehindLock: () => ({ line: '', done() {} }), cardLanguageOf: () => 'zh-CN', turnFactsText, USER_SPEAKING, stageIdNow: (c: { id?: string } | null) => c?.id,
      momentsChatTurn: undefined, momentsNotTold: () => '', milestoneTurnLine: undefined, objectTurnText: undefined, ownTime: undefined, knowsOthers });
  const appRows: unknown[] = [];
  const w = chatWorld({ longChat: false, passThrough: true, stream: ['嗯，我在。'], env: { companion, characterCards, turnFactLines, userProfiles: profiles, appJournal: { record: (row: unknown) => { appRows.push(row); } } } });
  let n = 0;
  const say = async (text: string) => { const id = `m${++n}-${who}`; w.send(id, text); await until(() => w.settled(id), `the turn ${id} to end`); const task = w.tasks.at(-1) as { prompt: string }; return task ? String(task.prompt) : ''; };
  const close = async () => { await companion.flush?.(); await profiles.settled(); profiles.dispose(); await rm(directory, { recursive: true, force: true, maxRetries: 5 }); };
  return { directory, companion, profiles, go, say, w, rows, appRows, close, host, get asked() { return asked; }, setDanger: (v: boolean) => { danger = v; }, shift: (ms: number) => { shift = ms; } };
}

test('canary: nothing of the other one\'s chat reaches her prompt, the journal, the events, or any file but the archive it was in', async () => {
  const w = await world();
  try {
    await w.go('mumi'); for (let i = 0; i < 4; i++) await w.say(`${SECRET} 第${i}句`);
    const rec = w.companion.memory.recordIds(w.companion.currentScope()); assert.ok(rec.length);
    for (const id of rec) await w.companion.memory.edit(w.companion.currentScope(), id, { title: SECRET + '标题', tags: ['ZQXJ7'] } as never); // her chat's title and tag
    const ticket = w.profiles.diaryTicket(); assert.ok(ticket); assert.equal(await w.profiles.saveDiary(ticket, '2026-12-27', SECRET + '日记'), true); // her diary
    await w.say('危险的话 ' + SECRET); w.setDanger(false); // the turn that brings the help card
    await mkdir(path.join(w.directory, 'left-with-her'), { recursive: true }); await writeFile(path.join(w.directory, 'left-with-her', 'letter.json'), JSON.stringify({ text: SECRET }));
    const before = w.w.log.length, rowsBefore = w.rows.length, appBefore = w.appRows.length, eventsBefore = w.w.events.length;
    await w.go('gene'); const prompt = await w.say('我回来了');
    assert.match(prompt, /用户和 Mumi 聊了几分钟。/u, prompt);
    assert.ok(!prompt.includes('ZQXJ7')); assert.ok(!/求助|心情卡|信封|标题/u.test(prompt.split('Mumi')[1] ?? ''));
    assert.ok(!JSON.stringify([w.w.log.slice(before), w.rows.slice(rowsBefore), w.appRows.slice(appBefore), w.w.events.slice(eventsBefore)]).includes('ZQXJ7'));
    // chatWorld's own log keeps the prompt; everything else may not hold the sentence either
    assert.ok(!JSON.stringify([w.rows, w.appRows, w.w.events]).includes('用户和'), 'the fact is in no journal row and no event');
    await w.companion.flush?.(); await w.profiles.settled();
    const holding: string[] = [], fact: string[] = [];
    for (const file of await files(w.directory)) { const text = await readFile(file, 'utf8'); if (text.includes('ZQXJ7')) holding.push(path.relative(w.directory, file)); if (/用户和 ?Mumi/u.test(text)) fact.push(file); }
    assert.deepEqual(fact, []); assert.deepEqual(holding.map(name => name.split(path.sep)[0]).filter((name, i, all) => all.indexOf(name) === i).sort(), ['left-with-her', 'memories.jsonl', 'user-profiles'], holding.join());
    const again = await w.say('在忙吗'); assert.doesNotMatch(again, /Mumi/u);
  } finally { await w.close(); }
});

test('ordinary people: her prompt with the feature on is the same, byte for byte, as with it off', async () => {
  const one = async (on: boolean, names: Record<string, string>) => { const w = await world(on, names); try { const all: string[] = []; for (const text of ['你好', '今天有点累', '再见']) all.push(await w.say(text)); return { all, asked: w.asked }; } finally { await w.close(); } };
  const still = (texts: string[]) => texts.map(text => text.replace(/sh-state-[a-f0-9]+/gu, 'sh-state-N').replace(/\d{1,2}:\d{2}(:\d{2})?/gu, 'T'));
  for (const names of [{ gene: 'Gene' }, { gene: 'Gene', mumi: 'Mumi', one: 'One' }] as Record<string, string>[]) { const on = await one(true, names), off = await one(false, names); assert.deepEqual(still(on.all), still(off.all)); assert.equal(off.asked, 0, 'off: the times are not read'); }
});

test('off, after a talk with another one: nothing', async () => { const w = await world(false); try { await w.go('mumi'); for (let i = 0; i < 4; i++) await w.say('x'); await w.go('gene'); assert.doesNotMatch(await w.say('嗨'), /Mumi/u); assert.equal(w.asked, 0); } finally { await w.close(); } });

test('sad and danger words are heard before the facts of that same turn', async () => {
  const w = await world(); try { await w.go('mumi'); for (let i = 0; i < 4; i++) await w.say('x'); await w.go('gene'); assert.doesNotMatch(await w.say('我今天真的好难过'), /Mumi/u); } finally { await w.close(); }
  const v = await world(); try { await v.go('mumi'); for (let i = 0; i < 4; i++) await v.say('x'); await v.go('gene'); assert.doesNotMatch(await v.say('危险的话'), /Mumi/u); } finally { await v.close(); }
});

test('danger passed, and she was never told: told at the next line', async () => {
  const w = await world(); try { await w.go('mumi'); for (let i = 0; i < 4; i++) await w.say('x'); await w.go('gene'); assert.doesNotMatch(await w.say('危险的话'), /Mumi/u); w.setDanger(false); assert.match(await w.say('好多了'), /用户和 Mumi 聊了/u); } finally { await w.close(); }
});

test('a phone call with her in between (a call never carries the fact): she still does not know, so the next typed line carries it', async () => {
  const w = await world(); try {
    await w.go('mumi'); for (let i = 0; i < 4; i++) await w.say('x'); await w.go('gene');
    const w2 = w.companion, group = await w2.beginVoiceGroup('call-1', '喂', 'P') as never as { beginLeg(l: unknown, e: unknown): Promise<{ persona: string; push(t: string): void; finish(s: string): Promise<unknown> }>; settle(v: unknown): Promise<void> };
    const leg = await group.beginLeg({ groupId: 'call-1', canonicalUserText: '喂', legId: 'l1', throughSeq: 1, merged: false }, () => {});
    assert.doesNotMatch(leg.persona, /Mumi/u); leg.push('喂，我在。'); await leg.finish('complete'); await group.settle({ groupId: 'call-1', canonicalUserText: '喂', status: 'complete', speechStatus: 'complete', throughSeq: 1 });
    const answered = w2.memory.talkTimes(0).get('gene')!.lines; assert.deepEqual(answered.map(line => line.answer), ['whole'], 'the call is in her archive as an answered line');
    assert.match(await w.say('挂了，打字说'), /用户和 Mumi 聊了/u);
  } finally { await w.close(); }
});

test('another time zone, and the days the clocks change: the part of the day follows the wall clock, how long does not move', async () => {
  const { othersFact } = await import('../shared/behaviors/knows-others'), kept = process.env.TZ, t = (iso: string) => Date.parse(iso);
  const said = (tz: string, from: string, minutes: number, now: string) => { process.env.TZ = tz; new Date().getTimezoneOffset(); return othersFact([{ name: 'M', lines: [0, 1, 2, 3, 4, 5, 6].map(i => ({ at: t(from) + i * minutes * 10_000, until: t(from) + i * minutes * 10_000, known: true })) }], t(now), 'zh-CN'); };
  try {
    assert.equal(said('Asia/Shanghai', '2026-12-28T06:00:00Z', 60, '2026-12-28T09:00:00Z'), '今天下午，用户和 M 聊了大约一小时。');
    assert.equal(said('America/Los_Angeles', '2026-12-28T06:00:00Z', 60, '2026-12-28T09:00:00Z'), '昨天晚上，用户和 M 聊了大约一小时。');
    assert.equal(said('America/New_York', '2026-11-01T05:10:00Z', 120, '2026-11-01T15:00:00Z'), '今天凌晨，用户和 M 聊了大约两小时。');
    assert.equal(said('America/New_York', '2026-03-07T22:00:00Z', 60, '2026-03-08T14:00:00Z'), '昨天下午，用户和 M 聊了大约一小时。');
  } finally { if (kept === undefined) delete process.env.TZ; else process.env.TZ = kept; }
});
