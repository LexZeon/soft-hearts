// 她的一天 (I-287 step 1b): 记忆's wiring for the host (electron/memory/her-day/). Made by the ready-chain step startMemory (one unit, 'her-day'); the 1-second clock
// calls herDay.tick() (clock-wiring.ts). What it reads of the rest of the app:
//  - the master switch knobs.live.writing, and behind it 「允许记录」: the diary's own switch (userProfileManagement), true / false, or null while it is
//    not known (then nothing is recorded or written); with the master switch off the host is told "off" and does nothing at all;
//    and, read only, when the user last flipped it (where an off stretch began; the stretch is a hole for every character);
//  - which character is shown, which characters there are, and whether a card is still there: the card store;
//  - whether she can be seen: herOnScreen() (stage-window-wiring.ts);
//  - locked / asleep: userActivity.powerState(), known only while 「知道你是不是在忙」 is on;
//  - how the app's last run ended: appSession.lastStop() (the app's own stop record; no second heartbeat file); and the other way, the last moment the small
//    ledger on the disk knew what happened goes into that record (appSession.useWitness, a number only), so the next run makes what came after a hole;
//  - her own states: companion.herLife.recentLog (read only);
//  - the interactions: the mood model's accepted-event tap (companion.setInteractionTap): a time and a kind.
// The host calls no model itself. The inner loop's one call carries her day through herDayInnerLoop (inner-loop-source.ts; off until knobs.live.writing is on); the diary's one call carries the evening wrap-up through herDayDiary (evening-source.ts; same switch);
// 「她的世界」 is written by herDayWorld (memory-her-day-world-wiring.ts: one chat-model call per character without a page, behind the notebook's gate); the chat turn reads her day through herDayHandle.chat (chat-port.ts); the control window's page is her-day-page-wiring.ts (connectHerDayPage below hands it the host).
import { cardLanguageOf, compileCharacterPersona } from '../../shared/cards';
import { looksLikeNote } from '../brain';
import type { CompanionService } from '../brain';
import type { HerDayHost } from '../memory/her-day/host';
import { createHerDayChatPort } from '../memory/her-day/chat-port';
import type { HerDayDiarySource } from '../memory/her-day/evening-source';
import type { HerDayInnerSource } from '../memory/her-day/inner-loop-source';
import { createHerDay, herDaySources, liveRecording } from '../memory/her-day/wiring';
import type { WorldWriter } from '../memory/her-day/world-writer';
import { createWorldWriter, type WorldCalls } from './memory-her-day-world-wiring';
import { herDayHandle } from './her-day-handle-wiring';
import { earlyWaitsFor } from './early-features-store-wiring';
import { connectHerDayPage, herDayKnobs } from './her-day-page-wiring'; // I-287 step 1: the control window's page
import { herOnScreen } from './stage-wiring';
import { userActivity } from './senses-wiring';
import { userProfileManagement } from './memory-profile-wiring';
import type { MemoryNeeds } from './memory-wiring';

/** The host (live binding: the clock, the recycle bin's store registration and the next job read it). Undefined until the unit has started. */
export let herDay: HerDayHost | undefined;
/** What the inner loop's one call carries about her day (electron/memory/her-day/inner-loop-source.ts): nothing while knobs.live.writing is off. */
export let herDayInnerLoop: HerDayInnerSource | undefined;
/** What the diary's one call carries about her day, the evening wrap-up (electron/memory/her-day/evening-source.ts): nothing while knobs.live.writing is off. */
export let herDayDiary: HerDayDiarySource | undefined;
/** Writes 「她的世界」 from her card (electron/memory/her-day/world-writer.ts): the clock ticks it; `regenerate(id)` is for the page's button (her-day-page-wiring.ts). */
export let herDayWorld: WorldWriter | undefined;

export function startHerDay(needs: MemoryNeeds, companion: CompanionService, directory: string, calls: WorldCalls): void {
  const knobs = herDayKnobs(); // as shipped; the early-features row or a development run may turn the master switch on (her-day/page-dev.ts)
  for (const id of ['her-day', 'knows-others', 'reads-you', 'said-words']) earlyWaitsFor(id, () => userProfileManagement?.get()?.enabled === true ? null : 'recording'); // I-307
  const host = createHerDay(directory, {
    knobs,
    // The diary's switch for the current scope: undefined until the profile is active (then not known), false when off. Behind the master switch
    // (knobs.live.writing): while that is off the host is told "off", so it keeps no time bar and writes no file (her-day/wiring.ts liveRecording).
    recording: liveRecording(() => { const view = userProfileManagement?.get(); return view ? view.enabled === true : null; }, knobs),
    // When the user last flipped 「允许记录」 (recording.json): where an off stretch began, across a restart (her-day/off-stretch.ts).
    recordingChoice: () => userProfileManagement?.recordingChoice() ?? null,
    currentCharacter: () => { try { return needs.characterCards.getActive().id; } catch { return null; } },
    characters: () => { try { return needs.characterCards.publicState().cards.map(card => card.id); } catch { return []; } },
    characterExists: id => { try { return needs.characterCards.publicState().cards.some(card => card.id === id); } catch { return false; } },
    herOnScreen: () => herOnScreen(),
    power: () => userActivity?.powerState() ?? null,
    lifeLog: id => companion.herLife.recentLog(id),
    lastStop: () => { try { return needs.appSession.lastStop(); } catch { return null; } },
    card: id => {
      try {
        const card = needs.characterCards.getActive();
        // The card has no structured list of forbidden expressions (they are free text inside its language rule). What it says she does not use is
        // written down once on her world page (world-writer.ts, the same call) and createHerDay adds that list to what is passed here.
        const called = companion.relationship.nickname(id); // what she calls the user: it means the user in an entry (her-day/user-presence.ts)
        return card.id === id ? { language: cardLanguageOf(card), bannedPhrases: [], text: compileCharacterPersona(card), userNames: called ? [called] : [] } : null;
      } catch { return null; }
    },
    looksLikeNote,
    journal: line => { try { needs.appJournal.record({ type: 'her-day', ...line }); } catch { /* The journal never changes what she wrote. */ } },
  });
  // Both sources ask each character's own switch of her day first (her-day/switch.ts): a character whose 「她的一天」 is off gets nothing added to either call.
  herDay = host;
  // The app's run record carries the last moment her ledger saw for itself (her-day/unwitnessed.ts): written with the "still here" beat and the stop.
  needs.appSession.useWitness(() => host.witnessedUntil());
  const sources = herDaySources(herDay);
  herDayInnerLoop = sources.innerLoop; herDayDiary = sources.diary;
  // 「她的世界」: one call per character who has no page yet, and again when the user asks (herDayWorld.regenerate, for the page's button). The clock's her-day entry
  // ticks both (the writer owns no timer and its tick never throws).
  // (No line in the experience record yet: its closed list of lines is the page job's; the writer's events are numbers and closed words, ready for it.)
  herDayWorld = createWorldWriter(herDay, calls);
  const pageTick = connectHerDayPage(host, herDayWorld, needs); // the control window's page: reads, changes, and tells an open page when her day changed
  herDayHandle.host = { tick: () => { host.tick(); herDayWorld?.tick(); pageTick(); } };
  herDayHandle.chat = createHerDayChatPort(herDay); // I-287 step 1g: her day's lines go last into the desktop character's own chat turn (brain-turn-facts-wiring.ts)
  companion.setInteractionTap((id, note) => host.noteInteraction(id, note.type === 'rua' ? 'pat' : note.type === 'food' ? 'feed' : 'chat', note.at));
}
