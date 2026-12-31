// I-306 「被你碰、陪着你，她心里记得」 (docs/claude/2026-12-22-mood-together.md). Each link from the app's own wiring to her mood: a click or
// a pull through the touch brain, company through the line senses-listen-wiring writes, a fling through the drag stage-wiring makes, a wave
// through the services' pose host, her own things through the mood host's second tick. Invented days on a mocked clock.
// Reads as text (test-affected selects this test when they change): 'electron/wiring/senses-listen-wiring.ts', 'electron/wiring/stage-wiring.ts'.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { MoodHost } from '../electron/mood/mood';
import { companyNow, flingWatch } from '../electron/mood/company';
import { createTouchBrain } from '../electron/mood/touch/brain';
import { CompanionService } from '../electron/brain/companion';
import { PetWindowDrag } from '../electron/stage/pet-window-drag'; // no-pet-ok: the existing class name
import { EMPTY_POSE_SIGNAL, type PoseSignal } from '../shared/senses/pose-signals';
import { decideTouchSpeech } from '../shared/behaviors/touch-response/speak';
import { wiringNodes } from './helpers/wiring-source';

const SECOND = 1_000, MINUTE = 60_000, HOUR = 60 * MINUTE, START = new Date(2027, 0, 10, 10, 0, 0).getTime();
const near = (actual: number, expected: number, by = 0.05) => assert.ok(Math.abs(actual - expected) <= by, `${actual} != ${expected}`);

async function withService(t: TestContext, run: (service: CompanionService, pass: (ms: number, step?: () => void) => void) => void | Promise<void>,
  options: ConstructorParameters<typeof CompanionService>[2] = {}) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: START });
  t.mock.method(Math, 'random', () => 0.5); // her boredom's rate and grace are drawn each round: the same draw every run
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-mood-together-'));
  const service = new CompanionService(directory, () => {}, options);
  try {
    await service.mood.load();
    service.mood.activate('gene');
    // One-second mood ticks, as the app's clock makes them (she may not express anything: no cue gets in the way).
    const pass = (ms: number, step?: () => void) => { for (let t2 = 0; t2 < ms; t2 += SECOND) { t.mock.timers.tick(SECOND); step?.(); service.mood.tick(false); } };
    service.mood.tick(false);
    await run(service, pass);
  } finally {
    t.mock.timers.reset();
    await service.flush().catch(() => {});
    await rm(directory, { recursive: true, force: true });
  }
}
const mood = (host: MoodHost) => host.get().snapshot;
const trendIds = (host: MoodHost) => (host as unknown as { profiles: Map<string, { state: { trend: { id: string }[]; recentEventIds: string[] } }> })
  .profiles.get('gene')!.state.recentEventIds;
const count = (host: MoodHost, prefix: string) => trendIds(host).filter(id => id.startsWith(prefix)).length;

/** The argument of the one call the wiring makes to `callee`, evaluated over `env`. */
function wired<T>(match: (node: ts.Node, ast: ts.SourceFile) => node is ts.CallExpression | ts.NewExpression, env: Record<string, unknown>): T {
  const found = wiringNodes(match);
  assert.equal(found.length, 1, 'the wiring makes this once');
  const code = ts.transpileModule(`return (${found[0].node.getText(found[0].ast)});`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  return new Function(...Object.keys(env), code)(...Object.values(env)) as T;
}

test('a click or a pull eases boredom 3, at most 20 an hour, and only boredom: longing and the interaction clock stay', async t => {
  await withService(t, (service, pass) => {
    const host = service.mood, brain = createTouchBrain({ mood: () => host, dispositions: () => ({}) as never });
    pass(HOUR);
    const before = mood(host);
    assert.ok(before.boredom > 90, `bored: ${before.boredom}`);
    const click = () => brain.touch({ kind: 'click', part: 'head', side: null, where: 'pet', at: Date.now() } as never); // no-pet-ok: the touch place's existing word
    click();
    near(mood(host).boredom, before.boredom - 3);
    assert.equal(mood(host).lastInteractionAt, before.lastInteractionAt, 'not a full interaction');
    assert.equal(mood(host).longing, before.longing);
    // Nine more separate touches: what each click itself takes off (her boredom goes on rising between them).
    let eased = 3;
    for (let i = 0; i < 9; i++) { pass(20 * SECOND); const from = mood(host).boredom; click(); eased += from - mood(host).boredom; }
    near(eased, 20, 0.5);
    pass(HOUR);
    const later = mood(host).boredom;
    click();
    near(mood(host).boredom, later - 3); // a new hour
    const chance = (boredom: number) => decideTouchSpeech({ kind: 'click', part: 'head', count: 1, strength: 0, heldMs: 0, values: mood(host).values,
      baseline: host.get().parameters.baseline, evidence: 1, boredom, longing: 0, dispositions: {}, sleepy: false, asleep: false, sinceSpokeMs: null } as never, () => 0.99).chance;
    assert.ok(chance(mood(host).boredom) < chance(later), 'eased: a touch is a little less likely to be answered out of boredom');
    brain.dispose?.();
  });
});

test('one merged pull counts once, when it ends', async t => {
  await withService(t, (service, pass) => {
    const host = service.mood, brain = createTouchBrain({ mood: () => host, dispositions: () => ({}) as never });
    pass(30 * MINUTE);
    const from = mood(host).boredom;
    const pull = (ended: string) => brain.touch({ kind: 'pull', part: 'hand', side: null, where: 'unbound', at: Date.now(), strength: 0.3, heldMs: 800, ended } as never);
    pull('holding');
    assert.equal(mood(host).boredom, from, 'still holding');
    pull('released');
    near(mood(host).boredom, from - 3);
    brain.dispose?.();
  });
});

test('watching together (the wiring\'s own line): boredom rises as always, so she speaks first when she always did; a 25 minute watch is one moment', async t => {
  await withService(t, (service, pass) => {
    const host = service.mood;
    let watching = false;
    const source = wired<void>((node): node is ts.CallExpression => ts.isCallExpression(node) && node.expression.getText() === 'companion.mood.company.from',
      { companion: { mood: host }, companyNow, watchConditions: () => ({ watch: watching }) });
    void source;
    pass(10 * MINUTE);
    const rise = (ms: number) => { const from = mood(host).boredom; pass(ms); return mood(host).boredom - from; };
    const usual = rise(5 * MINUTE); // the card's own rate this round
    assert.ok(usual > 6, `rising: ${usual}`);
    watching = true; near(rise(5 * MINUTE), usual); // 一起看、一起听 keep their own rules
    watching = false; near(rise(5 * MINUTE), usual);
    assert.equal(count(host, 'moment-watched-'), 0, 'a five minute watch is not one');
    const before = mood(host).values;
    watching = true; pass(12 * MINUTE); watching = false; pass(MINUTE); // her window hidden for a minute: the same watch
    watching = true; pass(12 * MINUTE); watching = false; pass(5 * MINUTE);
    assert.equal(count(host, 'moment-watched-'), 1);
    assert.ok(mood(host).values.O > before.O && mood(host).values.E > before.E);
  });
});

test('her own things give a little back after three minutes, once a stretch, and ease no boredom', async t => {
  await withService(t, (service, pass) => {
    const host = service.mood, start = (activity: 'humming' | 'daydream' | 'thinking') =>
      service.herLife.startNow('gene', activity, { parameters: host.get().parameters, mood: 'calm', localMinute: 600 });
    start('humming');
    pass(2 * MINUTE);
    assert.equal(count(host, 'moment-own-humming-'), 0, 'not yet');
    const before = mood(host);
    pass(5 * MINUTE);
    assert.equal(count(host, 'moment-own-humming-'), 1);
    assert.ok(mood(host).values.E > before.values.E);
    assert.equal(mood(host).reason, before.reason, 'never her reason');
    assert.ok(mood(host).boredom >= before.boredom);
    start('daydream'); pass(5 * MINUTE);
    assert.equal(count(host, 'moment-own-daydream-'), 0, 'one family, 45 minutes apart');
    pass(45 * MINUTE); start('daydream'); pass(5 * MINUTE);
    assert.equal(count(host, 'moment-own-daydream-'), 1);
    pass(45 * MINUTE); start('thinking'); pass(5 * MINUTE);
    assert.equal(count(host, 'moment-own-thinking-'), 1);
  });
});

test('a return is worth more the longer you were away: ×0.54, ×1, ×1.5', async t => {
  const gain = async (minutes: number, via: 'arrive' | 'presence') => {
    let out = 0;
    await withService(t, service => {
      const host = service.mood, before = mood(host).values.O;
      if (via === 'arrive') host.moments.arrive('gene', minutes * MINUTE); else host.moments.presence({ presence: 'back', awayMinutes: minutes });
      out = mood(host).values.O - before;
    });
    return out;
  };
  for (const via of ['arrive', 'presence'] as const) {
    const [short, two, eight] = [await gain(10, via), await gain(120, via), await gain(480, via)];
    near(short / two, 0.54, 0.02); near(eight / two, 1.48, 0.03);
  }
});

test('she catches your wave in her small window: the waved moment (closeness), shared with eye contact', async t => {
  await withService(t, (service, pass) => {
    const host = service.mood, wave: PoseSignal = { ...EMPTY_POSE_SIGNAL, present: true, confidence: 0.9, facing: 'toward', posture: 'sitting', events: ['wave'] };
    service.herLifeTick(true);
    const before = mood(host).values.O;
    service.pose.signal(wave, Date.now());
    assert.equal(count(host, 'moment-waved-'), 1);
    assert.ok(mood(host).values.O > before);
    assert.equal(host.moments.eyeContact('gene'), false, 'one family with eye contact');
    pass(SECOND);
  }, { pose: { random: () => 0 } });
});

test('her window flung about (the wiring\'s own drag): N and C up once in ten minutes, fright, and she looks; a slow or one-way drag is nothing', async t => {
  await withService(t, (service, pass) => {
    const host = service.mood;
    let cursor = { x: 900, y: 500 }, bounds = { x: 700, y: 300, width: 400, height: 560 };
    const screen = { getCursorScreenPoint: () => ({ ...cursor }), getDisplayNearestPoint: () => ({ workArea: { x: 0, y: 0, width: 3840, height: 2000 } }) };
    const window = { getBounds: () => ({ ...bounds }), setBounds: (next: typeof bounds) => { bounds = { ...next }; } };
    const drag = wired<PetWindowDrag>((node): node is ts.NewExpression => ts.isNewExpression(node) && node.expression.getText() === 'PetWindowDrag', // no-pet-ok: the existing class name
      { PetWindowDrag, pet: window, screen, flingWatch, needs: { companion: { mood: host } } }); // no-pet-ok: the existing names
    pass(2 * MINUTE);
    const move = (path: (i: number) => number, samples: number, diagonal = false) => { drag.start('move'); for (let i = 0; i < samples; i++) { cursor = { x: path(i), y: diagonal ? path(i) - 400 : 500 }; t.mock.timers.tick(16); } drag.stop(); t.mock.timers.tick(SECOND); };
    const flung = (i: number) => 900 + (Math.floor(i / 6) % 2 ? 240 - (i % 6) * 40 : (i % 6) * 40);
    move(i => 900 + i * 3, 200);                    // slow
    move(i => 200 + i * 60, 40);                    // fast, one way (to another screen)
    move(i => 900 + (Math.floor(i / 60) % 2 ? -1 : 1) * (i % 60) * 2, 300); // slow back and forth
    move(i => 900 + (Math.floor(i / 20) % 2 ? 20 - i % 20 : i % 20) * 6, 200); // an unhurried rocking: turns often, never fast
    move(flung, 17, true);                           // slantwise there, back and there: two turns, not a fling
    assert.equal(count(host, 'moment-shaken-'), 0);
    const before = mood(host);
    move(flung, 90);
    const after = mood(host);
    assert.equal(count(host, 'moment-shaken-'), 1);
    assert.ok(after.values.N > before.values.N + 3 && after.values.C > before.values.C + 2 && after.values.E < before.values.E);
    assert.equal(after.context, 'fright');
    assert.equal(after.cue?.kind, 'look', 'she looks at you');
    pass(MINUTE);
    move(flung, 90);
    assert.equal(count(host, 'moment-shaken-'), 1, 'once in ten minutes');
  });
});
