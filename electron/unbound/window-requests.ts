/**
 * What her own page may ask of the host (moved out of electron/unbound/host.ts, behaviour unchanged): every Unbound request channel,
 * answered only for the current Unbound window's own top frame. Each answer's work is in the part it names.
 */
import {
  UNBOUND_REQUESTS, parseUnboundReady, parseUnboundStats,
  type UnboundInteractiveAck, type UnboundScene, type UnboundStats, type UnboundWorld,
} from '../../shared/unbound/scene';
import { parseUnboundAnchor, parseUnboundTouch, type HeadSpot, type UnboundTouchReport } from '../../shared/unbound/typing';
import { takeReady } from './ready-answer';
import { registerBubbleRequests, type UnboundBubbleHold } from './bubble-hold';
import type { UnboundBubbleProof } from './read-aloud';
import type { ReadyWait } from './ready-wait';
import type { HerPlace } from './her-place';
import type { HerFloor } from './her-floor';
import type { UnboundPullAnswer } from './pull-answer';
import type { LifeHost } from './life';
import type { PeekDirectorHost } from './peek';
import type { UnboundIpcEvent, UnboundIpcMain, UnboundWindowLike } from './host-ports';

type Handle = (channel: string, operation: (win: UnboundWindowLike, ...args: unknown[]) => unknown) => void;
type Registers = { register(handle: Handle): void };

/** What the requests read and tell of the host. */
export interface UnboundRequestHost {
  ipcMain: UnboundIpcMain;
  /** The request came from the current Unbound window's own top frame: that window, else null. */
  owner(event: UnboundIpcEvent): UnboundWindowLike | null;
  /** This is the window she is shown in now. */
  isShown(win: UnboundWindowLike): boolean;
  /** The page asked for the scene: built, and remembered as sent. */
  sceneAsked(): UnboundScene;
  forgetScene(): void;
  world(): UnboundWorld | null;
  /** Her placement as the ready report settled it: the world and the scene follow. */
  placed(placement: UnboundWorld['placement']): void;
  readiness: ReadyWait;
  her: HerPlace;
  floor: HerFloor;
  pulls: UnboundPullAnswer;
  life: LifeHost | null;
  peek: PeekDirectorHost | null;
  tookBodyAct(value: unknown): boolean;
  touch(report: UnboundTouchReport): void;
  headAnswer(id: string, head: HeadSpot | null): void;
  readAloud: UnboundBubbleProof;
  bubbleHold: UnboundBubbleHold;
  stats(stats: UnboundStats): void;
  /** The parts that register their own channels, in this order. */
  bridges: readonly Registers[];
}

export function registerUnboundRequests(host: UnboundRequestHost): void {
  const handle: Handle = (channel, operation) => {
    host.ipcMain.handle(channel, (event, ...args) => {
      const win = host.owner(event);
      if (!win) throw new Error('请求来源未授权。');
      return operation(win, ...args);
    });
  };
  handle(UNBOUND_REQUESTS.getScene, () => host.sceneAsked());
  handle(UNBOUND_REQUESTS.ready, (win, value) => takeReady(parseUnboundReady(value), host.readiness.of(win), host.her, { forget: () => host.forgetScene(), placed: placement => host.placed(placement) }));
  handle(UNBOUND_REQUESTS.loading, (win, value) => { host.readiness.of(win)?.progress(value); }); // the entry's wait (ready-wait.ts)
  handle(UNBOUND_REQUESTS.interactive, (win, value): UnboundInteractiveAck => {
    if (typeof value !== 'boolean') throw new Error('参数不正确。');
    const on = value && host.isShown(win) && win.isVisible(); // 2026-11-23: also while she plays a peek (her own hit test, as at any time)
    win.setIgnoreMouseEvents(!on, { forward: true });
    return { interactive: on };
  });
  handle(UNBOUND_REQUESTS.peekReport, (win, value) => host.isShown(win) && !host.tookBodyAct(value) ? host.life?.goAsk(value) ?? host.peek?.report(value) : undefined); // I-185/I-193: kiss, hug, go
  handle(UNBOUND_REQUESTS.lifeReport, (win, value) => { if (host.isShown(win)) host.life?.report(value); }); // step 4
  handle(UNBOUND_REQUESTS.touch, (win, value) => {
    // Only from the shown window while she can be clicked: not while she plays a peek.
    const report = parseUnboundTouch(value);
    if (!report || !host.isShown(win) || !win.isVisible()) return;
    host.life?.touched(); // step 4: you clicked her: her own action eases out, she turns to you
    try { host.touch(report); } catch (error) { console.error(error); }
  });
  handle(UNBOUND_REQUESTS.pull, (win, value) => host.pulls.answer(win, value)); // step 5c: 拉她 (a start is answered: may she be pulled, and how she takes it)
  handle(UNBOUND_REQUESTS.edge, (win, value, ask) => (value === -1 || value === 1) && host.isShown(win) && win.isVisible() && (ask === true ? host.floor.beyond(value) : host.floor.handOver(value))); // I-297
  handle(UNBOUND_REQUESTS.floor, (_win, value) => { host.floor.heard(value); });
  handle(UNBOUND_REQUESTS.anchor, (win, value) => {
    const report = parseUnboundAnchor(value);
    if (report && host.isShown(win)) host.headAnswer(report.id, report.head);
  });
  registerBubbleRequests(handle, win => host.isShown(win), host.readAloud, host.bubbleHold);
  for (const bridge of host.bridges) bridge.register(handle);
  handle(UNBOUND_REQUESTS.stats,(_win, value) => { const stats = parseUnboundStats(value); if (stats) host.stats(stats); });
}
