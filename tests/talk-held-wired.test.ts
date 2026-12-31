// T held while she reads, as the app wires it (docs/claude/2026-12-27-voice-walk.md): what the window says of a held clip, and what the host takes for her echo.
import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import { justSaid } from '../electron/voice/stage-reading';
import { anything, importStubbed } from './helpers/stubbed-wiring';
import { wiringNodes } from './helpers/wiring-source';

test('a sentence someone else on stage has is not called too short; a word or two of nobody\'s is', async () => {
  let short = 0, listener: ((event: unknown) => void) | null = null; const desktop = anything();
  desktop.onVoiceConversation = (heard: (event: unknown) => void) => { listener = heard; };
  Object.assign(globalThis, { window: Object.assign(anything(), { desktop }), document: anything(), HTMLTextAreaElement: class {} });
  const wiring = await importStubbed('src/wiring/voice-chat-wiring.ts', { with: {
    isPet: false, windowKind: 'controls', // no-pet-ok: the window-kind flag the wiring imports
    chatRefill: { run: (work: () => void) => { work(); } },
    TalkYield: class { holding = true; verdict() {} }, MediaInput: class { noteShort() { short++; } onWayHeld() {} },
    CallControls: class { advisor = null; init() {} overHerHeld() {} },
  } });
  await wiring.startVoiceInput(); const hear = listener as unknown as (event: unknown) => void, held = { type: 'held', owner: 'controls', epoch: 'e' };
  hear({ ...held, taken: true }); assert.equal(short, 0);
  hear(held); assert.equal(short, 1);
});

test('the host compares a clip with what she has just said, not with the rest of her reply', () => {
  const made = wiringNodes((node): node is ts.NewExpression => ts.isNewExpression(node) && node.expression.getText() === 'TalkOver'); assert.equal(made.length, 1);
  const text = (made[0]!.node.arguments![0] as ts.ObjectLiteralExpression).properties.find(one => one.name?.getText() === 'text') as ts.PropertyAssignment;
  const completedReplySpeech = { readingNow: () => ({ id: 'r', text: '第一句。第二句。第三句。', heard: 1 }), segmentRange: (_: string, i: number) => i < 3 && i >= 0 ? { start: i * 4, end: i * 4 + 4 } : null };
  const read = new Function('needs', 'justSaid', `return (${ts.transpileModule('(' + text.initializer.getText() + ')', { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText.trim().replace(/;$/, '')})`)({ completedReplySpeech }, justSaid) as () => string;
  assert.equal(read(), '第一句。第二句。');
});

test('the order gets what it asks for a stop word', () => {
  const calls = wiringNodes((node): node is ts.CallExpression => ts.isCallExpression(node) && node.expression.getText() === 'spokenToStage'); assert.equal(calls.length, 1);
  const ports = calls[0]!.node.arguments[0] as ts.ObjectLiteralExpression, js = (name: string, scope: Record<string, unknown>) => new Function(...Object.keys(scope),
    `return ${ts.transpileModule('(' + (ports.properties.find(one => one.name?.getText() === name) as ts.PropertyAssignment).initializer.getText() + ')', { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText}`)(...Object.values(scope)) as (...args: unknown[]) => unknown;
  let quiet = 0; js('stop', { onStage: { stopWord: (stop: () => void) => { stop(); } }, voiceHost: { quiet: () => { quiet++; } } })(); assert.equal(quiet, 1);
  assert.equal(js('others', { stageReading: { others: (to: string) => to === 'b' } })('b'), true);
  const unread = (id: string | null, writing: boolean) => js('unread', { stageReading: { id: () => id }, stageSlot: { replyElsewhere: () => writing } })();
  assert.deepEqual([unread(null, true), unread('r', true), unread(null, false)], [true, false, false]);
});
