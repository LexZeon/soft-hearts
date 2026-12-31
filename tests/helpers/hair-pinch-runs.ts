/** I-291 / I-306: her face for a pinch on her hair, as the mood host asks the touch brain for it when the hold begins (her view as the app sends it). */
import { TouchBrain } from '../../electron/mood/touch/brain';
import type { TouchFaceView } from '../../shared/behaviors/touch-response/interface';
import { herView, type Her } from './mood-body-view';

export function pinched(her: Her, part?: 'hair'): TouchFaceView {
  const view = herView(her);
  const brain = new TouchBrain({ mood: () => ({ get: () => view, lift: () => true, touchAttention: () => false, touchFaceChanged() {} }) as never,
    dispositions: () => ({ shy: 50, clingy: 50, excitable: 50, playful: 50, soft: 50, moody: 50 }) as never, clock: () => 1_000, random: () => 0.5, timers: { set: () => 0, clear: () => {} } });
  brain.moodPort.started!('pinch', 'h1', view.characterId!, undefined, part);
  return brain.moodPort.face!(view.characterId!, 1_000, 'h1')!;
}
