/** docs/claude/2026-12-26-help-card-voice.md: the real voice host object of the app hands its gate what it needs, and the help card knows a call is on. */
import assert from 'node:assert/strict';
import test from 'node:test';
import ts from 'typescript';
import { stageOrder, StageReading } from '../electron/voice/stage-reading';
import { wiringNodes } from './helpers/wiring-source';

/** The property `name` of the object given to `callee`(…), evaluated with `scope` for the names it uses. */
function given(callee: string, name: string, scope: Record<string, unknown>): unknown {
  const calls = wiringNodes((node): node is ts.CallExpression | ts.NewExpression => (ts.isCallExpression(node) || ts.isNewExpression(node)) && node.expression.getText() === callee);
  assert.equal(calls.length, 1, callee);
  const object = calls[0]!.node.arguments![0] as ts.ObjectLiteralExpression;
  const property = object.properties.find(entry => entry.name?.getText() === name);
  assert.ok(property && ts.isPropertyAssignment(property), `${callee} is given ${name}`);
  const js = ts.transpileModule(`const value = (${property.initializer.getText()});`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  return new Function(...Object.keys(scope), `${js}; return value;`)(...Object.values(scope));
}

test('the interruption gate of the app: whether her reply has begun, and a held word or two for the help card', () => {
  const heard: unknown[] = [];
  let guest: string | undefined;
  const addOn = { silent: () => true, herVoice: () => false, unanswered: () => ({ short: true, sounding: false }) }, stageReading = new StageReading({ reading: () => null, ownerOf: () => null, playing: () => false, range: () => null, now: () => 0 });
  const gate = given('VoiceChatHost', 'gate', { voiceCall: { addOn }, stageReading, onStage: stageOrder({ call: () => true, wake: () => null, addOn, reading: stageReading, callReading: () => false }), callListen: {}, herVoiceSounds: () => false, herWords: () => '',
    needs: { safety: { overheard: (...args: unknown[]) => { heard.push(args); } } }, voiceSpeakerFor: () => guest, faceCheck: null }) as { unanswered?(): unknown; fragment(owner: string, text: string, without?: string[], went?: boolean): void };
  assert.deepEqual(gate.unanswered?.(), { short: true, sounding: false });
  gate.fragment('controls', '死'); guest = 'visitor'; gate.fragment('controls', '好');
  gate.fragment('controls', '嗯活了', ['活了'], true);
  assert.deepEqual(heard, [['死', false, undefined, undefined], ['好', true, undefined, undefined], ['嗯活了', true, ['活了'], true]], 'with what of her voice may be stuck to it (2026-12-26-call-onset.md)');
});

test('the help card of the app knows whether a call is on, asked each time', () => {
  const voiceCall = { on: false };
  const inCall = given('createSafety', 'inCall', { needs: { voiceCall } }) as () => boolean;
  assert.equal(inCall(), false); voiceCall.on = true; assert.equal(inCall(), true);
});
