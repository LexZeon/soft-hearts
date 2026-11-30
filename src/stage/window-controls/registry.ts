// no-pet-ok-file: names the existing element ids and class names of the small window (pet-toolbar, pet-camera-sharing, ...), which keep their old names
/**
 * I-259 step 0 (docs/claude/2026-11-28-i259-round1.md): every control of the small window's toolbar, registered once. The old toolbar's
 * markup is generated from this table (the look does not change: tests/i259-window-registry.test.ts compares it with the markup the old
 * code wrote by hand), and the new interface's bars and panels (senses strip, 「更多」 panel) are generated from the same rows, so a new
 * control is one row here instead of edits in PetUI.ts and two stylesheets. What a row says:
 *   id / zone / order : the element and where interface B puts it (senses: top right; more: the 「更多」 panel), in which order.
 *   legacyOrder       : its place in the old toolbar (0: not in it).
 *   title / aria      : the hover words and the accessible name (Chinese source text; English is in ui-copy.en.ts or texts.ts, a test checks).
 *   sensing           : the control touches a sense or privacy (camera, screen, microphone, watching, listening). Then it MUST have `dot`,
 *                       `keepIcon` and `stateFrom`: its "on" state is read, lit with a small dot, and kept as a small icon when the bar is not
 *                       showing (I-161: what is on must be visible). tests/i259-window-registry.test.ts fails for a sensing row without them.
 * How to add one: docs in src/stage/window-controls/README.md.
 */
import { icon } from '../../foundation/icons';
import './texts';

export type ControlZone = 'senses' | 'more';

export interface ControlEntry {
  readonly id: string;
  readonly zone: ControlZone;
  readonly order: number;
  readonly legacyOrder: number;
  readonly icon?: string;
  /** The icon in the 「更多」 panel when it differs from the old toolbar's (the old toolbar's look does not change). */
  readonly moreIcon?: string;
  readonly title: string;
  readonly aria: string;
  /** Attributes written between the id and the title. */
  readonly before?: string;
  /** Attributes written after the accessible name. */
  readonly after?: string;
  /** Markup after the icon (a chevron, the ▾ of a source caret, the fold button's character). */
  readonly tail?: string;
  /** The short word under the icon in the 「更多」 panel (Chinese source text). A sense of the strip has one too: the word it carries when step 6 folds it into 「更多」. */
  readonly moreLabel?: string;
  /** This row is the ▾ beside another control and travels with it. */
  readonly attachedTo?: string;
  readonly sensing?: boolean;
  readonly dot?: boolean;
  readonly keepIcon?: boolean;
  /** Where its "on" state is read from: the button's own aria-pressed (the toolbar writes it from one state, companion-toolbar.ts render). */
  readonly stateFrom?: 'aria-pressed';
}

const CHEVRON = '<span class="pet-panel-chevron" aria-hidden="true">▾</span>';
const SENSE = { sensing: true, dot: true, keepIcon: true, stateFrom: 'aria-pressed' } as const;

/** The table, in the old toolbar's order (legacyOrder 1…n), carets right after the control they belong to. */
export const CONTROLS: readonly ControlEntry[] = Object.freeze([
  { id: 'pet-move-window', zone: 'more', order: 1, legacyOrder: 1, icon: 'move', title: '按住拖动窗口', aria: '按住拖动窗口', moreLabel: '拖动' },
  { id: 'pet-always-on-top', zone: 'more', order: 2, legacyOrder: 2, icon: 'pin', before: 'type="button"', title: '始终置顶', aria: '始终置顶', after: 'aria-pressed="false" disabled', moreLabel: '置顶' },
  { id: 'pet-size-toggle', zone: 'more', order: 3, legacyOrder: 3, icon: 'size', title: '进入窗口调整模式', aria: '窗口调整模式', after: 'aria-pressed="false"', moreLabel: '窗口大小' },
  { id: 'pet-camera-edit', zone: 'more', order: 4, legacyOrder: 4, icon: 'sliders', title: '调整镜头', aria: '调整镜头', after: 'aria-pressed="false"', moreLabel: '镜头' },
  { id: 'pet-voice-input', zone: 'more', order: 5, legacyOrder: 5, icon: 'mic', title: '语音输入：关闭', aria: '语音输入', after: 'aria-pressed="false"', moreLabel: '语音输入', ...SENSE },
  { id: 'pet-voice-input-sources', zone: 'more', order: 5, legacyOrder: 6, attachedTo: 'pet-voice-input', before: 'class="pet-source-caret" type="button"', title: '选麦克风', aria: '选麦克风', after: 'aria-haspopup="menu" aria-expanded="false"', tail: '▾' },
  { id: 'pet-screen-sharing', zone: 'senses', order: 2, legacyOrder: 7, icon: 'screen', title: '屏幕共享：关闭', aria: '屏幕共享', after: 'aria-pressed="false"', moreLabel: '屏幕', ...SENSE },
  { id: 'pet-screen-sharing-sources', zone: 'senses', order: 2, legacyOrder: 8, attachedTo: 'pet-screen-sharing', before: 'class="pet-source-caret" type="button"', title: '选屏幕或窗口', aria: '选屏幕或窗口', after: 'aria-haspopup="menu" aria-expanded="false"', tail: '▾' },
  { id: 'pet-watch-together', zone: 'senses', order: 3, legacyOrder: 9, icon: 'eye', title: '和她一起看', aria: '和她一起看', after: 'aria-pressed="false"', moreLabel: '一起看', ...SENSE },
  { id: 'pet-camera-sharing', zone: 'senses', order: 1, legacyOrder: 10, icon: 'camera', title: '摄像头共享：关闭', aria: '摄像头共享', after: 'aria-pressed="false"', tail: CHEVRON, moreLabel: '摄像头', ...SENSE },
  { id: 'pet-system-audio-sharing', zone: 'senses', order: 4, legacyOrder: 11, icon: 'music', title: '读取本机音频', aria: '读取本机音频', after: 'aria-expanded="false" aria-controls="ambient-audio-controls" aria-pressed="false"', tail: CHEVRON, moreLabel: '一起听', ...SENSE },
  { id: 'pet-developer-mode', zone: 'more', order: 9, legacyOrder: 12, icon: 'terminal', title: '开发者模式：关闭', aria: '开发者模式', after: 'aria-pressed="false"', moreLabel: '开发者' },
  { id: 'notice-details', zone: 'more', order: 10, legacyOrder: 13, icon: 'terminal', before: 'class="notice-details-button" type="button"', title: '查看问题详情', aria: '查看问题详情', after: 'hidden', moreLabel: '问题详情' },
  { id: 'open-controls', zone: 'more', order: 8, legacyOrder: 14, icon: 'cpu', title: '打开控制窗口', aria: '打开控制窗口', moreLabel: '控制窗口' },
  { id: 'user-profile-toggle', zone: 'more', order: 6, legacyOrder: 15, icon: 'chat', moreIcon: 'user', before: 'type="button"', title: '用户画像', aria: '用户画像', after: 'aria-controls="user-profile-panel" aria-expanded="false"', moreLabel: '画像' },
  { id: 'pet-read-reply', zone: 'more', order: 7, legacyOrder: 16, icon: 'chat', moreIcon: 'doc', before: 'type="button"', title: '查看完整回复', aria: '查看完整回复', after: 'disabled', moreLabel: '完整回复' },
  { id: 'pet-toolbar-toggle', zone: 'more', order: 99, legacyOrder: 17, before: 'type="button"', title: '收起工具栏', aria: '收起工具栏', after: 'aria-expanded="true" aria-controls="pet-toolbar"', tail: '&gt;' },
  // New in interface B (not in the old toolbar):
  { id: 'ub-more', zone: 'senses', order: 9, legacyOrder: 0, icon: 'more', before: 'type="button"', title: '更多：窗口、镜头、设置等不常用的', aria: '更多', after: 'aria-haspopup="true" aria-expanded="false" aria-controls="ub-more-panel"' },
  { id: 'ub-fold-all', zone: 'more', order: 11, legacyOrder: 0, icon: 'fold', before: 'type="button"', title: '收起这排按钮：感知条、说话栏和面板都收起，只剩她；共享、朗读、通话都不停，点她一下回来', aria: '收起这排按钮', moreLabel: '收起这排按钮' },
] satisfies readonly ControlEntry[]);

/** Buttons of the small window's static markup that are not in the toolbar, and what they are. (A test fails for a button in the markup that is neither here nor in CONTROLS.) */
export const OTHER_BUTTONS: Readonly<Record<string, string>> = Object.freeze({
  'send-chat': 'the talk bar: send',
  'stop-chat': 'the talk bar: stop her',
  'pet-window-done': 'window adjustment mode: finish',
  'pet-resize-nw': 'window adjustment mode: corner handle',
  'pet-resize-ne': 'window adjustment mode: corner handle',
  'pet-resize-sw': 'window adjustment mode: corner handle',
  'pet-resize-se': 'window adjustment mode: corner handle',
  'pet-reply-reader-close': 'inside the full-reply dialog',
  'notice-detail-close': 'inside the problem-details panel',
});

/** Buttons made while the page runs, by the part that makes them (documentation; their panels are in src/stage/pet-popups.ts). */
export const RUNTIME_BUTTONS: Readonly<Record<string, string>> = Object.freeze({
  '.voice-call-button': 'src/voice/voice-call/call-controls.ts: the call button in the talk bar',
  '.voice-call-devices button': 'src/voice/voice-call/call-devices-card.ts: the buttons of a call hint',
  '.source-list-item': 'src/foundation/source-menu.ts: the rows of the ▾ menus',
  '#pet-camera-panel button': 'src/senses/CameraSharingPanel.ts: inside the camera panel',
  '#user-profile-panel button': 'src/memory/UserProfilePanel.ts: inside the profile panel',
});

/** The panels interface B adds, with the tallest each may be (a share of the window height; tests/i259-window-registry.test.ts reads it against the stylesheet). */
export const B_PANELS = Object.freeze({
  more: { id: 'ub-more-panel', maxHeightVh: 33.3 },
  /** Step 4: the camera, screen-sharing options, listen-together, profile and full-reply panels (src/stage/window-controls/panels.ts SLIM_PANELS). */
  slim: { maxHeightVh: 33.3 },
} as const);

export const SENSING_CONTROLS: readonly ControlEntry[] = Object.freeze(CONTROLS.filter(control => control.sensing));
export const control = (id: string): ControlEntry | undefined => CONTROLS.find(entry => entry.id === id);
const byOrder = (a: ControlEntry, b: ControlEntry) => a.order - b.order || a.legacyOrder - b.legacyOrder;
const inLegacy = (): ControlEntry[] => CONTROLS.filter(entry => entry.legacyOrder > 0).sort((a, b) => a.legacyOrder - b.legacyOrder);
/** The controls of a zone in interface B's order, each ▾ right after the control it belongs to. */
export function controlsIn(zone: ControlZone): ControlEntry[] { return CONTROLS.filter(entry => entry.zone === zone).sort(byOrder); }

function buttonMarkup(entry: ControlEntry, inside = '', iconName = entry.icon): string {
  return `<button id="${entry.id}"${entry.before ? ` ${entry.before}` : ''} title="${entry.title}" aria-label="${entry.aria}"${entry.after ? ` ${entry.after}` : ''}>${iconName ? icon(iconName) : ''}${entry.tail ?? ''}${inside}</button>`;
}
// ui-zh-ok: translated by uiMarkup where the window is drawn (renderPet)
const WINDOW_SIZE = '<output id="pet-window-size" class="pet-window-size" aria-label="当前窗口尺寸"></output>';

/** The old toolbar, generated from the table in the old order: what the hand-written markup in renderPet was. */
export function legacyToolbarMarkup(): string {
  return inLegacy().map(entry => buttonMarkup(entry)).join('') + WINDOW_SIZE;
}

/** Which controls interface B takes out of the old toolbar. */
export function movedOut(switches: { senseBar: boolean; moreMenu: boolean }): ReadonlySet<string> {
  const ids = new Set<string>();
  if (switches.senseBar) for (const entry of controlsIn('senses')) if (entry.legacyOrder > 0) ids.add(entry.id);
  if (switches.moreMenu) for (const entry of controlsIn('more')) if (entry.legacyOrder > 0 && entry.id !== 'pet-toolbar-toggle') ids.add(entry.id);
  return ids;
}

/** The senses strip: the four senses and 「更多」 (when the 「更多」 panel exists), in order, each ▾ after its control. */
export function senseBarMarkup(withMore: boolean): string {
  const rows = controlsIn('senses').filter(entry => withMore || entry.id !== 'ub-more');
  // ui-zh-ok: translated by uiMarkup where the window is drawn (renderPet)
  return `<div id="ub-sense-bar" class="ub-sense-bar" role="group" aria-label="她能感知什么">${rows.map(entry => buttonMarkup(entry)).join('')}</div>`;
}

/** The 「更多」 panel: every control of the zone, with its short word, in order; hidden until opened. */
export function morePanelMarkup(): string {
  const rows = controlsIn('more').filter(entry => entry.moreLabel);
  const cell = (entry: ControlEntry) => buttonMarkup(entry, `<span class="ub-more-label">${entry.moreLabel}</span>`, entry.moreIcon ?? entry.icon);
  // A control with a ▾ (the microphone's source list) is one cell: the button and its ▾ side by side.
  const body = rows.map(entry => {
    const carets = CONTROLS.filter(other => other.attachedTo === entry.id).map(other => buttonMarkup(other)).join('');
    return carets ? `<span class="ub-more-pair">${cell(entry)}${carets}</span>` : cell(entry);
  }).join('');
  // ui-zh-ok: translated by uiMarkup where the window is drawn (renderPet)
  return `<section id="${B_PANELS.more.id}" class="ub-more-panel" data-mood-ui role="group" aria-label="更多" hidden>${body}</section>`;
}

/** The strip of small "on" icons shown while the bar itself is not (filled by senses-strip.ts). */
// ui-zh-ok: translated by uiMarkup where the window is drawn (renderPet)
export const SENSE_DOTS_MARKUP = '<div id="ub-sense-dots" class="ub-sense-dots" role="group" aria-label="她能感知什么"></div>';

/** What goes inside `#pet-toolbar` for these switches (interface B's pieces added, what it moved out left out). */
export function toolbarInnerMarkup(switches: { registry: boolean; senseBar: boolean; moreMenu: boolean }): string {
  if (!switches.registry) return legacyToolbarMarkup();
  const moved = movedOut(switches);
  const rest = inLegacy().filter(entry => !moved.has(entry.id)).map(entry => buttonMarkup(entry)).join('');
  return (switches.senseBar ? senseBarMarkup(switches.moreMenu) : '') + rest + WINDOW_SIZE;
}
