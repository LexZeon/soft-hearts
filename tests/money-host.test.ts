// The host's own side of "nothing is paid for that nobody hears or uses" (review c642-4, 5 and the early thought;
// docs/claude/2026-12-25-audit-c642-643-money.md): the two places in the voice wiring that know the reading volume, and the call's
// thought ahead at a pause, which must be asked for the way the real turn will be or it is thrown away unused.
// Reads as text (test-affected selects this test through the helper): 'electron/main.ts', 'electron/wiring/voice-wiring.ts'.
import assert from 'node:assert/strict';
import test from 'node:test';
import ts from 'typescript';
import { wiringHandler, wiringNodes } from './helpers/wiring-source';
import { sendEarly } from '../electron/voice/voice-leg-task';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';

const compile = (code: string) => ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
const evaluate = (code: string, env: Record<string, unknown>) => new Function(...Object.keys(env), compile(code))(...Object.values(env));
const settings = (volume: number, enabled = true) => ({ current: { voice: { ...DEFAULT_SETTINGS.voice, enabled, volume } } });

test('the host makes no feeding sound while the reading volume is 0', () => {
  for (const [volume, enabled, made] of [[0.5, true, 1], [0, true, 0], [0.5, false, 0]] as const) {
    let clips = 0;
    const handler = evaluate(`return (${wiringHandler('synthesizeFeedCue')});`,
      { store: settings(volume, enabled), feedCueSynth: { clip: () => ++clips }, characterTtsConfig: () => ({}), characterCards: { getActive: () => ({}) } }) as (sender: number, kind: string) => unknown;
    handler(1, 'mm');
    assert.equal(clips, made, `volume ${volume}, reading ${enabled}`);
  }
});

test('the call is told when the reading volume is 0', () => {
  const found = wiringNodes((node, ast): node is ts.PropertyAssignment => ts.isPropertyAssignment(node) && node.name.getText(ast) === 'muted' && ast.fileName === 'electron/wiring/voice-wiring.ts');
  assert.equal(found.length, 1);
  for (const [volume, muted] of [[0, true], [0.4, false]] as const) {
    const port = evaluate(`return (${found[0].node.initializer.getText(found[0].ast)});`, { needs: { store: settings(volume) } }) as () => boolean;
    assert.equal(port(), muted);
  }
});

test('a thought ahead asks for beat lines only when the turn itself will be read aloud', () => {
  for (const [reading, expected] of [[true, true], [false, false]] as const) {
    const asked: boolean[] = [];
    let prompt = '';
    const ports = {
      companion: () => ({ previewVoiceLeg: () => ({ persona: '角色。', withCurrentRecall: (persona: string) => persona }) }),
      claude: { thinkAhead: (task: { session: { persona: string } }) => { prompt = task.session.persona; return true; } },
      speechBeats: { enabled: () => true, record() {}, begin: (on: boolean) => { asked.push(on); return { sentence: () => (on ? '（可以写动作）' : ''), cancel() {}, input: (push: unknown) => push }; } },
      callSpeech: { reads: () => reading },
      chatDirectory: () => '.', tempDirectory: () => '.', languageProfile: () => null,
    };
    const capture = { owner: 'controls', scope: 'scope', settings: { provider: { ...DEFAULT_SETTINGS.provider, kind: 'claude' }, persona: '角色。' } };
    assert.ok(sendEarly(ports as never, capture as never, null, 'early-1', '我今天有点累', ''));
    assert.equal(asked.includes(true), expected);
    assert.equal(prompt.includes('可以写动作'), expected);
  }
});
