// 「软软的」 (2026-12-01, docs/claude/2026-12-01-deform-page.md): the soft layer's page on 她, in the capability list (shared/settings/capabilities.ts spreads these in
// after 待着时头动得多少). A tool made later has its settings in the catalog (shared/safety/agent-channel-catalog.json) and its controls here; tests/deform-page.test.ts and the
// coverage scan fail until both are there. 「碰了才软」 (#channel-gate-touch-soft) moved onto the same page and is still listed under channel_gates.
import { setting, ui } from './capability-parts';
import type { CapabilityEntry } from './capabilities';

export const SOFT_CAPABILITIES: readonly CapabilityEntry[] = Object.freeze([
  setting('soft_layer', 'appearance', ['#soft-layer-enabled']),
  setting('soft_feel', 'appearance', ['#soft-layer-feel']),
  setting('soft_grab', 'appearance', ['#soft-tool-grab-enabled']),
  setting('soft_grab_amount', 'appearance', ['#soft-tool-grab-amount']),
  setting('soft_grab_rebound', 'appearance', ['#soft-tool-grab-rebound']),
  setting('soft_puff', 'appearance', ['#soft-tool-puff-enabled']),
  setting('soft_puff_amount', 'appearance', ['#soft-tool-puff-amount']),
  setting('soft_spot', 'appearance', ['#soft-tool-spot-enabled']),
  setting('soft_spot_amount', 'appearance', ['#soft-tool-spot-amount']),
  setting('soft_spot_rebound', 'appearance', ['#soft-tool-spot-rebound']),
  setting('soft_box', 'appearance', ['#soft-tool-box-enabled']),
  setting('soft_box_amount', 'appearance', ['#soft-tool-box-amount']),
  setting('soft_box_breath', 'appearance', ['#soft-tool-box-breath']),
  setting('soft_press', 'appearance', ['#soft-tool-press-enabled']),
  setting('soft_press_amount', 'appearance', ['#soft-tool-press-amount']),
  setting('soft_eyes', 'appearance', ['#soft-tool-eyes-enabled']),
  setting('soft_eyes_amount', 'appearance', ['#soft-tool-eyes-amount']),
  setting('soft_sway', 'appearance', ['#soft-tool-sway-enabled']),
  setting('soft_sway_amount', 'appearance', ['#soft-tool-sway-amount']),
  setting('soft_sway_rebound', 'appearance', ['#soft-tool-sway-rebound']),
  ui('soft_layer_try', '软软的：试一下', 'appearance', ['#soft-layer-try', '#soft-tool-grab-try', '#soft-tool-puff-try', '#soft-tool-spot-try', '#soft-tool-box-try', '#soft-tool-press-try', '#soft-tool-eyes-try', '#soft-tool-sway-try'], '只是请她自己演一遍给你看，不改任何设置，没有奖励，也不记进体验记录。'),
  ui('soft_layer_reset', '软软的：恢复默认、去物理调参台', 'appearance', ['#soft-layer-reset', '#soft-layer-lab'], '恢复默认是把上面几项各自改回默认（通道上逐项改）；调参台只在开发者模式里能开，开它不改设置。'),
]);
