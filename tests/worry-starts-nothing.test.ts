// I-313：她心里提着、和刚没事那一阵，自己起头的话一起停：想找你、认出的时刻（今天第一次见、你回来了、深夜……）、问你的计划、拿最近的事当话头，也不凑到镜头前。
// 你自己定的提醒到点照响，你碰过的（点她的文件夹卡）照答。句子是编的。记录：docs/claude/2026-12-26-i313-not-calm.md。
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { MomentHost, type MomentHostPorts, type MomentJournalRow } from '../electron/initiative/moments/host';
import { MomentStateStore } from '../electron/initiative/moments/state-store';
import { ReminderStore } from '../electron/initiative/moments/reminder-store';
import { HER_LIFE_ACTIVITIES } from '../shared/stage';
import { createImpulseHost } from '../electron/initiative/impulse/wiring';
import { readFileSync } from 'node:fs';
import { seriousLoop, seriousNow, staysBack } from '../electron/initiative/serious';
import { innerLoopExpression } from '../electron/initiative/inner-loop/context';
import { evenly, DONE, MIN, type Evening } from './helpers/worry-evening';

/** The app's own moments host over this evening's mood; `asked`: every speech opportunity it took. */
async function moments(h: Evening) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'worry-moments-')), rows: MomentJournalRow[] = [], asked: string[] = []; let n = 0, back = false;
  const reminders = new ReminderStore(() => path.join(dir, 'reminders.json')); await reminders.load();
  const ports: MomentHostPorts = { clock: h.now, random: () => 0, createId: () => `m${++n}`, characterId: () => 'gene', localMinute: ms => { const d = new Date(ms); return d.getHours() * 60 + d.getMinutes(); },
    enabled: () => true, typing: () => false, call: () => false, asleep: () => false, visible: () => true, idleSeconds: () => 5, lastInteractionAt: () => h.now() - MIN, nightKey: () => 'n', restUsed: () => true,
    presence: () => back ? { presence: 'back', awayMinutes: 12, interrupt: 'ok' } as never : null, state: new MomentStateStore(() => path.join(dir, 'moments.json')), reminders, serious: () => seriousNow(h.mood),
    askSpeech: () => { const claim = host.claims({ id: `c${++n}`, kind: 'speech' }); if (!claim) return false; asked.push(host.view()!.kind); claim.put('inner'); return true; }, journal: row => { rows.push(row); } };
  const host = new MomentHost(ports), tick = (seconds: number) => { for (let i = 0; i < seconds; i++) { h.wait(1_000); host.tick(); } };
  return { host, reminders, asked, rows, tick, comeBack: () => { back = true; }, end: async () => { await reminders.flush(); await host.flushNight(); await rm(dir, { recursive: true, force: true }); } }; // what is on its way to the disk arrives first, as when the app quits
}
evenly('认出的时刻：她提着心时一个都不开口，等着的过了时候就算了；没有这件事时照常', async h => {
  const calm = await moments(h); calm.comeBack(); calm.tick(5); assert.ok(calm.asked.length >= 1, '平常：你回来了，她先开口'); await calm.end();
  h.say(DONE); const m = await moments(h); m.comeBack(); m.tick(120); assert.deepEqual(m.asked, []);
  assert.ok(m.rows.every(row => row.outcome !== 'spoke')); assert.doesNotMatch(JSON.stringify(m.rows), /serious|worr|danger/u, '体验记录里不说为什么'); await m.end();
});
evenly('你自己定的提醒：到点照响，不排在她认出的时刻后面', async h => {
  h.say(DONE); const m = await moments(h); m.reminders.add('gene', { dueAt: h.now() + 60_000, what: '关火', guessed: false }, h.now()); m.tick(90); assert.deepEqual(m.asked, ['reminder']); await m.end();
});

/** The app's own impulse host: does she reach out by herself, and with what. */
function impulse(h: Evening) {
  let seed = 7; const reached: string[] = [], taken: string[] = [], plan = { topic: () => ({ id: 'p1', text: '你说周末想去爬山' }), asked: (id: string) => { taken.push(id); } };
  const mood = { get: () => { const view = h.mood.get(); return { ...view, snapshot: { ...view.snapshot, boredom: 90, longing: 90 } }; }, // she would very much like to
     unansweredSpeech: () => 0, welcomeAttention: () => { reached.push('talk'); return true; }, glanceAttention: () => { reached.push('glance'); return true; }, moments: { note: () => true } };
  const host = createImpulseHost({ mood: () => mood as never, budget: () => null, herLife: () => null, opening: () => ({ expectReach: () => {}, cancelReach: () => {} }), quiet: () => ({ asleep: false, quiet: false }), presence: () => null,
    canExpress: () => true, talk: () => 'more', journal: () => {}, plan: () => plan, clock: h.now, random: () => (seed = (seed * 16807) % 2147483647) / 2147483647 });
  return { host, reached, taken, tick: (minutes: number) => { for (let i = 0; i < minutes * 6; i++) { h.wait(10_000); host.tick(); } } };
}
const topicOf = (h: Evening, host: ReturnType<typeof impulse>['host'], real: object = {}) => {
  const loop = seriousLoop(() => h.mood, { context: { expression: (id: string, available: never) => host.expression(id, available), recentEvent: () => '你夸了她', duePlan: (id: string) => host.duePlan(id) } });
  return innerLoopExpression(loop.context as never, { kind: 'speech', characterId: 'gene' } as never, true, { quiet: false } as never, undefined, { activity: null, profile: '', diary: '', localMinute: 1200, ...real } as never);
};
evenly('自己想找你、看你一眼：提着心时不起头；平常照旧', h => {
  const calm = impulse(h); calm.tick(240); assert.ok(calm.reached.length > 0);
  h.say('我想死'); const now = impulse(h); now.tick(80); assert.deepEqual(now.reached, []); assert.ok(seriousNow(h.mood)); h.wait(5 * 60 * MIN); assert.ok(!seriousNow(h.mood)); now.tick(240); assert.ok(now.reached.length > 0, '过去以后照旧');
});
evenly('她还是会对你说话，只是不带话头：不问你的计划，不提最近的事，也不说自己在忙什么；那个计划没有算问过', h => {
  const words = () => { const i = impulse(h), seen = new Set<string>(); for (let k = 0; k < 40; k++) { const got = topicOf(h, i.host, { activity: { current: HER_LIFE_ACTIVITIES.find(a => a !== 'company')!, minutes: 5 } }); if (got.topic) seen.add(got.topic); assert.ok('style' in got); i.host.spoke('嗯。', `k${k}`); h.wait(1_000); } return { all: [...seen].join('\n'), taken: i.taken }; };
  assert.match(words().all, /爬山|夸了她/u); h.say(DONE); const now = words(); assert.equal(now.all, ''); assert.deepEqual(now.taken, []);
});
evenly('不自己凑到镜头前，也不自己来亲一下；坐在你旁边时本来就不凑', h => {
  assert.equal(staysBack(h.mood), false); h.say('我想死'); assert.equal(staysBack(h.mood), true); h.wait(5 * 60 * MIN); assert.equal(staysBack(h.mood), false);
  assert.equal(staysBack({ get: () => ({ expressions: true, beside: true }) as never }), true); assert.equal(staysBack(null), false);
});
test('应用里真的接上了：认出的时刻、凑到镜头前', () => {
  const wiring = (name: string) => readFileSync(new URL(`../electron/wiring/${name}-wiring.ts`, import.meta.url), 'utf8');
  assert.match(wiring('initiative-moments'), /serious: \(\) => seriousNow\(needs\.companion\?\.mood\)/u); assert.match(wiring('unbound'), /beside: \(\) => staysBack\(needs\(\)\.companion\.mood\)/u);
});
