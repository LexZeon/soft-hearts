// The one small tag 「实验 · 基本能用 / 有待考究」 beside a switch of an experimental feature, wherever that switch is (the words and the
// level come from shared/foundation/early-levels.ts, by register id). Pages do not write it themselves: SWITCH_MARKS names their switches.
import { LEVEL_TAGS, levelOf } from '../../shared/foundation/early-levels';
import { uiText } from '../foundation/ui-language';

/** A switch outside 「实验功能」 (or a page's heading), and the register rows it stands for. */
export const SWITCH_MARKS: readonly { readonly at: string; readonly ids: readonly string[] }[] = [
  { at: '#smile-eyes-on-return', ids: ['smile-eyes'] },
  { at: '#ground-shadow', ids: ['ground-shadow'] },
  { at: '#physics-hair-enabled', ids: ['hair-physics'] },
  { at: '#voice-pause-talk', ids: ['pause-talk'] },
  { at: '#call-early-think', ids: ['call-early-think'] },
  { at: '#wait-for-answer', ids: ['wait-for-answer'] },
  { at: '#user-profile-her-alarms input', ids: ['her-alarms'] },
  { at: '#her-day h3', ids: ['her-day'] },
  { at: '#soft-layer-enabled', ids: ['soft-box', 'soft-press', 'soft-eyes', 'soft-sway'] },
  { at: '#soft-tool-box-enabled', ids: ['soft-box'] },
  { at: '#soft-tool-press-enabled', ids: ['soft-press'] },
  { at: '#soft-tool-eyes-enabled', ids: ['soft-eyes'] },
  { at: '#soft-tool-sway-enabled', ids: ['soft-sway'] },
  // Not register rows (OTHER_LEVELS).
  { at: '#reactions-enabled', ids: ['reactions'] },
  { at: '#mood-judge-enabled', ids: ['mood-judge'] },
  { at: '#face-check-toggle', ids: ['face-check'] },
  { at: '#channel-gate-unbound-entry', ids: ['unbound-entry'] },
  { at: '#channel-gate-three-on-stage', ids: ['three-on-stage'] },
  { at: '#channel-gate-chime-in', ids: ['chime-in'] },
  { at: '#speech-beats', ids: ['speech-beats'] },
  { at: '#channel-gate-touch-soft', ids: ['touch-soft'] },
];

export function experimentalTag(doc: Document, ids: readonly string[]): HTMLElement {
  const tag = doc.createElement('span');
  tag.className = 'experimental-tag';
  tag.textContent = uiText(LEVEL_TAGS[levelOf(ids)]);
  return tag;
}

/** Puts the tag beside every listed switch that is on the page and has none yet. */
export function markSwitches(doc: Document): void {
  for (const mark of SWITCH_MARKS) {
    const found = doc.querySelector(mark.at);
    if (!found) continue;
    const host = /^H\d$/.test(found.tagName) ? found : found.closest('label')?.querySelector('strong') ?? found.closest('label')?.querySelector('span') ?? found.closest('label') ?? found.parentElement;
    if (!host || host.querySelector('.experimental-tag')) continue;
    host.append(experimentalTag(doc, mark.ids));
  }
}

/** Pages are drawn and drawn again at their own times: mark now and after every change of the document's tree. */
export function watchSwitches(doc: Document): void {
  const Observer = doc.defaultView?.MutationObserver;
  if (!Observer || !doc.body) return;
  markSwitches(doc);
  new Observer(() => markSwitches(doc)).observe(doc.body, { childList: true, subtree: true });
}
