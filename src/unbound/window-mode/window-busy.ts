/**
 * Who holds her now, in the note's words (HER_ACTION_DETAILS): the answer for a body action and for a face shape that cannot start
 * (window-motions.ts keeps the callers; these read only the env and whether her own earlier action is still playing). Empty: free.
 */
import type { HerActionMode } from '../../../shared/actions';
import { HER_ACTION_DETAILS } from '../../../shared/actions';
import type { WindowMotionEnv } from './window-motion-env';

export function actionBusyOf(mode: HerActionMode, env: WindowMotionEnv, sharesShow: boolean, previousActive: boolean): string {
  if (!env.shown) return HER_ACTION_DETAILS.hidden;
  if (env.pat || env.feeding || env.pinch || env.hover || env.pulled) return HER_ACTION_DETAILS.contact;
  if (env.hands) return HER_ACTION_DETAILS.hands; // T-971: the action gate yields to the held hand, so it is not started either
  if (env.behaviorBlocked || env.adjusting) return HER_ACTION_DETAILS.adjusting;
  if (env.rps) return HER_ACTION_DETAILS.game;
  if (mode === 'arms' ? env.blocks.chatGesture : env.blocks.head && (env.blocks.manualPose || env.blocks.manualGesture)) return HER_ACTION_DETAILS.manual;
  if (env.showing && sharesShow) return HER_ACTION_DETAILS.preview; // 2026-11-26: only a show that moves the same part holds it (the show: head, upper body, face)
  if (previousActive) return HER_ACTION_DETAILS.previous;
  return '';
}

export function faceBusyOf(scope: 'mouth' | 'eyelids', env: WindowMotionEnv, previousFace: boolean): string {
  if (!env.shown) return HER_ACTION_DETAILS.hidden;
  if (env.pat || env.feeding || env.pinch) return HER_ACTION_DETAILS.contact;
  if (env.blocks.face || env.blocks.mouth) return HER_ACTION_DETAILS.manualFace;
  if (env.rps) return HER_ACTION_DETAILS.game;
  if (env.showing) return HER_ACTION_DETAILS.preview;
  if (env.reacting) return HER_ACTION_DETAILS.reaction;
  if (scope === 'mouth' && (env.speaking || env.preparing)) return HER_ACTION_DETAILS.speaking;
  if (scope === 'eyelids' && (env.lidsHeld > 0.02 || env.view?.fatigue?.sleeping === true || env.asleep)) return HER_ACTION_DETAILS.eyesClosed;
  if (previousFace) return HER_ACTION_DETAILS.previousFace;
  return '';
}
