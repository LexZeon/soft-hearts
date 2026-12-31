// no-pet-ok-file: `needs.pet` and `desk:` names are the wiring's existing field for the companion window
// 舞台's wiring, the soft layer's settings page and the stage that shows her (docs/claude/2026-12-01-deform-page.md): the control window asks what
// the stage can do on this model (getSoft) and gets told when it changes (desk:soft), and asks her to try one tool by herself (trySoft).
// - Only the window she is shown in reports (the small window at home: scopedHost 'reportSoft' checks the sender is the companion window;
//   full-screen: electron/unbound/soft-bridge.ts takes it from the shown window only).
// - 「试一下」 is forwarded to that stage only, as a tool's name and a side (electron/stage/soft-link.ts); no event, no reward, no memory.
// No module-level side effects; the link is made on first use.
import { randomUUID } from 'node:crypto';
import { SoftLink, isSoftWindowSender } from '../stage/soft-link';
import { softPuffReady } from '../../shared/stage/soft-puff';
import { modelCapabilities } from './stage-model-wiring';
import { deformSettings, setDeformChangedHook } from './physics-lab-wiring';
import type { UnboundHost } from '../unbound';
import type { PartIpc } from './ipc-wiring';
import { broadcast } from './shell-wiring';
import { needs } from './stage-wiring';

let unboundHost: UnboundHost | null = null;
let unboundShows: () => boolean = () => false;
let softLink: SoftLink | null = null;

function petShown(): boolean {
  const { pet } = needs; // read when called
  return !!pet && !pet.isDestroyed() && pet.isVisible() && !pet.isMinimized();
}
function link(): SoftLink {
  return softLink ??= new SoftLink({
    shownIn: () => unboundShows() ? 'unbound' : petShown() ? 'window' : null,
    send: (stage, request) => {
      if (stage === 'unbound') return unboundHost?.soft.send(request) ?? false;
      const { pet } = needs; // read when called
      if (!pet || pet.isDestroyed() || !petShown()) return false;
      pet.webContents.send('desk:soft', { kind: 'try', request });
      return true;
    },
    push: report => broadcast('desk:soft', { kind: 'report', report }),
    id: randomUUID,
  });
}

/** Called by the Unbound wiring once its host exists: its window's reports come here, and she is "out" by the same answer the motions use. */
export function connectUnboundSoft(host: UnboundHost, shows: () => boolean): void {
  unboundHost = host; unboundShows = shows;
  host.soft.report = value => { const watching = link().report('unbound', value); noteSoftPuff(); return watching; };
}

/**
 * What the host remembers for her pick and the card: the layer is on, the puff is on and the stage found her cheeks (shared/stage/soft-puff.ts), on the
 * current model's record. Told when a stage reports and when the settings change; never throws (a record that cannot be written is the same as no).
 */
export function noteSoftPuff(): void {
  const host = modelCapabilities;
  if (!host) return;
  void host.setSoftPuff(softPuffReady(link().current(), deformSettings?.current ?? null)).catch(() => {});
}


/** Whether she is out in full screen, and what the stage says of this model (asking makes it look; its answer comes within seconds): her setting cards read it (electron/brain/she-hears/in-force.ts). */
export const stageNow = () => ({ out: unboundShows(), soft: link().watch() });

/** The three handlers (stage-wiring.ts's register calls this beside the physics switches). */
export function registerSoftLinkHandlers(host: PartIpc['host'], scopedHost: PartIpc['scopedHost']): void {
  setDeformChangedHook(noteSoftPuff); // the settings changed: the model's record follows (the hook is a plain variable, set here and not on import)
  host('getSoft', () => link().watch());
  host('trySoft', (tool: unknown, side?: unknown) => link().request(tool, side));
  // The answer says whether a page asked lately: only then does the stage look at its model (a small cost once per model).
  scopedHost('reportSoft', (sender, value) => {
    const { pet } = needs; // read when called
    if (!isSoftWindowSender(sender, pet && !pet.isDestroyed() ? pet.webContents.id : null)) throw new Error('只有桌宠窗口可以报告软层的情况。');
    const watching = link().report('window', value);
    noteSoftPuff();
    return watching;
  }, false);
}

/** Before quit. */
export function releaseSoftLink(): void { softLink?.dispose(); softLink = null; }
