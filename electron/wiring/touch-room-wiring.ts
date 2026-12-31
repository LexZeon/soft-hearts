// 2026-12-21: the facts of this moment for "may she answer the touch now"
// (shared/behaviors/touch-response/room.ts decides). Record: docs/claude/2026-12-21-touch-speech-waits.md.
// Read when asked, nothing runs on import; a fact that cannot be read counts as busy ('her-line'), never as room.
import { chatAvailability } from '../brain';
import type { TouchHeldWhy } from '../../shared/behaviors/touch-response/interface';
import { TOUCH_RESPONSE_KNOBS } from '../../shared/behaviors/touch-response/knobs';
import { awayWhy, touchAnswerGoesOn, touchRoom, type TouchRoomFacts } from '../../shared/behaviors/touch-response/room';
import { signalRoom } from '../../shared/mood';
import type { TouchPlace } from '../../shared/mood/touch';
import { innerLoopHost, proactiveSpeechGate, rps } from './initiative-wiring';
import type { MoodNeeds } from './mood-wiring';
import { asrTask, readingInputSpeech, userActivity, userTypingUntil } from './senses-wiring';
import { unboundTypedWithin } from './unbound-wiring';
import { voiceCallOn } from './voice-cleanup-wiring';

// no-pet-ok: the wiring's own names (petWindowDrag, the touch place 'pet')
type RoomNeeds = Pick<MoodNeeds, 'store' | 'companion' | 'exiting' | 'petWindowDrag' | 'pending' | 'ambientSpeakingOwners' | 'speechPlaybackActivity' | 'foregroundAsr' | 'herOnScreen' | 'replySpeechBusy'>;
let needs: RoomNeeds | null = null;
/** wireMood gives them once. */
export function wireTouchRoom(given: RoomNeeds): void { needs = given; }

/** A line is being written to her in her box on the full screen (her wait for your answer asks the same: initiative-moments-wiring.ts). */
export function boxTypingNow(): boolean { return unboundTypedWithin(TOUCH_RESPONSE_KNOBS.boxTypingMs); }

/** `where` null: her cue for this very answer is already out (the inner loop's check at the claim), so her mood and her caps are not asked again. */
function factsNow(n: RoomNeeds, where: TouchPlace | null): TouchRoomFacts {
  const mood = where ? n.companion.mood.touchBlock(where === 'unbound' ? 'free' : 'capped', { gapMs: TOUCH_RESPONSE_KNOBS.answerGapMs, perHour: TOUCH_RESPONSE_KNOBS.answerPerHour }) : null;
  const loop = where ? innerLoopHost.loop.touchBlock() : null;
  return {
    on: !n.exiting && n.store.current.innerLoop !== false && n.companion.mood.get().expressions,
    asleep: innerLoopHost.loop.asleep(),
    onScreen: n.herOnScreen(),
    away: where ? awayWhy(userActivity?.presence()) : null,
    claudeReady: chatAvailability.isAvailable(),
    night: loop === 'night', cap: mood === 'cap' || loop === 'cap', touchCap: mood === 'touch-cap',
    // no-pet-ok: the wiring's own names (petWindowDrag, the touch place 'pet')
    contact: mood === 'contact' || !!n.petWindowDrag?.active,
    game: rps.host.active,
    call: voiceCallOn(),
    talking: !!asrTask || n.foregroundAsr.foregroundBusy || readingInputSpeech,
    typing: Date.now() < userTypingUntil || boxTypingNow(),
    replying: [...n.pending.values()].some(task => task.kind === 'chat'),
    speaking: n.replySpeechBusy() || n.ambientSpeakingOwners.size > 0 || n.speechPlaybackActivity.busy,
    herLine: loop === 'her-line' || proactiveSpeechGate.busy,
    reunion: mood === 'reunion', cue: mood === 'cue',
  };
}

/** 暗号: she can answer one of your signals with her body and her line now. A fact that cannot be read is no room. */
export function signalRoomNow(): boolean { try { return !!needs && signalRoom(factsNow(needs, null)); } catch { return false; } }

/** Why she cannot answer a touch made there right now (null: she can). */
export function touchRoomNow(where: TouchPlace): TouchHeldWhy | null {
  try { return needs ? touchRoom(factsNow(needs, where)) : 'her-line'; } catch { return 'her-line'; }
}
/** The same at the claim, when her cue for it is already out. */
export function touchRoomAtClaim(): TouchHeldWhy | null {
  try { return needs ? touchRoom(factsNow(needs, null)) : 'her-line'; } catch { return 'her-line'; }
}
/** Her answer is being thought of: another touch does not end it, your words do. */
export function touchAnswerStillWanted(): boolean {
  try { return !!needs && touchAnswerGoesOn(factsNow(needs, null)); } catch { return false; }
}
