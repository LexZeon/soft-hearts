// 主动's wiring, 只有你们懂的暗号 (electron/initiative/secret-signal/; docs/claude/2026-12-23-secret-signal.md): what it reads from the rest of the
// app and where it reports. wireInitiativeMoments calls wireSecretSignal once; the companion window's knocks come in through the touch channel
// (mood-wiring.ts), her marks through momentsReplyDone, her turn's lines through momentsChatTurn, the page through the herAlarms call.
// Default off (shared/behaviors/secret-signal/knobs.ts secretSignalOn): every door answers "nothing" then. Nothing here runs on import.
import path from 'node:path';
import { SecretSignalHost, SecretSignalStore } from '../initiative';
import { secretSignalOn, type SecretSignalsRequest, type SecretSignalsView } from '../../shared/mood';
import { herMoodNow, hurtShowing } from '../../shared/mood/reading';
import type { InitiativeNeeds } from './initiative-wiring';
import { assertShownPage, userProfileManagement, userProfiles } from './memory-wiring';
import { reactions, touchBrain } from './mood-wiring';
import { signalRoomNow } from './touch-room-wiring';
import { readGone } from '../memory/read-gone';
import { takeSecretSignal } from '../memory/recycle/secret-signal-items-wiring';
import { recycleSingle, recycleStores } from './memory-recycle-wiring';

/** null until wireSecretSignal ran. */
export let secretSignals: SecretSignalHost | null = null;
/** What the recycle bin finds a forgotten one back into (null until wired). */
export let secretSignalStore: SecretSignalStore | null = null;
/** Whose page it is (null: nobody can say). */
let whose: () => string | null = () => null;

export function wireSecretSignal(needs: InitiativeNeeds): void {
  const store = new SecretSignalStore(() => needs.store?.directory ? path.join(needs.store.directory, 'secret-signals.json') : null);
  secretSignalStore = store;
  const view = () => needs.companion?.mood.get() ?? null;
  whose = () => view()?.characterId || null;
  secretSignals = new SecretSignalHost({
    clock: () => needs.companion?.mood.clock() ?? Date.now(),
    on: secretSignalOn, store,
    characterId: () => view()?.characterId || null,
    now: () => {
      const seen = view();
      if (!seen) return null;
      const d = reactions.dispositionsFor(seen);
      return { mood: herMoodNow(seen), hurt: hurtShowing(seen) !== null, character: { shy: d.shy, lively: d.lively, restrained: d.restrained, clingy: d.clingy } };
    },
    free: () => signalRoomNow(),
    recording: () => !!userProfiles?.view().enabled,
    recycle: (id, signalId, remove) => recycleSingle(() => takeSecretSignal(recycleStores(), id, signalId), remove),
    play: (cue, said) => reactions.playSecret(cue, said),
    answered: id => { touchBrain.answeredLocally(id); },
    mood: (kind, id, key) => { needs.companion?.mood.moments.note(kind, id, key); },
  });
}

/** The user profile page (the control window, through the herAlarms call): the list, and forgetting one. */
export async function secretSignalsCall(request: SecretSignalsRequest): Promise<SecretSignalsView> {
  const shown = await secretSignals?.pageCall(request, { assertShown: assertShownPage, settled: () => userProfileManagement?.settled() }) ?? { on: false, items: [] };
  if (request.forget !== undefined) readGone(whose()); // her turns listed it: it leaves her chat process too
  return shown;
}
