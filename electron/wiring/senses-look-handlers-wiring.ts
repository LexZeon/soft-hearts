// 感知's wiring, 看: what the windows tell it (moved from senses-look-wiring.ts's register, 2026-12-26,
// docs/claude/2026-12-25-night-splitsenses.md): you acting or typing, her "要我凑近看看吗", the camera's frames (the privacy gate for a
// frame a window sends back is publishCameraSample), the switches (setRuntimeState), a message's attachments, 「截取画面」 and where you are.
// R10's own switch (setVisionOptions) and the two state reads stay in senses-look-wiring.ts with the state they touch.
// No module-level side effects: nothing here runs before electron/main.ts has set the profile folder (app.setPath('userData')).
import { desktopCapturer, screen } from 'electron';
import { stageTurn } from '../brain';
import type { Attachment } from '../../shared/contracts';
import { noteRuntimeSwitched, splitSwitchedBy, type CameraSampleBroker, type LookAttachments, type LookTurns, type ScreenGlance,
  type UserGazeHost } from '../senses';
import type { MediaRuntime, MediaOwner } from '../senses/media-runtime';
import type { OwnLineCause } from '../../shared/voice';
import type { PartIpc } from './ipc-wiring';
import { ownerFor, windows } from './shell-wiring';
import { audioCapture } from './senses-listen-wiring';
import { faceCheck, type SensesNeeds } from './senses-wiring';
import type { wireSeeAndSay } from './see-and-say-wiring';

/** What the handlers reach in 看. */
export interface LookHandlerPorts {
  needs: SensesNeeds; media: MediaRuntime; cameraSamples: CameraSampleBroker; lookTurns: LookTurns; lookAttachments: LookAttachments;
  screenGlance: ScreenGlance; userGaze: UserGazeHost; see: ReturnType<typeof wireSeeAndSay>;
  lookState(): Parameters<LookTurns['decline']>[1];
  noteVisionUserActivity(cause: OwnLineCause): void;
  mediaChanged(previous: MediaRuntime['state']): void;
}

export function wireLookHandlers(ports: LookHandlerPorts) {
  const { needs, media, cameraSamples, lookTurns, lookAttachments, screenGlance, userGaze, see, lookState, noteVisionUserActivity, mediaChanged } = ports;
  const { onScreen } = needs;
  let sourceSelection = { at: 0, ids: new Set<string>() };
  return {
    forgetScreenSelection: () => { sourceSelection = { at: 0, ids: new Set() }; },
    register({ host, scopedHost }: PartIpc): void {
      // What the handlers read: set before the ready chain registers (registerIPC) and not replaced later.
      const { pet, companion } = needs;
      scopedHost('noteUserInput', (sender, id?: unknown, retry?: unknown) => {
        noteVisionUserActivity('input');
        if (id !== undefined) stageTurn.announce(companion, sender, id, retry); // in the middle of a change it is for nobody: refused once, then for the one who came
      }, false);
      // L2 (pretrial issue 6): typing to her lifts her out of her own thing (she looks up; the message hears what she was doing).
      scopedHost('noteChatTyping', () => { companion.noteTyping(); screenGlance.noteTalk(); see.typing(); faceCheck?.host.noteTalk(); }, false); // 屏幕只读大概: a browser in front may get one small look, in the background; I-135: typing after being away triggers a face check
      // 屏幕只读大概: "不用" on the companion's "让她看清楚屏幕吗？" closes her offer without a frame, like a short "不用" in words (electron/senses/look-turns.ts).
      scopedHost('declineLookOffer', (sender, id: unknown) => sender === pet?.webContents.id && lookTurns.decline(id, lookState()), false);
      scopedHost('cancelVisionInitiative', () => { noteVisionUserActivity('app'); }, false);
      // 2026-11-21: on the screen as her senses count it (onScreen): her companion window held hidden while she is out in full-screen Unbound
      // gives the frame she was asked for (before: refused, every camera look failed while she was out). A "别看" said meanwhile wins.
      scopedHost('publishCameraSample', (sender, id: unknown, frame: unknown) => {
        const owner = windows().find(win => win.webContents.id === sender);
        if (!media.sharesCameraFrames() || media.state.cameraHeld === true || media.state.cameraOwner !== ownerFor(sender)
          || !owner || !onScreen(owner)) { cameraSamples.refuse(sender, id); return false; }
        return cameraSamples.accept(sender, id, frame);
      }, false);
      host('noteVisionUserActivity', () => noteVisionUserActivity('touch'), false); // a press
      scopedHost(
        "setRuntimeState",
        (sender, value) => {
          const previous = { ...media.state }, { by, request } = splitSwitchedBy(value);
          const next = media.update(request, ownerFor(sender), owner => audioCapture?.selectChatOwner(owner) ?? owner);
          mediaChanged(previous); noteRuntimeSwitched(by, request, next);
          return next;
        },
        false,
      );
      scopedHost(
        "publishCameraFrame",
        (sender, frame) => media.publishCamera(ownerFor(sender), frame),
        false,
      );
      // 识图第 1 步: an ordinary message carries no frame; only one that asks her to look (or the button, or a yes to her offer).
      // The decision comes first and a frame is taken only after a yes (electron/senses/look-attachments.ts).
      host("sharedAttachments", (hint?: unknown) => lookAttachments.request(hint), false);
      host("screenSources", async () => {
        const sources = await desktopCapturer.getSources({
          types: ["screen", "window"],
          thumbnailSize: { width: 320, height: 180 },
          fetchWindowIcons: false,
        });
        sourceSelection = {
          at: Date.now(),
          ids: new Set(sources.map((s) => s.id)),
        };
        return sources.map((s) => ({
          id: s.id,
          name: s.name,
          thumbnail: s.thumbnail.toDataURL(),
        }));
      });
      host("captureScreen", async (id: unknown) => {
        if (
          typeof id !== "string" ||
          !sourceSelection.ids.has(id) ||
          Date.now() - sourceSelection.at > 60000
        )
          throw new Error("请重新选择要截取的屏幕或窗口。");
        const sources = await desktopCapturer.getSources({
          types: [id.startsWith("screen:") ? "screen" : "window"],
          thumbnailSize: { width: 1600, height: 1000 },
          fetchWindowIcons: false,
        });
        const selected = sources.find((s) => s.id === id);
        sourceSelection = { at: 0, ids: new Set() };
        if (!selected || selected.thumbnail.isEmpty())
          throw new Error("该画面无法截取，请重新选择。");
        return {
          source: "screen",
          dataUrl: `data:image/jpeg;base64,${selected.thumbnail.toJPEG(75).toString("base64")}`,
        };
      });
      // I-081: where pose sensing says you are, in the companion window's pointer units (the companion window only; null otherwise). Memory only.
      scopedHost('userGaze', sender => { const bounds = pet && !pet.isDestroyed() && sender === pet.webContents.id ? pet.getBounds() : null; return bounds ? userGaze.read(bounds, screen.getDisplayMatching(bounds).bounds) : null; }, false);
    },
  };
}
