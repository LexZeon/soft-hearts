// An entry called off (c643 5, 6; docs/claude/2026-12-25-audit-c642-643-stage-out.md): it makes no window later and tells of no failure.
// One that really failed still says so, with its reason.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registerHooks } from 'node:module';
import { hostRig, settle } from './helpers/unbound-host-rig';

const dialogs: { type?: string; detail?: string }[] = [];
(globalThis as Record<string, unknown>).__calledOffDialogs = dialogs;
const stub = (source: string) => 'data:text/javascript,' + encodeURIComponent(source);
const electronStub = stub(`export const dialog = { showMessageBox: async (...args) => {
  const options = args[args.length - 1];
  if (options.type === 'question') return { response: 1, checkboxChecked: false }; // the confirm button
  globalThis.__calledOffDialogs.push(options);
  return { response: 0 };
} };
export const app = {};`);
const sensesStub = stub('export const onSwitched = () => () => {};');
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'electron') return { url: electronStub, shortCircuit: true };
    const resolved = next(specifier, context);
    return resolved.url.endsWith('/electron/senses/index.ts') ? { url: sensesStub, shortCircuit: true } : resolved;
  },
});
const { createUnboundEntry } = await import('../electron/unbound/entry-wiring');

function rig(t: TestContext, over: Parameters<typeof hostRig>[0] = {}) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'soft-hearts-called-off-'));
  let entry!: ReturnType<typeof createUnboundEntry>;
  const made = hostRig({ ...over, modeChanged: state => entry.modeChanged(state) });
  const facts = { camera: false, images: false, microphone: false, screen: false, listen: false, face: false };
  entry = createUnboundEntry({
    profileDirectory: profile, state: () => made.host.state, enter: () => made.host.enter(), exit: () => made.host.exit(),
    switches: () => ({ read: () => facts, set: async () => {}, facePhase: () => null } as never),
    face: () => null, voiceReplyRunning: () => false, callOpenedMicrophone: () => false, voiceAway: () => false, parent: () => null, translate: text => text,
    error: () => made.host.view().error, allowed: () => true,
  });
  t.after(async () => { made.host.quit(); await entry.settled(); fs.rmSync(profile, { recursive: true, force: true }); });
  return { ...made, entry };
}

test('called off while she is on her way out (the toggle, or any other way out): no 「她没能出来」', async t => {
  for (const callOff of ['toggle', 'exit'] as const) {
    const made = rig(t);
    dialogs.length = 0;
    assert.equal(await made.entry.toggle(), 'entering');
    await settle();
    assert.equal(made.host.state, 'entering');
    if (callOff === 'toggle') assert.equal(await made.entry.toggle(), 'back'); else made.host.exit();
    await settle();
    assert.deepEqual(dialogs, [], `${callOff}: a failure was told for an entry that was called off`);
  }
});

test('her window closing before she appeared is still told, with the reason', async t => {
  const made = rig(t);
  dialogs.length = 0;
  await made.entry.toggle();
  await settle();
  made.windows[0]!.destroy();
  await settle();
  assert.equal(dialogs.length, 1);
  assert.match(String(dialogs[0]!.detail), /窗口在她出现前关掉了/);
});

test('called off before her window was made, then asked out again: only the new entry makes a window', async t => {
  let release!: (value: null) => void;
  const measure = new Promise<null>(resolve => { release = resolve; });
  const { host, windows } = hostRig({ measure: () => measure, measureTimeoutMs: 600_000 });
  t.after(() => host.quit());
  host.enter();
  await settle();
  host.exit();
  host.enter();
  await settle();
  release(null);
  await settle();
  assert.equal(windows.length, 1);
  assert.equal(host.state, 'entering');
  assert.equal(host.view().error, null);
});
