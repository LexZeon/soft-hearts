// Panels that sit in the middle of a flow (the local speech-recognition prompt, the camera components) ask the control window to show the
// place the user has to go to. Those places are named by the navigation's leaf id (the stable name in CONTROL_NAVIGATION); the navigation
// itself looks a place up by its target. Handing the leaf id over as the target misses, and the lookup then falls back to the page's first
// entry (for 「语音输入」 that was 「聊天模型」; Codex T-1618). So the one translation lives here, in a piece that can be tested alone.
import { CONTROL_NAVIGATION, isNavigationGroup, type ControlNavigationLeaf, type ControlNavigationNode } from './control-navigation-state';
import type { ControlPage } from './control-navigation-state';

export interface RevealNavigation { navigate(page: ControlPage, target?: string): void }

function findLeaf(nodes: readonly ControlNavigationNode[], id: string): ControlNavigationLeaf | null {
  for (const node of nodes) {
    if (!isNavigationGroup(node)) { if (node.id === id) return node; continue; }
    const found = findLeaf(node.children, id);
    if (found) return found;
  }
  return null;
}

/** Opens the navigation leaf with this id (not its target). A leaf that no longer exists opens nothing rather than a wrong page. */
export function revealLeaf(navigation: RevealNavigation | null | undefined, leafId: string): void {
  const leaf = findLeaf(CONTROL_NAVIGATION, leafId);
  if (leaf) navigation?.navigate(leaf.page, leaf.target);
}
export const revealVoiceInput = (navigation: RevealNavigation | null | undefined): void => revealLeaf(navigation, 'voice-input-config');
export const revealCameraSwitch = (navigation: RevealNavigation | null | undefined): void => revealLeaf(navigation, 'privacy-camera');
