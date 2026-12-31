// I-287 step 1e: does the diary's one call, with the evening wrap-up riding on it, work with the real model? Each case builds a real her-day host and a real diary writer
// on temporary folders (a fake clock, one made-up chat and two made-up entries, a hand-written world page from fixtures/), and the diary's own call goes through the
// app's own adapter (generateDiaryWithClaude, the small-call socket). Nothing of an app profile is read or written; only the preinstalled Gene cards are used. Every real
// call is counted first in .local/her-day/ledger.json under the batch named on the command line (lib/batch.ts); a 429, a quota or a login failure stops the run, never retried.
//
//   node node_modules/tsx/dist/cli.mjs scripts/her-day/evening-diary-real.ts --dry                         the prompts, no calls
//   node node_modules/tsx/dist/cli.mjs scripts/her-day/evening-diary-real.ts --batch i287-1e --small-limit 0 --chat-limit 4 [--cases zh-on,zh-off,en-on,en-off] [--model sonnet]
// Cases: <zh|en>-<on|off>: on = the wrap-up rides on the call, off = the diary's own call (the control). Results: .local/her-day/i287-1e/<case>.json and a table on the screen.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { HER_DAY_KNOBS, type HerDayKnobs } from '../../shared/behaviors/her-day/knobs';
import { readWorldAnswer } from '../../shared/memory/her-day/world';
import { smallCall } from '../../electron/brain';
import { localCalendar } from '../../electron/memory/her-day/calendar';
import { createDiaryEvening } from '../../electron/memory/her-day/evening-source';
import { createHerDay } from '../../electron/memory/her-day/wiring';
import { localDayRange, shiftDate } from '../../electron/memory/diary/diary-dates';
import { DiaryWriter, generateDiaryWithClaude } from '../../electron/memory/diary/diary-writer';
import { MemoryStore } from '../../electron/memory/memory';
import { UserProfileStore, type UserProfileScope } from '../../electron/memory/user-profile';
import { parseBatch } from './lib/batch';
import { presetCard } from './lib/cards';
import { isFatalCallError, reserve, type Batch } from './lib/ledger';

const args = process.argv.slice(2);
const dry = args.includes('--dry');
const value = (flag: string) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : undefined; };
const model = value('--model') ?? 'sonnet';
const picked = (value('--cases') ?? '').split(',').filter(Boolean);
const batchArg = dry ? null : parseBatch(args);
if (batchArg && 'error' in batchArg) { console.error(batchArg.error); process.exit(2); }
const batch: Batch | null = batchArg && 'batch' in batchArg ? batchArg.batch : null;

const ON: HerDayKnobs = { ...HER_DAY_KNOBS, live: { ...HER_DAY_KNOBS.live, writing: true } };
const ID = 'real-day-card-0000001';
const TODAY = '2026-12-11', D1 = shiftDate(TODAY, -1);
const at = (day: string, hour = 12, minute = 0) => localDayRange(day).start + (hour * 60 + minute) * 60_000;
const CHAT = {
  zh: { user: '明天下午我要去面试，有点紧张，晚上可能还要改简历。', her: '会没事的。你把简历发我看看也行，我陪你过一遍。', entries: ['下午在窗边哼了会儿歌，哼到一半忘了词。', '听他说明天要面试，替他紧张了一下，又想帮他过简历。'] },
  en: { user: 'I have an interview tomorrow afternoon and I am a bit nervous. I might fix my resume tonight.', her: 'You will be fine. Send me the resume if you like, I will go through it with you.', entries: ['Hummed by the window for a while this afternoon and lost the words halfway.', 'Heard he has an interview tomorrow, worried for him a little, wanted to help with his resume.'] },
};

interface Outcome {
  case: string; extra: boolean; promptChars: number; added: string; answer: string; split: string; diarySaved: string | null; diaryHasEvening: boolean;
  evening: { next: string[]; keep: string[] } | null; usage: { inputTokens: number | null; outputTokens: number | null; cacheRead: number | null; cacheCreate: number | null; costUsd: number | null } | null;
  ms: number | null; error: string | null;
}

async function runCase(name: string): Promise<Outcome> {
  const [language, mode] = name.split('-') as ['zh' | 'en', 'on' | 'off'];
  const card = presetCard('gene', language);
  const dir = mkdtempSync(path.join(os.tmpdir(), 'her-day-1e-'));
  const scope: UserProfileScope = { characterId: ID, providerScope: 'real-1e' };
  const seen: Outcome = { case: name, extra: mode === 'on', promptChars: 0, added: '', answer: '', split: '', diarySaved: null, diaryHasEvening: false, evening: null, usage: null, ms: null, error: null };
  const clock = { now: at(TODAY, 9) };
  const store = new UserProfileStore(path.join(dir, 'user-profiles'), { now: () => clock.now });
  const memory = new MemoryStore(dir); await memory.load();
  const state = { now: at(D1, 9) };
  const host = createHerDay(path.join(dir, 'day'), {
    recording: () => true, currentCharacter: () => ID, characterExists: id => id === ID, herOnScreen: () => true, power: () => null, lifeLog: () => [], lastStop: () => null,
    card: id => (id === ID ? { language: language === 'en' ? 'en' : 'zh-CN', bannedPhrases: [], text: card.persona } : null),
    looksLikeNote: () => false, journal: () => undefined, now: () => state.now, calendar: localCalendar(), flushMs: 0, knobs: ON,
  });
  try {
    host.tick();
    await host.core.ensureDays(ID, [at(D1, 9)], at(D1, 9));
    const fixture = JSON.parse(readFileSync(path.join(import.meta.dirname, 'fixtures', `world-gene-${language}.json`), 'utf8'));
    const page = readWorldAnswer(JSON.stringify(fixture), '2026-12-01').page;
    if (!page) throw new Error('the fixture world page did not read');
    await host.saveGeneratedWorld(ID, page);
    state.now = at(D1, 20);
    await host.accept({ characterId: ID, source: 'chat', drafts: CHAT[language].entries.map(text => ({ text })) });
    await host.flush();
    await memory.beginTurn(scope, { id: 'turn-1', userText: CHAT[language].user, at: at(D1, 20), newTopic: true });
    await memory.appendAssistant(scope, 'turn-1', CHAT[language].her, at(D1, 20, 1));
    await memory.finishTurn(scope, 'turn-1', 'complete', at(D1, 20, 1));
    await store.activate(scope); store.setEnabled(true);
    const source = createDiaryEvening(host);
    let fatal = false;
    const writer = new DiaryWriter({
      profiles: store, scope: () => scope, messages: (target, start, end) => memory.conversationMessages(target, start, end),
      character: () => ({ persona: card.persona, language: '' }), model: () => model, written: () => undefined, now: () => clock.now, retryDelayMs: 60_000,
      ...(mode === 'on' ? { extra: (target, date) => source.extra(target.characterId, date) } : {}),
      generate: async (request, signal) => {
        seen.promptChars = request.prompt.length;
        if (dry || !batch) { seen.answer = '{"entry":"（dry）","evening":{"next":["（dry）"],"keep":["e1"]}}'; return seen.answer; }
        if (!reserve('chat', name, batch)) { seen.error = '批次用完了，没有调用'; throw new Error(seen.error); }
        const started = performance.now();
        try {
          const text = await generateDiaryWithClaude(request, signal, async (task, sig, emit) => {
            const usage = await smallCall(task, sig, emit);
            if (usage) seen.usage = { inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, cacheRead: usage.cacheReadInputTokens, cacheCreate: usage.cacheCreationInputTokens, costUsd: usage.costUsd };
            return usage;
          });
          seen.answer = text; seen.ms = Math.round(performance.now() - started);
          return text;
        } catch (error) { seen.error = String(error instanceof Error ? error.message : error); fatal = isFatalCallError(error); throw error; }
      },
    });
    writer.tick();
    for (let i = 0; i < 1800 && (writer.busy || !seen.promptChars); i++) await new Promise(resolve => setTimeout(resolve, 100));
    await new Promise(resolve => setTimeout(resolve, 300));
    await host.flush();
    writer.dispose();
    if (fatal) { console.error(`致命错误（额度、限流或登录）：${seen.error}。停下，不重试。`); process.exitCode = 3; }
    const diary = store.view().diary.find(entry => entry.date === D1);
    seen.diarySaved = diary?.text ?? null;
    seen.diaryHasEvening = !!diary && /evening|"next"|"keep"/u.test(JSON.stringify(diary));
    const day = host.core.store.day(ID, D1);
    seen.evening = day ? { next: day.next, keep: day.entries.filter(e => e.keep).map(e => e.id) } : null;
    return seen;
  } finally { store.dispose(); await memory.flush(); rmSync(dir, { recursive: true, force: true }); }
}

const out = path.resolve(import.meta.dirname, '..', '..', '.local', 'her-day', 'i287-1e');
mkdirSync(out, { recursive: true });
const names = (picked.length ? picked : ['zh-on', 'zh-off', 'en-on', 'en-off']).filter(n => /^(zh|en)-(on|off)$/u.test(n));
for (const name of names) {
  if (process.exitCode === 3) break;
  const outcome = await runCase(name);
  writeFileSync(path.join(out, `${name}${dry ? '-dry' : ''}.json`), JSON.stringify(outcome, null, 1));
  const u = outcome.usage;
  console.log(`${name.padEnd(7)} prompt ${String(outcome.promptChars).padStart(5)} 字 in ${u?.inputTokens ?? '-'} out ${u?.outputTokens ?? '-'} cacheRead ${u?.cacheRead ?? '-'} ${outcome.ms ?? '-'}ms 日记 ${outcome.diarySaved ? '写了' : '没写'} 日记里有收尾字样 ${outcome.diaryHasEvening} 收尾 ${JSON.stringify(outcome.evening)} ${outcome.error ?? ''}`);
  console.log(`    答：${outcome.answer.replace(/\s+/g, ' ')}`);
}
