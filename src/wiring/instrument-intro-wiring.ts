// Renderer wiring, the one-time line about her instrument voice (I-288 batch 3; rules: shared/voice/instrument-intro.ts). The control window
// says it once, the first time she speaks with her own instrument voice, as a light line that takes the user to 「她的声音」; the flag that it
// was shown is saved with the voice settings (tts.instrumentIntroduced) and only when a line was really put on the screen. When the voice notice
// ("Drama 3 还没填 Key，先用乐器声") is due in the same pass the two are one sentence (merged); while another notice is up it waits for it; while the window is hidden or
// behind others (the app starts with it hidden) it waits until the user is in front of it.
// Nothing here runs on import (tests/renderer-golden.test.mjs).
import { DEFAULT_TTS_CONFIG } from '../../shared/voice/tts';
import { introAction, introLine, mergedIntroLine, runIntro, speakingNow, type IntroMoment } from '../../shared/voice';
import type { VoicePlan } from '../../shared/foundation/tts-config';
import { uiText } from '../foundation/ui-language';
import { immersiveNotice, isPet, notifyLink } from './shell-wiring'; // no-pet-ok: isPet is the existing window flag
import { save, settings } from './settings-wiring';
import { goToHerVoice, noteVoicePlan, setVoiceNoticeMerger, speakingTtsConfig } from './voice-wiring';

let armed = false, herName: () => string = () => '', timer: ReturnType<typeof setTimeout> | undefined, tries = 0;
const LINK = '（点这里去她的声音设置）';

/** Called once the control window has read the settings and the cards: from then on a card state can show the line. */
export function armInstrumentIntro(name: () => string): void {
  armed = true; herName = name;
  setVoiceNoticeMerger(mergeWithNotice);
  window.addEventListener('focus', introduceInFront);
  introduceInFront();
}
/** The user is in front of the control window: the voice notice that came before (the first card state, or while the window was hidden) is shown again as the merged line when that is due. */
function introduceInFront(): void {
  tries = 0;
  noteVoicePlan(introAction(momentOf(true)) === 'merged');
  noteInstrumentIntro();
}

function momentOf(noticeFresh: boolean): IntroMoment {
  const config = speakingTtsConfig();
  // no-pet-ok: isPet is the existing window flag
  return { controlWindow: !isPet, settingsReady: armed, speaking: speakingNow(config.provider, config.voicePlan?.used), readAloud: settings.voice.enabled,
    introduced: settings.tts?.instrumentIntroduced, noticeFresh, busy: immersiveNotice?.showing === true, inFront: document.hasFocus() };
}
function mark(): void {
  settings.tts = { ...(settings.tts ?? structuredClone(DEFAULT_TTS_CONFIG)), instrumentIntroduced: true };
  void save();
}
/** noteVoicePlan asks before it shows the voice notice: when the intro is due, the notice is replaced by the one merged sentence (null: show the notice as it is). */
function mergeWithNotice(plan: VoicePlan | undefined, notice: string): string | null {
  let line: string | null = null;
  runIntro(momentOf(true), () => `${mergedIntroLine(plan ?? {}, notice, herName(), uiText)} ${uiText(LINK)}`, { show: text => { line = text; }, mark });
  return line;
}
/** Shows the plain line when it is due and nothing else is on the screen; waits (and tries again) while another notice is up. Safe to call on every card state. */
export function noteInstrumentIntro(): void {
  const action = runIntro(momentOf(false), () => `${uiText(introLine(speakingTtsConfig().voicePlan, settings.tts))} ${uiText(LINK)}`, { show: text => notifyLink(text, goToHerVoice), mark });
  if (action === 'wait' && !timer && tries++ < 40) timer = setTimeout(() => { timer = undefined; noteInstrumentIntro(); }, 2500);
}
