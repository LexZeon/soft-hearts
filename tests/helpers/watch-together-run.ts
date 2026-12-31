// One made-up show, played through the real listen core, watch session and perception line with a fake clock and fake small-model answers.
// Nothing real is seen, heard or asked. The tests and the page for the user read the same run.
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ListenTogether } from '../../electron/senses/listen-together/host';
import { WatchTogether } from '../../electron/senses/watch-notes/wiring';
import { createWatchBeside } from '../../electron/wiring/watch-together-wiring';
import { WatchSession } from '../../electron/senses/watch-notes/session';
import { setWatchTogetherOn } from '../../shared/behaviors/watch-together/knobs';
import { perceptionTurnLine, perceptionTurnState } from '../../shared/brain/perception-rule';
import { ListenKindHost } from '../../shared/senses/listen-kind';
import type { HerMoodSource } from '../../shared/mood/reading';
import { textFirstTurn } from '../../electron/brain/text-first-turn';

const SEC = 1_000, MIN = 60_000, BASE = { D: 50, O: 50, E: 50, N: 50, C: 50 };
export const LINES = ['师傅，这块表还走吗', '走是走，就是每天慢三分钟', '那三分钟去哪儿了', '你爷爷当年也这么问我', '他说，慢下来的都是舍不得的'];
export const PICTURES = ['傍晚的小镇街口，一个背书包的男孩推开钟表铺的门', '昏黄的灯下，白发的老人低头拆一块旧怀表，男孩趴在柜台边看', '怀表后盖的特写，里面刻着一行小字，老人的手停住了'];
export const SUMMARY = '男孩拿着爷爷留下的怀表来修，老人认出这块表是自己年轻时送出去的';

export interface RunMood { values?: Partial<typeof BASE>; baseline?: Partial<typeof BASE>; A?: number; B?: number; asleep?: boolean }
export const moodView = (mood: RunMood = {}): HerMoodSource => ({ snapshot: { values: { ...BASE, ...mood.baseline, ...mood.values }, boredom: mood.B ?? 0, longing: 0 },
  parameters: { baseline: { ...BASE, ...mood.baseline }, evidence: { level: 1 } }, fatigue: { A: mood.A ?? 0.2, sleeping: mood.asleep === true }, expressions: true });

export async function watchRun(options: { on: boolean; mood?: RunMood; screen?: boolean; recall?: string }) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-watch-beside-'));
  let clock = 2_000_000_000_000, revision = 0, picture = 0, described = 0, listening = true, screen = options.screen !== false, word = 'calm', character = 'gene';
  const notes: string[] = [], prompts: string[] = [], waiting: ((text: string) => void)[] = [];
  const summaries: ((text: string) => void)[] = [], summarySignals: AbortSignal[] = [];
  let mood = moodView(options.mood), hold = false, holdSummaries = false;
  setWatchTogetherOn(options.on);
  const beside = createWatchBeside({ mood: () => mood, note: kind => { notes.push(kind); }, characterId: () => character, entries: id => session.scene(id), now: () => clock });
  const conditions = () => { const on = screen && listening; if (on) beside.tick(); return { screen, watch: on }; };
  const watch = new WatchTogether({ directory, now: () => clock, characterId: () => character, conditions, capture: async () => null, prepare: () => null, readListenNote: () => null, beside: beside.port });
  // The same session with the model calls answered here (WatchTogether's own go to the brain).
  const session = new WatchSession({ now: () => clock, characterId: () => character, conditions, capture: async () => `data:${picture}`,
    prepare: () => ({ thumb: new Uint8Array(576).fill((picture * 90) % 256), picture: 'data:image/jpeg;base64,AA' }), summarize: async (prompt, _system, signal) => { prompts.push(prompt); summarySignals.push(signal); const answer = JSON.stringify({ summary: SUMMARY, keywords: [] }); return holdSummaries ? new Promise<string>(resolve => { summaries.push(() => resolve(answer)); }) : answer; },
    describe: async () => { described++; const answer = JSON.stringify({ description: PICTURES[picture % PICTURES.length], keywords: [], watch: word }); return hold ? new Promise<string>(resolve => { waiting.push(() => resolve(answer)); }) : answer; },
    notes: watch.notes, screenshots: watch.screenshots, keptWords: () => listen.core.keptWords(), interest: kind => beside.interest(kind) });
  (watch as unknown as { session: WatchSession }).session = session;
  const kinds = new ListenKindHost();
  const listen = new ListenTogether({ directory, kinds, characterId: () => character, listening: () => listening, quick: async () => '', now: () => clock, nowPlaying: false, budgeted: true, ports: { ...watch.listenPorts(), ...(options.recall ? { recall: () => ({ text: options.recall!, still: () => true }) } : {}) } });
  const tick = async (seconds: number) => { for (let i = 0; i < seconds; i++) { clock += SEC; listen.core.tick(); await session.tick(); } if (!holdSummaries) await session.settled().catch(() => undefined); else for (let i = 0; i < 200 && !summaries.length && (session as unknown as { summing: unknown }).summing; i++) await new Promise(resolve => setTimeout(resolve, 5)); };
  const say = (text: string, startedMsAgo = 3 * SEC) => { listen.core.accept({ at: clock - startedMsAgo, end: clock, text, language: 'zh' }); };
  const kind = (value: 'show' | 'music' | 'talk' | 'quiet' | 'unsure', since = clock) => { kinds.set({ kind: value, confidence: 0.9, since, revision: ++revision }); listen.core.tick(); };
  /** What she reads on this turn: the block, then her perception line (as brain-chat-wiring.ts joins them). */
  const turn = (text: string, small = false) => {
    const ask = listen.askTurn(text, 'c', screen), attachments = small ? [{ source: 'screen' }] : [], sight = session.sight(character);
    const first = textFirstTurn({ textFirst: true, watching: screen && listening, screenHeld: false, sight, now: clock, frames: { screenVia: () => null, cameraVia: () => null }, cameraOn: false, cameraHeld: false, selfSeen: '', beside: ask.beside });
    const glance = small ? { ...first.glance, watch: undefined, screenSmall: true } : first.glance;
    const state = perceptionTurnState({ screenSharing: screen, cameraSharing: false }, attachments, text, glance);
    return { ask, block: ask.block, line: perceptionTurnLine(state, { hearing: { source: 'system-audio', kind: 'show', transcript: ask.block.includes('<external-audio-data>'), stage: { music: 'still' } }, contacts: [] } as never) };
  };
  return { summarySignals, listen, session, watch, beside, notes, prompts, tick, say, kind, turn, now: () => clock, described: () => described, SEC, MIN,
    /** The show: about five minutes; the last picture stands for `still` seconds. */
    async play(still = 20) {
      kind('show');
      for (let i = 0; i < 6; i++) { picture = i % 2; say(LINES[i % 3]!); await tick(40); }
      picture = 2; say(LINES[3]!); await tick(12); say(LINES[4]!); await tick(still);
    },
    show(index: number, liveliness = 'calm') { picture = index; word = liveliness; }, holdAnswers(value: boolean) { hold = value; }, holdSummaries(value: boolean) { holdSummaries = value; }, answerSummaries() { for (const go of summaries.splice(0)) go(''); }, summariesWaiting: () => summaries.length, answerAll() { for (const go of waiting.splice(0)) go(''); },
    mood(next: RunMood) { mood = moodView(next); }, listening(value: boolean) { listening = value; }, screen(value: boolean) { screen = value; }, as(id: string) { character = id; },
    async end() { setWatchTogetherOn(null); await listen.dispose(); await watch.dispose(); session.dispose(); await rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }).catch(() => undefined); } };
}
