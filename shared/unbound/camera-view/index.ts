/** I-271: the user's camera in full screen (the public page of the part, README.md). */
import { earlyOn } from '../../foundation/early-features';
import { CAMERA_VIEW_KNOBS } from './knobs';

export { CAMERA_VIEW_KNOBS, type CameraViewKnobs } from './knobs';
export { CAMERA_LIMITS, CAMERA_PRESETS, NEUTRAL_SETUP, dragPan, dragTurn, isCameraPreset, isNeutral, parseCameraSetup, presetSetup, turnOf, wheelZoom, zoomFor, type CameraPreset, type CameraSetup } from './setup';
export { cameraShare } from './fade';
export { VISIT, settledSetup, visiting, wayHome } from './visit';
export { facePlace, type PlaceInput } from './place';
export { BACK_STEP_M, answerToLook, type LookedAnswer } from './answer';
export { CalmSpring } from './spring';
export { CAMERA_VIEW_EVENT, CAMERA_VIEW_REQUEST, parseCameraAsk, type CameraAsk, type CameraKept, type CameraTell } from './messages';

/** The one switch: its own knob, or the early-features row the user's edition opens. Off: the page has one camera, exactly as before. */
export const cameraViewOn = (): boolean => CAMERA_VIEW_KNOBS.enabled || earlyOn('camera-unbound');
