// 声音 (part 11), window side: the public page. Other parts and the wiring import the voice part only through this file (overhaul
// plan section 8). Files inside src/voice/ import each other directly.
// What is here is exactly what was imported from outside on 2026-11-16 (`node scripts/dev/part-surface.mjs --part voice`), except:
//   - AudioReadingClient: it imports its stylesheet, which would make every importer of this page unloadable in node tests;
//     src/main.ts imports it directly (wiring may);
//   - emotional-voice.css: a side-effect import of src/main.ts;
//   - voice-call/call-controls.ts (only src/main.ts uses it): it imports src/initiative/feed-cue-player.ts, which imports this page, so
//     carrying it here would make an import cycle through the page; src/main.ts imports it directly.

// The control window's voice panels and readers (created by src/main.ts).
export { VoiceOutput } from './VoiceOutput';
export { InstrumentTestVoice, isInstrument } from './instrument'; // I-288: her instrument voice (batch 1: the developer test command)
export type { Instrument } from './instrument';
export { createInstrumentPlaySetting } from './instrument/play-setting'; // one setting with two places
export { InstrumentMigrationRow, instrumentSentence, instrumentSpecOf, shortSoundCues, type InstrumentSound } from './instrument'; // I-288 batch 2
export { EMOTIONAL_VOICE_PREVIEW, EmotionalVoiceControls } from './EmotionalVoice';
export { FishVoiceFallback } from './fish-voice-fallback';
export { CompletedReplySpeechQueue } from './completed-reply-speech-queue';
export { BubbleFollowView } from './bubble-follow-view'; // I-165: her bubble follows her voice
export { VoiceContinuationStatus } from './VoiceContinuationStatus';
export { sayGivenBack, unsentSentenceNotice, VoiceDraftInput } from './VoiceDraftInput';
export { wirePushToTalk } from './push-to-talk';
export { TalkHeldElsewhere, TalkYield } from './talk-yield';
export { showSleepMurmur } from './sleep-murmur';
export { deliverAsHers, fallbackUtteranceLang, pickSystemVoice, setSpeechLanguageSource, setSystemVoiceWishSource, speechLanguage, systemVoiceDelivery, systemVoiceLine, systemVoiceReading, systemWishOf } from './voice-language';
export type { SystemVoiceWish } from './voice-language';
// The system voice's one queue: a short sound never cancels her words.
export { clearSystemEngine, handToSystemEngine, onlyInSystemEngine, systemEngineBusy } from './system-engine';
// Shared audio output (her lines, feed cues).
export { defaultAudioTimers, SharedAudioOutput } from './audio-output';
export type { AudioOutputTimers } from './audio-output';
export { callOutputPresent, chooseCallOutput } from './voice-call/call-mic'; // I-177 batch 2: the output her voice plays on (the 「听」 list)
export { sinkSupported } from './output-sink';
export { askSpeaker, soundServiceReady } from './sound-ready'; // 2026-12-22: the sound service woken off the window's thread, before a graph is built
// The mouth and speaking face on the stage: who is speaking, holding the mouth, speech faces (also borrowed by music reactions).
export { SpeakingSources } from './speaking-sources';
export type { SpeakingSource } from './speaking-sources';
export { SpeechHold } from './speech-hold';
export { speechFaceContext, SpeechFaceStage } from './speech-face/stage';
export { hormoneTemper, NEUTRAL_DISPOSITIONS, NEUTRAL_TEMPER } from './speech-face/choose';
export type { Choice, DispositionTemper, HormoneTemper } from './speech-face/choose';
export { envelope } from './speech-face/recipes';
export type { Variant } from './speech-face/recipes';
export type { AccentAvailability, AccentGates } from './speech-face/layer';
export { ReplySpeechState } from './reply-speech';
// Microphone and the phone-style call in the window: speech level, capture stats, VAD, turn end, barge-in.
export { DEFAULT_SPEECH_LEVEL, SilenceWatch, SpeechLevelGate } from './voice-level';
export { VoiceCaptureStats } from './voice-capture-stats';
export { ReadingStops } from './reading-stops'; // 2026-12-21: every end of her voice here, with its reason; the host's own end is not answered
export { LateReading } from './late-reading'; // 2026-12-21: a finished reply the host found unread is read here, once
export { READING_DROP_WHYS, reportReadingDropped, speechDropWhy, type ReadingDropWhy } from './reading-dropped'; // 2026-11-24: a reading dropped before it began says why
export { CallVadStream, ChunkLead, VAD_WINDOW_MS, VadSpeechDetector } from './voice-call/vad';
export type { VadHeard } from './voice-call/vad';
export { EARLY_AUDIO_SECONDS, EarlyThinkWatch } from './voice-call/early-think'; // I-257
export { CallTurnStream, toTurnAudio, turnAudioSoFar, TURN_AUDIO_SECONDS, TurnEndJudge } from './voice-call/turn-end';
export type { TurnEndBy } from './voice-call/turn-end';
export { BargeInGates } from './voice-call/barge-in';
export { OnTheWay } from './voice-call/on-the-way';
export { AwayReadPause } from './away-read-pause'; // I-189 #1: her reading pauses while you are turned away or gone
export type { AwayReadEvent, AwayReadPorts } from './away-read-pause';
export { SharedPause } from './shared-pause'; // I-189: feeding and the away pause share her voice's pause
export type { PausableSpeech } from './shared-pause';
export { dropUnvoicedReply } from './voice-call/add-on-drop'; // I-197: a call reply dropped before her voice started leaves this window's chat
export { ReadingVoices, readingVoices } from './reading-voices'; // I-209 stage voice: someone else on the full-screen stage reads in her own voice
// I-286 step 4: whether a reply about to start may warm the system voice's shadow up (the wiring asks only through this page).
export { shouldPrewarmShadow } from './system-shadow';
// 2026-12-09: whether a window builds its audio context at startup (a cloud voice, and the free system voice for the wake before she speaks).
export { warmsAtStart } from './output-wake/warm-at-start';
export { readingOwnLine } from './own-line-voice'; // 2026-12-26: a line worded here is read without paying
