// Choosing the character who is already here changes nothing (trial 2026-12-25, docs/claude/2026-12-25-trial-repairs-standin.md): the
// internal channel's activate_character with her own id emptied the chat and wrote 「新对话已开始」.
import test from 'node:test';
import assert from 'node:assert/strict';
import { alreadyWithHer, type HerPorts } from '../electron/cards';
import { characterTools } from '../electron/safety/agent-channel/tools/characters';
import { runScenario, standInTimeout } from './helpers/app-stand-in/spawn';

const ports = (over: Partial<Record<keyof HerPorts, string | boolean | null | undefined>> = {}): HerPorts => {
  const facts = { activeId: 'her', conversationCharacter: 'her', cardModel: 'bundled:gene', stageModel: 'bundled:gene', modelAvailable: true, ...over };
  return { modelAvailable: async () => facts.modelAvailable as boolean, activeId: () => facts.activeId as string, conversationCharacter: () => facts.conversationCharacter as string | null,
    cardModel: async () => facts.cardModel as string | undefined, stageModel: async () => facts.stageModel as string | null };
};

test('she is already here only when the cards, her conversation and her model all say so', async () => {
  assert.equal(await alreadyWithHer('her', ports()), true);
  assert.equal(await alreadyWithHer('her', ports({ cardModel: undefined, stageModel: null })), true, 'a card with no model of its own');
  assert.equal(await alreadyWithHer('other', ports()), false);
  assert.equal(await alreadyWithHer('her', ports({ conversationCharacter: null })), false, 'a switch that did not finish is done again');
  assert.equal(await alreadyWithHer('her', ports({ conversationCharacter: 'other' })), false);
  assert.equal(await alreadyWithHer('her', ports({ stageModel: 'bundled:one' })), false, 'her model that did not load is loaded again');
  assert.equal(await alreadyWithHer('her', ports({ stageModel: null })), false);
  assert.equal(await alreadyWithHer('her', ports({ stageModel: 'bundled:one', modelAvailable: false })), true, 'a model that cannot be had is nothing to bring');
});


test('activate_character with her own id answers that she is already here, and offers no undo', async () => {
  let activeId = 'her';
  const state = () => ({ activeId, cards: [{ id: 'her', name: '甲' }, { id: 'other', name: '乙' }] });
  let leftOver = false; // the app had something left to bring (an unfinished switch), so it did the switch again
  const bridge = { characters: state, activateCharacter: async (id: string) => { const here = id === activeId && !leftOver; activeId = id; return here ? { alreadyHere: true } : {}; } };
  const tool = characterTools({ bridge, activeId: () => activeId, card: (id: string) => state().cards.find(card => card.id === id)! } as never)
    .find(item => item.name === 'activate_character')!;
  const undo: unknown[] = [], context = { check: () => {}, unchanged: () => {}, offerUndo: (offer: unknown) => undo.push(offer) };
  const same = await tool.run({ id: 'her', name: '甲' }, context as never) as { note?: string };
  assert.match(same.note ?? '', /已经是她/u);
  assert.match(tool.noticeDetail!({ id: 'her', name: '甲' }) ?? '', /已经是「甲」/u);
  assert.equal(undo.length, 0);
  assert.match(tool.noticeDetail!({ id: 'other', name: '乙' }) ?? '', /换成「乙」/u);
  const changed = await tool.run({ id: 'other', name: '乙' }, context as never) as { note?: string };
  assert.equal(changed.note, undefined);
  assert.equal(undo.length, 1);
  leftOver = true;
  const redone = await tool.run({ id: 'other', name: '乙' }, context as never) as { note?: string };
  assert.doesNotMatch(redone.note ?? '', /什么都没变/u, 'never says nothing changed when the switch was done again');
  assert.match(redone.note ?? '', /重新做了一遍/u);
  assert.equal(undo.length, 1);
});

test('in the whole app: every way of choosing her again leaves the conversation as it is, and a real switch does not', { timeout: standInTimeout() }, async () => {
  const report = await runScenario('same-card.ts', 'SAME-CARD-REPORT');
  assert.equal(report.error, undefined);
  assert.deepEqual([report.bundled, report.activate, report.switch, report.whileTalking, report.sameModelFile], [0, 0, 0, 0, 0], 'nothing was cleared');
  assert.equal(report.sameModelSaid, null, 'the very file she stands in is not put on stage a second time');
  assert.equal(report.saidHere, true, 'the app answers that she is already here');
  assert.equal(report.answeredWhileTalking, true, 'choosing her did not wait for her line');
  assert.equal(report.reply, 'done', 'her reply went on');
  assert.deepEqual(report.changedMind, { cleared: 0, stayed: true }, 'a switch still waiting for her line is dropped by choosing her');
  assert.ok(report.other > 0, 'the control: a real switch does start the view anew');
  assert.equal(report.active, true);
  assert.deepEqual(report.modelGone, { cleared: 0, here: true }, 'her model file is gone: choosing her again empties nothing');
});
