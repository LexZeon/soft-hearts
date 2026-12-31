/**
 * I-066 你现在方便吗：the one shared judgment (interface.ts PresenceView) every feature that may interrupt the user asks first.
 * Plan docs/claude/2026-11-10-proactive-presence-plan.md (the user's corrections of 2026-11-10: the companion being open means the user is
 * open to her; busy never stops her; only a call or meeting, a locked or asleep computer, or the user being away does).
 *
 * Pure logic: no timer, no file, no clock of its own (time comes in with the readings), memory only. It keeps the latest reading, when
 * the current away stretch began, the "just back" window, the one screen-look verdict and the times of the looks in the past hour.
 *
 * Rules (thresholds in knobs.ts `presence`):
 *  - switch 「知道你是不是在忙」 off (or nothing readable): only "the user interacted with her in the last offInteractionMinutes" counts as
 *    present (idle / yes); otherwise unknown / no.
 *  - locked or asleep → away / no.
 *  - a meeting seen by the screen look (cached lookCacheMinutes) → meeting / no, whatever the input does.
 *  - that verdict lapsed while a call or meeting program has been in front ever since (no gap longer than lookCacheMinutes) and no other
 *    verdict came → still meeting / no; looks are asked no more and no less than without it. It ends meetingHoldMinutes after the last
 *    look that saw the meeting, and it never stands in for "somebody is there" (still for awayAfterMinutes, or the camera sees nobody).
 *  - "input" is the keyboard and mouse, or the user speaking to her or touching her, whichever came later (`quiet`): somebody who
 *    only talks is there. Not while the camera sees nobody. Only the user's own words count (PresenceContext.lastInteractionAt).
 *  - input after an away stretch → back / yes for backMinutes (the best moment).
 *  - input within unsureAfterSec → idle / yes, or busy / gently (busy is never "no").
 *  - no input for longer (unsure):
 *      a fresh look decides: desktop → away / no; unknown → unknown / no (hold); watching, gaming, working, browsing → present;
 *      the local camera sees nobody → away / no; sees somebody and screen sharing is off → present;
 *      a look is possible (sharing on, within perHour, none in flight, no failure in the last lookCacheMinutes) → no, `lookWanted`;
 *      a look is in flight → no (hold until it answers);
 *      otherwise the input alone: ≥ awayAfterMinutes → away / no, else present.
 */
import { USER_ACTIVITY_KNOBS, type UserActivityKnobs } from './knobs';
import { moveTimes } from '../../foundation/mood-clock';
import {
  NOT_PRESENT, SCREEN_LOOKS, type AwayStretch, type PresenceContext, type PresencePretend, type PresenceView, type ScreenLook, type UserActivitySample,
} from './interface';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** A reading older than this is not a reading (the one-second tick stopped). */
const STALE_MS = 5_000;
/** How long a pretended "back" says the user was away (so the greeting rule can be tried). */
const PRETEND_AWAY_MINUTES = 45;

interface Reading { readonly now: number; readonly idleSeconds: number | null; readonly locked: boolean; readonly asleep: boolean }
interface Override { readonly kind: PresencePretend; readonly until: number }

export class PresenceJudge {
  private reading: Reading | null = null;
  private awaySince: number | null = null;
  /** I-309: the computer was locked or asleep at some time in the stretch under way; and the last long stretch that is over. */
  private shut = false;
  private lastAway: AwayStretch | null = null;
  /** The present stretch was confirmed by a look or the camera while there was no input: it is not an absence. */
  private seenWhileStill = false;
  private back: { readonly since: number; readonly awayMinutes: number; readonly still: boolean; readonly talked: boolean } | null = null;
  private look: { readonly look: ScreenLook; readonly at: number } | null = null;
  /** When a meeting last had something to show for itself: the look that saw it, then the call program still in front. */
  private meetingSeen = -Infinity;
  private looks: number[] = [];
  private looking: { readonly token: number } | null = null;
  private failedAt = -Infinity;
  private token = 0;
  private override: Override | null = null;

  constructor(private readonly knobs: UserActivityKnobs = USER_ACTIVITY_KNOBS) {}

  /** The one-second reading (the same sample the tracker gets). `person`: the local camera, when it runs; `callInFront`: a call or meeting program is in front (screen sharing only). */
  tick(sample: UserActivitySample, person?: boolean | null, callInFront?: boolean, talkedAt?: number | null): void {
    const now = sample?.now;
    if (typeof now !== 'number' || !Number.isFinite(now)) return;
    const keys = typeof sample.idleSeconds === 'number' && Number.isFinite(sample.idleSeconds) && sample.idleSeconds >= 0 ? sample.idleSeconds : null;
    const idle = quiet(now, keys, talkedAt, person);
    const locked = sample.locked === true, asleep = sample.asleep === true;
    this.reading = { now, idleSeconds: idle, locked, asleep };
    const k = this.knobs.presence;
    if (callInFront === true && this.stillMeeting(now)) this.meetingSeen = now;
    if (person === true && idle !== null && !locked && !asleep) this.seenWhileStill = true;
    const still = idle !== null && idle * 1000 >= k.awayAfterMinutes * MINUTE;
    if (locked || asleep || (still && !this.seenWhileStill)) {
      const start = idle !== null ? now - idle * 1000 : now;
      this.shut = (this.awaySince !== null && this.shut) || locked || asleep;
      this.awaySince = this.awaySince === null ? start : Math.min(this.awaySince, start);
      this.back = null;
      return;
    }
    if (idle === null) return;
    if (idle * 1000 < k.awayAfterMinutes * MINUTE && idle < k.unsureAfterSec) {
      // Input again: an away stretch ends here ("刚回来"), and a stretch confirmed by a look or the camera is over.
      if (this.awaySince !== null) {
        const returned = now - idle * 1000;
        this.back = { since: returned, awayMinutes: Math.max(0, Math.floor((returned - this.awaySince) / MINUTE)), still: !this.shut, talked: idle < keys! };
        if (this.back.awayMinutes >= k.greet.afterAwayMinutes) this.lastAway = Object.freeze({ from: this.awaySince, to: returned, shut: this.shut });
      }
      this.awaySince = null;
      this.seenWhileStill = false;
    }
    if (this.back && now - this.back.since >= k.backMinutes * MINUTE) this.back = null;
  }

  /** The computer's clock was moved: the user is away, back, or was seen for as long as before (how long is told to her). */
  clockMoved(by: number): void {
    const at = <T extends object>(one: T | null, ...keys: (keyof T)[]): T | null => { if (!one) return null; const moved = { ...one }; moveTimes(by, moved, ...keys); return moved; };
    this.reading = at(this.reading, 'now'); this.back = at(this.back, 'since'); this.look = at(this.look, 'at'); this.override = at(this.override, 'until');
    this.lastAway = at(this.lastAway, 'from', 'to');
    if (this.awaySince !== null) this.awaySince += by;
    this.looks = this.looks.map(one => one + by); this.failedAt += by; this.meetingSeen += by;
  }

  /** I-309: the last long stretch without the user, over by now; null: none known (the switch off, just started, not away that long). */
  away(now: number): AwayStretch | null { return this.lastAway && this.lastAway.to <= now ? this.lastAway : null; }

  /** The judgment now. */
  judge(now: number, context: PresenceContext): PresenceView {
    const k = this.knobs.presence;
    if (this.override && now < this.override.until) return this.pretended(this.override.kind);
    this.override = null;
    if (!context?.switchOn) return this.byInteraction(now, context);
    const r = this.reading;
    if (!r || now < r.now || now - r.now > STALE_MS) return this.byInteraction(now, context);
    if (r.locked || r.asleep) return Object.freeze({ presence: 'away', interrupt: 'no', source: 'input', why: 'locked' });
    const look = this.freshLook(now);
    if (look === 'meeting') return Object.freeze({ presence: 'meeting', interrupt: 'no', source: 'screen', why: 'meeting' });
    const idle = quiet(now, r.idleSeconds, context.lastInteractionAt, context.person);
    if (idle === null) return this.byInteraction(now, context);
    if (this.back && now >= this.back.since && now - this.back.since < k.backMinutes * MINUTE)
      return Object.freeze({ presence: 'back', interrupt: 'yes', source: 'input', awayMinutes: this.back.awayMinutes, ...(this.back.still ? { still: true as const, ...(this.back.talked ? { talked: true as const } : {}) } : {}) });
    // The verdict lapsed, the meeting program did not leave: not a new fact, so the same answer (and the same look as before, when one is due).
    // Only while somebody is there: keys lying as long as an absence with no camera to say otherwise, or a camera that sees nobody, is what it was.
    const there = context.person === true || idle < (context.person === false ? k.unsureAfterSec : k.awayAfterMinutes * 60);
    if (!look && there && this.stillMeeting(now)) return Object.freeze({ presence: 'meeting', interrupt: 'no', source: 'screen', why: 'meeting',
      ...(idle >= k.unsureAfterSec && this.mayLook(now, context) ? { lookWanted: true as const } : {}) });
    const busy = context.activity?.state === 'busy';
    const present = (source: PresenceView['source']): PresenceView => Object.freeze(busy
      ? { presence: 'busy', interrupt: 'gently', source } : { presence: 'idle', interrupt: 'yes', source });
    if (idle < k.unsureAfterSec) return present('input');
    // Unsure: no input for a while, the screen not locked.
    if (look === 'desktop') return Object.freeze({ presence: 'away', interrupt: 'no', source: 'screen', why: 'desktop' });
    if (look === 'unknown') return Object.freeze({ presence: 'unknown', interrupt: 'no', source: 'screen', why: 'look-unknown' });
    if (look) return present('screen');
    if (context.person === false) return Object.freeze({ presence: 'away', interrupt: 'no', source: 'camera', why: 'nobody' });
    // Somebody in front of the camera does not rule out a call: with screen sharing on, the look still runs.
    if (context.person === true && !context.screenOn) return present('camera');
    const long = idle * 1000 >= k.awayAfterMinutes * MINUTE;
    const state = long ? 'away' : busy ? 'busy' : 'idle';
    if (this.looking) return Object.freeze({ presence: state, interrupt: 'no', source: 'screen', why: 'looking' });
    if (this.mayLook(now, context)) return Object.freeze({ presence: state, interrupt: 'no', source: 'input', why: 'looking', lookWanted: true });
    if (context.person === true) return present('camera');
    return long ? Object.freeze({ presence: 'away', interrupt: 'no', source: 'input', why: 'idle-long' }) : present('input');
  }

  /**
   * Start one screen look now, if the judgment wants one: returns a token for `endLook`, or null (sharing off, the hourly count used,
   * one in flight, a fresh verdict, a recent failure). Counted at the start, so a failed look still counts.
   */
  beginLook(now: number, context: PresenceContext): number | null {
    if (!this.mayLook(now, context)) return null;
    this.looks.push(now);
    this.looking = { token: ++this.token };
    return this.token;
  }

  /** The look's verdict (null: it failed, timed out or answered outside the closed list). A stale token is dropped. */
  endLook(token: number, verdict: ScreenLook | null, now: number): void {
    if (!this.looking || this.looking.token !== token) return;
    this.looking = null;
    if (verdict === null || !(SCREEN_LOOKS as readonly string[]).includes(verdict)) { this.failedAt = now; return; }
    this.look = { look: verdict, at: now };
    this.meetingSeen = now; // read only while the verdict is 'meeting'
    // A look that sees the user there (not a desktop, not "can't tell") means the stillness was not an absence.
    if (verdict !== 'desktop' && verdict !== 'unknown') { this.seenWhileStill = true; this.awaySince = null; }
  }

  /** How many looks in the past hour (developer view, tests). */
  looksInLastHour(now: number): number { this.looks = this.looks.filter(at => now - at < HOUR && at <= now); return this.looks.length; }
  /** The fresh verdict, if any (developer view, journal). */
  verdict(now: number): ScreenLook | null { return this.freshLook(now); }
  lookInFlight(): boolean { return this.looking !== null; }

  /** 测试：假装 (null: stop). Lasts `pretendMinutes` (back: `backMinutes`). */
  pretend(kind: PresencePretend | null, now: number): void {
    if (kind === null || !Number.isFinite(now)) { this.override = null; return; }
    const minutes = kind === 'back' ? this.knobs.presence.backMinutes : this.knobs.pretendMinutes;
    this.override = { kind, until: now + minutes * MINUTE };
  }
  pretending(now: number): boolean { return !!this.override && now < this.override.until; }

  /** Screen sharing turned off: the verdict (and a look in flight) is forgotten at once. */
  forgetScreen(): void { this.look = null; this.looking = null; this.failedAt = -Infinity; this.meetingSeen = -Infinity; }

  /** The switch off: forget everything. */
  reset(): void {
    this.reading = null; this.awaySince = null; this.shut = false; this.lastAway = null; this.seenWhileStill = false; this.back = null; this.override = null;
    this.forgetScreen(); this.looks = [];
  }

  private mayLook(now: number, context: PresenceContext): boolean {
    const k = this.knobs.presence;
    if (context?.screenOn !== true || this.looking || this.freshLook(now) !== null) return false;
    if (now - this.failedAt < k.look.cacheMinutes * MINUTE) return false;
    return this.looksInLastHour(now) < k.look.perHour;
  }

  private freshLook(now: number): ScreenLook | null {
    const look = this.look;
    if (!look || now < look.at || now - look.at > this.knobs.presence.look.cacheMinutes * MINUTE) return null;
    return look.look;
  }

  private stillMeeting(now: number): boolean {
    const { cacheMinutes, meetingHoldMinutes } = this.knobs.presence.look;
    return this.look?.look === 'meeting' && now >= this.look.at && now - this.look.at <= meetingHoldMinutes * MINUTE
      && now - this.meetingSeen <= cacheMinutes * MINUTE;
  }

  private byInteraction(now: number, context: PresenceContext | undefined): PresenceView {
    const at = context?.lastInteractionAt;
    const recent = typeof at === 'number' && Number.isFinite(at) && now >= at && now - at <= this.knobs.presence.offInteractionMinutes * MINUTE;
    return recent ? Object.freeze({ presence: 'idle', interrupt: 'yes', source: 'input' }) : NOT_PRESENT;
  }

  private pretended(kind: PresencePretend): PresenceView {
    if (kind === 'away') return Object.freeze({ presence: 'away', interrupt: 'no', source: 'input', why: 'locked', pretended: true });
    if (kind === 'meeting') return Object.freeze({ presence: 'meeting', interrupt: 'no', source: 'screen', why: 'meeting', pretended: true });
    return Object.freeze({ presence: 'back', interrupt: 'yes', source: 'input', awayMinutes: PRETEND_AWAY_MINUTES, pretended: true });
  }
}

/** Seconds since the user was last heard from: the keyboard and mouse (`keys`, null: not readable) or the last words or touch to her,
 *  the later of the two. A camera that sees nobody leaves the keys alone to say. */
function quiet(now: number, keys: number | null, talkedAt: number | null | undefined, person: boolean | null | undefined): number | null {
  if (keys === null || person === false || typeof talkedAt !== 'number' || !Number.isFinite(talkedAt) || talkedAt > now) return keys;
  return Math.min(keys, (now - talkedAt) / 1000);
}

/**
 * The greeting rule when the user comes back with nothing held (never a fixed "你回来啦" every time): only after an
 * absence of at least greet.afterAwayMinutes, with a chance set by the card's personality (clingy more often). 0 = no greeting chance.
 */
export function greetChance(view: Pick<PresenceView, 'presence' | 'awayMinutes'> | null | undefined,
  personality: Partial<Record<'playful' | 'close' | 'comfortable' | 'cautious', number>> | null | undefined,
  knobs: UserActivityKnobs = USER_ACTIVITY_KNOBS): number {
  const g = knobs.presence.greet;
  if (view?.presence !== 'back' || typeof view.awayMinutes !== 'number' || view.awayMinutes < g.afterAwayMinutes) return 0;
  let chance = g.base;
  for (const [tendency, weight] of Object.entries(g.personality)) {
    const value = personality?.[tendency as keyof typeof personality];
    chance += (weight ?? 0) * (Math.min(4, Math.max(0, typeof value === 'number' && Number.isFinite(value) ? value : 1)) - 1);
  }
  return Math.min(g.max, Math.max(g.min, chance));
}

/** 【此刻】's line when the user just came back from a long absence (only the state and the minutes; '' otherwise). Never locked or asleep
 * (`still`): all that is known is that the keyboard and mouse lay still. */
export function backSentence(view: Pick<PresenceView, 'presence' | 'awayMinutes' | 'still' | 'talked'> | null | undefined, knobs: UserActivityKnobs = USER_ACTIVITY_KNOBS): string {
  if (view?.presence !== 'back' || typeof view.awayMinutes !== 'number' || view.awayMinutes < knobs.presence.greet.afterAwayMinutes) return '';
  if (view.talked) return `用户有约 ${Math.round(view.awayMinutes)} 分钟没碰键盘和鼠标，刚又理你了。`;
  return view.still ? `用户有约 ${Math.round(view.awayMinutes)} 分钟没碰键盘和鼠标，刚又碰了。` : `用户离开电脑约 ${Math.round(view.awayMinutes)} 分钟，刚回来。`;
}
