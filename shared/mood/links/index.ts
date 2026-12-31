/** 登记册的索引（types.ts 讲每个格子）。新行为先在它那一片里填一条，再开工。 */
import { BODY_LINKS } from './body';
import { INITIATIVE_LINKS } from './initiative';
import { TOGETHER_LINKS } from './together';
import { TOUCH_LINKS } from './touch';
import { VOICE_LINKS } from './voice';
import type { MoodLink } from './types';

export type { MoodKey, MoodLink, MoodRead, MoodScale } from './types';
export const MOOD_LINKS: readonly MoodLink[] = Object.freeze([...TOUCH_LINKS, ...BODY_LINKS, ...VOICE_LINKS, ...INITIATIVE_LINKS, ...TOGETHER_LINKS]);

/** 小窗口（陪伴窗口）里不算行为的文件：装载、镜头、预览、读数、舞台的拼装。别的文件都要在某条的 at 里。 */
export const WINDOW_INFRASTRUCTURE: readonly string[] = Object.freeze([
  'host-ports.ts', 'index.ts', 'mouth-reading-log.ts', 'not-yet.ts', 'prepare-capsules.ts', 'preview-port.ts', 'window-camera.ts', 'window-capability.ts',
  'load-again.ts', 'window-capture.ts', 'window-clips.ts', 'window-diagnostics.ts', 'window-expression-scene.ts', 'window-face-rig.ts', 'window-face-types.ts', 'window-first-write.ts', 'window-handover.ts',
  'window-held-start.ts', 'window-load-framing.ts', 'window-load-lifecycle.ts', 'window-model.ts', 'window-motion-env.ts',
  'window-motion-load.ts', 'window-physics.ts', 'window-pixels.ts', 'window-pose-layers.ts', 'window-preview-inspect.ts', 'window-preview-mode.ts',
  'window-previews.ts', 'window-readouts.ts', 'window-region-readout.ts', 'window-stage-env.ts', 'window-stage-face.ts',
  'window-stage-fog.ts', 'window-stage-games.ts', 'window-stage-listening.ts', 'window-stage-model.ts', 'window-stage-motions.ts', 'window-stage-music.ts',
  'window-stage-picked-motions.ts', 'window-stage-pointer.ts', 'window-stage-previews.ts', 'window-stage-readout-sources.ts',
  'window-stage-tools.ts', 'window-stage.ts', 'window-style.ts', 'window-under-layer.ts', 'window-view.ts',
]);
