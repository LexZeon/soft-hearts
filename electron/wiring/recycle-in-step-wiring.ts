// The stores that hold in memory what a file of per-character records says (electron/foundation/held-file.ts), as they run right now,
// for the recycle bin (electron/memory/recycle/character-files.ts). They belong to several parts and each is only asked to keep in step
// (one not running: its file is changed directly), so they are gathered here and handed over as one entry, by 记忆, which owns the bin.
import type { CompanionService } from '../brain/companion';
import type { CharacterFileStores } from '../memory/recycle/character-files';
import { chatOutage } from './brain-wiring';
import { personalizeLanguage } from './cards-ready-wiring';
import { moments } from './initiative-moments-wiring';
import { herFolder } from './initiative-together-wiring';
import { leftWithHer } from './left-with-her-handle-wiring';
import { reactions } from './mood-wiring';
import { saidHeld } from './said-words-wiring';
import { secretSignals } from './secret-signal-wiring';
import { moodWordNotes } from './mood-words-wiring';
import { bodyBehaviors, visualBehaviors } from './stage-body-wiring';
import { unbound } from './unbound-wiring';
import { callFillers } from './voice-wiring';

/** Every one of them has to be named here (`Required`: the type check catches a store left out, which would write a deleted character back). */
export function heldInStep(companion: CompanionService): Required<CharacterFileStores> {
  return {
    outageLines: chatOutage?.bank ?? null, moodNotes: moodWordNotes, herLife: companion.herLife.recyclable, herNeeds: companion.herNeeds.recyclable,
    reactions: reactions?.store.recyclable ?? null, personalizeLanguage: personalizeLanguage?.recyclable ?? null, personalizeBody: bodyBehaviors?.recyclable ?? null,
    personalizeVisual: visualBehaviors?.recyclable ?? null, ownFolders: herFolder?.own.recyclable ?? null, folderMentions: herFolder?.recyclable ?? null,
    places: unbound?.places.recyclable('last') ?? null, defaultPlaces: unbound?.places.recyclable('fixed') ?? null, callFillers,
    secretSignals: secretSignals?.recyclable ?? null, saidWords: saidHeld(), leftWithHer: leftWithHer.held(), reminders: moments?.reminderStore?.recyclable ?? null, reminderRepeats: moments?.repeats?.recyclable ?? null,
  };
}
