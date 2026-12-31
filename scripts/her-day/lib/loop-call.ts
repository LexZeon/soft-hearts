// I-287 step 1d: one call of the app's own inner loop with her day riding on it, shared by inner-loop-real.ts (one case, repeated) and run-day.ts (a whole
// scenario day). It builds the loop the way the app does (createInnerLoopHost, the usual decision reading, the gate) around a source of her day, offers one
// opportunity and waits for the one call to be made. Where the answer comes from is the caller's: the real small model (decideWithClaude, counted in the ledger)
// or a fixture (dry run). Nothing of an app profile is read or written.
import type { ClaudeUsage } from '../../../electron/brain';
import { createInnerLoopHost } from '../../../electron/initiative/inner-loop/host';
import { ProactiveSpeechGate } from '../../../electron/initiative/proactive-speech-gate';
import type { HerDayInnerSource } from '../../../electron/memory/her-day/inner-loop-source';
import type { MoodParameters } from '../../../shared/foundation/mood';
import type { HerDayCalendar } from '../../../shared/memory/her-day/types';

export interface LoopAnswer { text: string; usage?: { inputTokens: number | null; outputTokens: number | null; costUsd: number | null } | ClaudeUsage | null }
export interface LoopCallInput {
  source: HerDayInnerSource;
  characterId: string;
  card: { persona: string; mood: MoodParameters; language: 'zh' | 'en' };
  calendar: HerDayCalendar;
  /** The fake clock's instant (only the local minute of the day reaches the prompt). */
  now: number;
  tag: string;
  decide(prompt: string, signal: AbortSignal): Promise<LoopAnswer>;
  /** How long to wait for the one call to be made and finished (ms). */
  waitMs?: number;
}
export interface LoopCallOutput {
  prompt: string; answer: string; decision: string; result: string;
  usage: { inputTokens: number | null; outputTokens: number | null; costUsd: number | null } | null; ms: number | null; error: string | null;
}

/** Offers one opportunity to a fresh inner loop and returns what the one call saw and said. */
export async function runInnerLoopCall(input: LoopCallInput): Promise<LoopCallOutput> {
  const { card } = input;
  const out: LoopCallOutput = { prompt: '', answer: '', decision: '', result: '', usage: null, ms: null, error: null };
  const loopNow = 1_000_000;
  const gate = new ProactiveSpeechGate(() => loopNow); gate.setScope('g');
  const loop = createInnerLoopHost({
    gate, clock: () => loopNow,
    setting: () => true, expressions: () => true, canExpress: () => true, current: () => true,
    characterId: () => input.characterId, gateScope: () => 'g', parameters: () => card.mood, fatiguePhase: () => 'awake',
    context: { localMinute: () => input.calendar.minuteOfDay(input.now), persona: () => card.persona, language: () => '', cardLanguage: () => (card.language === 'en' ? 'en' : 'zh-CN'), mood: () => '平静。', lastInteractionAt: () => null, profileEnabled: () => false, profilePoints: () => '', audioReading: () => false, ambientText: () => '' },
    random: () => 0,
    decide: async (prompt, signal) => {
      out.prompt = prompt;
      const started = performance.now();
      try {
        const result = await input.decide(prompt, signal);
        out.answer = result.text; out.ms = Math.round(performance.now() - started);
        const u = result.usage;
        out.usage = u ? { inputTokens: u.inputTokens ?? null, outputTokens: u.outputTokens ?? null, costUsd: u.costUsd ?? null } : null;
        return { text: result.text, usage: out.usage };
      } catch (error) { out.error = String(error instanceof Error ? error.message : error); throw error; }
    },
    realize: () => {}, releaseSpeech: () => {}, offer: () => {}, cancelOffer: () => {}, surface: () => null, presentationIdentity: () => 'id',
    archive: async () => {}, developerMode: () => false, diagnosticsFile: () => null, diagnosticsChanged: () => {},
    journal: entry => { out.decision = entry.decision; out.result = entry.result; },
    herDay: input.source,
  });
  try {
    const taken = loop.loop.offerOpportunity({ id: `cue-${input.tag}`, kind: 'speech', at: loopNow, until: loopNow + 3_000 });
    if (!taken) { out.error = 'the loop did not take the opportunity'; return out; }
    // The loop stays "busy" until the offered line is acknowledged or times out (20 s and more); what matters here is the one call and the settle after its decision.
    const limit = Math.ceil((input.waitMs ?? 150_000) / 20);
    for (let i = 0; i < limit && !out.answer && !out.error; i++) await new Promise(resolve => setTimeout(resolve, 20));
    await new Promise(resolve => setTimeout(resolve, 300)); // the settle that follows a valid decision (it is handed over without being waited for)
  } finally { loop.loop.dispose(); gate.dispose(); }
  return out;
}
