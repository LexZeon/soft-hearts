// 「一起看，像坐在旁边」 (docs/claude/2026-12-23-watch-together.md), wired: the switch, her mood and the watch timeline as the listen core takes them
// (electron/senses/listen-together/beside.ts), and what comes back to her mood. Off (as shipped): `port` is null, nothing is written.
// No module-level side effects.
import type { MoodMomentKind } from '../../shared/foundation/mood-moments';
import type { ScreenInterest } from '../../shared/behaviors/gaze-attention/interface';
import type { SceneEntry } from '../../shared/behaviors/watch-together/interface';
import { followingOf, wantsToSpeak } from '../../shared/behaviors/watch-together/following';
import { Dozing } from '../../shared/behaviors/watch-together/dozing';
import { SceneLiveliness } from '../../shared/behaviors/watch-together/liveliness';
import { WATCH_TOGETHER_KNOBS, watchTogetherOn } from '../../shared/behaviors/watch-together/knobs';
import { herMoodNow, type HerMoodSource } from '../../shared/mood';
import type { BesidePort } from '../senses/listen-together/beside';

export interface WatchBesideNeeds {
  mood(): HerMoodSource | null | undefined;
  note(kind: Extract<MoodMomentKind, 'watch-lively' | 'watch-settle' | 'watch-shared'>, characterId: string): unknown;
  characterId(): string | null;
  /** The running watch's timeline; null while not watching together (or for another character). */
  entries(characterId: string): readonly SceneEntry[] | null;
  now?(): number;
}

export function createWatchBeside(needs: WatchBesideNeeds): { port(): BesidePort | null; interest(kind: ScreenInterest | null): void; tick(): void } {
  const mood = () => { try { return herMoodNow(needs.mood()); } catch { return null; } };
  const note = (kind: Parameters<WatchBesideNeeds['note']>[0], characterId: string | null) => { if (characterId) try { needs.note(kind, characterId); } catch { /* Her mood stays as it is. */ } };
  const scene = new SceneLiveliness(), dozing = new Dozing(), now = needs.now ?? Date.now, missedMs = WATCH_TOGETHER_KNOBS.scene.earlierSeconds * 1000;
  let seenFor: string | null = null, shown: ScreenInterest | null = null, looked = -Infinity;
  const asleep = () => { try { return needs.mood()?.fatigue?.sleeping === true; } catch { return false; } };
  const awake = () => { try { return needs.mood()?.fatigue?.phase === 'awake'; } catch { return false; } };
  const forWhom = (): string | null => {
    const characterId = needs.characterId();
    if (characterId !== seenFor) { scene.reset(); dozing.reset(); shown = null; seenFor = characterId; }
    return characterId;
  };
  const port: BesidePort = {
    following: () => ({ ...followingOf(mood(), awake()), ...(dozing.missed(now(), missedMs) ? { slept: true as const } : {}) }),
    entries: characterId => { const entries = needs.entries(characterId); return entries && characterId === seenFor ? dozing.awake(entries) : entries; },
    idle: characterId => characterId === seenFor && (shown === 'typing' || shown === 'idle'),
    shared: characterId => note('watch-shared', characterId),
    want: tendencies => wantsToSpeak(mood(), tendencies),
  };
  return {
    port: () => watchTogetherOn() ? port : null,
    interest(kind) {
      if (!watchTogetherOn()) return;
      const characterId = forWhom(); shown = kind;
      if (asleep()) { scene.reset(); return; } // asleep beside you, she does not see it
      const turned = scene.see(kind);
      if (turned) note(turned, characterId);
    },
    /** Now and then while the watch runs: is she asleep beside you? */
    tick() {
      if (!watchTogetherOn() || Math.abs(now() - looked) < 3_000) return;
      looked = now(); forWhom(); dozing.see(asleep(), looked);
    },
  };
}
