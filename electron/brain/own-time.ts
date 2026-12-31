/**
 * Her one-second tick (electron/wiring/clock-wiring.ts, after MoodHost.tick): her own life, her needs, her yawns and stretches. Each only while she may
 * show it (the same canExpress gate). Moved out of companion.ts on 2026-12-26 (I-313).
 */
import { herLifeBusy } from '../../shared/behaviors/user-activity/effects';
import { innerLoopQuiet } from '../../shared/initiative';
import { worryHolds, worrySerious } from '../../shared/mood';
import type { UserActivityView } from '../../shared/senses';
import type { HerLifeWatchKind } from '../../shared/stage';
import { localDateKey } from '../memory';
import { SYSTEM_FATIGUE_CLOCK } from '../mood';
import type { CompanionService } from './companion';
import { herNeedState, poseCharacter } from './companion-pure';

export type OwnTimeParts = Pick<CompanionService, 'mood' | 'budget' | 'herLife' | 'herNeeds' | 'pose'> & { activity(): UserActivityView | null; watch(): HerLifeWatchKind | null };

export function ownTimeTick(of: OwnTimeParts, canExpress: boolean, now: number): void {
  const view = of.mood.get();
  if (!view.characterId) return;
  const still = worryHolds(view); if (still) canExpress = false; // I-313: you are in danger: no thing of her own, no yawn begins; a few minutes after it is over they do again
  // I-010: the budget hears the card's tendencies and whether it is her night (it never reads the mood back itself).
  of.budget.observe(view.characterId, { weights: view.parameters.weights,
    night: innerLoopQuiet({ phase: view.fatigue?.phase ?? null, localMinute: SYSTEM_FATIGUE_CLOCK.localMinute(now) }).night });
  const beside = !!of.mood.company.besideNow(view.characterId);
  of.herLife.tick(view.characterId, { beside, now, expressions: view.expressions, canExpress, phase: view.snapshot.phase,
    lastInteractionAt: view.snapshot.lastInteractionAt, fatigue: view.fatigue?.phase, parameters: view.parameters,
    mood: view.snapshot.primary, localMinute: SYSTEM_FATIGUE_CLOCK.localMinute(now),
    ...(() => { try { const busy = herLifeBusy(of.activity()); return busy ? { busy } : {}; } catch { return {}; } })(),
    ...(() => { try { const watch = of.watch(); return watch ? { watch } : {}; } catch { return {}; } })() });
  // 她也会需要你: the same tick and the same canExpress gate (docs/claude/2026-11-03-she-needs-you.md).
  of.herNeeds.tick(view.characterId, { now, day: localDateKey(now), canExpress: canExpress && !worrySerious(view), /* wanting something of you waits longer */ ...herNeedState(view), localMinute: SYSTEM_FATIGUE_CLOCK.localMinute(now) });
  // P1 第二阶段: the same tick and gate for her reactions to the local pose signals (her own stretch, staleness, the view).
  // I-006 第 2 步: and the user's breather (the user-activity state; 说不准 while the switch is off).
  let activity: UserActivityView | null = null;
  try { activity = of.activity(); } catch { activity = null; }
  of.pose.tick(view.characterId, { now, expressions: view.expressions, canExpress, still, character: poseCharacter(view), activity });
}
/** She is worried for the user, or was a while ago (I-313): the turn that is written now tells her of no small feeling and no doing of her own, and has her ask for no nickname. */
export const worriedFor = (mood: Pick<CompanionService['mood'], 'worry'>, characterId: string): boolean => worrySerious({ expressions: true, ...mood.worry.part(characterId) });
