// I-132 / I-295: the "reads you" switch of her note (docs/claude/2026-12-22-i132-reads-you.md). Off: the page is asked for exactly as before.
import assert from 'node:assert/strict';
import test from 'node:test';
import { FIRST_NOTE_INSTRUCTION, FIRST_NOTE_READS_YOU, REWRITE_NOTE_INSTRUCTION, firstNoteInstruction, rewriteNoteInstruction } from '../electron/memory/her-note/prompt';
import { HerNoteWriter, type HerNoteAskInput } from '../electron/memory/her-note/writer';
import { userProfileScopeId } from '../electron/memory/user-profile';
import { READS_YOU_MOOD_LINE, SPEAK_ONLY_JUDGE_SYSTEM, speakOnlyJudgeSystem, speakOnlyWarmStepPrompt } from '../electron/brain/speak-only/judge';
import { speakOnlyRoute } from '../electron/brain/speak-only/route';
import { readsYouEnabled } from '../shared/behaviors/reads-you/knobs';

test('off by default, and then the instructions are the old ones byte for byte', () => {
  assert.equal(readsYouEnabled({}), false);
  assert.equal(readsYouEnabled({ SOFT_HEARTS_READS_YOU: '1' }), true);
  assert.equal(firstNoteInstruction(false), FIRST_NOTE_INSTRUCTION);
  assert.equal(rewriteNoteInstruction(false, false, false), REWRITE_NOTE_INSTRUCTION);
});

test('on: asks where the user is unsure and what settles them, and no longer for a list of dislikes', () => {
  for (const text of [firstNoteInstruction(false, false, true), rewriteNoteInstruction(false, false, true)]) {
    assert.match(text, /你心里没底的时候/u);
    assert.match(text, /让你安心的/u);
    assert.doesNotMatch(text, /不喜欢我怎样/u);
    // Without this the page scripts her lines and she repeats them word for word (seen in the made comparison, 2026-12-22).
    assert.match(text, /话到时候现想/u);
  }
});

test('with the I-139 texts on the page is asked for in their words alone, as recorded; only the mood book\'s line is left of this switch', () => {
  for (const english of [false, true]) for (const instruction of [firstNoteInstruction, rewriteNoteInstruction])
    assert.equal(instruction(true, english, true), instruction(true, english, false));
});

test('the writer asks with the switch it was given', async () => {
  const scope = { characterId: 'made-up', providerScope: 'test' };
  const scopeId = userProfileScopeId(scope);
  const messages = Array.from({ length: 12 }, (_, i) => ({ role: i % 2 ? 'assistant' as const : 'user' as const, content: `编的第 ${i} 句`, createdAt: 1_000 + i }));
  for (const on of [false, true]) {
    let asked: HerNoteAskInput | null = null;
    const writer = new HerNoteWriter({
      enabled: () => true, readsYou: () => on, relaxed: () => false,
      profiles: { diaryTicket: () => ({ scopeId, scopeEpoch: 1, enableEpoch: 1 }), diaryTicketValid: () => true },
      store: { current: () => null, add: async () => true },
      scope: () => scope, messages: () => messages as never, character: () => ({ persona: '编的角色', english: false }),
      model: () => '', ask: async input => { asked = input; return '一页'; }, lastChatAt: () => null, now: () => 100_000_000,
    });
    writer.tick();
    for (let i = 0; i < 20 && !asked; i++) await new Promise(resolve => setImmediate(resolve));
    assert.equal((asked as HerNoteAskInput | null)?.system, on ? FIRST_NOTE_READS_YOU : FIRST_NOTE_INSTRUCTION);
    writer.dispose();
  }
});

test('the mood book is asked to let unease move her only with the switch on; off, its instructions are unchanged', () => {
  assert.equal(speakOnlyJudgeSystem(false), SPEAK_ONLY_JUDGE_SYSTEM);
  assert.ok(speakOnlyJudgeSystem(true).startsWith(SPEAK_ONLY_JUDGE_SYSTEM));
  assert.ok(speakOnlyJudgeSystem(true).endsWith(READS_YOU_MOOD_LINE));
});

test('the book asked on the warm process carries the same system text: the line reaches it too, and off it is as before', async () => {
  const steps: string[] = [];
  const ask = speakOnlyRoute({ oneShot: async () => '', warm: () => ({ alive: () => true, calling: () => false, idle: async () => {}, ask: async prompt => { steps.push(prompt); return ''; } }) });
  await ask('提示', speakOnlyJudgeSystem(true), new AbortController().signal);
  await ask('提示', speakOnlyJudgeSystem(false), new AbortController().signal);
  assert.ok(steps[0]!.includes(READS_YOU_MOOD_LINE));
  assert.equal(steps[1], speakOnlyWarmStepPrompt('提示'));
  assert.ok(!steps[1]!.includes(READS_YOU_MOOD_LINE));
});
