// deep edition: the DeepSeek Harness block on the in-process stand-in (scripts/editions/deep/fake-dsh.mjs): a fake `dsh` on three
// streams, started by the resident through a test spawner, in a throw-away folder. Nothing reaches DeepSeek or the user's Harness.
import { EventEmitter } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { HarnessResident, type HarnessProcess } from '../../electron/brain/chat-slot/deepseek-harness/resident';
import { createHarnessChatSlot } from '../../electron/brain/chat-slot/deepseek-harness/slot';
import type { ChatLine, ChatSlot, ChatTurnInput, ChatTurnSink } from '../../electron/brain/chat-slot/contract';
import { startFakeHarness } from '../../scripts/editions/deep/fake-dsh.mjs';
import type { ChatScene, ChatSlotUnderTest } from './chat-slot-contract';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const HARNESS_RESOURCES = path.join(ROOT, 'scripts', 'editions', 'deep', 'harness');
/** A made-up install place (never a real user's folder). */
export const FAKE_DSH = 'D:\\homes\\one\\DeepSeek Harness\\dsh.cmd';

export interface FakeHarness { records: Record<string, unknown>[]; release(): void; process: HarnessProcess & { killed: boolean } }
export interface HarnessWorldOptions {
  /** The fake's modes (FAKE_DSH_*). */
  fake?: Record<string, string>;
  /** The user's environment the resident starts from. */
  base?: NodeJS.ProcessEnv;
  program?: string | null;
  firstResponseMs?: number;
  cancelGraceMs?: number;
  sweepAgainMs?: number;
  /** The fake exits before it answers initialize (a Harness that cannot start). */
  failStart?: boolean;
  /** A folder to use as the app's Harness folder (made here when not given). */
  home?: string;
}

/** A fake child process whose other end is the stand-in. */
function fakeProcess(env: NodeJS.ProcessEnv, argv: readonly string[], cwd: string, failStart = false): { process: HarnessProcess & { killed: boolean }; control: ReturnType<typeof startFakeHarness> } {
  const stdin = new PassThrough(), stdout = new PassThrough(), stderr = new PassThrough();
  const events = new EventEmitter();
  let exited = false;
  const exit = (code: number | null) => { if (exited) return; exited = true; setImmediate(() => { stdout.end(); stderr.end(); events.emit('exit', code); }); };
  const child = {
    stdin, stdout, stderr, pid: 4242, killed: false,
    once(event: string, listener: (...args: any[]) => void) { events.once(event === 'close' ? 'exit' : event, listener); return child; },
    kill() { child.killed = true; exit(null); return true; },
  };
  // A Harness that cannot start: it reads nothing and answers nothing, it just exits.
  const control = failStart ? { records: [], release() {}, sessions: new Map() } : startFakeHarness({ stdin, stdout, stderr, env: env as Record<string, string>, argv: [...argv], cwd, exit });
  if (failStart) exit(1);
  return { process: child as unknown as HarnessProcess & { killed: boolean }, control };
}

export async function harnessWorld(options: HarnessWorldOptions = {}) {
  const home = options.home ?? await mkdtemp(path.join(tmpdir(), 'sh-deep-harness-'));
  const fakes: FakeHarness[] = [];
  const spawned: { program: string; args: readonly string[]; cwd: string; env: NodeJS.ProcessEnv }[] = [];
  /** The tree checks before each start (`--dump-config`): answered by the fake (FAKE_DSH_TREE), kept apart from the chat processes. */
  const dumps: { program: string; args: readonly string[]; cwd: string; env: NodeJS.ProcessEnv; records: Record<string, unknown>[] }[] = [];
  const resident = new HarnessResident({
    findProgram: async () => options.program === undefined ? FAKE_DSH : options.program,
    homeRoot: () => home,
    resources: () => HARNESS_RESOURCES,
    environment: () => ({ PATH: 'D:\\tools', ...(options.base ?? {}) }),
    spawn: (program, args, spawn) => {
      if (args.includes('--dump-config')) {
        const made = fakeProcess({ ...spawn.env, ...(options.fake ?? {}) }, args, spawn.cwd);
        dumps.push({ program, args, cwd: spawn.cwd, env: spawn.env, records: made.control.records });
        return made.process;
      }
      spawned.push({ program, args, cwd: spawn.cwd, env: spawn.env });
      // FAKE_DSH_PROCESS: which process this is (1, 2, ...), for a scene that acts only in the first.
      const made = fakeProcess({ ...spawn.env, FAKE_DSH_PROCESS: String(fakes.length + 1), ...(options.fake ?? {}) }, args, spawn.cwd, options.failStart);
      fakes.push({ records: made.control.records, release: made.control.release, process: made.process });
      return made.process;
    },
    killTree: child => { child.kill(); },
    cancelGraceMs: options.cancelGraceMs ?? 300,
    sweepAgainMs: options.sweepAgainMs,
    startTimeoutMs: 5_000,
  });
  const slot = createHarnessChatSlot(resident, { firstResponseMs: options.firstResponseMs });
  return {
    home, resident, slot, fakes, spawned, dumps,
    /** Every request the fakes received, in order. */
    requests: () => fakes.flatMap(fake => fake.records.filter(entry => entry.type === 'request')) as { method: string; params: Record<string, unknown> }[],
    prompts: () => fakes.flatMap(fake => fake.records.filter(entry => entry.type === 'prompt')) as { sessionId: string; scene: string; prompt: { type: string; text?: string }[] }[],
    async dispose() { resident.dispose(); await new Promise(resolve => setTimeout(resolve, 20)); await rm(home, { recursive: true, force: true }).catch(() => {}); },
  };
}

export const sceneText = (scene: string) => `场景:${scene}`;

/**
 * The contract world. One scene cannot happen in this block by construction: it always reports what the shipped patch leaves on before
 * a turn, so "no start report" is acted out by the wrapper itself (without the fake), and the board's own check for it still runs.
 * Every other scene goes through the real block, the real resident and the fake Harness.
 */
export async function deepHarnessChatWorld(): Promise<ChatSlotUnderTest> {
  const world = await harnessWorld();
  const slot: ChatSlot = {
    ...world.slot,
    async open(options) {
      const line = await world.slot.open(options);
      return {
        get alive() { return line.alive; },
        stopTurn: () => line.stopTurn(),
        close: () => line.close(),
        send(input: ChatTurnInput, sink: ChatTurnSink, signal: AbortSignal) {
          if (input.text === sceneText('no-start-report')) { sink.delta('没报就说'); sink.end({ ok: true, output: '没报就说', stopped: false }); return; }
          line.send(input, sink, signal);
        },
      } satisfies ChatLine;
    },
  };
  return { slot, input: (scene: ChatScene) => ({ text: sceneText(scene) }), release: () => world.fakes.at(-1)?.release(), dispose: () => world.dispose() };
}
