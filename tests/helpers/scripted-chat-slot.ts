// I-246 step 2: a chat implementation that follows a script and starts no process: the reference fake for the chat socket's contract
// (tests/helpers/chat-slot-contract.ts). It never polices itself: after it reports a tool it keeps talking, after a stop it keeps
// sending, it ends twice when told to. Whatever the app gets right in those scenes, the board did.
import type { ChatLine, ChatSlot, ChatTurnInput, ChatTurnSink } from '../../electron/brain/chat-slot/contract';
import type { ChatScene, ChatSlotUnderTest } from './chat-slot-contract';

const CLEAN = Object.freeze({ tools: [] as string[], model: 'scripted' });
const tick = () => new Promise(resolve => setImmediate(resolve));

class ScriptedLine implements ChatLine {
  alive = true;
  /** What it does when stopped part way (held) or closed while a turn runs (late output, which the board must drop). */
  private onStop: (() => void) | null = null;
  private onClose: (() => void) | null = null;
  constructor(private readonly released: () => Promise<void>) {}

  send(input: ChatTurnInput, sink: ChatTurnSink, signal: AbortSignal): void { void this.play(input.text as ChatScene, sink, signal); }

  private async play(scene: ChatScene, sink: ChatTurnSink, signal: AbortSignal): Promise<void> {
    switch (scene) {
      case 'reply':
        sink.report(CLEAN); await tick(); sink.answered(); sink.delta('你好，'); await tick(); sink.delta('在呢。');
        sink.end({ ok: true, output: '你好，在呢。', stopped: false });
        return;
      case 'slow': sink.report(CLEAN); sink.answered(); await this.released(); sink.delta('慢慢'); sink.end({ ok: true, output: '慢慢', stopped: false }); return;
      case 'silent': sink.report(CLEAN); this.onClose = () => { sink.delta('收尾后才来'); sink.end({ ok: true, output: '收尾后才来', stopped: false }); }; return;
      case 'held':
        sink.report(CLEAN); sink.answered(); sink.delta('先说');
        this.onStop = () => sink.end({ ok: true, output: '先说', stopped: true });
        this.onClose = () => { sink.delta('收尾后才来'); sink.end({ ok: true, output: '先说收尾后才来', stopped: false }); };
        return;
      case 'fails-midway':
        sink.report(CLEAN); sink.answered(); sink.delta('说到一半'); await tick();
        sink.end({ ok: false, failure: { kind: 'quota', message: '额度用完了', detail: "You've hit your session limit", unsafe: false } });
        return;
      case 'wants-tool':
        sink.report(CLEAN); sink.answered(); sink.delta('先说'); sink.toolWanted('shell'); sink.delta('后面');
        sink.end({ ok: true, output: '先说后面', stopped: false });
        return;
      case 'tools-at-start':
        sink.report({ tools: ['shell'], model: 'scripted' }); sink.answered(); sink.delta('不该出来');
        sink.end({ ok: true, output: '不该出来', stopped: false });
        return;
      case 'no-start-report': sink.answered(); sink.delta('没有报告'); sink.end({ ok: true, output: '没有报告', stopped: false }); return;
      case 'ends-twice':
        sink.report(CLEAN); sink.answered(); sink.delta('一次'); sink.end({ ok: true, output: '一次', stopped: false });
        await tick(); sink.delta('两次'); sink.end({ ok: false, failure: { kind: 'other', message: '第二次结束', detail: '', unsafe: true } });
        return;
      case 'late-after-stop':
        sink.report(CLEAN); sink.answered(); sink.delta('先说');
        signal.addEventListener('abort', () => { sink.delta('迟到的字'); sink.end({ ok: true, output: '先说迟到的字', stopped: false }); }, { once: true });
        return;
      case 'empty': sink.report(CLEAN); sink.answered(); await tick(); sink.end({ ok: true, output: '', stopped: false }); return;
    }
  }

  stopTurn(): boolean { const stop = this.onStop; this.onStop = null; if (!stop) return false; queueMicrotask(stop); return true; }
  close(): void { this.alive = false; const late = this.onClose; this.onClose = null; this.onStop = null; late?.(); }
}

/** The scripted fake as the contract suite wants it. */
export function scriptedChatWorld(): ChatSlotUnderTest {
  let release: () => void = () => {};
  let gate = new Promise<void>(resolve => { release = resolve; });
  const slot: ChatSlot = {
    agent: 'scripted', firstResponseMs: 30_000,
    help: { setup: 'https://example.invalid/setup', networkConfig: 'https://example.invalid/network' },
    words: { toolsAtStart: '对方报了工具，已停止。', noStartReport: '对方没有报告能用什么，已停止。', toolWanted: '对方想用工具，已停止。', noAnswer: '一直没有回应，已停止。', empty: '没有回复文字。' },
    open: async () => new ScriptedLine(() => gate),
  };
  return {
    slot,
    input: scene => ({ text: scene }),
    release: () => { release(); gate = new Promise<void>(resolve => { release = resolve; }); },
    dispose: async () => { release(); },
  };
}
