/**
 * One wrist, one owner, the wait's edge on the small window's real frame loop (Codex T-1766; docs/claude/2026-12-20-one-wrist-one-owner.md):
 * the judgment's wave 400 ms after her cheek beat waits for the hand to come down. Its bound is the knob or the cue's own life less its
 * loading time, whichever is first; here the cue's life sets it, a millisecond either side of the frame the hand is down. At the bound the
 * wave starts (after-hand, its time to its first written frame); one millisecond short it is skipped on that check (busy, timeout), once,
 * never played late. What the stage answered is what the host's receipt and the journal line say, in both languages: "started", never "done".
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { ChatActionHost } from '../electron/brain/chat-actions-host';
import { HER_ACTION_DETAILS, HER_ACTION_KNOBS, type HerActionOutcome } from '../shared/actions';
import { buildJournalEntry, describeJournalEntry, type JournalEntry } from '../shared/memory/journal';
import { herGestureInput } from '../electron/memory/journal/extras';
import type { GestureAnswer, GestureBusyWhy, GestureHow } from '../shared/brain';
import { ENGLISH_JOURNAL_UI_COPY } from '../shared/foundation/ui-copy.journal.en';
import { translateUiCopy } from '../shared/foundation/ui-language';
import { WAIT_LOAD_MARGIN_MS } from '../src/unbound/window-mode/window-her-wait';
import { turnHandsRun, type TurnHandsRun } from './helpers/turn-hands-run';

const T = 'reply-a', FPS = 30, WAVE_AT = 0.4;
const run = (cueLifeMs?: number) => turnHandsRun({ fps: FPS, beat: 'hand-cheek', waveAt: WAVE_AT, beatTurn: T, waveTurn: T, seconds: 6, ...(cueLifeMs ? { cueLifeMs } : {}) });

/** The stage's answer through the host (her tail's pick, as electron/brain/speak-only/tail-extras.ts asks) to the journal line. */
async function journalLine(outcome: HerActionOutcome, language: 'zh' | 'en'): Promise<string> {
  const lines: [string, GestureAnswer, boolean, GestureBusyWhy | undefined, GestureHow | undefined][] = [];
  const host = new ChatActionHost({ modelPath: () => 'm', read: async () => null, journal: (...line) => { lines.push(line as never); },
    play: async () => outcome, speaking: () => false, now: () => 30_000 });
  host.request('wave', true, T);
  for (let i = 0; i < 4; i++) await Promise.resolve();
  assert.equal(lines.length, 1, 'one journal line');
  const [word, answer, waited, why, how] = lines[0];
  const entry = buildJournalEntry(herGestureInput('gene', word as never, answer, waited, why, how), 1) as Extract<JournalEntry, { type: 'her-gesture' }>;
  return describeJournalEntry(entry, (s, ...v) => translateUiCopy(language === 'en' ? 'en' : 'zh-CN', s, ENGLISH_JOURNAL_UI_COPY, v));
}

test('T-1766 on the real stage: at the bound it starts, a millisecond short it is skipped; the receipt and the journal say what happened', async () => {
  const free = await run();
  assert.deepEqual(free.reports.map(r => [r.status, r.how]), [['played', 'after-hand']]);
  const W = free.reports[0].waitedMs!;
  assert.ok(W < HER_ACTION_KNOBS.turnHandWaitMs, `the hand is down within the knob (${W} ms)`);
  // The frame the stage found the hand down is the one before its first written frame (the clip loads, then writes: Codex T-1766, admitted at
  // 2000 ms, first write at 2033). The cue's life that puts the bound exactly on that check (the cue's own times are whole milliseconds).
  const check = W - 1000 / FPS, arrived = 10_000 + (Math.round(WAVE_AT * FPS) - 1) * 1000 / FPS;
  const lifeAt = Math.ceil(check + WAIT_LOAD_MARGIN_MS + (arrived - Math.floor(arrived)) - 1e-9);
  const at = await run(lifeAt), short = await run(lifeAt - 1);
  const answers = (r: TurnHandsRun) => r.reports.map(x => [x.status, x.detail, x.how, Math.round(x.waitedMs!), x.f]);
  assert.deepEqual(answers(at), [['played', '', 'after-hand', Math.round(W), free.waveFrom]], 'the bound reached on the frame the hand is down: it starts, on that frame');
  assert.deepEqual(answers(short), [['busy', HER_ACTION_DETAILS.turnHand, 'timeout', Math.round(check), free.waveFrom - 1]], 'one millisecond short: skipped on that check, with the time it waited');
  assert.equal(short.waveFrom, 0, 'never written, never played late');
  assert.equal(short.reports.length, 1, 'answered once');

  const started = at.reports[0], skipped = short.reports[0], ms = Math.round(W), msSkipped = Math.round(check);
  assert.match(await journalLine(started, 'zh'), new RegExp(`wave」：开始做了（等手从前一个动作里放下后开始的，${ms} 毫秒）`));
  assert.match(await journalLine(started, 'en'), new RegExp(`started \\(started after her hand came down from its previous gesture, ${ms} ms\\)`));
  assert.match(await journalLine(skipped, 'zh'), new RegExp(`wave」：舞台正忙（她的手还没从前一个动作里放下来）（等了最久也没轮到，没做，${msSkipped} 毫秒）`));
  assert.match(await journalLine(skipped, 'en'), /her hand had not come down from its previous gesture yet/);
  for (const line of [await journalLine(started, 'zh'), await journalLine(skipped, 'zh')]) assert.doesNotMatch(line, /做了一次|做完/, 'never "done"');
});

test('full screen\'s words wait reads back as such', async () => {
  const words: HerActionOutcome = { cueId: 'c', status: 'played', missing: [], detail: '', how: 'after-words', waitedMs: 533 };
  assert.match(await journalLine(words, 'zh'), /开始做了（等她这句话出来后开始的，533 毫秒）/);
  assert.match(await journalLine(words, 'en'), /started once her words came out, 533 ms/);
  const waiting: HerActionOutcome = { cueId: 'c', status: 'busy', missing: [], detail: HER_ACTION_DETAILS.turnWords, how: 'timeout', waitedMs: 4501 };
  assert.match(await journalLine(waiting, 'zh'), /舞台正忙（她这句话还没说出来）（等了最久也没轮到，没做，4501 毫秒）/);
});
