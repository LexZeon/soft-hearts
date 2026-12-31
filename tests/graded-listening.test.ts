/**
 * T-790 prototype 分级倾听 (docs/claude/2026-12-13-t790-graded-listening.md): the judgement (shared/behaviors/graded-listening/choose.ts),
 * what the window stage hands her body (src/unbound/window-mode/window-listening.ts) and the wiring's cue mapping
 * (shared/behaviors/graded-listening/voice-cue.ts). The real frame loop is tests/graded-listening-frames.test.ts.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { GradedListening } from '../shared/behaviors/graded-listening/choose';
import { absorptionOf } from '../shared/behaviors/graded-listening/absorbed';
import { GRADED_LISTENING_KNOBS } from '../shared/behaviors/graded-listening/knobs';
import { NOT_LISTENING, type ListenCue, type ListenFrame, type ListenSense } from '../shared/behaviors/graded-listening/interface';
import { GAP_MS, WindowListening, listenBlocked, listenOver } from '../src/unbound/window-mode/window-listening';
import { voiceCue } from '../shared/behaviors/graded-listening/voice-cue';

const DT = 1 / 60;
const calm: ListenSense = { absorbed: 0, answering: false };
/** Runs the judgement: cues at times (s), a sense by time, every frame out. */
function run(seconds: number, cues: readonly [number, ListenCue][], sense: (t: number) => ListenSense = () => calm) {
  const m = new GradedListening(), out: (ListenFrame & { t: number })[] = [];
  for (let i = 0; i <= Math.round(seconds / DT); i++) {
    const t = i * DT;
    for (const [at, cue] of cues) if (Math.abs(at - t) < DT / 2) m.cue(cue);
    out.push({ ...m.frame(i ? DT : 0, sense(t)), t });
  }
  return out;
}
const top = (frames: readonly ListenFrame[]) => Math.max(...frames.map(f => f.level));

test('the switch is on by default (2026-12-14, the user chose 分级倾听 on the T-790 board); off stays a real switch', () => {
  assert.equal(GRADED_LISTENING_KNOBS.enabled, true);
  assert.equal(new WindowListening().enabled, true);
  assert.equal(new WindowListening(false).enabled, false);
  assert.equal(new WindowListening(true, { ...GRADED_LISTENING_KNOBS, enabled: false }).enabled, true, 'the constructor\'s switch decides, the knob is its default');
});

test('a filler, a held clip, possible speech, a keystroke: her eyes at most (level 1); the action clock never slows', () => {
  for (const cue of ['voice-held', 'voice-possible', 'typing'] as const) {
    const frames = run(6, [[0.5, cue], [1.0, cue], [1.4, cue]], () => ({ absorbed: 0.6, answering: false }));
    assert.equal(top(frames), 1, cue);
    assert.ok(frames.every(f => f.rate === 1 && f.body === 0), `${cue}: nothing stops, the body does not turn`);
    assert.ok(Math.max(...frames.map(f => f.eyes)) > 0.99, `${cue}: her eyes come`);
    assert.deepEqual(frames.at(-1), { ...NOT_LISTENING, t: frames.at(-1)!.t }, `${cue}: and go again`);
  }
  // A run of held clips (someone saying 嗯 嗯 嗯 over a minute) never escalates either.
  const many = run(60, Array.from({ length: 50 }, (_, i) => [0.5 + i * 1.1, 'voice-held'] as [number, ListenCue]));
  assert.equal(top(many), 1);
  assert.ok(many.every(f => f.rate === 1));
});

test('addressed (a turn the judge passed, a sent message, typing that keeps going): level 2, the clock eases to 0, the body comes half a beat after the eyes', () => {
  const k = GRADED_LISTENING_KNOBS;
  for (const cues of [[[1, 'voice-turn']], [[1, 'sent']], Array.from({ length: 20 }, (_, i) => [1 + i * 0.2, 'typing'])] as [number, ListenCue][][]) {
    const frames = run(6, cues);
    assert.equal(top(frames), 2);
    const eyesIn = frames.find(f => f.eyes > 0.5)!.t, bodyIn = frames.find(f => f.body > 0.02)!.t, stopped = frames.find(f => f.rate === 0)!.t;
    assert.ok(bodyIn - eyesIn >= k.attend.bodyDelayS - k.glance.inS / 2 - 0.02, `body ${bodyIn} after eyes ${eyesIn}`);
    assert.ok(stopped > 1 && stopped < 1 + k.limits.waitReplyS, 'the action stops');
    // Rate moves smoothly: no frame changes it by more than a minimum-jerk curve over `stop.calmS` allows (1.875/T per second).
    for (let i = 1; i < frames.length; i++) assert.ok(Math.abs(frames[i].rate - frames[i - 1].rate) <= 1.875 / k.stop.calmS * DT + 1e-9);
  }
  // Typing that stops before it "keeps going" stays a glance.
  assert.equal(top(run(5, [[1, 'typing'], [1.3, 'typing'], [1.6, 'typing']])), 1);
});

test('absorbed: level 2 comes later and the action stops and resumes more slowly; the level ladder answers 3 after the reply', () => {
  const talk: [number, ListenCue][] = [[1, 'voice-turn'], [3, 'reply-start'], [5, 'reply-done']];
  const answering = (t: number) => t >= 3 && t < 5;
  const calmRun = run(12, talk, t => ({ absorbed: 0, answering: answering(t) })), deep = run(12, talk, t => ({ absorbed: 1, answering: answering(t) }));
  const first = (frames: typeof calmRun, pick: (f: ListenFrame) => boolean) => frames.find(pick)!.t;
  assert.ok(first(deep, f => f.level === 2) - first(calmRun, f => f.level === 2) >= GRADED_LISTENING_KNOBS.attend.absorbedDelayS - 0.02);
  assert.ok(first(deep, f => f.rate === 0) > first(calmRun, f => f.rate === 0));
  const k = GRADED_LISTENING_KNOBS;
  const back = (frames: typeof calmRun) => { const from = frames.findIndex((f, i) => i > 0 && f.rate > 0 && frames[i - 1].rate === 0); return frames.slice(from).find(f => f.rate === 1)!.t - frames[from].t; };
  assert.ok(back(deep) - back(calmRun) >= k.resume.absorbedS - k.resume.calmS - DT, `resume: absorbed ${back(deep)} s, calm ${back(calmRun)} s`);
  for (const [frames, absorbed] of [[calmRun, 0], [deep, 1]] as const) {
    const lerp = (a: { calmS: number; absorbedS: number }) => a.calmS + (a.absorbedS - a.calmS) * absorbed;
    assert.ok(frames.some(f => f.level === 3 && f.eyes === 1), 'after her answer she keeps looking (level 3)');
    const after = frames.filter(f => f.phase === 'after');
    assert.ok(after.at(-1)!.t - after[0].t >= lerp(k.after) - 0.02, 'her eyes stay with you for `after`');
    assert.ok(after.every(f => f.eyes === 1), 'all the while');
    // 2026-12-14 (the user's choice, "先瞥你一眼，再接着做"): her hands go back `pickUp` after her answer, while her eyes are still on you.
    assert.ok(after.filter(f => f.t < 5 + lerp(k.pickUp) - DT / 2).every(f => f.rate === 0), 'a beat after her answer, her hands still wait');
    const going = after.find(f => f.rate >= 0.95);
    assert.ok(going && going.t - 5 <= lerp(k.pickUp) + 0.82 * lerp(k.resume) + 2 * DT, `and then she picks it back up promptly (≥ 0.95 at ${going?.t} s)`);
    assert.ok(after.at(-1)!.rate === 1 && after.at(-1)!.body === 0, 'back to it, her upper body turned back with her hands, before her eyes follow');
    for (let i = 1; i < frames.length; i++) assert.ok(Math.abs(frames[i].rate - frames[i - 1].rate) <= 1.875 / Math.min(k.stop.calmS, k.resume.calmS) * DT + 1e-9, `the clock's speed is continuous at ${frames[i].t}`);
    assert.deepEqual(frames.at(-1)!.level, 0);
    assert.equal(frames.at(-1)!.rate, 1);
  }
  // Idle sway reads as not absorbed, a dance as fully; no keywords: the activity decides.
  assert.equal(absorptionOf({ dancing: false, nodding: false, showing: false, herLife: null, acting: false }), 0);
  assert.equal(absorptionOf({ dancing: true, nodding: false, showing: false, herLife: null, acting: false }), 1);
  assert.equal(absorptionOf({ dancing: false, nodding: false, showing: false, herLife: 'company', acting: false }), 0);
});

test('after her answer: her voice back before her hands moved holds them again; once they move, a later stretch of her voice keeps her eyes, never stops them', () => {
  const k = GRADED_LISTENING_KNOBS;
  const talk: [number, ListenCue][] = [[1, 'voice-turn'], [3, 'reply-start'], [5, 'reply-done']];
  // A gap shorter than the beat (her voice again 0.1 s after it stopped): still answering, nothing moved.
  const short = run(10, talk, t => ({ absorbed: 0, answering: (t >= 3 && t < 5) || (t >= 5 + Math.min(0.1, k.pickUp.calmS / 2) && t < 6) }));
  assert.ok(short.filter(f => f.t >= 5 && f.t < 6).every(f => f.rate === 0), 'her hands wait through the short gap');
  assert.ok(short.find(f => f.t > 6 && f.rate > 0)!.t >= 6 + k.pickUp.calmS - DT, 'and go back a beat after her voice really ends');
  // Her voice again after her hands began: they keep going (no start-stop-start); her eyes stay while she speaks and `after` past it.
  const later = 5 + k.pickUp.calmS + 0.2;
  const long = run(12, talk, t => ({ absorbed: 0, answering: (t >= 3 && t < 5) || (t >= later && t < 8) }));
  const moving = long.filter(f => f.t >= later);
  for (let i = 1; i < moving.length; i++) assert.ok(moving[i].rate >= moving[i - 1].rate, `her hands never slow again (${moving[i].t} s)`);
  assert.ok(long.filter(f => f.t >= later && f.t < 8 + k.after.calmS - DT).every(f => f.eyes === 1 && f.level === 3), 'her eyes stay on you while she speaks on');
  assert.equal(long.at(-1)!.level, 0);
});

test('after her answer, you speak again: her hands stop again from the speed they had (no jump), and she listens', () => {
  const k = GRADED_LISTENING_KNOBS, again = 5 + k.pickUp.calmS + k.resume.calmS / 2;
  const frames = run(12, [[1, 'voice-turn'], [3, 'reply-start'], [5, 'reply-done'], [again, 'voice-turn']], t => ({ absorbed: 0, answering: t >= 3 && t < 5 }));
  const at = frames.findIndex(f => f.t >= again - DT / 2);
  assert.ok(frames[at - 1].rate > 0.2 && frames[at - 1].rate < 1, 'her hands were on their way back');
  assert.ok(frames.slice(at, at + 60).every(f => f.level === 2), 'she listens again');
  assert.equal(frames.find(f => f.t > again + k.stop.calmS + DT)!.rate, 0, 'and her hands stop again');
  for (let i = at - 30; i < at + 60; i++) assert.ok(Math.abs(frames[i].rate - frames[i - 1].rate) <= 1.875 / k.stop.calmS * DT + 1e-9, `no jump in the clock's speed at ${frames[i].t}`);
});

test('every interruption lets her go: cancel, reset, an outside owner, no reply, the hard cap, hidden, another model; never left frozen', () => {
  const k = GRADED_LISTENING_KNOBS;
  const ends = (frames: readonly (ListenFrame & { t: number })[], within: number, from: number) => {
    const back = frames.find(f => f.t > from && f.rate === 1 && f.phase !== 'attend' && f.phase !== 'answering' && f.phase !== 'after');
    assert.ok(back && back.t - from <= within + 0.05, `back to her own pace within ${within} s (at ${back?.t})`);
    assert.deepEqual(frames.at(-1)!.rate, 1);
  };
  ends(run(8, [[1, 'voice-turn'], [2, 'cancel']]), k.resume.calmS, 2);
  ends(run(8, [[1, 'voice-turn'], [2, 'reset']]), k.limits.quickReleaseS, 2);
  ends(run(8, [[1, 'voice-turn']], t => ({ absorbed: 0, answering: false, blocked: t >= 2 })), k.limits.quickReleaseS, 2);
  ends(run(20, [[1, 'voice-turn']]), k.resume.calmS, 1 + k.limits.waitReplyS);
  ends(run(k.limits.hardCapS + 10, [[1, 'voice-turn'], [2, 'reply-start']], () => ({ absorbed: 0, answering: true })), k.resume.calmS, k.limits.answerMaxS + 2.1);
  // An outside owner: cues start nothing while it holds her body.
  const owned = run(8, [[3, 'voice-turn'], [3.5, 'sent']], t => ({ absorbed: 0, answering: false, blocked: t >= 2 && t < 5 }));
  assert.ok(owned.filter(f => f.t >= 2 && f.t < 5).every(f => f.level === 0 && f.rate === 1));
  // Hidden (a frame gap), another model: at once.
  const w = new WindowListening(true), owner = {} as never, other = {} as never;
  const input = (nowMs: number, who = owner) => ({ activity: { dancing: false, nodding: false, showing: false, herLife: null, acting: false }, answering: false, nowMs, owner: who, character: 'a' });
  w.frame(0, input(0)); w.cue('voice-turn');
  let f = w.frame(DT, input(16));
  for (let i = 2; i < 120; i++) f = w.frame(DT, input(i * 16));
  assert.equal(f.rate, 0);
  assert.equal(w.frame(DT, input(120 * 16 + GAP_MS + 1)), NOT_LISTENING, 'hidden: as if she never listened');
  w.cue('voice-turn'); for (let i = 0; i < 120; i++) f = w.frame(DT, input(2440 + i * 16));
  assert.equal(f.rate, 0);
  // Full-screen Unbound hides the companion window (electron/unbound/mode.ts): cues that come meanwhile leave nothing on her return.
  w.cue('voice-turn'); w.cue('reply-start'); w.cue('reply-done'); w.cue('typing');
  const back = 2440 + 120 * 16 + 30_000;
  assert.equal(w.frame(DT, input(back)), NOT_LISTENING, 'back from full screen: nothing of it is left');
  w.cue('voice-turn'); for (let i = 1; i <= 120; i++) f = w.frame(DT, input(back + i * 16));
  assert.equal(f.rate, 0);
  assert.equal(w.frame(DT, input(5000, other)), NOT_LISTENING, 'another model: at once');
});

test('the clocks: given the rate while it is not 1 and 1 once after; off, they are never touched', () => {
  const seen: number[] = [];
  const clock = { setActionClock: (r: number) => { seen.push(r); } };
  const input = (i: number) => ({ activity: { dancing: false, nodding: false, showing: false, herLife: null, acting: false }, answering: false, nowMs: i * 16,
    owner: {} as never, character: 'a', clocks: [clock, null] });
  const off = new WindowListening(false), shared = input(0).owner;
  for (let i = 0; i < 100; i++) { off.cue('voice-turn'); off.frame(DT, { ...input(i), owner: shared }); }
  assert.equal(seen.length, 0, 'off: no clock is touched');
  const on = new WindowListening(true);
  on.frame(0, { ...input(0), owner: shared }); on.cue('voice-turn');
  for (let i = 1; i < 120; i++) on.frame(DT, { ...input(i), owner: shared });
  on.cue('cancel');
  for (let i = 120; i < 240; i++) on.frame(DT, { ...input(i), owner: shared });
  assert.ok(seen.includes(0));
  assert.equal(seen.at(-1), 1);
  assert.equal(seen.filter(r => r === 1).length, 1, 'rate 1 is given once, when it comes back');
});

test('off, the overlay is the same object; on, her small sway fades by the body weight and the lean is added', () => {
  const life = { lateral: 0.2, torsoRoll: 0.1, neckRoll: 0.05, headRoll: 0.04, smile: 0.3, look: 0.1, rate: 1 };
  assert.equal(listenOver(life, NOT_LISTENING, 0.05), life);
  const half = listenOver(life, { level: 2, phase: 'attend', eyes: 1, body: 0.5, rate: 0.25 }, 0.05);
  assert.deepEqual(half, { lateral: 0.1, torsoRoll: 0.05, neckRoll: 0.025, headRoll: 0.02, smile: 0.3, look: 1, rate: 0.25, lean: 0.025 });
  const w = new WindowListening(false);
  assert.equal(w.over(life), life);
});

test('the wiring: the interrupt judge\'s turn is level 2, a held clip or a clip without words level 1; her reply\'s end and cancel; an outside owner', () => {
  assert.equal(voiceCue({ type: 'row' } as never), 'voice-turn');
  assert.equal(voiceCue({ type: 'held' } as never), 'voice-held');
  assert.equal(voiceCue({ type: 'unheard' } as never), 'voice-held');
  assert.equal(voiceCue({ type: 'draft' } as never), 'voice-possible');
  assert.equal(voiceCue({ type: 'start' } as never), 'reply-start');
  assert.equal(voiceCue({ type: 'terminal', complete: true } as never), 'reply-done');
  assert.equal(voiceCue({ type: 'terminal', complete: false } as never), 'cancel');
  assert.equal(voiceCue({ type: 'terminal', complete: true, superseded: true } as never), null);
  assert.equal(voiceCue({ type: 'cancelled' } as never), 'cancel');
  const none = { pulled: false, asleep: false, rps: false, give: false, hands: false, feeding: false, adjusting: false };
  assert.equal(listenBlocked(none), false);
  for (const key of Object.keys(none)) assert.equal(listenBlocked({ ...none, [key]: true }), true, key);
});

test('C-540 finding 4: a new episode started while she is easing back (resume) has its own hard-cap start, so she keeps listening to it', () => {
  const k = GRADED_LISTENING_KNOBS, hold = k.limits.hardCapS;
  const keepTalking = Array.from({ length: Math.ceil(hold) + 2 }, (_, i) => [1 + i, 'voice-turn'] as [number, ListenCue]);
  // First, where the hard cap lets her go (the first frame in `resume` after she listened for the whole time).
  const first = run(hold + 8, keepTalking);
  const releasedAt = first.find(f => f.t > hold && f.phase === 'resume')?.t;
  assert.ok(releasedAt !== undefined && releasedAt < hold + 4, 'the hard cap released her');
  // Then someone speaks to her once while she is still easing back (the resume lasts well over 0.3 s).
  const again = run(hold + 14, [...keepTalking.filter(([at]) => at < releasedAt!), [releasedAt! + 0.3, 'voice-turn']]);
  const after = again.filter(f => f.t > releasedAt! + 0.35 && f.t < releasedAt! + 3);
  assert.ok(after.length > 60 && after.every(f => f.phase === 'attend' && f.level === 2), 'she listens to the new turn and the old episode\'s hard cap does not let her go on the next frame');
});

// DeepSeek C-571 (2026-12-14) item 3: whatever she was doing, another owner's takeover (or a reset) puts the action clock back at exactly 1
// within quickReleaseS, from any value and any speed; and the way back is a smooth curve (no frame moves it more than a minimum-jerk curve over
// quickReleaseS allows).
test('C-571 item 3: an outside owner or a reset has the clock at exactly 1 within the quick release in every state, smoothly', () => {
  const k = GRADED_LISTENING_KNOBS, quick = k.limits.quickReleaseS, step = 1.875 / quick * DT + 1e-9;
  const scripts: Record<string, [number, ListenCue][]> = {
    'cancel, then the takeover while she eases back': [[1, 'voice-turn'], [2, 'cancel']],
    'her answer over, the takeover right after her hands were picked up': [[1, 'voice-turn'], [3, 'reply-start'], [5, 'reply-done']],
    'the takeover while she waits': [[1, 'voice-turn']],
    'a glance only': [[1, 'voice-possible']],
  };
  const answering = (t: number) => t >= 3 && t < 5;
  for (const absorbed of [0, 1]) for (const [name, cues] of Object.entries(scripts)) for (const kind of ['blocked', 'reset'] as const) {
    // The takeover at every frame time over the whole script (and the reset cue at the same times).
    for (let at = 1.5; at <= 8; at += 0.0501) {
      const m = new GradedListening();
      let backAt: number | null = null, last = 1, from: number | null = null;
      for (let i = 0; i <= Math.round(12 / DT); i++) {
        const t = i * DT;
        for (const [when, cue] of cues) if (Math.abs(when - t) < DT / 2) m.cue(cue);
        const resetNow = kind === 'reset' && from === null && t >= at;
        if (resetNow) { m.cue('reset'); from = t; }
        const blocked = kind === 'blocked' && t >= at;
        if (blocked && from === null) from = t;
        const f = m.frame(i ? DT : 0, { absorbed, answering: answering(t) && name.includes('answer over'), blocked });
        if (from !== null) {
          assert.ok(Math.abs(f.rate - last) <= step, `${name} / ${kind} ${at.toFixed(2)}: no jump at ${t.toFixed(3)} (${last} -> ${f.rate})`);
          if (backAt === null && f.rate === 1) backAt = t;
        }
        last = f.rate;
      }
      if (from === null) continue;
      // Nothing to let go of when she was not holding the clock (already 1 and it never moved after the takeover): then backAt is the takeover itself.
      assert.ok(backAt !== null && backAt - from <= quick + 1e-6, `${name} / ${kind} at ${at.toFixed(3)} absorbed ${absorbed}: clock 1 within ${quick} s (took ${backAt === null ? 'never' : (backAt - from).toFixed(3)})`);
    }
  }
});

test('C-571 item 3: the repros — cancel then blocked (0.43-0.53 s before), blocked 20 ms after pickUp (0.6 s before), reset while she eases back', () => {
  const k = GRADED_LISTENING_KNOBS, quick = k.limits.quickReleaseS;
  const back = (frames: readonly (ListenFrame & { t: number })[], from: number) => frames.find(f => f.t >= from && f.rate === 1)!.t - from;
  for (const absorbed of [0, 1]) {
    const hold = (t: number) => ({ absorbed, answering: false, blocked: t >= 2.05 });
    assert.ok(back(run(6, [[1, 'voice-turn'], [2, 'cancel']], hold), 2.05) <= quick + DT, `absorbed ${absorbed}: cancel, then blocked`);
    const mid = (t: number) => ({ absorbed, answering: t >= 3 && t < 5, blocked: t >= 5.22 });
    assert.ok(back(run(9, [[1, 'voice-turn'], [3, 'reply-start'], [5, 'reply-done']], mid), 5.22) <= quick + DT, `absorbed ${absorbed}: blocked right after pickUp`);
    const seen = (t: number) => ({ absorbed, answering: false });
    const frames = run(6, [[1, 'voice-turn'], [2, 'cancel'], [2.1, 'reset']], seen);
    assert.ok(back(frames, 2.1) <= quick + DT, `absorbed ${absorbed}: reset while she eases back`);
  }
});

// DeepSeek C-571 item 4: a reply that opened and closed between two frames while she waited ('attend') never shows an answering frame. She
// must not stay with her hands held until waitReplyS.
test('C-571 item 4: a reply that opens and closes between two frames (empty or instant) lets her go promptly, not after waitReplyS', () => {
  const k = GRADED_LISTENING_KNOBS;
  for (const absorbed of [0, 1]) {
    const frames = run(20, [[1, 'voice-turn'], [3, 'reply-start'], [3, 'reply-done']], () => ({ absorbed, answering: false }));
    assert.equal(frames.find(f => f.t > 2.9 && f.t < 3)!.phase, 'attend', 'she was waiting');
    const free = frames.find(f => f.t > 3 && f.rate === 1)!;
    assert.ok(free.t - 3 <= k.pickUp.absorbedS + k.resume.absorbedS + 0.1, `absorbed ${absorbed}: hands back at ${free.t} (not at ${1 + k.limits.waitReplyS})`);
    assert.equal(frames.at(-1)!.level, 0);
    // Her voice starting right after the done (streamed reading begins later) before her hands moved: she waits for it as for any answer.
    const late = run(20, [[1, 'voice-turn'], [3, 'reply-start'], [3, 'reply-done']], t => ({ absorbed, answering: t >= 3.05 && t < 6 }));
    assert.ok(late.filter(f => f.t > 3.06 && f.t < 6).every(f => f.rate < 1 && f.level >= 2 && f.phase !== 'resume'), 'a voice that comes at once is the answer');
    assert.equal(late.at(-1)!.level, 0);
  }
  // The same while she is still 'pending' (absorbed: her hands have not stopped yet).
  const pending = run(20, [[1, 'voice-turn'], [1.1, 'reply-start'], [1.1, 'reply-done']], () => ({ absorbed: 1, answering: false }));
  assert.ok(pending.filter(f => f.t > 8).every(f => f.rate === 1), 'not held to the 12 s wait');
  // A done without a start, and a normal reply, are as before.
  const normal = run(12, [[1, 'voice-turn'], [2, 'reply-start'], [4, 'reply-done']], t => ({ absorbed: 0, answering: t >= 2 && t < 4 }));
  assert.ok(normal.filter(f => f.t > 2.1 && f.t < 4).every(f => f.rate === 0 || f.phase === 'attend' || f.phase === 'answering'));
});

// DeepSeek C-578 item 4: a reply that came and went between two frames, then a new turn (you speak, send or type again) in the same gap:
// the new turn is not taken as already answered.
test('C-578 item 4: a new turn right after an empty reply (same frame gap) keeps her listening for it, not "answered"', () => {
  const k = GRADED_LISTENING_KNOBS;
  for (const again of ['voice-turn', 'sent', 'typing'] as const) {
    const frames = run(20, [[1, 'voice-turn'], [3, 'reply-start'], [3, 'reply-done'], [3, again]], () => ({ absorbed: 0, answering: false }));
    const next = frames.filter(f => f.t > 3 && f.t < 3 + k.pickUp.absorbedS + k.resume.absorbedS + 0.3);
    assert.ok(next.every(f => f.phase === 'attend' && f.rate === 0), `${again}: she waits for the new turn's answer (${next.map(f => f.phase).find(p => p !== 'attend')})`);
    assert.equal(frames.at(-1)!.level, 0, `${again}: and lets go when none comes`);
  }
  // A cue before the empty reply (it was the answer to what came before): as C-571 item 4, she goes back to it promptly.
  const before = run(20, [[1, 'voice-turn'], [3, 'typing'], [3, 'reply-start'], [3, 'reply-done']], () => ({ absorbed: 0, answering: false }));
  assert.ok(before.find(f => f.t > 3 && f.rate === 1)!.t < 3 + k.pickUp.absorbedS + k.resume.absorbedS + 0.1);
});

// DeepSeek C-578 item 3: her words are all there (reply-done) but her voice starts later (the voice is still loading: synthesis, the
// device). The stage counts "about to speak" (the voice's own loading signal, WindowFaceEnv preparing) as answering, so her hands do not
// go back before she speaks, however long the voice takes.
test('C-578 item 3: a voice that starts 0.5 s or 2 s after her words are done: her hands stay still until she has spoken, then pick up', async () => {
  const { listenAnswering } = await import('../src/unbound/window-mode/window-listening');
  const k = GRADED_LISTENING_KNOBS;
  for (const gap of [0.5, 2]) for (const shut of [false, true]) {
    const listening = new WindowListening(true), owner = {} as never, out: (ListenFrame & { t: number })[] = [];
    const replyAt = shut ? 3 : 2, done = 3, voiceAt = done + gap, voiceEnd = voiceAt + 2;
    for (let i = 0; i <= 12 * 60; i++) {
      const t = i * DT;
      if (Math.abs(t - 1) < DT / 2) listening.cue('voice-turn');
      if (Math.abs(t - replyAt) < DT / 2) listening.cue('reply-start');
      if (Math.abs(t - done) < DT / 2) listening.cue('reply-done');
      const answering = listenAnswering({ thinking: t >= replyAt && t < replyAt + 0.3 && !shut, speaking: t >= voiceAt && t < voiceEnd, preparing: t >= done - 0.02 && t < voiceEnd });
      out.push({ ...listening.frame(i ? DT : 0, { activity: { dancing: false, nodding: false, showing: false, herLife: null, acting: true }, answering, nowMs: t * 1000, owner, character: 'c' }), t });
    }
    const waiting = out.filter(f => f.t > done + 0.05 && f.t < voiceEnd);
    assert.ok(waiting.every(f => f.rate === 0 && f.phase === 'answering'), `gap ${gap} s${shut ? ' (empty-looking reply)' : ''}: hands still until she has spoken (${waiting.find(f => f.rate !== 0)?.t})`);
    const back = out.find(f => f.t > voiceEnd && f.rate > 0)!;
    assert.ok(back.t >= voiceEnd + k.pickUp.calmS - DT && back.t < voiceEnd + k.pickUp.calmS + 0.1, `then picks up a beat after her voice (${back.t})`);
    assert.equal(out.at(-1)!.level, 0);
  }
  // Without a voice (reading aloud off: no "about to speak"), her words done are the end of her answer, as before.
  assert.equal(listenAnswering({ thinking: false, speaking: false, preparing: false }), false);
  assert.equal(listenAnswering({ thinking: false, speaking: false, preparing: true }), true);
});
