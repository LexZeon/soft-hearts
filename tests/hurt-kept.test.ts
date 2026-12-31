// 「允许记录」关着时，她为什么委屈、为什么有这份心情不进存档（那是照着你的话写的）；委屈和心情本身照旧存，应用自己的固定说法也照旧。打开以后不补旧的。句子是编的。
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { MoodHost } from '../electron/mood/mood';
import { moodLightText } from '../electron/mood/mood-light-text';
import { moodNumbersText } from '../electron/mood/mood-numbers-text';
import { moodSituation } from '../electron/mood/mood-situation';
import { createMoodState, DEFAULT_MOOD_PARAMETERS, restoreMoodState, type MoodContext, type MoodState } from '../shared/foundation/mood';
import { MOOD_MOMENT_REASONS } from '../shared/foundation/mood-moments';
import { setHurtFeelings } from '../shared/foundation/mood-hurt';

const CAUSE = '用户说隔壁的小满更会做饭', MINUTE = 60_000;
type Saved = Pick<MoodState, 'hurt' | 'reason'>;
interface World { mood: MoodHost; record(on: boolean | null): void; wait(ms: number): void; note(context: MoodContext, reason: string): void; live(): Saved; disk(): Promise<Saved & { text: string }>; again(): Promise<MoodHost> }
async function world(run: (w: World) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'hurt-kept-')), clock = { now: new Date(2026, 11, 27, 20).getTime() }; let on: boolean | null = true, n = 0; setHurtFeelings(true);
  const open = async () => { const mood = new MoodHost(dir, () => {}, () => clock.now); mood.worry.kept.from(() => on); await mood.load(); mood.activate('gene'); return mood; }, mood = await open();
  try {
    await run({ mood, record: value => { on = value; }, wait: ms => { clock.now += ms; },
      live: () => (mood as unknown as { profiles: Map<string, { state: MoodState }> }).profiles.get('gene')!.state,
      note: (context, reason) => { const id = `m${++n}`; clock.now += 1_000; mood.event({ type: 'chat', id }, 'gene'); mood.event({ type: 'appraisal', id: `a${n}`, responseTo: id, delta: context === 'offense' ? { C: 5 } : context === 'disappointment' ? { D: -5 } : { D: 4, O: 3 }, context, reason }, 'gene'); },
      disk: async () => { mood.recordingChanged(); await mood.flush(); const file = (await readdir(dir)).find(name => name.startsWith('mood-state'))!;
        const state = (JSON.parse(await readFile(path.join(dir, file), 'utf8')) as { profiles: { characterId: string; state: MoodState }[] }).profiles.find(one => one.characterId === 'gene')!.state; return { hurt: state.hurt, reason: state.reason, text: JSON.stringify(state) }; },
      again: async () => { await mood.flush(); return open(); } });
  } finally { setHurtFeelings(false); await mood.flush(); await rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); }
}

test('委屈：关着、还不知道开没开，存档里没有缘由，深浅、种类、时间都在，内存里照旧；开着照写', async () => {
  for (const on of [false, null, true]) await world(async w => {
    w.record(on); w.note('offense', CAUSE); const live = structuredClone(w.live()), saved = await w.disk();
    assert.equal(live.hurt?.cause, CAUSE); assert.equal(live.reason?.text, CAUSE);
    assert.equal(saved.text.includes('小满'), on === true, String(on)); assert.doesNotMatch(saved.text, /unkept/iu);
    assert.deepEqual({ ...saved.hurt, cause: CAUSE }, live.hurt); assert.deepEqual({ ...saved.reason, text: CAUSE }, live.reason);
    assert.equal(w.live().hurt?.cause, CAUSE, '内存里照旧'); assert.equal(w.mood.get().snapshot.reason, CAUSE);
  });
});
test('没有委屈，只是高兴：缘由一样不写；应用自己的固定说法照写', async () => {
  await world(async w => {
    w.record(false); w.note('positive', '用户说升职了，请她吃布丁'); let saved = await w.disk(); assert.doesNotMatch(saved.text, /布丁|升职/u); assert.equal(saved.reason?.context, 'positive');
    w.wait(MINUTE); w.mood.event({ type: 'rua', id: 'pat', effectiveMs: 5_000 }, 'gene'); saved = await w.disk(); assert.equal(saved.reason?.text, '有效摸头');
    w.wait(MINUTE); w.mood.event({ type: 'chat', id: 'voice', reason: '收到用户语音' }, 'gene'); saved = await w.disk(); assert.equal(saved.reason?.text, '收到用户语音');
    w.wait(MINUTE); w.mood.lift({ id: 'signal', delta: { O: 1 }, reason: MOOD_MOMENT_REASONS['secret-signal-care'], context: 'concern' }, 'gene'); saved = await w.disk(); assert.equal(saved.reason?.text, '', '固定的一句，说的却是你告诉她你不好受：不写'); assert.equal(saved.reason?.context, 'concern');
  });
});
test('关着时有的，打开以后不补写，哄过、又提起一次也不补；新的照写。开着时写过的，关上就拿掉', async () => {
  await world(async w => {
    w.record(false); w.note('disappointment', CAUSE); await w.disk(); w.record(true); assert.doesNotMatch((await w.disk()).text, /小满|unkept/iu);
    w.note('disappointment', ''); let saved = await w.disk(); assert.equal(saved.hurt?.cause, '', '又难过了一下，没写新的缘由：旧的还是不写');
    w.wait(MINUTE); w.mood.event({ type: 'food', id: 'snack' }, 'gene'); saved = await w.disk(); assert.ok(saved.hurt!.coaxed > 0); assert.doesNotMatch(saved.text, /小满/u, '哄过以后也不写');
    w.note('disappointment', '用户又夸了阿树'); saved = await w.disk(); assert.equal(saved.hurt?.cause, '用户又夸了阿树'); assert.equal(saved.reason?.text, '用户又夸了阿树');
    w.record(false); assert.doesNotMatch((await w.disk()).text, /阿树|小满/u); w.record(true); assert.doesNotMatch((await w.disk()).text, /阿树|小满/u);
  });
});
test('重启回来：她照样委屈、照样没哄好；告诉她的话里没有缘由，也没有空着的「因为」', async () => {
  for (const context of ['offense', 'disappointment', 'positive'] as const) await world(async w => {
    w.record(false); w.note(context, CAUSE); await w.disk(); w.wait(MINUTE); const back = await w.again(), { snapshot: s, parameters } = back.get();
    assert.equal(s.hurt?.kind, context === 'offense' ? 'cross' : context === 'disappointment' ? 'sad' : undefined); assert.equal(s.reason, '');
    const now = s.lastInteractionAt! + MINUTE, seen = { snapshot: s, parameters }, input = { primary: s.primary, companion: s.companion, context: s.context, eventContext: s.event?.context ?? null, reason: s.reason, welcome: '', lastInteractionAt: s.lastInteractionAt, reunion: false, fatigue: '', today: [], now, hurt: s.hurt, random: () => 0 };
    const told = [moodNumbersText(s, '', ''), moodSituation(input).text, moodLightText(seen, 'awake', now, 0), moodLightText(seen, 'awake', now, 0, 'en')];
    for (const line of told) { assert.doesNotMatch(line, /小满|起因|最近原因|因为[：:，。]|because|undefined|null|[：，]。/u, line); }
    if (s.hurt) for (const line of told.slice(0, 2)) assert.match(line, /还没哄好/u);
    await back.flush();
  });
});
test('存档里比存档时刻还晚的委屈：夹到存档那刻，别的照读，照常淡下去', () => {
  setHurtFeelings(true);
  try {
    const saved = Date.UTC(2026, 11, 27, 12), day = 86_400_000, base = createMoodState(saved);
    const read = (hurt: object, later = 0) => restoreMoodState(JSON.parse(JSON.stringify({ ...base, hurt })) as unknown, saved + later, DEFAULT_MOOD_PARAMETERS).hurt;
    const had = { depth: 60, kind: 'sad', at: saved + 3 * day, since: saved + 2 * day, causeAt: saved + 2 * day + MINUTE, cause: CAUSE, coaxed: 1 };
    assert.deepEqual(read(had), { ...had, at: saved, since: saved, causeAt: saved });
    assert.deepEqual(read({ ...had, since: saved - MINUTE }), { ...had, at: saved, since: saved - MINUTE, causeAt: saved });
    const usual = { ...had, at: saved - MINUTE, since: saved - 3 * MINUTE, causeAt: saved - 2 * MINUTE }; assert.deepEqual(read(usual), usual);
  } finally { setHurtFeelings(false); }
});
