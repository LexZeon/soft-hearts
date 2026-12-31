// I-312: a hand on anyone is heard of by whoever stands beside her, whichever way it came in: the first one's own page (interaction) or the stage's
// others (event, through stage-touch.ts). The real mood host.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MoodHost, onTouched } from '../electron/mood';
import { StageTouchMood } from '../electron/mood/stage-touch';
import { carryCare } from '../electron/mood/recent-care';
import { handOn } from '../electron/mood/wants-host';
import { hearsLow, touchedLine, touchedOver, wireTouched } from '../electron/wiring/wants-you-wiring';
import { saysLow } from '../shared/behaviors/wants-you';
import { DEFAULT_MOOD_PARAMETERS } from '../shared/foundation/mood';
import { setWantsYou, WANTS_KNOBS } from '../shared/foundation/mood-wants';

afterEach(() => { setWantsYou(null); onTouched(null); });

async function withHost(run: (host: MoodHost, clock: { now: number }, heard: string[]) => void): Promise<void> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-wants-touched-')), clock = { now: 1_000_000 }, heard: string[] = [];
  const host = new MoodHost(directory, () => {}, () => clock.now);
  try { await host.load(); host.activate('gene'); setWantsYou(true); onTouched((who, how) => { heard.push(`${who} ${how}`); }); run(host, clock, heard); }
  finally { await host.flush().catch(() => {}); await rm(directory, { recursive: true, force: true }); }
}
const send = (host: MoodHost, value: Record<string, unknown>) => host.interaction({ token: host.get().token, ...value });

test('patting the first one, through her own page, is heard of; off, nothing is', async () => {
  await withHost((host, clock, heard) => {
    send(host, { type: 'phase', phase: 'rua', sessionId: 's1' }); assert.deepEqual(heard, [], 'a hand near her is no pat yet');
    clock.now += 400; send(host, { type: 'rua', id: 'r1', sessionId: 's1', activeMs: 300 }); assert.deepEqual(heard, ['gene pat']);
    setWantsYou(false); clock.now += 400; send(host, { type: 'rua', id: 'r2', sessionId: 's1', activeMs: 300 }); assert.equal(heard.length, 1);
  });
});

test('a pinch is one pinch, once it was one: never a pat, nothing for fingers that only closed; the same on the stage, and for her hair', async () => {
  await withHost((host, clock, heard) => {
    const first = (value: Record<string, unknown>) => send(host, value);
    const stage = new StageTouchMood({ view: () => host.get(), event: (event, id) => host.event(event, id), clock: () => clock.now, lift: () => true } as ConstructorParameters<typeof StageTouchMood>[0]);
    const beside = (value: Record<string, unknown>) => stage.interaction('gene', { token: host.get().token, ...value });
    for (const [name, act] of [['page', first], ['stage', beside]] as const) for (const part of [undefined, 'hair'] as const) {
      const sessionId = `${name}-${part ?? 'cheek'}`, of = part ? { part } : {}; heard.length = 0;
      act({ type: 'phase', phase: 'cheek', sessionId, ...of }); clock.now += 400; assert.deepEqual(heard, [], `${sessionId}: only held`);
      act({ type: 'cheek', id: `c-${sessionId}`, sessionId, activeMs: 300, ...of }); assert.deepEqual(heard, [part ? 'gene hair' : 'gene pinch'], sessionId);
    }
  });
});

test('a guest has a hand on her: it is not kept, so it is not told as the user\'s when the user is back', () => {
  setWantsYou(true); let guest = true; const name = (id: string) => ({ gene: '甲', mumi: '乙' })[id] ?? '';
  wireTouched(() => ['gene', 'mumi'], name, () => guest); touchedOver();
  handOn('gene', 'pat'); guest = false; assert.equal(touchedLine('mumi'), '');
  handOn('gene', 'pat'); assert.equal(touchedLine('mumi'), '刚才，用户摸了甲的头。'); touchedOver();
});

test('the user is sad: put away as the message comes in, for everyone here, and none is taken for a while; glad again, it may be', async () => {
  await withHost((host, clock) => {
    const jealous = (id: string) => { host.event({ type: 'chat', id }, 'gene'); host.event({ type: 'appraisal', id: `a-${id}`, responseTo: id, delta: {}, wants: 'jealous' }, 'gene'); return host.get().snapshot.wants; };
    assert.ok(jealous('m1')); host.userLow.said('今天和同事吃了牛肉面'); assert.ok(host.get().snapshot.wants, 'nothing in it is sad');
    host.userLow.said('我今天真的好难过'); assert.equal(host.get().snapshot.wants, undefined, 'at once, before she answers');
    clock.now += 60_000; assert.equal(jealous('m2'), undefined, 'and none is taken'); clock.now += WANTS_KNOBS.userLowMs; assert.equal(host.get().snapshot.wants, undefined, 'not kept for later'); assert.ok(jealous('m3'));
    // Her read of the user after a reply says it too.
    let state = 'low'; host.setUserStateSource(() => ({ state, confidence: 0.9, at: clock.now, fadesAt: clock.now + 1 }) as never);
    host.userStateChanged('gene'); assert.equal(host.get().snapshot.wants, undefined); assert.equal(jealous('m4'), undefined);
    state = 'happy'; host.userStateChanged('gene'); assert.ok(jealous('m5'));
  });
});

test('what counts as the user being low: their own feeling, something bad that happened; not hers, not a no, not a film', () => {
  for (const text of ['我好难过', '他不理我我好难过', '心情不好', '今天崩溃了', '我朋友出车祸了', '奶奶去世了', '我被骂了', '想哭', "I'm so sad today", 'my dog died', 'つらい', '壓力好大']) assert.ok(saysLow(text), text);
  for (const text of ['', '你是不是难过了', '别难过', '我不难过', '你委屈了吗', '委屈你了', '笑哭了', '这电影看得我好难过', '我最喜欢的还是回来跟你讲', '今天认识了一个新同学', 'she is my friend', '受不了你这么可爱']) assert.ok(!saysLow(text), text);
});

test('a line of worry or comfort has nothing jealous in its voice; being made up with is still heard through kind words', () => {
  const lean = (context: 'neutral' | 'concern' | 'support', eased?: number) => carryCare({ liveOf: () => ({ parameters: DEFAULT_MOOD_PARAMETERS, snapshot: { wants: { kind: 'jealous', depth: 50, since: 0, coaxed: 0, ...(eased === undefined ? {} : { eased }) } } }) }, 'gene', { context }).lean;
  assert.ok(lean('neutral')); assert.equal(lean('concern'), undefined); assert.equal(lean('support'), undefined); assert.equal(lean('concern', 0), undefined); assert.ok(lean('support', 0));
});

test('every message of the user\'s is heard as it comes in, typed or said; a guest\'s is not, and the danger reading is as it was', async () => {
  const heard: string[] = [], read: string[] = [], port = hearsLow({ read: (id: string, _text: string, _visitor?: boolean) => { read.push(id); }, before: async (id: string, _text: string, _visitor?: boolean) => { read.push(id); }, turn: () => 'x' }, { userLow: { said: text => { heard.push(text); } } });
  port.read('a', '一'); await port.before('b', '二'); port.read('c', '三', true); await port.before('d', '四', true);
  assert.deepEqual(heard, ['一', '二']); assert.deepEqual(read, ['a', 'b', 'c', 'd']); assert.equal(port.turn(), 'x');
});
