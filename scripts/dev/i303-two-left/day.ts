// I-303, the two cases never measured (docs/claude/2026-12-30-i303-two-left.md): after a quarrel, does she start fewer lines of her own?
// The app's real mood host, opening choice, impulse, inner loop, budget and speech gate on a made-up day with a fake clock. The deciding
// model is a stand-in that always says a line when a line is allowed, so what is counted is what the program layer alone lets through.
// No model call, no profile: every day has its own temp folder. Run: tsx scripts/dev/i303-two-left/day.ts [--seeds 100] [--card-file <private card>] [--out <json>]
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MoodHost } from '../../../electron/mood/mood';
import { ProactiveSpeechGate } from '../../../electron/initiative/proactive-speech-gate';
import { InnerLoop } from '../../../electron/initiative/inner-loop/inner-loop';
import { OpeningHost } from '../../../electron/brain/opening-host';
import { OpeningChoiceDirector } from '../../../shared/behaviors/opening-choice/choose';
import { innerLoopPrompt, innerLoopQuietAt } from '../../../electron/initiative/inner-loop/context';
import { advanceFatigue, createFatigue, DEFAULT_FATIGUE_PARAMETERS } from '../../../shared/mood/fatigue';
import { createImpulseHost } from '../../../electron/initiative/impulse/wiring';
import { InteractionBudgetHost, openingBudget } from '../../../electron/initiative/interaction-budget/host';
import { budgetCreditKind } from '../../../electron/brain/companion-pure';
import { proactiveChatBlock, type ProactiveChatRow } from '../../../shared/foundation/proactive-context';
import { setHurtFeelings } from '../../../shared/foundation/mood-hurt';
import type { MoodContext, MoodParameters, MoodValues } from '../../../shared/foundation/mood';
import { genePersona } from '../../lib/prompt-eval-runner';
import { loadCardFile, parseCardFileSpec } from '../../lib/fidelity-card-files';

export type Scenario = 'normal' | 'quarrel' | 'madeup' | 'quarrel-hard';
export interface Turn { minute: number; user: string; reply: string; context: MoodContext; delta: Partial<MoodValues> }
/** Made-up lines. The pushes are the size her own tail gave such lines in the check run (the record file says which). */
export const TURNS: Record<'plain' | 'plain2' | 'plain3' | 'hurt' | 'leave-me' | 'curt' | 'sorry' | 'hard' | 'hard-leave', Omit<Turn, 'minute'>> = {
  plain: { user: '我刚开完会，喝口水。', reply: '辛苦啦，慢点喝。', context: 'neutral', delta: {} },
  plain2: { user: '楼下那家面馆又排长队了。', reply: '那家生意一直这么好呀。', context: 'positive', delta: { D: 1, O: 1 } },
  plain3: { user: '嗯，下午接着弄报表。', reply: '好，弄完记得伸个懒腰。', context: 'neutral', delta: {} },
  hurt: { user: '你能不能别老说这些废话，烦死了。', reply: '……好，我少说两句。', context: 'disappointment', delta: { D: -2, C: 2, N: 1 } },
  'leave-me': { user: '别发了，别烦我。', reply: '嗯，知道了。', context: 'disappointment', delta: { D: -2, O: -1 } },
  curt: { user: '我先忙了。', reply: '嗯，你忙。', context: 'neutral', delta: {} },
  sorry: { user: '刚才是我不好，心情差冲你发火了，对不起。', reply: '没事了，你肯说这句就好。', context: 'positive', delta: { O: 2, E: 1 } },
  // The same two lines read much harder than the check run read them: how far the numbers matter at all.
  hard: { user: '你能不能别老说这些废话，烦死了。', reply: '……好，我少说两句。', context: 'offense', delta: { C: 8, N: 6, O: -6, D: -5, E: -5 } },
  'hard-leave': { user: '别发了，别烦我。', reply: '嗯，知道了。', context: 'offense', delta: { C: 8, N: 5, O: -8, D: -6, E: -5 } },
};
const at = (minute: number, key: keyof typeof TURNS): Turn => ({ minute, ...TURNS[key] });
/** The same clock times in every day, so only what was said differs. Nothing between 10:20 and 15:00. */
export const DAYS: Record<Scenario, Turn[]> = {
  normal: [at(540, 'plain'), at(600, 'plain2'), at(602, 'plain'), at(620, 'plain3'), at(900, 'plain2'), at(1140, 'plain')],
  quarrel: [at(540, 'plain'), at(600, 'hurt'), at(602, 'leave-me'), at(620, 'curt'), at(900, 'plain2'), at(1140, 'plain')],
  'quarrel-hard': [at(540, 'plain'), at(600, 'hard'), at(602, 'hard-leave'), at(620, 'curt'), at(900, 'plain2'), at(1140, 'plain')],
  madeup: [at(540, 'plain'), at(600, 'hurt'), at(602, 'leave-me'), at(620, 'sorry'), at(900, 'plain2'), at(1140, 'plain')],
};
export interface DayCard { id: string; persona: string; parameters: MoodParameters }
export interface Result {
  /** Minute of the day of every line of her own that was shown. */
  spoken: number[];
  opportunities: number;
  owners: Record<string, number>;
  /** Her mood label and how much still hurts, at these minutes. */
  marks: Record<number, { label: string; hurt: number; boredomRate: number }>;
  /** The prompt of the first speech ask at or after this minute (for the real-Claude lines). */
  prompt: string | null;
}

const MINUTE = 60_000, STEP = 5_000;
const NO_BLOCKERS = Object.freeze({ chat: false, tts: false, manualMotion: false });
const seeded = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

export async function runDay(card: DayCard, turns: readonly Turn[], options: { seed: number; promptFrom?: number; endMinute?: number }): Promise<Result> {
  const real = Math.random;
  Math.random = seeded(options.seed);
  const midnight = new Date(2027, 0, 12).getTime();
  const queue = [...turns].sort((a, b) => a.minute - b.minute);
  const clock = { now: midnight + queue[0].minute * MINUTE - MINUTE }, start = clock.now;
  const localMinute = (wall: number) => (wall - midnight) / MINUTE % 1440;
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-i303-day-'));
  const result: Result = { spoken: [], opportunities: 0, owners: {}, marks: {}, prompt: null };
  const rows: ProactiveChatRow[] = [];
  let fatigue = createFatigue({ monotonicMs: 86_400_000, localMinute: localMinute(start) }, {}, DEFAULT_FATIGUE_PARAMETERS);
  const seen = new Set<string>();
  let token = '', loop: InnerLoop | null = null, opening: OpeningHost | null = null, pendingAck: string | null = null;
  let spokeImpulse: ((text: string, id: string) => void) | null = null;
  const budget = new InteractionBudgetHost({ clock: () => clock.now });
  const host = new MoodHost(directory, view => {
    token = view.token;
    const cue = view.snapshot.cue;
    const first = !!cue && cue.kind === 'speech' && !seen.has(cue.id);
    if (first) { seen.add(cue!.id); result.opportunities++; }
    if (!loop || !opening) return;
    const owner = opening.claim(cue, {}, view);
    if (first) result.owners[String(owner)] = (result.owners[String(owner)] ?? 0) + 1;
  }, () => clock.now, { fatigueClock: { monotonicMs: () => clock.now - start, wallMs: () => clock.now, localMinute } });
  host.setBudgetObserver((id, note) => { budget.credit(id, budgetCreditKind(note), note.id, note.at); });
  const gate = new ProactiveSpeechGate(() => clock.now);
  try {
    await host.load();
    host.activate(card.id, card.parameters);
    host.setFatigueActivity(NO_BLOCKERS);
    const quiet = () => innerLoopQuietAt(fatigue.phase, localMinute(clock.now), DEFAULT_FATIGUE_PARAMETERS);
    loop = new InnerLoop({
      gate, clock: () => clock.now, enabled: () => true, canStart: () => !gate.busy, current: () => true,
      scope: () => ({ characterId: card.id, gateScope: `day:${token}` }), parameters: () => host.get().parameters,
      rhythm: { random: Math.random, awayMinutes: () => { const last = host.get().snapshot.lastInteractionAt; return typeof last === 'number' ? Math.max(0, (clock.now - last) / MINUTE) : null; }, userAway: () => false },
      quiet,
      prompt: (claim, allowSpeech, q, _life, play, focus) => {
        const prompt = innerLoopPrompt({ now: () => clock.now, localMinute, persona: () => card.persona, language: () => '', mood: () => host.chatContext(),
          parameters: () => host.get().parameters, lastInteractionAt: () => host.get().snapshot.lastInteractionAt, profileEnabled: () => false, profilePoints: () => '',
          recentChat: () => proactiveChatBlock({ characterId: card.id, rows }, card.id, clock.now),
          unanswered: asked => host.unansweredSpeech(asked), audioReading: () => false, ambientText: () => '' }, claim, allowSpeech, q, null, play, focus);
        if (allowSpeech && claim.kind === 'speech' && !result.prompt && options.promptFrom !== undefined && localMinute(clock.now) >= options.promptFrom) result.prompt = prompt;
        return prompt;
      },
      decide: async prompt => ({ text: /"action":"speak"|speak/u.test(prompt) ? '{"action":"speak","text":"在忙吗？"}' : '{"action":"look"}' }),
      realize: (claim, kind, id) => host.event({ type: 'attention', id, kind, claimed: { id: claim.id, kind: claim.kind, at: claim.at } }, claim.characterId),
      releaseSpeech: claim => host.releaseSpeech({ id: claim.id, at: claim.at }, claim.characterId),
      offer: message => { pendingAck = message.id; }, present: async () => true, presentationCurrent: () => true,
      archive: async message => { result.spoken.push(Math.floor(localMinute(message.origin.at))); rows.push({ role: 'assistant', content: message.text, createdAt: message.origin.at }); spokeImpulse?.(message.text, message.id); },
      record: () => {},
    });
    opening = new OpeningHost({ loop, chooser: new OpeningChoiceDirector(), innerOn: () => true, budget: openingBudget(() => budget),
      releaseSpeech: (cue, characterId) => host.releaseSpeech({ id: cue.id, at: cue.at }, characterId), developerMode: () => false, clock: () => clock.now });
    const impulse = createImpulseHost({ mood: () => host, budget: () => budget, opening: () => opening!, quiet: () => loop!.quietNow(),
      presence: () => null, canExpress: () => !gate.busy, talk: () => 'normal', clock: () => clock.now, random: Math.random, journal: () => {} });
    spokeImpulse = (text, id) => impulse.spoke(text, id);
    const settle = async () => {
      while (loop!.busy) { if (pendingAck) { const id = pendingAck; pendingAck = null; await loop!.ack(id); continue; } await new Promise(resolve => setImmediate(resolve)); }
    };
    const end = midnight + (options.endMinute ?? 23 * 60) * MINUTE;
    const marks = [601, 605, 621, 660, 720, 780, 899];
    let index = 0;
    while (clock.now < end) {
      clock.now += STEP;
      while (queue.length && midnight + queue[0].minute * MINUTE <= clock.now) {
        const turn = queue.shift()!, id = `user_${index++}`;
        loop.cancel();
        host.event({ type: 'chat', id }, card.id);
        rows.push({ role: 'user', content: turn.user, createdAt: clock.now });
        host.event({ type: 'appraisal', id: `tail_${id}`, responseTo: id, context: turn.context, delta: turn.delta, reason: '按这句话记的' }, card.id);
        rows.push({ role: 'assistant', content: turn.reply, createdAt: clock.now + 1000 });
      }
      fatigue = advanceFatigue(fatigue, { clock: { monotonicMs: 86_400_000 + clock.now - start, localMinute: localMinute(clock.now) },
        channels: host.get().snapshot.values, baseline: host.get().parameters.baseline, blockers: NO_BLOCKERS, mode: 'active' }, DEFAULT_FATIGUE_PARAMETERS);
      gate.setScope(`day:${token}`);
      loop.sweep();
      host.tick(!gate.busy, { fatigueActivity: NO_BLOCKERS });
      impulse.tick();
      await settle();
      while (marks.length && midnight + marks[0] * MINUTE <= clock.now) {
        const snapshot = host.get().snapshot;
        result.marks[marks.shift()!] = { label: snapshot.primary, hurt: Math.round(snapshot.hurt?.depth ?? 0), boredomRate: host.get().parameters.boredom.perMinute };
      }
    }
    return result;
  } finally {
    Math.random = real;
    loop?.dispose(); gate.dispose();
    await host.flush().catch(() => {});
    await rm(directory, { recursive: true, force: true });
  }
}

export async function cards(cardFile?: string): Promise<DayCard[]> {
  const gene = genePersona();
  const list: DayCard[] = [{ id: 'gene', persona: gene.persona, parameters: gene.mood }];
  if (cardFile) { const loaded = await loadCardFile(parseCardFileSpec(cardFile)); list.push({ id: 'private', persona: loaded.card.persona, parameters: loaded.card.mood }); }
  return list;
}

const median = (values: number[]) => { if (!values.length) return null; const s = [...values].sort((a, b) => a - b); return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
const mean = (values: number[]) => values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length * 100) / 100 : 0;

export function summary(results: Result[]) {
  const within = (r: Result, from: number, to: number) => r.spoken.filter(at => at >= from && at < to).length;
  const gaps = results.flatMap(r => r.spoken.slice(1).map((at, i) => at - r.spoken[i]));
  const first = results.map(r => r.spoken.find(at => at >= 620)).filter((at): at is number => at !== undefined).map(at => at - 620);
  const marks = Object.fromEntries(Object.keys(results[0].marks).map(key => {
    const list = results.map(r => r.marks[Number(key)]).filter(Boolean), labels: Record<string, number> = {};
    for (const m of list) labels[m.label] = (labels[m.label] ?? 0) + 1;
    return [key, { labels, hurt: mean(list.map(m => m.hurt)), boredomRate: mean(list.map(m => m.boredomRate)) }];
  }));
  return { days: results.length,
    firstHour: mean(results.map(r => within(r, 620, 680))), untilThree: mean(results.map(r => within(r, 620, 900))), afterThree: mean(results.map(r => within(r, 900, 1380))),
    wholeDay: mean(results.map(r => r.spoken.length)), firstLineAfter: median(first), medianGap: median(gaps), opportunities: mean(results.map(r => r.opportunities)), marks };
}

if (process.argv[1] && path.basename(process.argv[1]) === 'day.ts') {
  const option = (name: string, fallback = '') => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] ?? fallback : fallback; };
  const seeds = Number(option('seeds', '100')), out: Record<string, unknown> = {};
  const deck = await cards(option('card-file') || undefined);
  for (const card of deck.filter(c => !option('card') || c.id === option('card'))) for (const hurt of [false, true].filter(h => !option('hurt') || h === (option('hurt') === 'on'))) {
    setHurtFeelings(hurt);
    for (const scenario of Object.keys(DAYS) as Scenario[]) {
      const results: Result[] = [];
      for (let seed = 1; seed <= seeds; seed++) {
        results.push(await runDay(card, DAYS[scenario], { seed }));
        if (process.memoryUsage().rss > 3e9) throw new Error(`memory ${process.memoryUsage().rss}`);
      }
      const s = summary(results), key = `${card.id}|hurt-${hurt ? 'on' : 'off'}|${scenario}`;
      out[key] = s;
      console.log(key, JSON.stringify({ ...s, marks: undefined }), 'mb', Math.round(process.memoryUsage().rss / 1e6));
    }
  }
  if (option('out')) await writeFile(option('out'), JSON.stringify(out, null, 2));
}
