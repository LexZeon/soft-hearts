import type { CapabilityPreviewFrame } from '../../stage';
import type { WindowFaceFrame } from './window-face';
import { REACTION_QUIET as QUIET, type ReactionAccent as Accent } from '../../../shared/behaviors/performance';
export { ReactionStudy, setReactionStudyEnabled } from '../../../shared/behaviors/performance';

/** Only offsets to spring targets. Existing speech, blink, gaze and action owners stay intact. */
export function applyReaction(face: WindowFaceFrame, a: Accent): WindowFaceFrame {
  if (a === QUIET || !(a.roll || a.pitch || a.chest || a.lids)) return face;
  return { ...face,
    head: { ...face.head, pitch: face.head.pitch + a.pitch, roll: face.head.roll + a.roll },
    torso: { ...face.torso, pitch: face.torso.pitch + a.chest },
    softLids: Math.max(face.softLids, a.lids),
  };
}

/** The stage also sends an all-zero preview on ordinary frames. */
export function previewActive(p: CapabilityPreviewFrame | undefined): boolean {
  return !!p && !!(p.closure || p.sleepEyes || p.blush || p.mouth || p.sleep || p.wave || p.drowsy || p.tears);
}
