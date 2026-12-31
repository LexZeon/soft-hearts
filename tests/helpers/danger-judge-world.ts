// 求助卡后台那层判断的真接线（electron/wiring/mood-wiring.ts 的 wireMood、createReactions、createSafety），钟和 Claude 是假的。用它的测试：danger-judge-alone、two-nets、two-nets-reread、two-nets-call。
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'esbuild';
import * as reactionsWiring from '../../electron/mood/reactions/wiring';
import type { ReactionWarmPort, ReactionsWiring } from '../../electron/mood/reactions/wiring';
import { createSafety, type SafetyWiring } from '../../electron/safety/wiring';
import { DEFAULT_MOOD_PARAMETERS } from '../../shared/foundation/mood';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const SECOND = 1_000;
export const flush = async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); };

export class Clock {
  now = new Date(2026, 11, 26, 22, 0, 0).getTime(); private timers: { at: number; fn: () => void; id: number }[] = []; private next = 0;
  readonly api = { set: (fn: () => void, ms: number) => { const id = ++this.next; this.timers.push({ at: this.now + Math.max(0, ms), fn, id }); return id; },
    clear: (id: unknown) => { this.timers = this.timers.filter(t => t.id !== id); } };
  async advance(ms: number): Promise<void> {
    const end = this.now + ms;
    for (;;) {
      await flush();
      this.timers.sort((a, b) => a.at - b.at || a.id - b.id);
      const due = this.timers[0];
      if (!due || due.at > end) break;
      this.timers.shift(); this.now = Math.max(this.now, due.at); due.fn();
    }
    this.now = end;
    await flush();
  }
}

/** Anything the wiring imports and this test does not look at. */
const anything: any = new Proxy(function () { /* nothing */ }, { get: (_t, key) => key === Symbol.toPrimitive ? () => '' : key === 'then' ? undefined : anything, apply: () => anything, construct: () => anything, set: () => true });

/** electron/wiring/mood-wiring.ts itself, with the reactions' real wiring (`extra`: the clock, the fake Claude) and stand-ins for the other parts. */
function moodWiring(available: () => boolean, extra: Partial<ReactionsWiring>): Record<string, any> {
  const file = path.join(ROOT, 'electron/wiring/mood-wiring.ts'), here = createRequire(file), module = { exports: {} as Record<string, any> };
  const code = transformSync(fs.readFileSync(file, 'utf8'), { loader: 'ts', format: 'cjs', target: 'es2022' }).code;
  new Function('module', 'exports', 'require', code)(module, module.exports, (name: string) => {
    if (name === '../mood/reactions/wiring') return { ...reactionsWiring, createReactions: (given: ReactionsWiring) => reactionsWiring.createReactions({ ...given, ...extra }) };
    if (name === '../brain') return { chatAvailability: { isAvailable: available } };
    return name.startsWith('node:') ? here(name) : anything;
  });
  return module.exports;
}

export const PLAIN = '{"event":"none","reactions":[],"delta":{},"confidence":0.9,"danger":"none"}';
export const CLEAR = '{"event":"none","reactions":[],"delta":{},"confidence":0.9,"danger":"clear"}';
export const PRAISE = '{"event":"praise","reactions":[{"id":"blush","level":"mid"}],"delta":{"O":3},"confidence":0.9,"danger":"clear"}';
export interface Asked { prompt: string; signal: AbortSignal; at: number; answer(raw: string): Promise<void>; fail(): Promise<void> }

export function world(options: { warm?: (clock: Clock) => ReactionWarmPort; inCall?: () => boolean; /** 单独起进程的那种问，换成别的来答。 */ ask?: NonNullable<ReactionsWiring['ask']>; /** 反应接线的别的部分，盖过下面的。 */ reactions?: (clock: Clock) => Partial<ReactionsWiring>; /** I-313：她自己急不急。 */ onHer?: SafetyWiring['onHer'] } = {}) {
  const clock = new Clock(), asked: Asked[] = [], cards: number[] = [], lifts: unknown[] = [], blushes: string[] = [], cues: unknown[] = [];
  const is = { shown: true, minimized: false, unbound: false, phase: 'awake', expressions: true, test: false, available: true, characterId: 'one', /** 第二问（shared/safety/more-field.ts）马上得到的答案；函数：看着提示词答；null：测试自己答（`second`）。 */ second: '{"kinds":[]}' as string | ((prompt: string) => string) | null, /** 眼前这位最近说的一句。 */ herLine: null as { text: string; at: number } | null };
  let takeBack = () => {};
  const safety = createSafety({ region: () => 'CN', guess: () => 'CN', broadcast: view => { if (view.open) cards.push(clock.now); }, clock: () => clock.now, timers: clock.api, inCall: options.inCall, onHer: options.onHer, onPressing: () => { takeBack(); } });
  const view = () => ({ characterId: is.characterId, expressions: is.expressions, parameters: DEFAULT_MOOD_PARAMETERS,
    snapshot: { primary: 'calm', values: { D: 50, O: 50, E: 50, N: 50, C: 50 }, phase: 'idle', intensity: DEFAULT_MOOD_PARAMETERS.intensity, blush: null, boredom: 0, longing: 0 }, fatigue: { phase: is.phase } });
  const mood = { get: view, isTestMoodActive: () => is.test, setReactionPort: () => {}, reactionBlush: (_c: string, id: string) => { blushes.push(id); return { done: true }; }, lift: (lift: unknown) => { lifts.push(lift); } };
  const second: Asked[] = [];
  const ask = (prompt: string, _system: string, signal: AbortSignal) => new Promise<string>((resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
    const more = prompt.startsWith('【再看一眼】'); if (more && is.second !== null) resolve(typeof is.second === 'string' ? is.second : is.second(prompt));
    (more ? second : asked).push({ prompt, signal, at: clock.now, answer: async raw => { resolve(raw); await flush(); }, fail: async () => { reject(new Error('failed')); await flush(); } });
  });
  const wiring = moodWiring(() => is.available, { ...(options.warm ? { warm: options.warm(clock) } : {}), ask: options.ask ?? ask, senses: undefined, recentChat: () => '', herLine: () => is.herLine, directory: () => null, host: { clock: () => clock.now, timers: clock.api, random: () => 0.5, localDate: () => 'day' }, ...options.reactions?.(clock) });
  const window = { isDestroyed: () => false, isVisible: () => is.shown && !is.unbound, isMinimized: () => is.minimized, webContents: { id: 7, send: (_channel: string, cue: unknown) => { cues.push(cue); } } };
  // no-pet-ok: pet is the companion window's existing field in needs
  const needs = new Proxy({ store: null, pet: window, companion: { mood }, safety, pending: new Map(), characterCards: { getActive: () => ({ personality: '', description: '' }) },
    chatActions: null, SPEAK_ONLY_ON: false, appJournal: { record: () => {} }, herOnScreen: () => (is.shown && !is.minimized) || is.unbound }, { get: (target, key) => key in target ? (target as any)[key] : anything });
  wiring.wireMood(needs);
  const app = wiring.reactions as ReturnType<typeof reactionsWiring.createReactions>;
  /** A message as the app takes it: the background judge hears it, and what the app reads by itself is noted. */
  const say = (id: string, text = '今天在公司楼下买了一杯豆浆') => { app.userTurn(id, text); safety.chat.read(id, text); };
  return { clock, asked, second, cards, lifts, blushes, cues, is, safety, app, say, wiring, /** 有危险、让人担心的那一刻，谁要收回递出去的卡。 */ takesBack: (run: () => void) => { takeBack = run; } };
}
export type World = ReturnType<typeof world>;

/** 待命进程在：一次一句，由测试来答。 */
export function ready(state: { ready: boolean } = { ready: true }, inCall?: () => boolean, onHer?: SafetyWiring['onHer']) {
  const asked: Asked[] = [];
  const w = world({ inCall, onHer, warm: clock => ({ get ready() { return state.ready; }, get alive() { return state.ready; }, want: () => {}, stop: () => {}, dispose: () => {},
    ask: (prompt: string, signal: AbortSignal) => new Promise<string>((resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
      asked.push({ prompt, signal, at: clock.now, answer: async raw => { resolve(raw); await flush(); }, fail: async () => { reject(new Error('failed')); await flush(); } });
    }) }) as ReactionWarmPort });
  const ends: [string, unknown][] = [], promised: string[] = [], port = w.safety.reactionPort, answer = port.answer, expect = port.expect!;
  port.expect = (id, text, characterId) => { promised.push(id); expect(id, text, characterId); };
  port.answer = (id, level) => { ends.push([id, level]); answer(id, level); };
  return { ...w, warmAsked: asked, ends, promised };
}
