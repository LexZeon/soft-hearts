// A reply that was only something Claude Code put around the user's words (docs/claude/2026-12-22-envelope-words.md), end to end through
// the companion: typed or in a call, she says one short line of her own; the envelope's text is neither shown nor archived.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CompanionService } from '../electron/brain/companion';
import { DRAFT_FILL_LINES } from '../electron/brain/draft-fill';
import type { VoiceTextLeg } from '../electron/voice/voice-text-continuation';

const LINES = Object.values(DRAFT_FILL_LINES).flat();
async function withService(run: (service: CompanionService) => Promise<void>) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-envelope-'));
  const service = new CompanionService(directory, () => {});
  service.setDraftFill(true);
  try { await service.load(); await service.context('gene', { kind: 'claude', baseUrl: 'https://fill.invalid/v1', model: 'fixture' }, '角色名称：Gene'); await run(service); }
  finally { await service.flush().catch(() => {}); await rm(directory, { recursive: true, force: true }); }
}
const withTail = (persona: string, text: string): string => { const start = persona.match(/<sh-state-[a-f0-9]+>/)![0];
  return `${text}\n${start}{"context":"support","delta":{"O":3},"confidence":0.9}${start.replace('<', '</')}`; };
const NOTICES = ['Copyright (c) 2026 Sam Lee', '(sam) <sam.lee@example.com>'];

test('typed: her own short line instead, and nothing of the notice in the archive', async () => {
  for (const [n, notice] of NOTICES.entries()) await withService(async service => {
    const shown: string[] = [];
    const turn = await service.begin(`t-${n}`, '在吗', '角色名称：Gene', (type, delta) => { if (type === 'delta') shown.push(delta); });
    for (const character of withTail(turn.persona, notice)) turn.push('delta', character);
    await turn.finish('complete');
    assert.ok(LINES.includes(shown.join('')), shown.join(''));
    assert.deepEqual(service.memory.read(turn.scope, turn.recordId, { messageLimit: 10 })!.messages.map(message => [message.content, message.status]), [['在吗', 'complete'], [shown.join(''), 'complete']]);
  });
});

test('typed: behind a form of address that was already out, her line stands on a line of its own', async () => {
  await withService(async service => {
    const shown: string[] = [];
    const turn = await service.begin('t-lead', '在吗', '角色名称：Gene', (type, delta) => { if (type === 'delta') shown.push(delta); });
    for (const character of withTail(turn.persona, '小满 (sam) <sam.lee@example.com>')) turn.push('delta', character);
    await turn.finish('complete');
    const [lead, line] = shown.join('').split('\n');
    assert.equal(lead, '小满'); assert.ok(LINES.includes(line), shown.join('').replace(/@.*/u, '@…'));
  });
});

test('in a call: her voice gets her own short line, the utterance is answered, no mood moves', async () => {
  for (const notice of NOTICES) await withService(async service => {
    const events: string[] = [], original = service.mood.event.bind(service.mood);
    service.mood.event = (...args) => { events.push(args[0].type); original(...args); };
    const group = await service.beginVoiceGroup('voice-group', '在吗', '角色名称：Gene'), spoken: string[] = [];
    const leg: VoiceTextLeg = { replyId: 'reply-1', groupId: 'voice-group', epoch: 'e', kind: 'initial', merged: false, inputText: '在吗', priorUserText: '', fromSeq: 1, throughSeq: 1, canonicalUserText: '在吗', segments: [] };
    const turn = await group.beginLeg(leg, text => spoken.push(text));
    for (const character of withTail(turn.persona, notice)) turn.push(character);
    assert.deepEqual(await turn.finish('complete'), { status: 'complete', coveredThroughSeq: 1, hasAppraisal: false });
    assert.ok(LINES.includes(spoken.join('')), 'one of her own lines');
    await group.settle({ groupId: 'voice-group', epoch: 'e', lastSeq: 1, canonicalUserText: '在吗', status: 'complete', appraisalReplyId: null, unsentSequences: [] });
    assert.deepEqual(events, ['chat']);
    assert.deepEqual(service.memory.read(group.scope, group.recordId)!.messages.map(message => [message.content, message.status]), [['在吗', 'complete'], [spoken.join(''), 'complete']]);
  });
});
