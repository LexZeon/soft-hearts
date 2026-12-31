// 她的一天 (I-287 step 1h): the Chinese texts made for her are byte for byte what they were before the English lengths and the "entries already there" change
// (the user's rule: Chinese behaviour does not move). The hashes were taken from the code at commit 31ad81b75. 2026-12-21: "inner" and "ret" (both
// languages) were taken again after the wording choices changed them on purpose (entries written as "I", the user not in her off-screen time). 2026-12-24: "inner" three times more, on purpose (the stretch was on the user's screen, not in her own world; what is asked is what was on her mind; who the user is).
// Both go into a prompt only while her day is on.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { eveningPrompt, innerLoopDayPrompt, joinPrompt, returnPrompt, worldPrompt } from '../shared/memory/her-day/prompts';
import { planReturn } from '../shared/memory/her-day/timeline';
import type { HerDayBlock, HerDayLanguage, HerDayRecord, UnseenSpan } from '../shared/memory/her-day/types';
import { at, calendar, emptyRecord, world } from './her-day-support';

const SEEN: Extract<HerDayBlock, { kind: 'seen' }> = { kind: 'seen', id: 's1405', from: at('2026-12-10', '14:05'), to: at('2026-12-10', '14:50'), activity: 'humming' };
const GAP: UnseenSpan = { from: at('2026-12-09', '22:10'), to: at('2026-12-10', '07:30'), reason: 'sleep' };
const sha = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 16);

export function promptTexts(language: HerDayLanguage): Record<string, string> {
  const page = world(), zh = language === 'zh-CN';
  const record: HerDayRecord = { ...emptyRecord('2026-12-10', [SEEN]), entries: [{ id: 'e1', block: '', at: at('2026-12-10', '14:50'), text: zh ? '哼了首歌。' : 'Hummed a song.', source: 'chat', keep: false, tell: 'for-you', uses: [] }] };
  return {
    inner: joinPrompt(innerLoopDayPrompt({ language, block: SEEN, entriesToday: 2, calendar, world: page })),
    ret: joinPrompt(returnPrompt({ language, gap: GAP, plan: planReturn(GAP, calendar), calendar, next: [zh ? '烤面包' : 'bake bread'], world: page })),
    evening: joinPrompt(eveningPrompt({ language, record, calendar, world: page })),
    worldGen: worldPrompt({ language, cardText: zh ? '住在河边的面包师。' : 'A baker who lives by the river.' }),
  };
}

const hashes = (language: HerDayLanguage) => Object.fromEntries(Object.entries(promptTexts(language)).map(([name, text]) => [name, sha(text)]));

test('the Chinese prompts for her day are the same bytes as before step 1h', () => {
  assert.deepEqual(hashes('zh-CN'), { inner: 'c5b1310564a1409c', ret: '8879ef7c5b2c3e5d', evening: '9bd2ed89ea283b29', worldGen: '3d3b72dff516e103' });
});

// The English texts changed in step 1h where a length is told (the world call's name/note/phrase numbers, the entry and next lengths) and in the format sentence of the return call (measured, see docs/claude/2026-12-10-i287-step1h-english-lengths-return-leftovers.md); these were taken after that
// change, so a later edit that moves the English return or inner-loop text when there is nothing new to say (no entries already written) shows here.
test('the English prompts for her day: pinned after the length change', () => {
  assert.deepEqual(hashes('en'), { inner: 'ebf3824990eda783', ret: '55752ee9169f3c38', evening: '5844af0300cc0dbe', worldGen: 'ba6481a44fd9c4c5' });
});
