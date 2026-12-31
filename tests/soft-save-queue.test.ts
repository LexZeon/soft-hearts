// C-530 (Codex T-776 and T-781, DeepSeek c530 5): the 「软软的」 page's saving logic with no page, so it always runs (the browser tests skip
// where no Edge or Chromium starts). Guards: a later edit stays on screen while an earlier receipt (or a broadcast) comes in; the note is told
// once, when the last receipt is in; a failed edit is rolled back alone; while an edit is pending the page must keep 试一下 off (`pending`).
import test from 'node:test';
import assert from 'node:assert/strict';
import { SoftSaves, type SoftSaveNote } from '../src/settings/soft-save-queue';
import { defaultDeformSettings, normalizeDeformSettings, type DeformPatch, type DeformSettings } from '../shared/stage';
import { until } from './helpers/until';

function rig(start: DeformSettings = defaultDeformSettings()) {
  let stored = start;
  const gates: { patch: DeformPatch; done: (fail: boolean) => void }[] = [], notes: (SoftSaveNote | null)[] = [], errors: string[] = [];
  const saves = new SoftSaves({
    get: async () => structuredClone(stored),
    save: patch => new Promise<DeformSettings>((resolve, reject) => gates.push({ patch, done: fail => {
      if (fail) reject(new Error('disk full')); else { stored = normalizeDeformSettings(patch, stored); resolve(structuredClone(stored)); }
    } })),
    error: message => errors.push(message),
  }, note => notes.push(note));
  saves.adopt(start);
  const tick = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
  const told = () => notes.filter((note): note is SoftSaveNote => note !== null);
  return { saves, gates, told, errors, tick, stored: () => stored };
}
const grab = (settings: DeformSettings) => settings.tools.grab;

test('T-776: pull distance then rebound; the first receipt does not snap the rebound back, and "saved" waits for the last one', async () => {
  const r = rig();
  r.saves.edit({ tools: { grab: { amount: 0.2 } } }); r.saves.edit({ tools: { grab: { rebound: 0.9 } } }); await r.tick();
  assert.equal(r.saves.pending, 2); assert.equal(r.gates.length, 1, 'saves go out one after the other');
  r.saves.adopt(r.stored()); // a broadcast in between must not undo what is on screen
  assert.deepEqual([grab(r.saves.settings).amount, grab(r.saves.settings).rebound], [0.2, 0.9]);
  r.gates[0].done(false); await r.tick();
  assert.equal(grab(r.saves.settings).rebound, 0.9, 'the second slider keeps the value the hand left it at');
  assert.equal(grab(r.saves.settings).amount, 0.2);
  assert.equal(r.saves.pending, 1); assert.equal(r.told().at(-1), 'saving', 'not "saved" while one receipt is out');
  r.gates[1].done(false); await r.tick();
  assert.equal(r.saves.pending, 0); assert.equal(r.told().at(-1), 'saved');
  assert.deepEqual([grab(r.saves.settings).amount, grab(r.saves.settings).rebound], [0.2, 0.9]);
});

test('T-776: the first fails, the second succeeds: only the failed one is rolled back, and the page says some did not save', async () => {
  const r = rig(), before = grab(r.saves.settings).amount;
  r.saves.edit({ tools: { grab: { amount: 0.2 } } }); r.saves.edit({ tools: { grab: { rebound: 0.9 } } }); await r.tick();
  r.gates[0].done(true); await r.tick();
  assert.equal(grab(r.saves.settings).amount, before, 'the failed edit is gone');
  assert.equal(grab(r.saves.settings).rebound, 0.9, 'the pending one is still shown');
  assert.equal(r.told().at(-1), 'saving');
  r.gates[1].done(false); await r.tick();
  assert.equal(grab(r.saves.settings).rebound, 0.9); assert.equal(grab(r.saves.settings).amount, before);
  assert.equal(r.told().at(-1), 'partial'); assert.equal(r.errors.length, 1);
});

test('a single failed edit says the last settings are back; a failure that cannot read the stored values back says "check the current values"', async () => {
  const r = rig(); r.saves.edit({ enabled: true }); await r.tick();
  r.gates[0].done(true); await r.tick();
  assert.equal(r.saves.settings.enabled, false); assert.equal(r.told().at(-1), 'rolled-back');
  const notes: (SoftSaveNote | null)[] = [], again = new SoftSaves({ get: async () => null, save: async () => { throw new Error('x'); } }, n => notes.push(n));
  again.edit({ enabled: true }); await until(() => notes.filter(Boolean).at(-1) === 'partial', 'the note says so');
});

test('恢复默认 is told "defaults" only after its receipt', async () => {
  const r = rig({ ...defaultDeformSettings(), enabled: true });
  r.saves.edit({ enabled: false }, true); await r.tick();
  assert.equal(r.told().at(-1), 'saving');
  r.gates[0].done(false); await r.tick();
  assert.equal(r.told().at(-1), 'defaults');
});

test('T-781: while any edit has no receipt `pending` is above 0 (the page keeps 试一下 off), and it is 0 again after success or failure; `serial` grows per edit', async () => {
  for (const fail of [false, true]) {
    const r = rig(); assert.equal(r.saves.pending, 0);
    const serial = r.saves.serial;
    r.saves.edit({ tools: { grab: { amount: 0.2 } } }); r.saves.edit({ tools: { grab: { amount: 0.25 } } });
    await r.tick(); assert.equal(r.saves.pending, 2); assert.equal(r.saves.serial, serial + 2);
    r.gates[0].done(false); await r.tick(); assert.equal(r.saves.pending, 1, 'one receipt back is still not enough');
    r.gates[1].done(fail); await r.tick(); assert.equal(r.saves.pending, 0);
    assert.equal(grab(r.stored()).amount, fail ? 0.2 : 0.25, 'a trial pressed now reads the confirmed value');
  }
});

test('the first read does not overwrite what a broadcast or an edit already settled; a broadcast does', () => {
  const r = rig();
  r.saves.adopt({ ...defaultDeformSettings(), enabled: true });
  r.saves.adopt(defaultDeformSettings(), true);
  assert.equal(r.saves.settings.enabled, true, 'the late first read is dropped');
  r.saves.adopt(defaultDeformSettings());
  assert.equal(r.saves.settings.enabled, false);
});
