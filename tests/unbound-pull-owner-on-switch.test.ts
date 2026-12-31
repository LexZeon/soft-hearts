// C468-A finding 3: switching the character in full screen (the same model file, so the page keeps the figure) calls
// `pulls.cancel()`, which sends a "the pull is over — cancelled" report. The host (electron/unbound/pull-answer.ts) counted it on
// whoever the companion's mood view names now: the *new* character got the old pull's place (arrived + "pulled along"), a pull touch
// for the mood brain, and even a peek after a let-go near the lens. This drives the real UnboundPullAnswer with the page's report
// and a fake life / peek / touch port; on the code before the fix the report lands on card-b, after it only the pull state ends.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PULL_KNOBS } from '../shared/stage';
import { UnboundPullAnswer, type PullAnswerLinks } from '../electron/unbound/pull-answer';
import type { LifeHost } from '../electron/unbound/life';
import type { PeekDirectorHost } from '../electron/unbound/peek';
import type { UnboundWindowLike } from '../electron/unbound/host-ports';

const WIN = {} as UnboundWindowLike;

/** The report the page sends for a cancelled pull of a leg she walked along, let go near the lens. */
const CANCELLED = { phase: 'report', report: { part: 'leg', side: 'left', strength: 0.4, direction: 'left', heldMs: 1_200, ended: 'cancelled', steps: 3 },
  place: { xM: 0.4, depthM: 1.1 }, near: true, nearHeldMs: 2_000 } as const;

function rig(character: () => string | null) {
  const calls: string[] = [];
  const life = { pulled: (phase: string, walked?: boolean, stayMinutes?: number) => { calls.push(`pulled:${phase}:${String(walked)}:${String(stayMinutes)}`); } };
  const peek = { pulledNear: (heldMs: number) => { calls.push(`peek:${heldMs}`); } };
  const pull = (report: Record<string, unknown>) => { calls.push(`touch:${String(report.ended)}`); };
  const links: PullAnswerLinks = {
    ports: () => ({ life: undefined, peek: undefined, pull }),
    shown: () => true,
    life: () => life as unknown as LifeHost,
    peek: () => peek as unknown as PeekDirectorHost,
    arrived: at => { calls.push(`arrived:${at.xM}:${at.depthM}`); },
    character,
  };
  return { answer: new UnboundPullAnswer(links), calls };
}

test('a pull cancelled by a same-model character switch ends for the one it was on: no place, no touch, no peek on the new one', () => {
  let current: string | null = 'card-a';
  const w = rig(() => current);
  assert.deepEqual(w.answer.answer(WIN, { phase: 'start' }), { accepted: true, stance: null, sleepy: 0 }, 'the pull on card-a starts');
  current = 'card-b'; // 换成她: the scene now names another card, same model file
  w.answer.answer(WIN, CANCELLED);
  assert.deepEqual(w.calls, ['pulled:start:undefined:undefined', 'pulled:end:undefined:undefined'],
    'the pull state ends, but its place, its touch and its peek are not card-b\'s');
});

test('a long pull that already said "still holding" on the old character still ends for her alone after the switch', () => {
  let current: string | null = 'card-a';
  const w = rig(() => current);
  w.answer.answer(WIN, { phase: 'start' });
  w.answer.answer(WIN, { phase: 'report', report: { ...CANCELLED.report, ended: 'holding' } }); // the session's one "still holding" (main's review)
  current = 'card-b';
  w.answer.answer(WIN, CANCELLED);
  assert.deepEqual(w.calls, ['pulled:start:undefined:undefined', 'touch:holding', 'pulled:end:undefined:undefined'],
    'the "still holding" report did not drop whose pull it is: the end after the switch counts nothing on card-b');
});

test('a pull that ends on the same character still counts for her (the fix does not throw the result away)', () => {
  const w = rig(() => 'card-a');
  w.answer.answer(WIN, { phase: 'start' });
  w.answer.answer(WIN, CANCELLED);
  assert.deepEqual(w.calls, ['pulled:start:undefined:undefined', `pulled:end:true:${String(PULL_KNOBS.stayMinutes)}`, 'arrived:0.4:1.1', 'peek:2000', 'touch:cancelled']);
});

test('the next pull on the new character counts for her again (the old report did not leave the wrong owner behind)', () => {
  let current: string | null = 'card-a';
  const w = rig(() => current);
  w.answer.answer(WIN, { phase: 'start' });
  current = 'card-b';
  w.answer.answer(WIN, CANCELLED);
  w.answer.answer(WIN, { phase: 'start' });
  w.answer.answer(WIN, { ...CANCELLED, nearHeldMs: 0 });
  assert.deepEqual(w.calls, ['pulled:start:undefined:undefined', 'pulled:end:undefined:undefined', 'pulled:start:undefined:undefined', `pulled:end:true:${String(PULL_KNOBS.stayMinutes)}`, 'arrived:0.4:1.1', 'peek:undefined', 'touch:cancelled']);
});
