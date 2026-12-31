/**
 * Unbound v1 step 2: the Electron pieces for typing to her (electron/unbound/typing.ts): the global shortcut, the small input
 * window, the touch sink. electron/main.ts only creates this, passes the chat path (`say`) and calls click / modeChanged / quit.
 */
import { globalShortcut } from 'electron';
import type { UnboundState } from '../../shared/unbound/scene';
import type { UnboundTouchReport } from '../../shared/unbound/typing';
import { reportTouch } from '../mood';
import type { UnboundHost } from './host';
import { InputBoxWindow, type InputBoxWiring, type InputScreenPorts } from './input-window';
import type { InputWatch } from './input-watch';
import type { InputCallBridge } from './input-call';
import { panelPlace, type PanelPlaceRow } from './place-panel';
import { UnboundTyping, type SayResult, type SayTag } from './typing';
import type { UnboundSayAcks } from './say-ack';
import type { UnboundPageSource } from './window';
import { cameraViewOn } from '../../shared/unbound/camera-view';
import { drawnPart, ROOM_MARGIN } from '../../shared/unbound/card-room';
import type { Rect } from '../../shared/unbound/world';
import { screenRoom } from './card-room';
import { boxCast, boxWho, type CastStore } from './box-cast';
import { goingHome, type homeLines } from './draft-home';

export interface UnboundTypingWiring {
  page: UnboundPageSource;
  /** The host of the one you talk to (I-209 step 3: the one you clicked last on stage): the box opens beside her, her line shows near her. */
  host(): UnboundHost | null;
  /** The host of the one a line was sent to (null: the first one; no host: she left the stage); absent: `host`. */
  hostFor?(to: string | null): UnboundHost | null;
  /** The first one's host (the 「谁在场」 rows are hers); absent: `host`. */
  main?(): UnboundHost | null;
  /** I-209 step 3: the name of the one you talk to while several are on stage (null alone): her box says so. */
  to?(always?: boolean): string | null;
  /** 2026-12-27: the character cards, for whose box it is and who there is (electron/unbound/box-cast.ts). */
  cards?(): CastStore | null;
  /** I-209: whom a line typed now is for, and turning the box back to that one (a line that came back). */
  addressee?: { get(): string | null; set(id: string | null): void };
  /** The chat path: send this line as the user's message (electron/main.ts). */
  say(text: string, tag?: SayTag): SayResult;
  /** 2026-12-25: she could not answer the last time she was asked (electron/unbound/typing.ts). */
  outage?(): boolean;
  /** 2026-11-22: the control window's word on each line (electron/unbound/say-ack.ts). */
  acks?: UnboundSayAcks;
  /** The 「打电话」 button's bridge to the voice call (electron/unbound/input-call.ts). */
  call: InputCallBridge;
  /** The panel's 「回到小窗」. */
  back?: () => void;
  /** She leaves the full screen with something half typed: the unsent lines for the small window's box (./draft-home.ts). */
  home?: (lines: ReturnType<typeof homeLines>) => void;
  /** I-190: the app's one screen choice, for the box's senses panel (electron/wiring/screen-source-wiring.ts). */
  screen?: InputScreenPorts;
  /** 2026-12-21: each sense's switch in the box's senses panel (electron/unbound/sense-switches.ts). */
  senses?: InputBoxWiring['senses'];
  /** I-190: 「和她一起看」 in the box's senses panel (electron/unbound/input-watch.ts). */
  watch?: InputWatch;
  /** 2026-11-24: one journal row for each click of the panel's 「设为默认位置」 / 「清除」 (electron/unbound/place-panel.ts). */
  placeJournal?(row: PanelPlaceRow): void;
}
export interface UnboundTypingHandle {
  click(report: UnboundTouchReport, other?: (value: unknown) => unknown): void;
  /** 2026-12-26: a sentence of voice input for someone else on stage (typing.ts spoken). */
  spoken(text: string, to: string, home: () => void): void;
  modeChanged(state: UnboundState): void;
  /** 2026-12-27: the cards or who is current changed. */
  castChanged(): void;
  quit(): void;
  /** Step 4: her input box is open (you are typing to her). */
  boxOpen(): boolean;
  /** 2026-11-23: you typed into her box within the last moment (her kiss / hug gate). */
  typingNow(): boolean;
  /** 2026-12-21: the same within `ms` (her answer to a touch). */
  typedWithin(ms: number): boolean;
}

export function createUnboundTyping(wiring: UnboundTypingWiring): UnboundTypingHandle {
  const host = () => wiring.host(), main = () => (wiring.main ? wiring.main() : wiring.host());
  const input: InputBoxWindow = new InputBoxWindow({ page: wiring.page, submit: (text, gone, pasted) => typing.submit(text, gone, undefined, pasted), cancel: () => typing.cancel(), call: wiring.call,
    back: wiring.back, home: goingHome(wiring.home, () => wiring.cards?.() ?? null), state: () => host()?.state ?? 'normal',
    room: screenRoom, stands: rect => stands(rect),
    senses: wiring.senses, screen: wiring.screen, watch: wiring.watch, typed: emptied => typing.typed(emptied), // I-190: the senses panel; 2026-11-23 keystrokes
    place: panelPlace({ places: () => host()?.places ?? null, walking: () => host()?.life?.view().running?.action === 'place', journal: wiring.placeJournal }), // 2026-11-23: 设为默认位置; 11-24: always answers (place-panel.ts)
    ...(cameraViewOn() ? { camera: (what: unknown) => { const done = host()?.camera.click(what) ?? false; if (done && what === 'edit') typing.cancel(); return done; } } : {}), // I-271: 「自己调」 closes the box
    company: { look: async () => (await main()?.company.look()) ?? null, set: async (id, on) => (await main()?.company.set(id, on)) ?? null }, to: always => wiring.to?.(always) ?? null, // I-209: 谁在场 (the first one's rows)
    who: () => boxWho(wiring.addressee?.get() ?? null, wiring.cards?.() ?? null), cast: () => boxCast(wiring.cards?.() ?? null) });
  // T-1991: the card beside her and her bubble keep out from under the box while it is up.
  const stands = (rect: Rect | null) => {
    const drawn = rect && drawnPart(rect, ROOM_MARGIN.box), area = host()?.windowRect() ?? null;
    screenRoom.stands('box', drawn);
    host()?.cardAt(drawn && area ? { ...drawn, x: drawn.x - area.x, y: drawn.y - area.y } : null, false, true);
  };
  const typing: UnboundTyping = new UnboundTyping({
    room: screenRoom,
    touch: reportTouch, say: wiring.say, acks: wiring.acks, outage: wiring.outage, addressee: wiring.addressee,
    primary: () => boxWho(null, wiring.cards?.() ?? null),
    shortcut: { register: (accelerator, run) => globalShortcut.register(accelerator, run), unregister: accelerator => globalShortcut.unregister(accelerator) },
    input, state: () => host()?.state ?? 'normal', window: () => host()?.windowRect() ?? null,
    askHead: () => host()?.askHead() ?? Promise.resolve(null), said: (text, to) => (wiring.hostFor ? wiring.hostFor(to) : host())?.said(text), clock: () => Date.now(),
  });
  return { click: (report, other) => typing.click(report, other), spoken: (text, to, home) => { void typing.spoken(text, to, home); }, modeChanged: state => typing.modeChanged(state), castChanged: () => input.tellCast(), quit: () => { typing.quit(); input.dispose(); }, boxOpen: () => typing.boxOpen, typingNow: () => typing.typingNow, typedWithin: ms => typing.typedWithin(ms) };
}
