/**
 * Unbound v1 step 1: the Electron pieces for the normal ways in and out (electron/unbound/entry.ts): the permission page as the
 * host's own message box (with 「以后直接进，不再问」), the perception switches the internal channel also uses, the profile file,
 * and a short notice when something did not open. electron/main.ts only creates this and calls toggle / modeChanged / quit /
 * recover.
 */
import { dialog, type BrowserWindow, type MessageBoxOptions } from 'electron';
import type { FaceCheckView } from '../../shared/senses';
import type { UnboundState } from '../../shared/unbound/scene';
import type { PerceptionSwitches } from '../safety';
import { onSwitched } from '../senses';
import { UnboundEntry, type ToggleResult } from './entry';
import { entryAnswer, entryButtons } from './entry-answer';
import { UnboundEntryStore } from './entry-store';
import { createEntryBundle } from './entry-bundle';
import { type PermissionBundle, bundleFactsFrom, bundleSwitch, failedNotice, faceReadinessFrom, notOpenedNotice, openedNote, type BundleItem } from './permission-bundle';

export interface UnboundEntryWiring {
  profileDirectory: string;
  state(): UnboundState;
  enter(): void;
  exit(): void;
  /** The user's own switches' host paths (electron/safety/agent-channel/bridge.ts); null until the control window registered them. */
  switches(): PerceptionSwitches | null;
  face(): FaceCheckView | null;
  /** 识别方式 is the address the user filled in: the voice leaves this computer. */
  voiceAway(): boolean;
  /** A reply to words you spoke is being written. */
  voiceReplyRunning(): boolean;
  /** The microphone is on only because a call opened it: hanging up closes it. */
  callOpenedMicrophone(): boolean;
  /** The control window, to hold the page when it is on screen. */
  parent(): BrowserWindow | null;
  translate(text: string, params?: Record<string, string>): string;
  /** I-159 D: a short line beside her (UnboundHost.notice). */
  said?(text: string): void;
  /** Why the last entry did not get her out (UnboundHost's view), for the notice. */
  error(): string | null;
  /** The way in is on (the channel's default or the user's switch in settings). */
  allowed?(): boolean;
  /** 2026-11-24 (user: "保留"): at the way back these items stayed on, because the user turned them on by hand while she was out. */
  kept?(items: BundleItem[]): void;
}
export interface UnboundEntryHandle {
  toggle(): Promise<ToggleResult>;
  modeChanged(state: UnboundState): void;
  quit(): Promise<void>;
  /** I-159 D: clears the saved 「以后直接进，不再问」 so the permission page comes again; true when one was saved. */
  askAgain(): Promise<boolean>;
  /** At start, once the windows and the face check are up: a session left by a run that died while she was out. */
  recover(): Promise<void>;
  /** What the user turned off while she was out (it stays off until they turn it on). */
  turnedOff(): BundleItem[];
  /** Done with what the last switch brought about (the screen 一起看 had opened going off with it). */
  settled(): Promise<void>;
}

export function createUnboundEntry(wiring: UnboundEntryWiring): UnboundEntryHandle {
  const store = new UnboundEntryStore(wiring.profileDirectory);
  const switches = () => { const value = wiring.switches(); if (!value) throw new Error('控制窗口尚未就绪。'); return value; };
  const set = async (item: BundleItem, on: boolean, guard: () => void): Promise<void> => {
    const { kind, purposes } = bundleSwitch(item, on);
    await switches().set(kind, on, purposes, guard, 'app'); // the bundle's own step, never the user's hand
  };
  const read = () => bundleFactsFrom(switches().read());
  const face = () => faceReadinessFrom(wiring.face());
  let bundle: PermissionBundle | null = null;
  let stopWatching: (() => void) | null = null;
  const loaded = createEntryBundle(store, {
      read, face, set, out: () => wiring.state() !== 'normal', voiceReplyRunning: () => wiring.voiceReplyRunning(), callOpenedMicrophone: () => wiring.callOpenedMicrophone(),
      every: (ms, run) => { const timer = setInterval(run, ms); timer.unref?.(); return () => clearInterval(timer); },
      log: line => console.info(line),
      kept: items => wiring.kept?.(items),
  }).then(made => {
    bundle = made;
    // 2026-12-21: every switch of these senses, with whose it was, from the switches' own host paths (electron/senses/switch-hand.ts).
    stopWatching?.();
    stopWatching = onSwitched(note => bundle?.switched(note));
    return new UnboundEntry({
      allowed: wiring.allowed, error: wiring.error, state: wiring.state, enter: wiring.enter, exit: wiring.exit, bundle: made, read, face, voiceAway: () => wiring.voiceAway(), translate: wiring.translate,
      skipAsk: () => store.skipAsk, setSkipAsk: signature => store.setSkipAsk(signature),
      ask: async page => {
        const options: MessageBoxOptions = { type: 'question', title: `soft hearts · ${page.title}`, message: page.message, detail: page.detail,
          ...entryButtons(page), noLink: true, checkboxLabel: page.checkbox, checkboxChecked: false };
        const parent = wiring.parent();
        const result = parent && !parent.isDestroyed() && parent.isVisible() && !parent.isMinimized()
          ? await dialog.showMessageBox(parent, options) : await dialog.showMessageBox(options);
        return entryAnswer(result); // only the confirm button is a yes (entry-answer.ts)
      },
      outcome: outcome => {
        const opened = openedNote(outcome, wiring.translate); // I-159 D: what this entry turned on, beside her for a few seconds
        if (opened) { try { wiring.said?.(opened); } catch { /* a courtesy line */ } }
        const notice = notOpenedNotice(outcome, wiring.translate);
        if (!notice) return;
        void dialog.showMessageBox({ type: 'info', title: `soft hearts · ${notice.title}`, message: notice.title, detail: notice.detail,
          buttons: [wiring.translate('知道了')], defaultId: 0, noLink: true }).catch(() => undefined);
      },
      failed: () => {
        const { title, detail } = failedNotice(wiring.error(), wiring.translate); // the reason, and that no sense was turned on
        void dialog.showMessageBox({ type: 'warning', title: `soft hearts · ${title}`, message: title, detail,
          buttons: [wiring.translate('知道了')], defaultId: 0, noLink: true }).catch(() => undefined);
      },
      log: line => console.info(line),
    });
  });
  const ready = (run: (entry: UnboundEntry) => unknown) => { void loaded.then(run).catch(error => console.error(error)); };
  return {
    toggle: async () => {
      // She is out: back at once, without waiting for anything.
      if (wiring.state() !== 'normal') { wiring.exit(); return 'back'; }
      return (await loaded).toggle();
    },
    modeChanged: state => ready(entry => entry.modeChanged(state)),
    quit: async () => { await (await loaded).quit(); await store.flush(); }, // what the user turned off while the file was held is tried once more
    askAgain: () => store.clearSkipAsk(),
    turnedOff: () => bundle?.turnedOff ?? [],
    settled: async () => { await bundle?.settled(); },
    recover: async () => { await loaded; await bundle?.recover(); },
  };
}
