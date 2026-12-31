/**
 * The full-screen page's canvas, kept right (docs/claude/2026-12-25-audit-c642-643-stage-out.md):
 *  - `fitCanvas`: as many pixels as the screen's own scale asks (at most the quality tier's cap) and as large as the window. Read before each
 *    drawn frame: a scale can change with the window's size in page pixels unchanged, and no resize tells of it.
 *  - `keepContext`: after a graphics reset. three.js asks for the context back and uploads her again by itself; the click-through probe's
 *    buffer belonged to the old context (it would answer with old pixels from then on), and nothing said so when it stayed lost.
 */
import { StageContextRecovery, type ContextRecoveryTarget } from '../stage';
import { uiText } from '../foundation/ui-language';

export interface FitRenderer {
  readonly domElement: { width: number; height: number };
  getPixelRatio(): number; setPixelRatio(value: number): void; setSize(width: number, height: number, updateStyle: boolean): void;
}
export function fitCanvas(renderer: FitRenderer, cap: number, view: { innerWidth: number; innerHeight: number; devicePixelRatio: number }): void {
  const ratio = Math.min(view.devicePixelRatio || 1, cap), width = Math.max(1, view.innerWidth), height = Math.max(1, view.innerHeight);
  if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio); // clears the canvas: only before a picture is drawn
  const canvas = renderer.domElement;
  if (canvas.width !== Math.floor(width * ratio) || canvas.height !== Math.floor(height * ratio)) renderer.setSize(width, height, false);
}

export interface KeptContext {
  /** Lost: the probe's old buffer is no longer asked, and the pointer lets go of where she was. */
  lost(): void;
  probe: { forgetContext(): void };
  notice(text: string): void;
  setTimer?(run: () => void, ms: number): unknown;
  clearTimer?(handle: unknown): void;
}
export function keepContext(canvas: ContextRecoveryTarget, ports: KeptContext): StageContextRecovery {
  return new StageContextRecovery(canvas, {
    lost: () => ports.lost(), restored: () => ports.probe.forgetContext(),
    stuck: () => ports.notice(uiText('显卡上下文已丢失，请重新打开窗口恢复模型。')),
    ...(ports.setTimer ? { setTimer: ports.setTimer } : {}), ...(ports.clearTimer ? { clearTimer: ports.clearTimer } : {}),
  });
}
