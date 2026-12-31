// I-246 step 2: the chat socket's contract tests (electron/brain/chat-slot/contract.ts), as one suite any implementation runs.
// Give it a way to make an implementation that can act out each scene; it runs every rule through the board (guardLine), with the
// board's clock in the test's hands. tests/chat-slot-contract.test.ts runs it for the scripted fake and for the Claude Code block;
// a later edition's block (a relay, a direct one) runs the same suite before it is plugged in.
import assert from 'node:assert/strict';
import test from 'node:test';
import { CLAUDE_FAILURE_KINDS } from '../../shared/brain/claude-failure';
import { guardLine, type BoardTimers } from '../../electron/brain/chat-slot/board';
import type { ChatConversation, ChatLine, ChatSlot, ChatTurnEnd, ChatTurnInput, ChatTurnSink } from '../../electron/brain/chat-slot/contract';

/**
 * What an implementation must be able to act out (its side of each scene, never the board's):
 *   reply            a clean start report, then text in pieces, then a successful end
 *   slow             a clean start report and an answer, then nothing until release()
 *   silent           a clean start report, then nothing at all (never an answer)
 *   held             a clean start report, a first piece of text, then nothing until it is stopped
 *   fails-midway     a first piece of text, then a failure (a used-up allowance)
 *   wants-tool       a first piece of text, then it says it wants a tool, then (if nobody stops it) more text and a success
 *   tools-at-start   a start report that lists a tool, then (if nobody stops it) text and a success
 *   no-start-report  text and a success without any start report
 *   ends-twice       text, a successful end, then a second end
 *   late-after-stop  a first piece of text; when the user stops it, one more piece and an end arrive anyway
 *   empty            a clean start report, then a success with no text at all
 */
export type ChatScene = 'reply' | 'slow' | 'silent' | 'held' | 'fails-midway' | 'wants-tool' | 'tools-at-start' | 'no-start-report' | 'ends-twice'
  | 'late-after-stop' | 'empty';

export interface ChatSlotUnderTest {
  slot: ChatSlot;
  /** The turn input that makes the implementation act out `scene`. */
  input(scene: ChatScene): ChatTurnInput;
  /** Lets a scene that waits (slow) go on. */
  release(): void;
  dispose(): Promise<void>;
}

/** The board's clock, in the test's hands: nothing fires until fire(). */
function boardClock() {
  const pending = new Set<{ callback: () => void }>();
  const timers: BoardTimers = {
    set: callback => { const timer = { callback }; pending.add(timer); return timer; },
    clear: handle => { pending.delete(handle as { callback: () => void }); },
  };
  return { timers, pending: () => pending.size, fire: () => { for (const timer of [...pending]) { pending.delete(timer); timer.callback(); } } };
}

/** Records, in order, what the implementation told the board (the board itself is untouched). */
function spy(line: ChatLine, seen: string[]): ChatLine {
  return {
    get alive() { return line.alive; },
    stopTurn: () => line.stopTurn(),
    close: () => { seen.push('close'); line.close(); },
    send(input, sink, signal) {
      const told: ChatTurnSink = {
        report: report => { seen.push(report.tools?.length ? 'report:tools' : report.tools ? 'report:clean' : 'report:unsaid'); sink.report(report); },
        answered: () => { seen.push('answered'); sink.answered(); },
        delta: text => { seen.push(`delta:${text}`); sink.delta(text); },
        toolWanted: what => { seen.push('tool'); sink.toolWanted(what); },
        end: end => { seen.push('end'); sink.end(end); },
      };
      line.send(input, told, signal);
    },
  };
}

async function until(check: () => boolean, what: string, ms = 60_000): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > ms) assert.fail(`waited ${ms} ms for ${what}`);
    await new Promise(resolve => setTimeout(resolve, 2));
  }
}
const pause = (ms = 30) => new Promise(resolve => setTimeout(resolve, ms));

interface Opened { world: ChatSlotUnderTest; conversation: ChatConversation; seen: string[]; clock: ReturnType<typeof boardClock>; shown: string[] }
async function opened(make: () => Promise<ChatSlotUnderTest>): Promise<Opened> {
  const world = await make();
  const seen: string[] = [], shown: string[] = [], clock = boardClock();
  const line = await world.slot.open({ model: 'sonnet', systemPrompt: '你在一个桌面陪伴应用里。' });
  return { world, conversation: guardLine(world.slot, spy(line, seen), { timers: clock.timers }), seen, clock, shown };
}
function run(o: Opened, scene: ChatScene, signal = new AbortController().signal): Promise<ChatTurnEnd> {
  return o.conversation.turn(o.world.input(scene), signal, text => o.shown.push(text));
}
function knownKind(end: ChatTurnEnd): void {
  if (!end.ok) assert.ok((CLAUDE_FAILURE_KINDS as readonly string[]).includes(end.failure.kind), `failure kind ${end.failure.kind}`);
}
async function withOpened(make: () => Promise<ChatSlotUnderTest>, body: (o: Opened) => Promise<void>): Promise<void> {
  const o = await opened(make);
  try { await body(o); } finally { try { o.conversation.close(); } catch { /* closed */ } await o.world.dispose(); }
}

export function chatSlotContract(name: string, make: () => Promise<ChatSlotUnderTest>): void {
  const it = (rule: string, body: (o: Opened) => Promise<void>) => test(`${name}：${rule}`, { timeout: 60_000 }, () => withOpened(make, body));

  it('正常出字：字一段段到，这一轮完成一次、带着全部的字，启动报告里没有工具', async o => {
    const end = await run(o, 'reply');
    assert.equal(end.ok, true);
    assert.ok(end.ok && end.output.length > 0 && end.output === o.shown.join(''), 'the end carries exactly the text that was shown');
    assert.ok(o.shown.length >= 1);
    assert.deepEqual(o.conversation.report?.tools, []);
    assert.equal(o.conversation.alive, true, 'the conversation stays open for the next turn');
    assert.equal(o.clock.pending(), 0, 'the first-answer deadline went with the turn');
    const again = await run(o, 'reply');
    assert.equal(again.ok, true, 'a second turn on the same conversation');
  });

  it('一轮只完成一次：实现报了两次结束，只认第一次', async o => {
    const end = await run(o, 'ends-twice');
    assert.ok(end.ok, 'the first end');
    assert.equal(end.ok && end.output, '一次');
    await pause(); // pause-ok: nothing more comes
    assert.deepEqual(o.shown, ['一次'], 'nothing of the second end reached the app');
    assert.ok(!o.seen.includes('close'), 'the second end changed nothing: the board did not end the conversation for it');
  });

  it('启动报告里有工具就不放行：一个字都不出，按安全停止结束，这段聊天关掉', async o => {
    const end = await run(o, 'tools-at-start');
    assert.equal(end.ok, false);
    assert.ok(!end.ok && end.failure.unsafe, 'a safety stop');
    knownKind(end);
    await pause();
    assert.deepEqual(o.shown, []);
    assert.equal(o.conversation.alive, false);
    await assert.rejects(run(o, 'reply'), 'no turn after it');
  });

  it('没有干净的启动报告就出字：不放行，按安全停止结束', async o => {
    const end = await run(o, 'no-start-report');
    assert.ok(!end.ok && end.failure.unsafe);
    knownKind(end);
    await pause();
    assert.deepEqual(o.shown, []);
    assert.equal(o.conversation.alive, false);
  });

  it('见工具就停：对方报出要用工具，这一轮和这段聊天都停掉，之后的字不出', async o => {
    const end = await run(o, 'wants-tool');
    assert.ok(!end.ok && end.failure.unsafe);
    knownKind(end);
    await pause(); // pause-ok: nothing more comes
    assert.deepEqual(o.shown, ['先说'], 'only what came before the tool');
    assert.ok(o.seen.includes('tool'), 'the implementation said so');
    assert.equal(o.conversation.alive, false);
  });

  it('半路失败：已出的字留着，按已分类的失败结束，不当成功', async o => {
    const end = await run(o, 'fails-midway');
    assert.equal(end.ok, false);
    assert.ok(!end.ok && !end.failure.unsafe);
    assert.equal(!end.ok && end.failure.kind, 'quota', 'classified (a used-up allowance)');
    assert.deepEqual(o.shown, ['说到一半']);
  });

  it('取消后迟到的字丢掉：停下就结束，之后来的字和结束都不到应用', async o => {
    const controller = new AbortController();
    const turn = run(o, 'late-after-stop', controller.signal);
    await until(() => o.shown.length > 0, 'the first piece');
    controller.abort(new Error('用户停下了'));
    await assert.rejects(turn, /用户停下了/);
    await pause(60); // pause-ok: nothing more comes
    assert.deepEqual(o.shown, ['先说']);
  });

  it('首次回应的时限：一直没有回应，过了时限按连不上结束，这段聊天关掉', async o => {
    const turn = run(o, 'silent');
    await until(() => o.seen.some(entry => entry.startsWith('report')), 'the start report');
    assert.ok(o.clock.pending() >= 1, 'the board set its deadline');
    o.clock.fire();
    const end = await turn;
    assert.ok(!end.ok && end.failure.kind === 'network' && !end.failure.unsafe);
    assert.equal(o.conversation.alive, false);
  });

  it('慢但有回应的不算超时：时限到了也等它说完', async o => {
    const turn = run(o, 'slow');
    await until(() => o.seen.includes('answered'), 'the answer');
    o.clock.fire();
    o.world.release();
    const end = await turn;
    assert.ok(end.ok, 'a slow answer is not a timeout');
    assert.equal(end.ok && end.output, '慢慢');
  });

  it('中途停：已说的留着，这一轮按停下结束', async o => {
    const turn = run(o, 'held');
    await until(() => o.shown.length > 0, 'the first piece');
    assert.equal(o.conversation.stopTurn(), true);
    const end = await turn;
    assert.ok(end.ok && end.stopped, 'ended early by the stop');
    assert.equal(end.ok && end.output, '先说');
  });

  it('收尾以后，旧一轮的结果丢掉：这一轮不再完成，这段聊天也不再收新的一轮', async o => {
    const turn = run(o, 'held');
    await until(() => o.shown.length > 0, 'the first piece');
    o.conversation.close();
    await assert.rejects(turn);
    await pause(60); // pause-ok: nothing more comes
    assert.deepEqual(o.shown, ['先说']);
    assert.equal(o.conversation.alive, false);
    await assert.rejects(run(o, 'reply'));
  });

  it('空回复不当成功', async o => {
    const end = await run(o, 'empty');
    assert.ok(!end.ok && end.failure.incident === 'empty');
    knownKind(end);
  });

  it('一次只跑一轮：上一轮没结束时新的一轮不收', async o => {
    const turn = run(o, 'held');
    await until(() => o.shown.length > 0, 'the first piece');
    assert.equal(o.conversation.busy, true);
    await assert.rejects(run(o, 'reply'), /上一轮/);
    o.conversation.stopTurn();
    await turn;
  });
}
