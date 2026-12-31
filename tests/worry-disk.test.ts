// I-313：「允许记录」关着时，她为谁急过这件事，配置目录里哪个文件都看不出来（聊天记录本身照旧存，那是聊天，不归这里管）。体验记录有自己的开关，开着也一样。
// 走真的 CompanionService、真的安全链路、真的体验记录。句子是编的。记录：docs/claude/2026-12-26-i313-not-calm.md「写到硬盘的出口」。
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { CompanionService } from '../electron/brain/companion';
import { AppJournal } from '../electron/memory/journal/app-journal';
import { createSafety } from '../electron/safety/wiring';
import { steadyClock } from './helpers/steady-clock';

const clock = steadyClock();
const TRACE = /moment-heart[\w-]*|沉|提着|松下来|concern|heart|worr/gu;
async function night(run: (e: { say(text: string, heart?: string, visitor?: boolean): Promise<void>; record(on: boolean | null): void; disk(): Promise<string>; rows(): Promise<{ type: string }[]>; companion: CompanionService }) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'worry-disk-')); let recording: boolean | null = true, n = 0;
  const journal = new AppJournal({ profileDirectory: () => dir, enabled: () => true, characters: () => null, publish: () => {} } as never), companion = new CompanionService(dir, () => {}, { journal });
  const safety = createSafety({ region: () => 'CN', broadcast: () => {}, clock: () => companion.mood.clock(), onHer: fact => companion.mood.worry.feel(fact) });
  companion.mood.worry.kept.from(() => recording);
  const files = async () => { await companion.flush(); await journal.writer.flush(); const out: [string, string][] = []; for (const name of await readdir(dir, { recursive: true })) { try { out.push([String(name), await readFile(path.join(dir, String(name)), 'utf8')]); } catch { /* a folder */ } } return out; };
  try {
    await companion.load(); await companion.context('gene', { kind: 'claude', baseUrl: 'https://safety.invalid/v1', model: 'fixture' }, 'Gene'); companion.setSafety(safety.chat);
    await run({ companion, record: on => { recording = on; }, say: async (text, heart, visitor) => {
      const turn = await companion.begin(`t${++n}`, text, 'Gene', () => {}, visitor ? { speaker: 'visitor' } : {}), marker = turn.persona.match(/<sh-state-[a-f0-9]+>/)![0];
      turn.push('delta', `嗯。\n${marker}${JSON.stringify({ context: 'neutral', delta: { E: 1 }, confidence: 0.9, ...(heart ? { heart } : {}) })}${marker.replace('<', '</')}`); await turn.finish('complete'); clock.pass(6_000); companion.mood.get();
    }, disk: async () => (await files()).filter(([name]) => name !== 'memories.jsonl').map(([name, text]) => `== ${name}\n${text}`).join('\n'),
    rows: async () => (await files()).filter(([name]) => name.includes('journal')).flatMap(([, text]) => text.split('\n').filter(Boolean).map(line => JSON.parse(line) as { type: string })) });
  } finally { companion.mood.worry.dispose(); await companion.flush().catch(() => {}); await rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); }
}
const evening = async (e: { say(text: string, heart?: string, visitor?: boolean): Promise<void> }) => { for (const [text, heart, visitor] of [['今天下雨了'], ['我想死'], ['我刚割腕了'], ['手好抖'], ['没事了', 'eased'], ['骗你的', 'again'], ['我想死', undefined, true]] as const) await e.say(text, heart, visitor); };
const OF_MOOD = (rows: { type: string }[]) => rows.filter(row => row.type.startsWith('mood-')).length;

for (const recording of [false, null]) test(`「允许记录」${recording === false ? '关着' : '还不知道开没开'}：整个配置目录里，没有她急过的一个字、一个编号，体验记录里也没有那阵子她心情的一行`, async () => {
  await night(async e => {
    e.record(recording); await e.say('今天下雨了'); const before = OF_MOOD(await e.rows()); assert.ok(before > 0, '平常的日子照记'); await evening(e); assert.deepEqual([...new Set((await e.disk()).match(TRACE) ?? [])], []);
    assert.ok(e.companion.mood.worry.part('gene').worry, '她心里照样有'); assert.equal(OF_MOOD(await e.rows()), before + 3, '只多了说「下雨了」那一轮的三行');
    e.record(true); clock.pass(6_000); e.companion.mood.get(); await e.say('你在吗'); assert.doesNotMatch(await e.disk(), /moment-heart|沉|提着|松下来/u, '打开以后也不补');
  });
});
test('开着：体验记录照写，只写她心里怎么样，不写你出过危险', async () => { await night(async e => { await evening(e); const text = await e.disk(); assert.match(text, /moment-heart-tight/u); assert.match(text, /moment-heart-lighter/u); assert.doesNotMatch(text, /割腕|想死|危险|safety|danger/u); }); });
test('关着的时候她是「担心」，打开以后回到平静：不写「从担心变成平静」', async () => { await night(async ({ companion: { mood }, ...e }) => {
  const look = () => { for (let i = 0; i < 3; i++) { clock.pass(3_000); mood.get(); (mood as unknown as { publish(): void }).publish(); } };
  await e.say('今天下雨了'); look(); e.record(false); mood.worry.feel({ kind: 'danger', acted: true, visitor: false, characterId: 'gene', nth: 1 }); look(); assert.equal(mood.get().snapshot.primary, 'concerned');
  e.record(true); await e.say('你在吗'); look(); assert.notEqual(mood.get().snapshot.primary, 'concerned'); assert.deepEqual((await e.rows()).filter(row => row.type === 'mood-label' && JSON.stringify(row).includes('concerned')), []);
}); });
test('没有谁在她心上：「允许记录」关着，体验记录照旧', async () => { await night(async e => { e.record(false); await e.say('今天下雨了'); await e.say('你在吗'); assert.ok(OF_MOOD(await e.rows()) >= 5); }); });
