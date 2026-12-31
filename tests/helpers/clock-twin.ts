/**
 * Two of her, side by side, live the same day second by second: the user talks, goes and comes back, somebody else sits there, she waits for answers,
 * the characters change, the computer sleeps. For one of them the user also keeps setting the computer's clock. Nothing else differs, so the simple
 * reference is the other one: both must do the same things at the same second, and every time either keeps must be apart by exactly how far the
 * clock was set (0 = left behind, twice = moved twice). The real hosts on the app's own wiring (own-lines-app.ts). Made-up words only.
 */
import { app, NOW, SEC, MIN } from './own-lines-app';
import { seeded } from './seeded';
import { HerLifeHost } from '../../electron/stage/her-life/host';
import { HerNeedsHost } from '../../electron/mood/her-needs/host';
import { InteractionBudgetHost } from '../../electron/initiative/interaction-budget/host';
import { budgetCreditKind } from '../../electron/brain/companion-pure';
import { createUserActivity } from '../../electron/senses/user-activity';
import { UserActivityTracker } from '../../shared/behaviors/user-activity/track';
import { DEFAULT_MOOD_PARAMETERS } from '../../shared/foundation/mood';
import type { WaitForAnswer } from '../../electron/initiative/moments/wait-answer';
import type { AlarmStore } from '../../electron/initiative/moments/alarm-store';

const HOUR = 60 * MIN, FURTHEST = 5 * HOUR;
const AFTERNOON = 14 * 60; // both read this minute of the day, so an hour of the day never tells them apart

export type Step = { ms: number } & ({ do: 'nothing' | 'visitor' | 'switch' | 'typing' | 'full' | 'hand' | 'hug' | 'leave' | 'back' } | { do: 'set'; by: number } | { do: 'sleep'; for: number; late: boolean }
  | { do: 'talk'; wait: number | null; word: boolean } | { do: 'alarm'; on: 'hug' | 'back' | null });

/** One day's script: what happens and when, the clock's moves among it (the other one skips those). */
export function script(seed: number, steps: number): Step[] {
  const r = seeded(seed), pick = <T>(...of: T[]): T => of[Math.floor(r() * of.length)]!, out: Step[] = [];
  const quiet = seed % 2 === 0; // little happens: long enough alone for her to want to say something
  let off = 0;
  for (let i = 0; i < steps; i++) {
    const ms = pick(1, 1, 2, 3, 5) * SEC, x = r();
    if (x < 0.02) {
      const size = pick(12 * SEC, 40 * SEC, 2 * MIN, 17 * MIN, HOUR, 3 * HOUR), by = (r() < 0.5 ? -1 : 1) * Math.round(size * (0.9 + r() * 0.2));
      if (Math.abs(off + by) <= FURTHEST) { off += by; out.push({ ms, do: 'set', by }); continue; }
    }
    if (quiet && r() < 0.9) out.push({ ms, do: 'nothing' });
    else if (x < 0.024) out.push({ ms, do: 'sleep', for: pick(40 * SEC, 4 * MIN, 25 * MIN), late: r() < 0.5 });
    else if (x < 0.05) out.push({ ms, do: 'talk', wait: r() < 0.7 ? pick(60, 120, 180) : null, word: r() < 0.2 });
    else if (x < 0.06) out.push({ ms, do: pick('leave', 'back') });
    else if (x < 0.067) out.push({ ms, do: 'visitor' });
    else if (x < 0.071) out.push({ ms, do: 'switch' });
    else if (x < 0.078) out.push({ ms, do: 'typing' });
    else if (x < 0.084) out.push({ ms, do: 'full' });
    else if (x < 0.093) out.push({ ms, do: pick('hand', 'hug') });
    else if (x < 0.1) out.push({ ms, do: 'alarm', on: pick('hug', 'back', null) });
    else out.push({ ms, do: 'nothing' });
  }
  return out;
}

/** What was already on its way is done: no disk here, so two turns of the loop are plenty. */
const settle = async () => { for (let i = 0; i < 2; i++) await new Promise<void>(resolve => setImmediate(resolve)); };

async function her(seed: number, sets: boolean) {
  const random = seeded(seed ^ 0x5eed), s = { input: 1_000_000, here: true, typing: false, full: false, wall: () => NOW, up: () => 1_000_000, off: 0, turn: 0, late: 0 }, log: string[] = [];
  const now = () => s.wall(), power = new Map<string, () => void>(), tracker = new UserActivityTracker();
  let clock: () => number = now;
  const budget = new InteractionBudgetHost({ clock: now }), life = new HerLifeHost({ file: () => null, diagnosticsFile: () => null, developerMode: () => false, changed: () => {}, clock: now, random });
  const needs = new HerNeedsHost({ file: () => null, diagnosticsFile: () => null, developerMode: () => false, changed: () => {}, lift: () => {}, clock: now, random, balance: id => budget.room(id, 'need').factor,
    spent: (id, need, at) => { budget.spend(id, 'need', `need:${need}:${at}`); } });
  await life.load(); await needs.load();
  const activity = createUserActivity({ directory: () => null, idleSeconds: () => (s.up() - s.input) / 1000, windowFocused: () => false, clock: () => clock(), tracker, power: { on: (event, listener) => { power.set(event, listener); } } });
  await activity.load();
  const real = Math.random; Math.random = random;
  const a = await app(undefined, '{"text":"还在忙吗"}', { own: true, dry: true, random, activity: activity as never, localMinute: () => AFTERNOON,
    companion: { budget, herNeeds: needs, herLife: life } });
  Math.random = real;
  s.wall = () => a.clock.now; s.up = () => a.clock.up; s.input = a.clock.up; clock = a.mood.clock;
  a.mood.onClockMoved(life, budget, needs); // electron/brain/companion.ts
  a.mood.setBudgetObserver((id, note) => { budget.credit(id, budgetCreditKind(note), note.id, note.at); });
  a.mood.setInteractionObserver((id, kind, amount) => { life.interact(id); needs.interact(id, kind, amount); });
  a.around.fullscreenMomentReading = () => ({ unbound: true, fullscreen: s.full, unsure: false });
  const store = (a.around.herAlarms as { store: AlarmStore }).store; await store.load();
  const moments = a.loop.moments as unknown as { tick(): void; ports: { state: { load(): Promise<void> } } };
  await moments.ports.state.load(); // read from the disk now: not at some step in the middle, which would come sooner for one than for the other
  const say = (what: unknown) => { log.push(JSON.stringify(what, (_key, value) => typeof value === 'number' && value > 1e12 ? `T${value - a.clock.now}` : value)); };
  const push = a.journal.push.bind(a.journal);
  a.journal.push = (...rows: unknown[]) => { for (const row of rows) say(row); return push(...rows); };

  const act = (step: Step): void => {
    const waits: WaitForAnswer = a.waits, who = a.who.current;
    switch (step.do) {
      case 'set': if (sets) { a.clock.now += step.by; s.off += step.by; } break;
      case 'sleep': power.get('suspend')?.(); a.clock.up += step.for;
        if (step.late && sets) a.mood.clock(); // the wall clock is read before it has caught up
        a.clock.now += step.for; power.get('resume')?.(); break;
      case 'talk': {
        const id = `turn${++s.turn}`, at = a.clock.now; s.input = a.clock.up;
        a.mood.event({ type: 'chat', id }, who); waits.userTurn(at, id, a.who.visitor); say({ kept: waits.chatTurn(null, at) });
        if (step.word) say({ woke: store.textHits(who, '面试', a.mood.clock()).length });
        if (step.wait) say({ takes: waits.take(null, id, step.wait, '明天见。') });
        waits.shown(id); break;
      }
      case 'leave': s.here = false; break;
      case 'back': s.here = true; break;
      case 'visitor': a.who.visitor = !a.who.visitor; break;
      case 'switch': a.who.current = who === 'gene' ? 'mumi' : 'gene'; a.mood.activate(a.who.current, structuredClone(DEFAULT_MOOD_PARAMETERS)); break;
      case 'typing': s.typing = !s.typing; if (s.typing) a.needs.pending.set('x', { kind: 'chat' }); else a.needs.pending.delete('x'); break;
      case 'full': s.full = !s.full; break;
      case 'hand': a.mood.event({ type: 'rua', id: `hand${++s.turn}`, effectiveMs: 900 }, who); break;
      case 'hug': a.mood.moments.note('hug', who, `hug${++s.turn}`); break;
      case 'alarm': store.addHer(who, { at: null, on: step.on, talk: step.on ? null : '面试', note: '问问' }, a.mood.clock()); break;
      case 'nothing':
    }
  };
  /** The one-second tick of the app (electron/wiring/clock-wiring.ts), in its order. */
  const live = async (step: Step): Promise<void> => {
    const outside = Math.random; Math.random = random;
    try {
      act(step);
      a.clock.now += step.ms; a.clock.up += step.ms; if (s.here) s.input = a.clock.up;
      activity.tick(); moments.tick(); a.loop.opening.tick(); a.impulse.tick(); a.mood.moments.presence(activity.presence()); a.loop.loop.sweep();
      a.mood.tick(true);
      const view = a.mood.get(), at = a.clock.now, id = view.characterId!;
      budget.observe(id, { weights: view.parameters.weights, night: false });
      life.tick(id, { now: at, expressions: true, canExpress: true, phase: view.snapshot.phase, lastInteractionAt: view.snapshot.lastInteractionAt, fatigue: view.fatigue?.phase, parameters: view.parameters, mood: view.snapshot.primary, localMinute: AFTERNOON } as never);
      needs.tick(id, { now: at, day: 'today', canExpress: true, expressions: true, phase: view.snapshot.phase, lastInteractionAt: view.snapshot.lastInteractionAt, fatigue: view.fatigue?.phase, fatigueF: 0, boredom: view.snapshot.boredom,
        longing: view.snapshot.longing, mood: view.snapshot.primary, channels: {}, parameters: view.parameters, localMinute: AFTERNOON } as never);
      await settle();
      const line = a.offered.shift();
      if (line) { const seen = random() < 0.8; say({ line: seen }); if (seen) say({ kept: await a.loop.loop.ack(line) }); await settle(); }
      say([view.snapshot.primary, view.snapshot.cue?.kind ?? null, view.characterId, activity.presence(), life.view(id)?.activity ?? null, needs.view(id)?.id ?? null, waits(a.waits)]);
    } finally { Math.random = outside; }
  };
  const roots = { mood: a.mood, loop: a.loop.loop, opening: a.loop.opening, impulse: a.impulse, gate: a.gate, moments: a.loop.moments, waits: a.waits, alarms: a.around.herAlarms, store, life, needs, budget, tracker, said: a.mood.moments.recent };
  return { a, log, live, s, roots: () => ({ ...roots, away: activity.awayStretch() }) };
}
const waits = (one: WaitForAnswer) => one.view()?.phase ?? null;

/** Where a time is noted once and stays as it was noted, on purpose. */
export const STAYS = [
  /^opening\.(held\.held|decided\.<\d+>)\.cue\.(at|until)$/u, // the turn she paid for, as noted: her mood finds it (MoodHost.asOf)
  /^loop\.pending\.(claim|message\.origin)\.(at|saidAt)$/u, // the same turn, and the line's own date in the chat record
  /\.moment\.facts\.dueAt$/u, // an hour of the day (an alarm without one is not told it)
  /^mood\.boredomTiming\.rounds\./u, // the developer's view only: when this round of her boredom began
  /^life\.characters\.<\w+>\.log\./u, // what she did, by the hours the clock showed then: for her diary
  /^mood\.(touchFeed\.sessions|fatigue\.rests|idleGesture)\./u, // the developer's view only
  /^(loop|gate)\.lastNow$/u, // the latest hour seen: starts again after a move, on purpose
  /^opening\.chooser\.history\./u, // when she last chose, as noted: read through MoodHost.asOf (audit-c646-648-clock.test.ts reads it that way)
  /^waits\.kept\.turnAt$/u, // names a chat turn by when it was archived
];
const SKIP = new Set(['lastSaveScheduledAt' /* goes with a real timer */, 'ports', 'options', 'deps', 'knobs', 'directory', 'clock', 'parameters', 'clockFollowers', 'saveTimer', 'timer', 'queue']);

/** Every number either keeps, side by side: a time is apart by `off`, anything else is the same. */
export function apart(one: unknown, other: unknown, off: number, where = '', seen = new Set<object>(), out: string[] = []): string[] {
  if (out.length > 12) return out;
  if (typeof other === 'number' || typeof one === 'number') {
    if (one === other && (typeof other !== 'number' || !Number.isFinite(other) || !(Math.abs(other) > 1e12) || off === 0)) return out;
    if (STAYS.some(path => path.test(where))) return out;
    if (other === 0 && Math.abs(one as number) < 1e11) return out; // 0: never, and hours beside 1970 still are
    const time = typeof other === 'number' && other > 1e12 && other < 1e15 /* later than that: no end */, by = (one as number) - (other as number);
    if (!(Math.abs(by - (time ? off : 0)) < 1e-6)) out.push(`${where}: ${String(one)} / ${String(other)} (apart ${by}, the clock ${off})`);
    return out;
  }
  if (!one || !other || typeof one !== 'object' || typeof other !== 'object') { if (typeof one !== typeof other || (one === null) !== (other === null)) out.push(`${where}: ${typeof one} / ${typeof other}`); return out; }
  if (seen.has(other) || Object.getPrototypeOf(other)?.constructor?.name === 'Timeout' || other instanceof AbortController || other instanceof Promise) return out;
  if (typeof (other as { endedAt?: unknown }).endedAt === 'number') return out; // a reminder or an alarm that is over: only kept so it cannot come back
  seen.add(other);
  const entries = (value: object): [string, unknown][] => value instanceof Map ? [...value].map(([key, item], i) => [`<${/^(gene|mumi)$/u.test(String(key)) ? String(key) : i}>`, item]) : value instanceof Set || value instanceof WeakSet || value instanceof WeakMap ? []
    : Object.entries(value).filter(([key, item]) => !SKIP.has(key) && typeof item !== 'function' && item !== undefined);
  const a = new Map(entries(one)), b = new Map(entries(other));
  if (one instanceof Map && a.size !== b.size) out.push(`${where}: ${a.size} / ${b.size} kept`);
  for (const [key, item] of b) if (a.has(key)) apart(a.get(key), item, off, where ? `${where}.${key}` : key, seen, out);
  return out;
}

/** One day of both. What went differently first, or null. */
export async function day(seed: number, steps: number): Promise<{ wrong: string[] | null; did: string[]; moves: number }> {
  const before = process.env.SOFT_HEARTS_HER_ALARMS; process.env.SOFT_HEARTS_HER_ALARMS = '1';
  const plan = script(seed, steps), set = await her(seed, true), left = await her(seed, false);
  const did: string[] = [];
  let moves = 0;
  try {
    for (const [i, step] of plan.entries()) {
      await set.live(step); await left.live(step);
      if (step.do === 'set') moves++;
      const from = set.log.length === left.log.length ? set.log.findIndex((line, n) => line !== left.log[n]) : Math.max(0, [...set.log, ''].findIndex((line, n) => line !== left.log[n]));
      const wrong = from >= 0 ? [`did: ${set.log.slice(from, from + 3).join(' | ')}`, `left alone: ${left.log.slice(from, from + 3).join(' | ')}`] : step.do === 'set' || step.do === 'sleep' || i % 50 === 0 || i === plan.length - 1 ? apart(set.roots(), left.roots(), set.s.off) : [];
      if (wrong.length) return { wrong: [`seed ${seed}, step ${i} (${JSON.stringify(step)}), set by ${set.s.off} ms in all`, ...wrong], did: left.log, moves };
      if (i < plan.length - 1) { set.log.length = 0; const kept = left.log.splice(0).filter(line => !line.startsWith('[')); did.push(...kept); }
    }
    return { wrong: null, did, moves };
  } finally {
    await set.a.done(); await left.a.done();
    if (before === undefined) delete process.env.SOFT_HEARTS_HER_ALARMS; else process.env.SOFT_HEARTS_HER_ALARMS = before;
  }
}
