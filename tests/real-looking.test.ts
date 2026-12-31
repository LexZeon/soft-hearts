/** "看"是真的看 (I-107, I-081; docs/claude/2026-12-23-real-looking.md): the geometry, the words, who she is, what she looks at, what the host tells and what comes back. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { REAL_LOOKING, RealLook, aimAt, lookTemper, parseSightsReading, placeSaid, realLookingOn, seenDirection, toUnits, USUAL_LOOKER, type LookInput, type LookKind, type Seen } from '../shared/behaviors/real-looking';
import { blushAllowed, lookMood, lookedReadout } from '../src/unbound/her/real-looking';
import { SightHost, usableWindows, type OwnWindow } from '../electron/stage/real-looking';
import { realLookFact } from '../electron/mood/real-looking';
import { UnboundSenseBridge } from '../electron/unbound/sense-bridge';
import { UNBOUND_REQUESTS } from '../shared/unbound/scene';
import { herView, SEVEN } from './helpers/mood-body-view';
import { seeded } from './helpers/real-looking-run';

const DEG = 180 / Math.PI;

test('as shipped it is off', () => { assert.equal(REAL_LOOKING.enabled, false); assert.equal(realLookingOn(), false); });

test('a look goes exactly along the line to the thing, however far, and never past what a head turns', () => {
  for (let a = 0; a < 360; a += 15) for (const far of [0.1, 0.5, 2, 8, 30]) {
    const x = Math.cos(a / DEG) * far, y = Math.sin(a / DEG) * far, aim = aimAt({ x, y });
    const off = Math.atan2(Math.sin(seenDirection(aim) - Math.atan2(y, x)), Math.cos(seenDirection(aim) - Math.atan2(y, x)));
    assert.ok(Math.abs(off) * DEG < 0.01, `${a}° at ${far}: ${off * DEG}`);
    assert.ok(Math.abs(aim.yaw) * DEG <= 46 && aim.pitch * DEG <= 32.1 && -aim.pitch * DEG <= 25.1, `${a}° at ${far}: ${aim.yaw * DEG} ${aim.pitch * DEG}`);
  }
  // Further is never less, and no step in it.
  let last = 0; for (let x = 0; x < 12; x += 0.01) { const { yaw } = aimAt({ x, y: 0 }); assert.ok(yaw >= last - 1e-9 && yaw - last < 0.02); last = yaw; }
  assert.deepEqual(aimAt({ x: NaN, y: 0 }), { yaw: 0, pitch: 0 });
});

test('a place you name is found in the words, and nothing else is', () => {
  const at = (s: string) => { const p = placeSaid(s); return p === 'cursor' || !p ? p : `${p.across < 0.3 ? 'l' : p.across > 0.7 ? 'r' : 'm'}${p.down < 0.3 ? 't' : p.down > 0.7 ? 'b' : 'm'}`; };
  for (const [s, want] of [['你看右上角', 'rt'], ['看屏幕左下角', 'lb'], ['快看左边！', 'lm'], ['右上角你看', 'rt'], ['看一下任务栏', 'mb'], ['你往右边看', 'rm'], ['看看上面', 'mt'], ['今天好累，你看左上角那个', 'lt'],
    ['看我的鼠标', 'cursor'], ['看这里', 'cursor'], ['Look at the top right', 'rt'], ['look to the left', 'lm'], ['look here', 'cursor'], ['hey, look at the bottom left corner', 'lb']] as const) assert.equal(at(s), want, s);
  for (const s of ['你看起来很累', '右边的牙好疼', '我在左边那条路上走', '别看右边', '不要看我的鼠标', '看书', '上面说的对', '你怎么看', "don't look at the top right", 'you are right', 'he left', 'look, I am tired', '', 5, null])
    assert.equal(at(s as string), null, String(s));
  assert.equal(placeSaid('看右上角'.padStart(300, '好')), null, 'a long line is not a request');
  // Said in other words (2026-12-24, tried as the user): these were missed.
  for (const [s, want] of [['往左看', 'lm'], ['快向右看', 'rm'], ['往上看', 'mt'], ['你看，右上角！', 'rt'], ['右上角有个东西', 'rt'], ['右上角那个是什么', 'rt'], ['注意右上角', 'rt'], ['我想让你看右上角', 'rt'], ['你能看到右上角吗', 'rt'],
    ['Mumi, look left', 'lm'], ['look right!', 'rm'], ['look up', 'mt'], ['take a look at the top right', 'rt']] as const) assert.equal(at(s), want, s);
  // You telling about yourself or somebody else, what comes next, a part of a text: she turned her head to nowhere at these.
  for (const s of ['我在左边看书', '我坐在右边看着你', '妈妈在下面看店', '我今天在上面看到一只猫', '下面看你的了', '下面看你表现', '你在上面看到什么', '电影看到中间我睡着了', '我朝左边看了一眼，没人', '我往左看了一眼', '看上面这句话', '看一下这里的天气', '我看这里的人都很好',
    '在右边的窗口看视频', '别往左看', "I'll see you at the top", 'the look on the left is better', 'did you see the thing on the left', 'look up the word', 'you look right', 'I look left']) assert.equal(at(s), null, s);
  // She faces you: her left is the right of your screen, your left is its left.
  for (const [s, want] of [['看你左边', 'rm'], ['看看你的右边', 'lm'], ['往你左边看', 'rm'], ['看我左边', 'lm'], ['你看左边', 'lm'], ['look to your left', 'rm'], ['look at my left', 'lm']] as const) assert.equal(at(s), want, s);
});

const input = (over: Partial<LookInput> = {}): LookInput => ({ dt: 1 / 30, may: 'all', seen: [], pointer: null, youKnown: false, onHer: false, temper: USUAL_LOOKER, ...over });
/** Plays `seconds` of her looking; the kinds she went through, with how long each. */
function play(look: RealLook, seconds: number, at: (t: number) => Partial<LookInput>): { kind: LookKind; from: number; s: number }[] {
  const out: { kind: LookKind; from: number; s: number }[] = [];
  for (let k = 0; k < seconds * 30; k++) { const { kind } = look.frame(input(at(k / 30))); if (!kind) { if (out.length) (out.at(-1)! as { open?: boolean }).open = false; continue; }
    const last = out.at(-1) as { kind: LookKind; s: number; open?: boolean } | undefined; if (last && last.kind === kind && last.open !== false) last.s += 1 / 30; else out.push({ kind, from: k / 30, s: 1 / 30 }); }
  return out;
}
const thing = (kind: Seen['kind'], id = `${kind}:1`, x = 2): Seen => ({ id, kind, at: { x, y: 0.4 } });

test('a place you named: she looks a moment later, then back at you; once, and even while you two talk', () => {
  for (const may of ['all', 'said'] as const) {
    const turns = play(new RealLook(seeded(3)), 9, t => ({ may, seen: t > 1 ? [thing('said')] : [] }));
    assert.deepEqual(turns.map(x => x.kind), ['said', 'back'], may); assert.ok(turns[1]!.s > 1.1, `${may}: back at you ${turns[1]!.s}`);
    assert.ok(turns[0]!.from > 1.2 && turns[0]!.from < 1.6 && turns[0]!.s > 2.3, JSON.stringify(turns[0]));
  }
  assert.deepEqual(play(new RealLook(seeded(3)), 9, t => ({ may: 'none', seen: t > 1 && t < 5 ? [thing('said')] : [] })), [], 'something has her head: nothing, and nothing late');
});

test('a window that opens draws her eyes; one that was there does not, nor a second right after, nor while you talk', () => {
  assert.equal(play(new RealLook(() => 0.5), 6, t => ({ seen: t > 2 ? [thing('opened')] : [] }))[0]?.kind, 'opened');
  assert.deepEqual(play(new RealLook(() => 0.5), 6, () => ({ seen: [thing('opened')] })), [], 'there when she came');
  assert.equal(play(new RealLook(() => 0.5), 7, t => ({ seen: t > 3.5 ? [thing('opened', 'opened:2')] : t > 2 ? [thing('opened')] : [] })).filter(x => x.kind === 'opened').length, 1);
  assert.deepEqual(play(new RealLook(() => 0.5), 6, t => ({ may: 'said', seen: t > 2 ? [thing('opened')] : [] })), []);
});

test('on stage: a cursor that flies past is followed and let go once it stops; one that creeps is not', () => {
  const fly = play(new RealLook(() => 0.4), 5, t => ({ pointer: { x: t < 1 ? -2 : Math.min(2, -2 + (t - 1) * 5), y: 0 } }));
  assert.deepEqual(fly.map(x => x.kind), ['pointer']); assert.ok(fly[0]!.from < 1.6 && fly[0]!.from + fly[0]!.s < 3.6, JSON.stringify(fly));
  assert.deepEqual(play(new RealLook(() => 0.4), 5, t => ({ pointer: { x: t * 0.2, y: 0 } })), []);
});

test('she glances at the window you work in and at whoever stands with her, now and then', () => {
  const kinds = play(new RealLook(seeded(11)), 600, () => ({ seen: [thing('window'), thing('other', 'other:a'), thing('other', 'other:b', -2)] })).map(x => x.kind);
  const n = (k: LookKind) => kinds.filter(x => x === k).length;
  assert.ok(n('window') >= 6 && n('window') <= 16, `window ${n('window')}`); assert.ok(n('other') >= 14 && n('other') <= 36, `other ${n('other')}`); assert.ok(n('peek') >= 3 && n('peek') <= 11, `peek ${n('peek')}`);
});

test('a hand takes a moment: coming to her face right after a stolen look still catches her, two seconds later it does not', () => {
  const after = (late: number, seed: number) => { const look = new RealLook(seeded(seed)), temper = lookTemper({ shy: 95 }, null), kinds: (string | null)[] = []; look.peekSoon(); let over = -1;
    for (let i = 0; i < 240; i++) { const kind = look.frame(input({ temper, onHer: over >= 0 && i / 30 - over >= late })).kind; if (over < 0 && kind === null && kinds.includes('peek')) over = i / 30; kinds.push(kind); }
    return kinds.includes('aside'); };
  const seeds = [...Array(30)].map((_, n) => (n + 1) * 53);
  assert.ok(seeds.filter(s => after(0.6, s)).length >= 20); assert.equal(seeds.filter(s => after(2, s)).length, 0);
});

test('caught stealing a look: a shy one looks aside, a bold one holds it; pose sensing on: no stolen look at all', () => {
  const caught = (shy: number, seed: number) => { const look = new RealLook(seeded(seed)), temper = lookTemper({ shy }, null); look.peekSoon(); look.frame(input({ temper }));
    const turns = play(look, 5, t => ({ temper, onHer: t > 0.5 })); return { kinds: turns.map(x => x.kind), events: look.takeEvents(), first: turns[0]! }; };
  let shyAway = 0, boldAway = 0;
  for (let s = 1; s <= 60; s++) { if (caught(95, s * 131).kinds.includes('aside')) shyAway++; if (caught(5, s * 131).kinds.includes('aside')) boldAway++; }
  assert.ok(shyAway >= 45 && boldAway <= 8, `aside of 60: shy ${shyAway}, bold ${boldAway}`);
  const shy = [...Array(20)].map((_, s) => caught(95, (s + 1) * 37)).find(x => x.kinds.includes('aside'))!; assert.deepEqual(shy.events, ['shy']);
  const bold = [...Array(20)].map((_, s) => caught(5, (s + 1) * 37)).find(x => x.kinds.includes('back'))!; assert.deepEqual(bold.events, ['met']);
  const known = new RealLook(seeded(5)); known.peekSoon(); assert.deepEqual(play(known, 300, () => ({ youKnown: true })), []);
  // A cursor that lay on her face all along is no catch.
  const there = new RealLook(seeded(5)); there.peekSoon(); assert.deepEqual(play(there, 4, () => ({ onHer: true, temper: lookTemper({ shy: 95 }, null) })).map(x => x.kind), ['peek']);
});

test('while you two talk she is not caught: she looks at you openly then', () => {
  const look = new RealLook(seeded(5)), temper = lookTemper({ shy: 95 }, null); look.peekSoon(); const kinds: (string | null)[] = [];
  for (let k = 0; k < 90; k++) kinds.push(look.frame(input({ temper, may: k > 25 ? 'said' : 'all', onHer: k > 27 })).kind);
  assert.ok(kinds.includes('peek') && !kinds.includes('aside'), JSON.stringify(kinds)); assert.deepEqual(look.takeEvents(), []);
});

test('her flush of being caught keeps to her mood page: off with her blushes or her expressions, as strong as the slider', () => {
  const view = herView(), blush = (over: object) => ({ ...view, parameters: { ...view.parameters, blush: { ...view.parameters.blush, enabled: true, intensity: 35, ...over } } }) as never;
  assert.equal(blushAllowed(blush({})), 1); assert.equal(blushAllowed(blush({ enabled: false })), 0); assert.equal(blushAllowed(blush({ intensity: 0 })), 0); assert.ok(blushAllowed(blush({ intensity: 14 })) < 0.5);
  assert.equal(blushAllowed({ ...(blush({}) as object), expressions: false } as never), 0); assert.equal(blushAllowed(null), 0);
});

test('developer mode says what she really looks at', () => {
  assert.equal(lookedReadout(null), null); assert.deepEqual(lookedReadout('said'), { target: 'away', user: 0, mouse: 0, away: 1, why: '你说的地方' }); assert.equal(lookedReadout('peek')!.target, 'user');
});

test('her mood and character change it, and a usual one at her baseline is exactly the usual looker', () => {
  assert.deepEqual(lookTemper({ shy: 50, clingy: 50, lively: 50, restrained: 50 }, lookMood(herView())), { ...USUAL_LOOKER });
  const of = (her: object) => lookTemper(null, lookMood(herView(her))), usual = USUAL_LOOKER;
  assert.ok(of(SEVEN.happy).curious > usual.curious * 1.15, 'happy: more curious'); assert.ok(of({ B: 90 }).curious > usual.curious * 1.2, 'bored: looks about more');
  assert.ok(of(SEVEN.sleepy).curious < 0.75 && of(SEVEN.sleepy).quick < 0.85, 'sleepy: less and slower'); assert.ok(of(SEVEN.low).curious < 0.9, 'low: less');
  assert.ok(of(SEVEN.tense).flee > usual.flee + 0.1 && of(SEVEN.tense).stay < 0.95, 'tense: shorter, looks away sooner'); assert.ok(of(SEVEN.close).flee < usual.flee && of(SEVEN.close).fond > 1.1, 'close: holds it, looks at you more');
  assert.ok(of(SEVEN.longing).fond > 1.3, 'longing: steals more looks'); assert.ok(lookTemper({ lively: 90 }, null).curious > 1.2 && lookTemper({ restrained: 90 }, null).curious < 0.9);
  const hurt = lookTemper(null, lookMood({ ...herView(), snapshot: { ...herView().snapshot, hurt: { kind: 'sad', level: 1 } } } as never)); assert.ok(hurt.curious < 0.6 && hurt.fond < 0.6 && hurt.shy === 0, 'hurt: little draws her, and she steals no looks');
  // The same hour, different moods: how often she looks at what you are busy with.
  const looks = (her: object) => { const temper = lookTemper(null, lookMood(herView(her))); return play(new RealLook(seeded(11)), 1200, () => ({ temper, seen: [thing('window')] })).filter(x => x.kind === 'window').length; };
  const [curious, base, sleepy] = [looks({ values: { D: 90 }, B: 80 }), looks({}), looks({ A: 0.95 })]; assert.ok(curious > base * 1.2 && sleepy < base * 0.7, `${curious} ${base} ${sleepy}`);
});

test('her window takes places only: any other field, a name, too many or too far is refused whole', () => {
  const ok = { pointer: { x: 3, y: -2 }, sights: [{ id: 'opened:4', kind: 'opened', x: 1, y: 2 }] };
  assert.deepEqual(parseSightsReading(ok), ok); assert.deepEqual(parseSightsReading({ pointer: null, sights: [] }), { pointer: null, sights: [] });
  for (const bad of [null, [], { sights: [] }, { ...ok, title: 'x' }, { pointer: { x: 1, y: 2, z: 3 }, sights: [] }, { pointer: null, sights: [{ ...ok.sights[0], title: 'mail' }] }, { pointer: null, sights: [{ ...ok.sights[0], id: 'My letter' }] },
    { pointer: null, sights: [{ ...ok.sights[0], kind: 'mail' }] }, { pointer: { x: NaN, y: 0 }, sights: [] }, { pointer: null, sights: Array(13).fill(ok.sights[0]) }]) assert.equal(parseSightsReading(bad), null, JSON.stringify(bad));
  assert.deepEqual(toUnits({ x: 100, y: 0 }, { x: 0, y: 0, width: 200, height: 100 }), { x: 0, y: 1 }); assert.equal(toUnits({ x: 1, y: 1 }, { x: 0, y: 0, width: 0, height: 5 }), null);
});

function hostRig(on = true) {
  const flag = { on };
  let now = 0, follows = true, own: OwnWindow[] = []; const cursor = { x: 1900, y: 40 }, asked: string[] = [];
  const host = new SightHost({ now: () => now, followsMouse: () => follows, cursor: () => { asked.push('cursor'); return cursor; }, ownWindows: () => { asked.push('windows'); return own; }, display: () => ({ x: 0, y: 0, width: 2000, height: 1000 }) }, () => flag.on);
  const her = { x: 1500, y: 500, width: 400, height: 500 };
  return { flag, host, her, asked, tick: (ms: number) => { now += ms; }, follow: (v: boolean) => { follows = v; }, windows: (v: OwnWindow[]) => { own = v; }, read: () => host.read(her)! };
}

test('the host: the cursor only while she follows it; a new window for a few seconds, then the one you work in; what you named, a few seconds', () => {
  const w = hostRig(); assert.deepEqual(w.read(), { pointer: { x: 1, y: 2.84 }, sights: [] }, 'not cut off at her window');
  w.follow(false); w.asked.length = 0; assert.equal(w.read().pointer, null); assert.ok(!w.asked.includes('cursor'), 'follow-mouse off: the cursor is not even read'); w.host.heard('看我的鼠标'); assert.deepEqual(w.read().sights, []); assert.ok(!w.asked.includes('cursor')); w.host.forget(); w.follow(true);
  w.tick(100); w.windows([{ id: 7, bounds: { x: 0, y: 0, width: 800, height: 600 }, focused: true }]);
  assert.deepEqual(w.read().sights, [{ id: 'opened:7', kind: 'opened', x: -6.5, y: 1.99 }]);
  for (let k = 0; k < 50; k++) { w.tick(100); w.read(); } assert.deepEqual(w.read().sights, [], 'no news any more');
  for (let k = 0; k < 170; k++) { w.tick(100); w.read(); } assert.equal(w.read().sights[0]?.kind, 'window', 'where you work');
  w.host.heard('你看左下角'); const said = w.read().sights.find(s => s.kind === 'said')!; assert.ok(said.x < -7 && said.y < -0.6, JSON.stringify(said));
  w.tick(13_000); assert.ok(!w.read().sights.some(s => s.kind === 'said'), 'forgotten after a few seconds');
  // What opened while nobody asked is no news.
  w.windows([]); w.read(); w.tick(60_000); w.windows([{ id: 9, bounds: { x: 0, y: 0, width: 10, height: 10 }, focused: false }]); assert.deepEqual(w.read().sights, []);
});

test('only her own window is answered, and her own windows are never a thing to look at', () => {
  const w = hostRig(), her = { page: 4, bounds: () => w.her }; assert.ok(w.host.answer(4, her)); assert.equal(w.host.answer(5, her), null, 'another window'); assert.equal(w.host.answer(4, null), null);
  const win = (id: number, over = {}) => ({ id, focusable: true, visible: true, minimized: false, focused: false, bounds: () => w.her, ...over });
  assert.deepEqual(usableWindows([win(1), win(2, { focusable: false }), win(3), win(5, { visible: false }), win(6, { minimized: true })], 3).map(x => x.id), [1]);
});

test('off: the host reads nothing, keeps nothing of your words and tells her mood nothing', () => {
  const w = hostRig(false); w.host.heard('你看左下角'); assert.equal(w.host.read(w.her), null); assert.deepEqual(w.asked, []);
  w.flag.on = true; assert.deepEqual(w.host.read(w.her)!.sights, [], 'what you said while it was off was never taken');
  const noted: string[] = [], note = (k: string) => { noted.push(k); return true; };
  assert.equal(realLookFact({ event: 'met' }, true, note, false), false); assert.equal(realLookFact({ event: 'met' }, false, note, true), false, 'not from her window');
  for (const bad of [null, 'met', { event: 'hug' }, { event: 'toString' }, { event: 'met', more: 1 }]) assert.equal(realLookFact(bad, true, note, true), false);
  assert.deepEqual(noted, []); for (const event of ['noticed', 'met', 'shy']) assert.equal(realLookFact({ event }, true, note, true), true); assert.deepEqual(noted, ['saw-new', 'eye-contact', 'shy']);
});

test('out in full screen only the window she is shown in hears where things are', () => {
  const handlers = new Map<string, (win: string, ...a: unknown[]) => unknown>(); let shown: string | null = 'her';
  new UnboundSenseBridge<string>(() => ({ fact: () => true, poseSensing: () => false, sights: () => ({ pointer: null, sights: [] }) }), { shown: () => shown, send: () => {} }).register((c, op) => { handlers.set(c, op); });
  const ask = handlers.get(UNBOUND_REQUESTS.sights)!; assert.deepEqual(ask('her'), { pointer: null, sights: [] }); assert.equal(ask('another'), null); shown = null; assert.equal(ask('her'), null);
});
