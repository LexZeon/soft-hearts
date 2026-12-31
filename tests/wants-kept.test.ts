// I-312：「允许记录」关着时，她为什么吃醋不进存档，那是照着你的话写的；吃醋本身和内存里的缘由照旧。打开以后不补旧的，新的照写。句子是编的。
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { MoodHost } from '../electron/mood/mood';
import { setWantsYou } from '../shared/foundation/mood-wants';

const CAUSE = '用户说隔壁的小满更会做饭';
async function world(run: (w: { mood: MoodHost; record(on: boolean | null): void; jealous(cause: string): void; cause(): string | undefined; disk(): Promise<string>; again(): Promise<MoodHost> }) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wants-kept-')), clock = { now: new Date(2026, 11, 27, 20).getTime() }; let on: boolean | null = true, n = 0; setWantsYou(true);
  const open = async () => { const mood = new MoodHost(dir, () => {}, () => clock.now); mood.worry.kept.from(() => on); await mood.load(); mood.activate('gene'); return mood; }, mood = await open();
  const cause = (host = mood) => (host as unknown as { profiles: Map<string, { state: { wants?: { cause: string } } }> }).profiles.get('gene')?.state.wants?.cause;
  try {
    await run({ mood, record: value => { on = value; }, cause, jealous: why => { const id = `m${++n}`; clock.now += 1_000; mood.event({ type: 'chat', id }, 'gene'); mood.event({ type: 'appraisal', id: `a${n}`, responseTo: id, delta: {}, wants: 'jealous', reason: why }, 'gene'); },
      disk: async () => { mood.recordingChanged(); await mood.flush(); const file = (await readdir(dir)).find(name => name.startsWith('mood-state'))!; return JSON.stringify((JSON.parse(await readFile(path.join(dir, file), 'utf8')) as { profiles: { characterId: string; state: { wants?: unknown } }[] }).profiles.find(one => one.characterId === 'gene')?.state.wants ?? null); },
      again: async () => { await mood.flush(); return open(); } });
  } finally { setWantsYou(null); await mood.flush(); await rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); }
}
test('关着、还不知道开没开：存档里没有缘由，她照样吃醋，内存里的缘由还在；开着照写', async () => {
  for (const on of [false, null, true]) await world(async w => {
    w.record(on); w.jealous(CAUSE); const text = await w.disk(); assert.match(text, /"kind":"jealous"/u); assert.equal(text.includes('小满'), on === true, String(on)); assert.equal(w.cause(), CAUSE, '内存里照旧');
    assert.ok(w.mood.get().snapshot.wants);
  });
});
test('关着时有的，打开以后也不补写；打开以后新的照写。开着时写过的，关上以后的下一次就拿掉', async () => {
  await world(async w => { w.record(false); w.jealous(CAUSE); await w.disk(); w.record(true); assert.doesNotMatch(await w.disk(), /小满|unkept/iu); w.jealous(''); assert.doesNotMatch(await w.disk(), /小满/u, '她又说起，没写新的缘由：旧的还是不写'); w.jealous('用户又夸了阿树'); assert.match(await w.disk(), /阿树/u); w.record(false); assert.doesNotMatch(await w.disk(), /阿树|小满/u); w.record(true); assert.doesNotMatch(await w.disk(), /阿树|小满/u); });
});
test('读回来：没有缘由的那份照样读得出她在吃醋', async () => { await world(async w => { w.record(false); w.jealous(CAUSE); await w.disk(); const back = await w.again(); assert.equal(back.get().snapshot.wants?.kind, 'jealous'); await back.flush(); }); });
