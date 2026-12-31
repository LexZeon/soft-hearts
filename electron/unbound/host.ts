/**
 * Unbound U1, the host side (docs/claude/2026-11-12-unbound-u1-part1.md): enters and leaves Unbound, owns the Unbound window,
 * answers its four requests, keeps her world's numbers (screen size, viewer distance, where she stands), forwards her reply text
 * to a small bubble. A full-screen program in front is only information for her: she stays where she is, drawn, above it (I-199).
 *
 * Unbound v1 step 1 (docs/claude/2026-11-15-unbound-v1-step1-entry.md): entering and leaving are no longer developer-mode only
 * (tray, control window, Ctrl+Alt+U go through electron/unbound/entry.ts and its permission page); the knobs and 「让她凑过来」
 * stay developer-only.
 *
 * Everything outside is a port, so tests drive it with fakes and electron/main.ts only wires it (electron-host.ts makes the real
 * ports). The shared brain is untouched: chat, mood, memory and voice keep running in the main process and the control window;
 * this only shows her somewhere else.
 *
 * The Unbound window's requests are answered only when they come from that window's own top frame.
 */
import type { FullscreenProbe, FullscreenReading } from './fullscreen-watch';
import { FullscreenHere } from './fullscreen-display'; // I-297
import { UnboundMode, type PetPort, type UnboundWindowPort } from './mode';
import {
  UNBOUND_BODY_DEFAULTS, UNBOUND_EVENTS, UNBOUND_REQUESTS, parseUnboundControlPatch,
  type UnboundBody, type UnboundControlPatch, type UnboundControlView, type UnboundScene,
  type UnboundState, type UnboundStats, type UnboundWorld,
} from '../../shared/unbound/scene';
import {
  DEFAULT_VIEWER_DISTANCE_M, clampViewerDistance, eyeHeightFor, resolvePhysicalScreen, type DisplayFacts, type MonitorMeasurement, type PhysicalScreen, type Rect,
} from '../../shared/unbound/world';
import { sourceExtras, withRestPose, type UnboundSource } from './source';
import { PeekDirectorHost, type PeekPorts } from './peek';
import { HerDisplay } from './her-display'; // I-297: the display she is on
import { HerFloor } from './her-floor'; // I-297: from one screen to another
import type { HeadSpot, UnboundTouchReport } from '../../shared/unbound/typing';
import { UnboundPullAnswer } from './pull-answer'; // step 5c's answers (moved out 2026-11-24)
import { UnboundEmojiBridge } from './emoji-bridge';
import { UnboundSoftBridge } from './soft-bridge'; // 2026-12-01: the soft layer's settings page
import { hostCamera } from './camera-view/bridge'; // I-271
import { CompanyHost } from './company/host';

import { UnboundCallLine } from './call-line';
import { HerBubble } from './her-bubble';
import { voiceReplyBubbleEvent } from './voice-bubble';
import type { UnboundBubbleProof } from './read-aloud';
import type { UnboundBubbleHold } from './bubble-hold';
import { registerUnboundRequests } from './window-requests';
import type { VisionInitiative } from '../../shared/senses';
import { LifeHost, type LifePorts } from './life';
import { PlaceKeeper } from './place-keeper';
import { HerPlace } from './her-place'; // I-212: where she stands, in screen terms
import { ReadyWait } from './ready-wait';
import { UnboundLightSenses } from './light-senses';
import { sanitizeFillerShape } from '../../shared/voice'; // 2026-11-20: her short sounds in a call move her mouth
import { takeBodyAct } from './body-acts';
import { earlyOn } from '../../shared/foundation/early-features';
import { UnboundMoodBridge, type UnboundMoodPorts } from './mood-bridge';
import { UnboundGamesBridge, type UnboundGamesPorts } from './games-bridge'; // batch B: her games out here

import { withTimeout, type UnboundHostPorts, type UnboundIpcEvent, type UnboundSpeechTarget, type UnboundWindowLike } from './host-ports';
import { herHere, windowPresenceFacts } from '../../shared/foundation/step-away';
export type { UnboundHostPorts, UnboundIpcEvent, UnboundIpcMain, UnboundWindowLike } from './host-ports';

export class UnboundHost {
  readonly mode: UnboundMode;
  private viewerDistanceM = DEFAULT_VIEWER_DISTANCE_M;
  private measured: MonitorMeasurement[] | null = null;
  private reviewed: { url: string | null; value: boolean } = { url: null, value: false };
  /** The default stand's URL once known (asked on each entry until it is). */
  private rest: string | null = null;
  private debug = false;
  /** E3, on by default in Unbound (developer panel can turn it off, this run only): the opening beat before she speaks. */
  private speechBeat = true;
  /** I-128, off by default (developer panel, this run only): her own figure plays `spin` and `point` in her replies. */
  private acts: boolean | null = null;
  get bodyActs(): boolean { return this.acts ?? earlyOn('body-acts'); }
  /** Step 2: which senses are in use now (the small light near her). */
  private readonly light = new UnboundLightSenses();
  private speakingNow = false;
  private readonly headAsks = new Map<string, (head: HeadSpot | null) => void>();
  private askCount = 0;
  /** Her walk and stance knobs (this run only, like the other knobs). */
  private body: UnboundBody = { ...UNBOUND_BODY_DEFAULTS };
  private screen: PhysicalScreen | null = null;
  /** I-297: the display her window is on (her-display.ts); each host its own (step 2: each one on stage moves alone). */
  private readonly onDisplay = new HerDisplay(() => this.ports, move => this.mode.carryCompanion(move));
  private world: UnboundWorld | null = null;
  private revision = 0;
  private sceneKey = '';
  private stats: UnboundStats | null = null;
  private error: string | null = null;
  /** I-199: a full-screen program is in front (information only: nothing about her window, place or drawing reads it). */
  private fullscreenInFront = false;
  private readonly fullscreenHere = new FullscreenHere(() => this.onDisplay.peekBounds());
  private measurement: Promise<MonitorMeasurement[] | null> | null = null;
  /** The window being made or shown, and the wait for its ready report. */
  private window: UnboundWindowLike | null = null;
  private readonly readiness = new ReadyWait();
  /** Which entry this is: exit and quit end it, so a wait that resumes later makes and changes nothing. */
  private turn = 0;
  private registered = false;
  /** U2: the director's host side (electron/unbound/peek.ts); null without its ports. */
  readonly peek: PeekDirectorHost | null;
  /** Her words in her bubble (./her-bubble): the reply, her own lines, a spoken one, and read-aloud's proof of them. */
  private readonly bubble: HerBubble = new HerBubble({ state: () => this.mode.state, shownWin: () => this.shownWin, canShow: () => this.bubbleCanShow(),
    speechTo: id => this.speechTo?.(id), inCall: () => this.ports.peek?.inCall() === true, lingerMs: () => this.ports.lingerMs,
    send: (win, channel, value) => this.send(win, channel, value), sendOut: (channel, value, replyId) => this.sendOut(channel, value, replyId),
    chat: type => { this.peek?.chat(type); this.life?.chat(type); } });
  /** The display proof of her bubble, the surface electron/main.ts reads aloud from while she is out. */
  readonly readAloud: UnboundBubbleProof = this.bubble.readAloud;
  /** I-165: her reply's bubble text held back until her voice reaches it; voice-wiring connects the plan. */
  readonly bubbleHold: UnboundBubbleHold = this.bubble.held;
  /** Step 4: her own life (electron/unbound/life.ts); null without its ports. */
  readonly life: LifeHost | null;
  /** Her mood out here (electron/unbound/mood-bridge.ts): the view relayed, a touch's input from the shown window only. */
  private readonly moodBridge: UnboundMoodBridge<UnboundWindowLike>;
  /** Batch B: her games out here (猜拳, 递东西, 牵手; electron/unbound/games-bridge.ts). */
  readonly games: UnboundGamesBridge<UnboundWindowLike>;
  /** Her last place and the user's default place (place-keeper.ts); the full-screen panel's button and the internal channel use it. */
  readonly places: PlaceKeeper = new PlaceKeeper(() => ({ last: this.ports.savedPlace, fixed: this.ports.defaultPlace }), () => this.mode.state === 'unbound' && this.world && this.her.placement ? { frame: this.world, at: this.her.placement, heightM: this.her.heightM } : null,
    () => this.ports.company?.current() ?? null, () => this.onDisplay.saved(), () => this.onDisplay.primary()); // I-209: per character; I-297 step 2: with her display
  /** I-209: who else is on stage; step 3: company/stage.ts routes a line to whoever said it (`speechTo`). */
  readonly company = new CompanyHost({ ports: () => this.ports.company, state: () => this.mode.state, notice: text => this.notice(text), shown: win => this.mode.shown === win });
  speechTo: ((replyId: string | null) => UnboundSpeechTarget | null) | null = null;
  private readonly pulls = new UnboundPullAnswer({ ports: () => this.ports, shown: win => this.mode.shown === win && win.isVisible(), life: () => this.life, peek: () => this.peek, arrived: at => this.arrived(at, true),
    // C468-A: whose pull this is. The companion's mood view names the character you are with now; a report after a switch belongs to the one before.
    character: () => { try { const view = this.ports.mood?.get() as { characterId?: unknown } | null; return typeof view?.characterId === 'string' && view.characterId ? view.characterId : null; } catch { return null; } } });

  /** Where she stands (her-place.ts): her placement, her height, an entry's start in screen terms; come-near's size. */
  readonly her: HerPlace = new HerPlace(this.places, () => this.world);
  /** I-297: her window and she from one screen to another, and which screen's metres her world is in (her-floor.ts). */
  readonly floor: HerFloor = new HerFloor(((host: UnboundHost) => ({ get window() { return host.window; }, get world() { return host.world; }, set world(w) { host.world = w; }, get screen() { return host.screen; }, set screen(s) { host.screen = s; },
    rebuild: () => host.rebuildWorld(), push: () => host.pushScene(), recheck: () => host.fullscreenSet(host.fullscreenHere.recheck()), get preview() { return !!host.ports.preview; } }))(this), this.onDisplay, this.her, this.places);

  constructor(private readonly ports: UnboundHostPorts) {
    this.mode = new UnboundMode({
      pet: () => ports.pet(), petWanted: () => ports.petWanted(),
      // The reason is known before the mode turns normal, so the 「她没能出来」 notice (entry.ts failed, on that change) can show it.
      open: () => { const turn = this.turn; return this.open(turn).catch((error: unknown) => { if (turn === this.turn) this.error = error instanceof Error ? error.message : String(error); throw error; }); }, restored: () => ports.restored(), changed: state => this.stateChanged(state), companionPlaced: bounds => ports.companionPlaced?.(bounds),
    });
    this.peek = ports.peek ? new PeekDirectorHost(ports.peek, {
      shown: () => this.mode.state === 'unbound' && !!this.mode.shown,
      fullscreen: () => this.fullscreenInFront,
      send: command => { const win = this.shownWin; if (win) this.send(win, UNBOUND_EVENTS.peek, command); },
      changed: () => this.publish(),
    }) : null;
    this.life = ports.life ? new LifeHost(ports.life, {
      shown: () => this.mode.state === 'unbound' && !!this.mode.shown, fullscreen: () => this.fullscreenInFront, out: () => this.mode.state === 'unbound',
      send: command => { const win = this.shownWin; if (win) this.send(win, UNBOUND_EVENTS.life, command); },
      ...this.her.lifeLink(), // I-193 / I-212: her spot, come-near's size, the nearest, go's numbers (her-place.ts)
      arrived: at => this.arrived(at), taskbar: () => !!this.world && this.world.workArea.height < this.world.display.height,
      peekActive: () => !!this.peek?.active, interruptPeek: cause => this.peek?.interrupt(cause), interrupted: (action, by) => ports.peek?.notes?.interrupted(action, by),
      changed: () => this.publish(),
    }) : null;
    this.moodBridge = new UnboundMoodBridge(() => ports.mood, { current: () => this.window, shown: () => this.shownWin,
      touchable: () => true, send: (win, channel, value) => this.send(win, channel, value) }); // 2026-11-23: no forced click-through while she plays a peek (I-199: no step-back)
    this.games = new UnboundGamesBridge(() => ports.games?.(), { shown: () => this.shownWin, out: () => this.mode.state === 'unbound',
      touchable: () => true, send: (win, channel, value) => this.send(win, channel, value) });
    if (this.peek && this.life) { const life = this.life; this.peek.arbiter = { claim: () => life.claim(), block: () => life.peekBlock(), pace: knob => life.peekPace(knob) }; }
    this.registerWindowRequests();
    void this.places.load(); // so the panel and the internal channel can say whether a default place is set before her first entry
  }

  get state(): UnboundState { return this.mode.state; }
  get standsIn(): UnboundWorld | null { return this.world; }
  /** The window she is shown in now (null: none). */
  private get shownWin(): UnboundWindowLike | null { return this.mode.shown as UnboundWindowLike | null; }
  /** For the host's settings sync: the companion's 显示桌宠 masked while she is in Unbound. */
  petSettings<T extends { visible: boolean }>(settings: T): T { return this.mode.petSettings(settings); }

  view(): UnboundControlView {
    const screen = this.screen;
    return {
      available: this.ports.developerMode(), state: this.mode.state,
      viewerDistanceCm: Math.round(this.viewerDistanceM * 1000) / 10, depthM: Math.round((this.her.placement?.depthM ?? this.her.depthM) * 100) / 100,
      body: { ...this.body }, debug: this.debug, screen: screen ? { widthCm: Math.round(screen.widthM * 1000) / 10, heightCm: Math.round(screen.heightM * 1000) / 10, source: screen.source } : null,
      stats: this.stats, error: this.error, fullscreen: this.fullscreenInFront, fullscreenUnsure: this.fullscreenHere.unsure(), peek: this.peek?.view() ?? null, speechBeat: this.speechBeat, bodyActs: this.bodyActs,
      life: this.life?.view() ?? null, entryAllowed: this.ports.entryAllowed?.() ?? true,
    };
  }

  /**
   * The control window's request. `active` (in or out) is allowed in any mode (Unbound v1 step 1: the permission page is in
   * electron/unbound/entry.ts, and entering by itself turns no sense on); every other field is a developer knob and is refused
   * outside developer mode. Returns the view right away; entering finishes later.
   */
  apply(value: unknown): UnboundControlView {
    const patch: UnboundControlPatch = parseUnboundControlPatch(value);
    if (Object.keys(patch).some(key => key !== 'active') && !this.ports.developerMode()) throw new Error('这些调节只在开发者模式下可用。');
    if (patch.viewerDistanceCm !== undefined) this.viewerDistanceM = clampViewerDistance(patch.viewerDistanceCm / 100);
    if (patch.depthM !== undefined) this.her.knobDepth(patch.depthM, this.viewerDistanceM); // along your line of sight (her-place.ts)
    if (patch.debug !== undefined) this.debug = patch.debug;
    if (patch.speechBeat !== undefined && patch.speechBeat !== this.speechBeat) { this.speechBeat = patch.speechBeat; this.pushScene(); } // E3 experiment
    if (patch.bodyActs !== undefined) { this.acts = patch.bodyActs; this.ports.bodyActsChosen?.(patch.bodyActs); } // I-128: read at the next turn; the page plays only what the host sends
    const bodyChanged = patch.walkSpeedMps !== undefined || patch.stepLengthM !== undefined || patch.stance !== undefined;
    if (patch.walkSpeedMps !== undefined) this.body.walkSpeedMps = patch.walkSpeedMps;
    if (patch.stepLengthM !== undefined) this.body.stepLengthM = patch.stepLengthM;
    if (patch.stance !== undefined) this.body.stance = patch.stance;
    if (patch.viewerDistanceCm !== undefined || patch.depthM !== undefined || patch.debug !== undefined || bodyChanged) {
      if (patch.viewerDistanceCm !== undefined && this.world) this.rebuildWorld();
      else if (this.world && this.her.placement) this.world = { ...this.world, placement: this.her.placement };
      this.pushScene();
    }
    if (patch.peekIdleSeconds !== undefined || patch.peekCooldownMinutes !== undefined || patch.peekPerHour !== undefined || patch.peekSoftness !== undefined) {
      this.peek?.setKnobs({ idleSeconds: patch.peekIdleSeconds, cooldownMinutes: patch.peekCooldownMinutes, perHour: patch.peekPerHour, softness: patch.peekSoftness });
      if (patch.peekSoftness !== undefined) this.pushScene();
    }
    if (patch.peekNow) {
      if (!this.peek) throw new Error('这里还不能让她凑过来。');
      if (!this.peek.trial()) throw new Error('现在不行：她不在 Unbound 里，或者正在凑过来。');
    }
    if (patch.lifeKnobs) this.life?.setKnobs(patch.lifeKnobs); // step 4: the starting numbers (this run only)
    if (patch.lifeFast !== undefined) this.life?.fastForward(patch.lifeFast);
    if (patch.lifeTry && !this.life?.trial(patch.lifeTry)) throw new Error('现在不行：她不在外面，或者她正在做别的事、你正在和她互动。');
    if (patch.active === true) this.enter();
    else if (patch.active === false) this.exit();
    this.publish();
    return this.view();
  }

  enter(): void {
    if (this.mode.state !== 'normal') return;
    this.error = null;
    const turn = this.turn;
    this.mode.enter().then(() => {
      if (this.mode.state !== 'unbound') return;
      this.startWatching(); this.bubble.waits.tell();
      this.publish();
    }, (error: unknown) => {
      if (turn !== this.turn) return; // called off: not a failure
      this.error = error instanceof Error ? error.message : String(error);
      this.publish();
    });
  }

  exit(): void {
    this.turn++;
    this.stopWatching();
    this.readiness.cancel('已取消。');
    this.mode.exit();
    this.window = null;
  }

  /** The app is quitting: the window goes, nothing is restored or saved (the next start is normal mode). */
  quit(): void {
    this.turn++;
    this.stopWatching();
    this.readiness.cancel('应用正在退出。');
    this.mode.quit();
    this.window = null;
    this.camera.dispose();
    this.ports.quitting?.(); // the others on stage go now too, not after the quit's waits
    if (this.registered) for (const channel of [...Object.values(UNBOUND_REQUESTS), ...this.games.channels, ...this.company.channels, this.camera.channel]) this.ports.ipcMain.removeHandler(channel);
    this.registered = false;
  }

  stream(event: Parameters<HerBubble['stream']>[0]): void { this.bubble.stream(event); }
  holdLine(id: string, text: string): { held: true } | Record<string, never> { return this.bubble.holdLine(id, text); }
  holdVisionLine(message: Readonly<VisionInitiative>): { held: true } | Record<string, never> { return this.bubble.holdVisionLine(message); }
  /** v1 step 3: her spoken reply (a call, voice input) in her bubble too, with a typed one's read-aloud proof. */
  voiceReply(channel: string, value: unknown): void { const event = voiceReplyBubbleEvent(channel, value); if (event) this.stream(event); }
  retracted(channel: string, value: unknown): void { this.bubble.retracted(channel, value); if (this.light.heard(channel, value)) this.tellLight(); }

  /** Every broadcast: a new mood view goes to her window too (electron/unbound/mood-bridge.ts). */
  mood(channel: string, value: unknown): void { this.moodBridge.relay(channel, value); if (channel === 'desk:mood') this.life?.worried(); } // I-313: she comes to you at once

  /** 2026-11-30: the standalone emoji beside her: a reply's to whoever said it, a preview's to her own window. */
  readonly emoji = new UnboundEmojiBridge<UnboundWindowLike>({ shown: () => this.shownWin,
    send: (channel, value, replyId) => { if (replyId) this.sendOut(channel, value, replyId); else if (this.shownWin) this.send(this.shownWin, channel, value); } });
  /** 2026-12-01: the soft layer's settings page: its 「试一下」 to her window, and her window's report back (electron/unbound/soft-bridge.ts). */
  readonly soft = new UnboundSoftBridge<UnboundWindowLike>({ shown: () => this.shownWin, send: (win, channel, value) => this.send(win, channel, value) });
  readonly camera = hostCamera<UnboundWindowLike>(() => this.shownWin, (win, channel, value) => this.send(win, channel, value), () => this.ports, () => this.life);
  /** To whoever said it (I-209 step 3: `speechTo`; a mouth: whoever has the floor), else her own window. */
  private sendOut(channel: string, value: unknown, replyId: string | null = null): void { const to = this.speechTo?.(replyId), win = this.shownWin; if (to) to.send(channel, value); else if (win) this.send(win, channel, value); }

  // ---- Unbound v1 step 2: typing, the light, her mouth ----

  /** The Unbound window's rectangle on the screen (work area), or null while she has no window. */
  windowRect(): Rect | null {
    const win = this.shownWin;
    return win && !win.isDestroyed() && this.world ? { ...this.world.window } : null;
  }

  /** The line the user just sent from the box: shown briefly near her. */
  said(text: string): void {
    const win = this.shownWin;
    if (win && typeof text === 'string' && text.trim()) this.send(win, UNBOUND_EVENTS.said, text.slice(0, 200));
  }

  /** I-159 D: the app's own short line beside her for a few seconds (what the entry turned on), not as something you said. */
  notice(text: string): void {
    const win = this.shownWin;
    if (win && typeof text === 'string' && text.trim()) this.send(win, UNBOUND_EVENTS.said, { notice: text.slice(0, 200) });
  }

  /** A voice sounds (or stopped): her mouth follows it. Only while she is out; the page ends it when it hears no more. */
  speaking(on: boolean): void { this.speakingNow = on === true; this.sendOut(UNBOUND_EVENTS.speaking, this.speakingNow); }

  /** 2026-11-20: a short call sound's mouth scale (null: ended), while she is out. */
  fillerMouth(shape: number | null): void { this.sendOut(UNBOUND_EVENTS.fillerMouth, sanitizeFillerShape(shape)); }

  /** The call beside her (./call-line.ts): kept until she is out; her page asks and hangs up there. */
  readonly callLine = new UnboundCallLine({ send: (channel, value) => { const win = this.shownWin; if (win) this.send(win, channel, value); }, isShown: win => this.mode.shown === win, hangUp: () => this.ports.hangUp?.() });

  /** Senses in use (the small light), kept until she is out. */
  senses(next: unknown): void { if (this.light.set(next)) this.tellLight(); }
  private tellLight(): void {
    const win = this.shownWin, value = this.light.now;
    if (win && value) this.send(win, UNBOUND_EVENTS.senses, { ...value }); // its own event: a scene push would place her again
  }
  /** She shows now. What changed while her page loaded was sent to nobody: the call, the light and her voice are said again. */
  private appeared(): void {
    this.callLine.resend(); this.tellLight();
    if (this.speakingNow) this.sendOut(UNBOUND_EVENTS.speaking, true);
  }

  cardAt(rect: Rect | null, beside?: boolean, box?: true, leaving?: boolean): void { if (this.shownWin) this.send(this.shownWin, UNBOUND_EVENTS.typing, { type: 'card', rect, beside, ...(box ? { box } : {}), ...(leaving ? { leaving: true } : {}) }); }
  /** Her head on the window, by the page (null: too late). */
  askHead(): Promise<HeadSpot | null> {
    const win = this.shownWin;
    if (!win) return Promise.resolve(null);
    const id = `h${++this.askCount}`;
    return new Promise<HeadSpot | null>(resolve => {
      const done = (head: HeadSpot | null) => { clearTimeout(timer); if (this.headAsks.delete(id)) resolve(head); };
      const timer = setTimeout(() => done(null), this.ports.headTimeoutMs ?? 500);
      this.headAsks.set(id, done);
      this.send(win, UNBOUND_EVENTS.typing, { type: 'where', id });
    });
  }

  /** The companion's settings changed (model, motion, breath, physics): a new scene if anything shown changed. */
  refresh(): void {
    this.company.gateChanged(); this.company.refresh(); this.ports.refreshed?.(); // I-209: a switch of who you talk with keeps the same people on stage
    if (!this.window || !this.world) return;
    if (this.ports.source().modelUrl === this.reviewed.url) { this.pushScene(); return; }
    void this.checkReviewed().then(() => this.pushScene()); // a new model: one scene, with its review answer
  }

  /** I-297 step 2: the display she is on (Electron's id; undefined with one display without ids). The stage counts who is near whom per display. */
  get displayOn(): number | undefined { return this.onDisplay.id; }

  /** Display metrics changed, a display came or went (her-floor.ts). */
  displayChanged(): void { this.floor.displayChanged(); }

  /**
   * I-199: a full-screen program came to the front (or went away). Information only:
   * nothing hides, moves or stops her. On the way in she is raised once (an event, no focus: anything topmost shown after it, Start, the
   * tray, the snip overlay, is above her again, I-062). Her walks and peeks read it as their reason to wait (autonomous only).
   */
  fullscreenReading(value: FullscreenReading, where?: Rect): void { this.fullscreenSet(this.fullscreenHere.hear(value, where)); }
  /** I-297: on her display only; another display's full-screen program is not hers to read. */
  private fullscreenSet(inFront: boolean): void {
    if (inFront === this.fullscreenInFront) return;
    this.fullscreenInFront = inFront;
    const win = this.shownWin;
    if (inFront && win && !win.isDestroyed()) win.raise?.();
    this.publish();
  }

  // ---- inside ----

  private async open(turn: number): Promise<UnboundWindowLike> {
    this.onDisplay.entering(); // I-297: the first one comes out on the display the small window is on
    this.measurement ??= this.ports.measure().catch(() => null).then(value => { if (!value) this.measurement = null; return value; }); // failed: asked again next time
    [this.measured] = await Promise.all([withTimeout(this.measurement, this.ports.measureTimeoutMs ?? 4_000, null), this.checkReviewed(), this.checkRestPose(), this.places.load()]);
    if (turn !== this.turn) throw new Error('已取消。');
    this.onDisplay.placesRead(this.places.rememberedDisplay()); // I-297 step 2: another one on stage, on the display the stage picks for her
    this.rebuildWorld(true);
    if (this.mode.state !== 'entering') throw new Error('已取消。');
    const { window: win, loaded } = this.ports.openWindow(this.world!.window);
    // Known before its page runs, so its first request (the scene) is answered.
    this.window = win; this.floor.fresh();
    this.sceneKey = '';
    const report = this.readiness.begin(win, this.ports);
    win.onGone(() => {
      this.readiness.of(win)?.resolve({ ok: false, error: '窗口在她出现前关掉了。' });
      if (this.window === win) { this.stopWatching(); this.window = null; }
      this.mode.windowGone(win);
    });
    loaded.catch(() => { this.readiness.of(win)?.resolve({ ok: false, error: '页面没能打开。' }); });
    const result = await report;
    if ((turn !== this.turn || this.mode.state !== 'entering') && result.ok) { if (!win.isDestroyed()) win.destroy(); throw new Error('已取消。'); }
    const reportValue = result;
    if (!reportValue.ok) {
      if (this.window === win) this.window = null;
      if (!win.isDestroyed()) win.destroy();
      throw new Error(reportValue.error || '她没能出现。');
    }
    return win;
  }

  /** Whether the shown model is the reviewed Gene, asked once per model (a failed or slow answer counts as not reviewed). */
  private async checkReviewed(): Promise<void> {
    const url = this.ports.source().modelUrl;
    if (url === this.reviewed.url) return;
    const value = url && this.ports.reviewed ? await withTimeout(Promise.resolve().then(() => this.ports.reviewed!()), 5_000, false) : false;
    if (this.ports.source().modelUrl === url) this.reviewed = { url, value: value === true };
  }

  /** The default stand's URL, asked once it is needed (a failed or slow answer: none this time; the next entry asks again). */
  private async checkRestPose(): Promise<void> {
    if (this.rest || !this.ports.restPose) return;
    const url = await withTimeout(Promise.resolve().then(() => this.ports.restPose!()), 5_000, null);
    this.rest = typeof url === 'string' && url ? url : null;
  }

  private rebuildWorld(entering = false): void {
    const display = this.onDisplay.now();
    const screen = this.screen = resolvePhysicalScreen(display, this.measured);
    const viewerDistanceM = this.viewerDistanceM;
    const preview = this.ports.preview, frame = { screen, display: { ...display.bounds }, workArea: { ...display.workArea }, viewerDistanceM };
    const placement = this.her.place(frame, entering); // an entry: the default place, where she was, the last place, the first appearance (her-place.ts)
    this.world = {
      ...frame, window: preview ? { ...preview.bounds } : { ...display.workArea },
      mapping: preview ? 'fit' : 'physical', viewerDistanceM, eyeHeightM: eyeHeightFor(screen, display, viewerDistanceM), placement: { ...placement },
    };
  }

  private scene(): UnboundScene {
    if (!this.world) this.rebuildWorld();
    const source = this.ports.source();
    const characterId = (() => { try { return this.ports.company?.current() ?? null; } catch { return null; } })(); // the card shown now (another one on stage: its own)
    return { revision: this.revision, modelUrl: source.modelUrl, reviewed: this.reviewed.url === source.modelUrl && this.reviewed.value,
      ...(characterId ? { characterId } : {}),
      motion: withRestPose(source.motion, this.rest), breath: source.breath, physics: source.physics, ...sourceExtras(source),
      world: { ...this.world!, placement: { ...this.world!.placement }, ...(this.floor.number ? { floor: this.floor.number } : {}) }, ...(this.her.start ? { start: { ...this.her.start } } : {}), body: { ...this.body }, debug: this.debug,
      ...(this.peek ? { peekSoftness: this.peek.knobValues.softness } : {}), ...(this.speechBeat ? { speechBeat: true as const } : {}),
      ...(this.light.now ? { senses: { ...this.light.now } } : {}) };
  }

  private pushScene(): void {
    const win = this.window;
    if (!win || win.isDestroyed()) return;
    const { revision: _ignored, senses: _lights, ...content } = this.scene(); // the light has its own event, so it never re-places her
    const key = JSON.stringify(content);
    if (key === this.sceneKey) return;
    this.sceneKey = key;
    this.revision++;
    this.send(win, UNBOUND_EVENTS.scene, this.scene());
  }

  private send(win: UnboundWindowLike, channel: string, value: unknown): void {
    try { if (!win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send(channel, value); } catch { /* a closing window misses one update */ }
  }

  /** The request came from the current Unbound window's own top frame. */
  private owner(event: UnboundIpcEvent): UnboundWindowLike | null {
    const win = this.window;
    if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return null;
    if (event?.sender?.id !== win.webContents.id) return null;
    if (event.senderFrame !== event.sender.mainFrame) return null;
    return win;
  }

  /** Her page's requests (./window-requests). */
  private registerWindowRequests(): void {
    registerUnboundRequests({ ipcMain: this.ports.ipcMain, owner: event => this.owner(event), isShown: win => this.mode.shown === win,
      sceneAsked: () => { const scene = this.scene(); const { revision: _r, senses: _s, ...content } = scene; this.sceneKey = JSON.stringify(content); return scene; },
      forgetScene: () => { this.sceneKey = ''; }, world: () => this.world, placed: placement => { if (this.world) { this.world = { ...this.world, placement }; this.pushScene(); } },
      readiness: this.readiness, her: this.her, floor: this.floor, pulls: this.pulls, life: this.life, peek: this.peek,
      tookBodyAct: value => this.tookBodyAct(value), touch: report => this.ports.touch?.(report), headAnswer: (id, head) => this.headAsks.get(id)?.(head),
      readAloud: this.readAloud, bubbleHold: this.bubbleHold, stats: stats => { this.stats = stats; this.publish(); },
      // her mood view and a touch's mood input; batch B: her games' answers; I-209 step 1: who else is on stage; the standalone emoji; the soft layer's report; I-271
      bridges: [this.moodBridge, this.games, this.company, this.emoji, this.soft, this.camera, this.callLine] });
    this.registered = true;
  }

  private startWatching(): void {
    this.fullscreenInFront = false; this.fullscreenHere.reset();
    this.ports.fullscreen?.start((value, where) => this.fullscreenReading(value, where));
    // U2: the director asks once a second whether she may come up to the lens (its own port's timer, so tests drive it).
    // Step 4: her own life ticks right after the peek (the peek asks it for its turn while it ticks).
    if ((this.peek || this.life) && !this.stopPeekTick) this.stopPeekTick = (this.ports.peek ?? this.ports.life)!.every(1_000, () => { this.peek?.tick(); this.life?.tick(); });
  }
  /** Step 4: a walk of hers ended here: her place in the scene follows (so nothing walks her back) and is kept for next time (I-209: or a step aside). */
  arrived(at: { xM: number; depthM: number }, byUser = false): void {
    if (!this.world || !this.floor.settled) return; // I-297: said before the page stood on this screen: metres of the one she left
    this.world = { ...this.world, placement: { ...this.her.arrived(this.world, at, byUser) } };
    this.pushScene();
  }
  /** I-128: she turned round, pointed, or could not (body-acts.ts). */
  private tookBodyAct(value: unknown): boolean { return takeBodyAct(value, { on: this.bodyActs, place: this.her.placement, arrived: at => this.arrived(at), tell: this.ports.bodyAct }) !== undefined; }
  private stopPeekTick: (() => void) | null = null;
  private stopWatching(): void {
    try { this.stopPeekTick?.(); } catch { /* already stopped */ }
    this.stopPeekTick = null;
    this.peek?.stop(); this.life?.stop(); this.floor.stop();
    this.ports.fullscreen?.stop();
    this.fullscreenInFront = false; this.fullscreenHere.reset();
  }

  /** Read-aloud: her bubble can be seen now (out, her window shown and visible; a full-screen program never hides it, I-199). */
  private bubbleCanShow(): boolean {
    const win = this.shownWin;
    return this.mode.state === 'unbound' && !!win && !win.isDestroyed() && !win.webContents.isDestroyed() && win.isVisible();
  }

  private stateChanged(state: UnboundState): void {
    this.readAloud.invalidate(); // read-aloud: one surface at a time; a switch proves nothing on the other one
    this.bubbleHold.reset();
    this.company.modeChanged(state);
    if (state === 'unbound') this.appeared();
    if (state === 'normal') { this.moodBridge.left(); this.camera.dispose(); this.stopWatching(); this.window = null; for (const answer of [...this.headAsks.values()]) answer(null); }
    this.publish();
    try { this.ports.modeChanged?.(state); } catch (error) { console.error(error); }
  }
  private publish(): void { try { this.ports.publish(this.view()); } catch { /* the control window may be gone */ } }
}
