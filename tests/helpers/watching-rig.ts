// The rig of the watching tests: the real ListenTogether host, a fake clock, a fake model and a fake now-playing report.
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ListenKindHost, type ListenKind } from '../../shared/senses/listen-kind';
import { ListenTogether } from '../../electron/senses/listen-together/host';
import type { MoodView } from '../../shared/mood/mood-runtime';

const MIN = 60_000;
export const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
export const NOTE = JSON.stringify({ what: '视频', gist: '灯塔守夜人在等一封信', mood: '有点静', points: ['信一直没来'], mention: true, hook: '你猜信里写了什么' });
export const LINES = '守夜人说今晚的风很大，信要是再不来，灯塔里的油就撑不到天亮了。'.repeat(5);

export async function rig(t: { after(fn: () => unknown): void }) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'watching-'));
  let clock = 1_000_000_000, revision = 0, title = '灯塔 第一部', app = 'chrome', status = 4, busy = false;
  const kinds = new ListenKindHost(), offers: string[] = [], prompts: string[] = [], newTitles: number[] = [];
  let answer: () => Promise<string> = async () => '{"comment":"停下来啦"}';
  let note: () => Promise<string> = async () => NOTE;
  const listen = new ListenTogether({ directory, kinds, characterId: () => 'card-a', listening: () => true, now: () => clock,
    quick: async () => note(), nowPlaying: { read: async () => JSON.stringify({ status, title, artist: '', app }) },
    ports: { newTitle: () => newTitles.push(clock) } });
  t.after(async () => { await listen.dispose(); await rm(directory, { recursive: true, force: true }); });
  const session = { owner: 1, sessionId: 's1', startedAt: 0, captureReadyAt: 0, mode: 'music' as const, scope: { characterId: 'card-a', providerScope: 'p' }, contextIdentity: 'c' };
  const gate = { get busy() { return busy; }, setScope() {}, tryAcquire: () => {
    if (busy) return null; busy = true; const controller = new AbortController();
    return { signal: controller.signal, commit: () => { if (controller.signal.aborted) return false; busy = false; return true; }, cancel: () => { controller.abort(); busy = false; } };
  } };
  const comments = listen.comments({ gate, currentSession: () => session, canComment: () => true, persona: () => '合成角色', moodText: () => '平静',
    generate: async (prompt: string) => { prompts.push(prompt); return answer(); }, offer: (offer: { id: string }) => offers.push(offer.id), random: () => 0 } as never,
  { clear() {}, noteTranscript() {}, nextSourceObservation: () => undefined, interrupt() {}, observe() {}, awaitingPresentation: () => null, acknowledge: async () => null, acceptUserTurn: async () => {} },
  () => ({ primary: 'happy' }));
  const step = async (ms: number) => { for (let at = 0; at < ms; at += 1000) { clock += 1000; if (at % 8000 === 0) await listen.playing!.poll(); listen.core.tick(); } await flush(); };
  const kind = async (value: ListenKind) => { kinds.set({ kind: value, confidence: 0.9, since: clock, revision: ++revision }); await listen.playing!.poll(); listen.core.tick(); await flush(); };
  const hear = (text: string) => listen.core.accept({ at: clock - 5000, end: clock, text, language: 'zh' });
  const cue = (): MoodView => ({ token: 't', snapshot: { cue: { id: 'cue-1', kind: 'speech', source: comments.nextSourceObservation()!, until: clock + 30_000 } } }) as unknown as MoodView;
  /** A film for two minutes, then the pause key until her pause point. */
  const paused = async () => { await kind('show'); hear(LINES); await step(2 * MIN); status = 5; await kind('quiet'); await step(32_000); };
  const resumed = async () => { status = 4; await kind('show'); await step(1000); };
  return { directory, listen, comments, offers, prompts, newTitles, step, kind, hear, cue, paused, resumed,
    now: () => clock, status: (next: number) => { status = next; }, note: (value: () => Promise<string>) => { note = value; }, play: (next: string, player = app) => { title = next; app = player; }, say: (value: () => Promise<string>) => { answer = value; },
    segments: () => listen.core.segmentsFor('card-a') };
}

