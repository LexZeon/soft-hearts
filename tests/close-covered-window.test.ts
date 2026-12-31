// no-pet-ok: the existing owner value and names of her window
// The close of her window, through the wiring's own listener and togglePet (docs/claude/2026-12-22-review-senses-windows.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import { canBeSeen, togglePress, whenSeenChanges } from '../electron/stage/see-her';
import { shownOrHidden } from '../electron/settings';
import { WIRING_PRELUDE, wiringFunction, wiringNodes } from './helpers/wiring-source';

test('closing her window while other windows cover her hides her; it does not bring her to the front', async () => {
  // no-pet-ok: the existing owner value and names of her window
  const close = wiringNodes((node): node is ts.CallExpression => ts.isCallExpression(node) && node.expression.getText() === 'pet.on'
    && node.arguments.length === 2 && ts.isStringLiteral(node.arguments[0]!) && node.arguments[0].text === 'close' && ts.isArrowFunction(node.arguments[1]!))
    // no-pet-ok: the existing owner value and names of her window
    .map(row => row.node.arguments[1]!.getText()).find(text => text.includes('togglePet'));
  assert.ok(close, 'the companion window\'s close listener');
  const brought: unknown[] = [], shown: boolean[] = [];
  const store = { current: { pet: { visible: true, alwaysOnTop: false } }, update: async (change: (current: never) => unknown) => { store.current = change(store.current as never) as typeof store.current; shown.push(store.current.pet.visible); } }; // no-pet-ok: the settings field is named pet
  const window_ = { isDestroyed: () => false, isVisible: () => true, isMinimized: () => false, getOpacity: () => 1,
    getBounds: () => ({ x: 0, y: 0, width: 10, height: 10 }), on: () => {}, once: () => {}, webContents: { id: 2, isCrashed: () => false, send() {} } };
  const env: Record<string, unknown> = { pet: window_, store, unbound: null, togglePress, canBeSeen, whenSeenChanges, shownOrHidden, smallPageUp: () => true, // no-pet-ok: the existing names
    bringSmallPage: async () => true, screen: { getAllDisplays: () => [{ workArea: { x: 0, y: 0, width: 100, height: 100 } }], on: () => {} },
    mutate: (operation: () => Promise<unknown>) => operation(), sync: () => {}, bringForward: () => { brought.push(1); },
    commitCompanionVisibility: async () => ({ persistence: 'saved' }), petPresentation: { arm: () => {} }, exiting: false }; // no-pet-ok: the existing name
  const code = ts.transpileModule(`${WIRING_PRELUDE}
    let pageHidden = true, reword = null;
    const updateTray = () => {};
    // no-pet-ok: the existing function names
    ${['smallWindowFacts', 'companionSeen', 'trayFollows', 'showHer', 'bringHer', 'togglePet'].map(name => wiringFunction(name)).join('\n')}
    return (${close});`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  const onClose = new Function(...Object.keys(env), code)(...Object.values(env)) as (event: { preventDefault(): void }) => void;
  let prevented = false;
  onClose({ preventDefault() { prevented = true; } });
  for (let i = 0; i < 5; i++) await new Promise(resolve => setImmediate(resolve));
  assert.equal(prevented, true);
  assert.equal(brought.length, 0, 'not raised over what you were doing');
  assert.deepEqual(shown, [false]);
});
