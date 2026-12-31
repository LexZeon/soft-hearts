// 2026-12-25: three out on one full screen, "去左边" with no place to stand there. She said yes and nobody moved, and what she read next turn was wrong: "还不知道
// 你站在哪", or "换了位置" after not moving (or after moving the other way). The real stage and hosts with fake windows, her own LifeHost on her real place.
// docs/claude/2026-12-25-behind-walk.md; shared/unbound/her-position/toward.ts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { flush, ONE_DISPLAY, stageWorld } from './helpers/stage-world';
import { report, type Person, type World } from './helpers/stage-seen';
import { bodyOf } from './helpers/body-hold';
import { LifeHost, type LifeLink, type LifePorts } from '../electron/unbound/life';
import { herPositionLine, towardSpot, type LifeJournalRow, type GoWord } from '../shared/unbound/her-position';
import { buildJournalEntry, describeJournalEntry } from '../shared/memory/journal';
import { NEUTRAL_MOOD } from '../shared/unbound/director';
import type { LifeCommand } from '../shared/unbound/life/types';
import type { DisplayFacts } from '../shared/unbound/world';

const WIDE: DisplayFacts = { id: 1, ...ONE_DISPLAY };
const UPRIGHT: DisplayFacts = { id: 1, bounds: { x: 0, y: 0, width: 720, height: 1281 }, workArea: { x: 0, y: 0, width: 720, height: 1233 }, scaleFactor: 3, internal: false };
const OUT = [['__main', 1.58, 0.18], ['vrm-a', 1.55, 0.215], ['pmx-b', 1.66, 0.2]] as const;

async function three(display: DisplayFacts, count = 3): Promise<World> {
  const w = stageWorld({ displays: [display], cursor: () => 1 }), people: Person[] = [];
  w.host.enter();
  for (const [key, heightM, halfM] of OUT.slice(0, count)) {
    if (key !== '__main') { await w.host.company.set(key, true); await flush(); }
    people.push({ win: await w.ready(heightM, halfM), heightM, halfM });
  }
  for (const p of people) await report(w, p);
  return w;
}
const herOf = (w: World, key: string) => w.stage.hostOf(key)!.her;

/** Her own life on her real place on the stage: the page's go-word question, what goes in the journal and what her next turn reads. */
function lifeOf(w: World, key: string) {
  const sent: LifeCommand[] = [], rows: LifeJournalRow[] = [];
  const ports: LifePorts = { clock: () => 1_000_000, random: () => 0.5, readings: () => ({}), asleep: () => false, inCall: () => false, waiting: () => false, typing: () => false, readingAloud: () => false,
    mood: () => ({ ...NEUTRAL_MOOD }), lastInteractionAt: () => null, answered: () => true, every: () => () => {}, journal: row => rows.push(row), body: bodyOf() };
  const link: LifeLink = { ...herOf(w, key).lifeLink(), shown: () => true, fullscreen: () => false, out: () => true, send: command => sent.push(command),
    arrived: () => {}, peekActive: () => false, interruptPeek: () => {}, changed: () => {} };
  const life = new LifeHost(ports, link);
  /** The page's two reports for the walk under way: it ends at its goal, or eased out this many metres short of it. */
  const stops = (shortM: number) => {
    const start = sent.flatMap(c => (c.type === 'start' && c.plan.walk ? [{ id: c.id, walk: c.plan.walk }] : [])).at(-1)!;
    life.report({ id: start.id, phase: shortM ? 'easing' : 'playing', at: { xM: start.walk.xM + shortM, depthM: start.walk.depthM } });
    life.report({ id: start.id, phase: 'done' });
  };
  return { life, stops, ask: (word: GoWord, more: { percent?: number; metres?: number } = {}) => life.goAsk({ goBeat: word, ...more }), rows, walks: () => sent.flatMap(c => (c.type === 'start' && c.plan.walk ? [c.plan.walk] : [])),
    reads: (language = 'zh-CN') => { const now = herOf(w, key).facts()!; return herPositionLine(now.spot, { ...now.facts, language, lastGo: life.takeGoOutcomes() }); } };
}

test('no place that way: she stays where she is and reads that, in the same words for every way it came out wrong', async () => {
  // [screen, who, told, what it did before]
  for (const [display, key, word] of [
    [WIDE, '__main', 'go-left'],     // no spot worked out: read as "where you stand is not known"
    [WIDE, '__main', 'go-middle'],
    [UPRIGHT, '__main', 'go-left'],  // the spot is where she already is: read as "you changed place"
    [UPRIGHT, 'vrm-a', 'go-right'],  // the spot is farther left: she walked the other way, and read "you changed place"
  ] as const) {
    const w = await three(display), her = lifeOf(w, key), was = { ...herOf(w, key).placement! };
    assert.equal(her.ask(word), 'stay', `${display.bounds.width} ${key} ${word}`);
    assert.deepEqual(her.walks(), []);
    assert.deepEqual(herOf(w, key).placement, was);
    assert.deepEqual(her.rows.map(r => r.type === 'go-beat' ? [r.outcome, r.why] : r.type), [['stayed', 'no-room']]);
    const read = her.reads();
    assert.match(read, /没有动，那边被别人占着，没有你能站的空位/u, read);
    assert.doesNotMatch(read, /换了位置|还不知道你站在哪/u);
    w.host.exit(); w.host.quit();
  }
});

test('a step where a walk was asked (the rest is taken): she does not make it, and reads that she did not move', async () => {
  const w = await three(WIDE), her = lifeOf(w, 'vrm-a'), was = { ...herOf(w, 'vrm-a').placement! };
  assert.equal(her.ask('go-left'), 'stay'); // before: she shifted a tenth of a metre, journalled as a walk, and read "you changed place"
  assert.deepEqual(her.walks(), []);
  assert.deepEqual(herOf(w, 'vrm-a').placement, was);
  assert.deepEqual(her.rows.map(r => r.type === 'go-beat' ? [r.outcome, r.why, r.metres] : r.type), [['stayed', 'no-room', null]]);
  const read = her.reads();
  assert.match(read, /到左边——没有动，那边被别人占着，没有你能站的空位/u, read);
  assert.doesNotMatch(read, /换了/u);
  w.host.exit(); w.host.quit();
});

test('a good part of the way: she walks there and reads that it was not the spot she wrote', async () => {
  const w = await three(UPRIGHT), her = lifeOf(w, '__main');
  assert.equal(her.ask('go-corner'), 'go');
  assert.equal(her.walks().length, 1);
  her.stops(0); // there
  const read = her.reads();
  assert.match(read, /到角落——换了地方，但那边被别人占着，没到你写的位置/u, read);
  assert.match(her.reads('en') || '', /^You are /u);
  w.host.exit(); w.host.quit();
});

test('before she answers she can read which sides are taken; with room, or alone, nothing is said', async () => {
  const w = await three(WIDE);
  const read = lifeOf(w, '__main').reads();
  assert.match(read, /左边、中间现在有别人占着，没有你能站的空位。/u, read);
  assert.match(lifeOf(w, '__main').reads('en'), /Others have the left and the middle of the screen: there is no free spot for you there now\./u);
  w.host.exit(); w.host.quit();

  const alone = await three(WIDE, 1), her = lifeOf(alone, '__main');
  assert.doesNotMatch(her.reads(), /占着/u);
  assert.equal(her.ask('go-left'), 'go');
  her.stops(0);
  assert.match(her.reads(), /到左边——换了位置，现在就在上面说的地方/u);
  alone.host.exit(); alone.host.quit();
});

test('toward the spot named: there, part of the way, or not that way', () => {
  const here = { across: 0.8, size: 1 }, left = { across: 0.2, size: 1 }, near = { across: 0.8, size: 1.3 };
  for (const [want, got, is] of [
    [left, left, 'there'], [left, { across: 0.33, size: 1 }, 'there'], [left, { across: 0.5, size: 1 }, 'part'], [left, { across: 0.78, size: 1 }, 'no'], [left, { across: 0.9, size: 1 }, 'no'], [left, { across: 0.8, size: 0.6 }, 'no'],
    [left, { across: 0.72, size: 1 }, 'no'], [left, { across: 0.57, size: 1 }, 'part'], // a step of the way is not the way; over a third of it is
    [near, { across: 0.8, size: 1.05 }, 'no'],
    [near, near, 'there'], [near, { across: 0.5, size: 1.3 }, 'there'], [near, { across: 0.8, size: 1.15 }, 'part'], [near, here, 'no'], [near, { across: 0.5, size: 1 }, 'no'],
  ] as const) assert.equal(towardSpot(here, want, got), is, `${JSON.stringify(want)} ${JSON.stringify(got)}`);
});

test('already on the side she wrote: a step toward the spot is still a step, not an arrival', () => {
  const here = { across: 0.35, size: 1 };
  for (const [want, got, is] of [
    [0.19, 0.30, 'no'], [0.09, 0.30, 'no'], // 0.05 of the screen, on the same side as before and short of the spot
    [0.09, 0.22, 'part'], [0.19, 0.20, 'there'], [0.09, 0.10, 'there'],
  ] as const) assert.equal(towardSpot(here, { across: want, size: 1 }, { across: got, size: 1 }), is, `${want} ${got}`);
});

test('the journal keeps the new reason as a closed word, and says it', () => {
  const entry = buildJournalEntry({ type: 'go-beat', characterId: 'gene', word: 'go-left', outcome: 'stayed', why: 'no-room', metres: null } as never, 0);
  assert.ok(entry);
  assert.match(describeJournalEntry(entry!, (text: string, ...args: unknown[]) => text.replace(/\{(\d)\}/gu, (_m: string, i: string) => String(args[Number(i)] ?? ''))), /旁边站着别人，那边没有空位/u);
});

test('the size is reached but the side is farther off: she comes, and does not read that she got part of the way there', async () => {
  const w = await three(UPRIGHT), her = lifeOf(w, 'pmx-b');
  assert.equal(her.ask('go', { percent: 10, metres: 3 }), 'go');
  assert.ok(her.walks()[0]!.xM >= herOf(w, 'pmx-b').placement!.xM, 'away from the side she wrote');
  her.stops(0);
  const read = her.reads();
  assert.match(read, /到指定位置——换了地方，但那边被别人占着，没到你写的位置/u, read);
  assert.doesNotMatch(read, /过来一部分/u);
  w.host.exit(); w.host.quit();
});

test('a turn while she is still walking reads that, not that she has changed place; broken off on the way, the next one reads so', async () => {
  const w = await three(WIDE, 1), her = lifeOf(w, '__main');
  assert.equal(her.ask('go-left'), 'go');
  const first = her.reads();
  assert.match(first, /到左边——还在路上，没到/u, first);
  assert.doesNotMatch(first, /换了位置/u);
  assert.doesNotMatch(her.reads(), /位置记号/u); // told once
  her.stops(0.8); // your pull or click: the walk eases out short of where it was going
  const after = her.reads();
  assert.match(after, /到左边——半路停下了，没有到位/u, after);
  w.host.exit(); w.host.quit();

  const x = await three(WIDE, 1), unread = lifeOf(x, '__main');
  unread.ask('go-left'); unread.stops(0.8);
  const only = unread.reads();
  assert.match(only, /到左边——半路停下了/u, only);
  assert.doesNotMatch(only, /换了位置|还在路上/u);
  x.host.exit(); x.host.quit();

  const y = await three(UPRIGHT), partly = lifeOf(y, '__main');
  partly.ask('go-corner');
  assert.match(partly.reads(), /到角落——还在路上；那边被别人占着，到不了你写的位置/u);
  y.host.exit(); y.host.quit();
});

test('she goes in on the way: the walk is not read as done', async () => {
  const w = await three(WIDE, 1), her = lifeOf(w, '__main');
  her.ask('go-left'); const facts = herOf(w, '__main').facts()!;
  her.life.stop();
  assert.match(herPositionLine(facts.spot, { ...facts.facts, lastGo: her.life.takeGoOutcomes() }), /到左边——半路停下了/u);
  w.host.exit(); w.host.quit();
});
