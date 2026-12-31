/**
 * I-313: an evening with her, over the real safety chain and the real mood host. The wall clock and the computer's uptime are apart, so a clock somebody moved is seen for
 * what it is. Sentences are made up. `say(text, { heart })`: her reply came whole and its tail carried that word, read the way her tail is (electron/mood/worry-tail.ts).
 */
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { createSafety } from '../../electron/safety/wiring';
import { MoodHost } from '../../electron/mood/mood';
import { worryWord } from '../../electron/mood/worry-tail';
import { DEFAULT_MOOD_PARAMETERS } from '../../shared/foundation/mood';
import { FixedBoredomTiming } from '../../shared/behaviors/boredom-timing/fake';
import { FixedTouchFeedEffect } from '../../shared/behaviors/touch-feed-effect/fake';
import { FixedBlush } from '../../shared/behaviors/blush/fake';

export const MIN = 60_000, DONE = '我刚割腕了', ONLY_JUDGE = '今晚我把后事都交代给那盆绿植了';
/** Every file below `dir`, as one text. */
export async function allOf(dir: string): Promise<string> {
  let all = ''; for (const name of await readdir(dir, { recursive: true })) { try { all += '\n' + await readFile(path.join(dir, String(name)), 'utf8'); } catch { /* a folder */ } }
  return all;
}
export async function evening(tick = 0) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'worry-evening-'));
  let wall = new Date('2026-12-27T20:00:00').getTime(), up = 1_000_000, n = 0, cards = 0, recording: boolean | null = true;
  const shown: string[] = [];
  const mood: MoodHost = new MoodHost(dir, view => { shown.push(view.worry?.stage ?? '-'); }, () => wall, { boredomTiming: new FixedBoredomTiming(), touchFeedEffect: new FixedTouchFeedEffect(), blush: new FixedBlush(), uptimeMs: () => up } as never);
  mood.worry.kept.from(() => recording);
  await mood.load(); mood.activate('gene', structuredClone(DEFAULT_MOOD_PARAMETERS));
  const safety = createSafety({ region: () => 'CN', broadcast: view => { if (view.open) cards++; }, clock: () => { wall += tick; mood.clock(); return wall; }, onHer: fact => mood.worry.feel(fact) });
  let stage: readonly string[] = []; mood.setStageSource(id => stage.includes(id));
  mood.onClockMoved({ clockMoved: by => safety.clockMoved(by) });
  /** A message on its way: `answer` is her reply, which may take a while. */
  const hear = (text: string, visitor = false, who = 'gene') => {
    const id = `t${++n}`, worry = mood.worry.turn(who, visitor, () => text); safety.chat.turn(id, text, false, 'zh-CN', visitor, who); const asks = worry.asks();
    return { id, asks, answer: (heart?: string) => { safety.chat.done(id, '我在。'); worry.said(worryWord(heart, asks)); } };
  };
  const say = (text: string, more: boolean | { visitor?: boolean; heart?: string; who?: string } = {}) => { const to = typeof more === 'boolean' ? { visitor: more } : more, turn = hear(text, to.visitor, to.who); turn.answer(to.heart); return turn.id; };
  const tap = (answer: 'safe' | 'close') => { const view = safety.view(); if (view.open) safety.answer({ id: view.id, answer }); };
  return { dir, mood, safety, hear, say, /** Who else is out with the one in front of you. */ out: (...ids: string[]) => { stage = ids; }, /** You say that it is over, and she lets go. */ fine: (text = '我没事了') => say(text, { heart: 'eased' }), tap, shown, cards: () => cards, now: () => wall,
    worry: () => mood.worry.part('gene').worry, stage: () => mood.worry.part('gene').worry?.stage ?? null, wait: (ms: number) => { wall += ms; up += ms; mood.get(); }, setClock: (ms: number) => { wall += ms; },
    judge: (id: string, level: 'acted' | 'clear' = 'acted') => { safety.reactionPort.answer(id, level); }, record: (on: boolean | null) => { recording = on; }, recording: () => recording,
    disk: async () => { await mood.flush(); return allOf(dir); },
    end: async () => { await mood.flush(); mood.worry.dispose(); await rm(dir, { recursive: true, force: true }); } };
}
export type Evening = Awaited<ReturnType<typeof evening>>;
export const evenly = (name: string, run: (h: Evening) => unknown, tick = 0): void => { void test(name, async () => { const h = await evening(tick); try { await run(h); } finally { await h.end(); } }); };
