/**
 * What of the user's is being taken in now, in one place (2026-12-30, docs/claude/2026-12-30-says-true.md: the computer's sound was being
 * captured while the control window said everything was off). Every page that says "these are on" / "all of it is off" asks here.
 *
 * A new sense cannot be left out: each switch of the host (`RuntimePatch`), each audio source and each purpose of one has to be given its place in the
 * two tables below before this compiles, and tests/what-is-on.test.ts holds the list against the other lists of senses the software has.
 *
 * It reads the host's own broadcasts (runtime state, the audio capture, the reading view) and keeps nothing.
 */
import type { RuntimePatch, RuntimeState } from '../foundation/runtime-state';
import type { AudioReadingSource, AudioReadingView } from '../voice';
import type { AudioCaptureState } from './audio-capture';

/** In the order they are told. The camera's two uses are two entries: pictures leave the computer, the pose does not. */
export const TAKEN_IN = Object.freeze(['microphone', 'screen', 'cameraImages', 'cameraPose', 'systemAudio'] as const);
export type TakenIn = typeof TAKEN_IN[number];

export interface WhatIsOnFacts {
  runtime: Partial<RuntimeState> | null | undefined;
  /** The host's audio capture (`desk:audio-capture-state`): a slot is held while a source is open or opening, whatever asked for it. */
  capture?: Pick<AudioCaptureState, 'slots' | 'waitingDance'> | null;
  /** The host's 读取音频 view: a switch that is on counts as on also while its capture is not open yet. */
  view?: Pick<AudioReadingView, 'sources'> | null;
}

/** The host's switches, each with the sense it is. `cameraSharing` alone (no use named) is the old single switch: the pose. */
const SWITCHES: Readonly<Record<keyof RuntimePatch, (runtime: Partial<RuntimeState>) => TakenIn | null>> = {
  voiceInput: runtime => runtime.voiceInput === true ? 'microphone' : null,
  screenSharing: runtime => runtime.screenSharing === true ? 'screen' : null,
  cameraImages: runtime => runtime.cameraImages === true ? 'cameraImages' : null,
  cameraLocal: runtime => runtime.cameraLocal === true ? 'cameraPose' : null,
  cameraSharing: runtime => runtime.cameraSharing === true && runtime.cameraImages !== true ? 'cameraPose' : null,
};
const SOURCES: Readonly<Record<AudioReadingSource, TakenIn>> = { microphone: 'microphone', 'system-audio': 'systemAudio' };

function sourceOn(facts: WhatIsOnFacts, source: AudioReadingSource): boolean {
  if (facts.capture?.slots?.[source] || facts.capture?.waitingDance?.includes(source)) return true;
  const cells = facts.view?.sources?.[source];
  return !!cells && (cells.music?.intent === true || cells.movie?.intent === true);
}

/** Everything that is on, in the order of TAKEN_IN; empty only when nothing at all is. */
export function whatIsOn(facts: WhatIsOnFacts): TakenIn[] {
  const on = new Set<TakenIn>(), runtime = facts.runtime ?? {};
  for (const read of Object.values(SWITCHES)) { const kind = read(runtime); if (kind) on.add(kind); }
  for (const source of Object.keys(SOURCES) as AudioReadingSource[]) if (sourceOn(facts, source)) on.add(SOURCES[source]);
  return TAKEN_IN.filter(kind => on.has(kind));
}

/**
 * The computer's sound is switched on and nothing of it comes in: it could not be opened, or it ended by itself. It stays on the list (the switch is on, and
 * it may come back), but no page may say that it is being heard. The same fact as full screen's `no-sound` (electron/wiring/unbound-switches-wiring.ts).
 */
export function soundLost(facts: WhatIsOnFacts): boolean {
  return sourceOn(facts, 'system-audio') && facts.view?.sources?.['system-audio']?.capture?.phase === 'error';
}

/** Something is being listened to: the microphone (not behind a locked screen, where it is closed) or the computer's sound (not while none of it comes in). */
export function listeningNow(facts: WhatIsOnFacts): boolean {
  const on = whatIsOn(facts);
  return (on.includes('systemAudio') && !soundLost(facts)) || (on.includes('microphone') && facts.runtime?.locked !== true);
}
