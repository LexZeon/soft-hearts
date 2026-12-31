// c600 item 2: a refusal of a telling made while she is shown is not a matter of time. The page stops until a new figure (attach).
import test from 'node:test';
import assert from 'node:assert/strict';
import { ArmTell } from '../src/unbound/her/arm-tell';
import { StagePage } from '../src/unbound/company/stage-page';
import { keepOwnArms, type OwnArmsEntry } from '../electron/unbound/company/own-arms';
import type { ArmAbilityReport } from '../shared/unbound/arm-ability';

const HERS = 'mmd-asset://h/second.vrm';
const report = (left: ArmAbilityReport['left']): ArmAbilityReport => ({ modelUrl: HERS, left, right: [] });
const tick = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };

test('ArmTell does not send on every stage view after a refusal while she is shown', async () => {
  const entry: OwnArmsEntry = { modelUrl: HERS, win: {} };
  assert.equal(keepOwnArms(entry, report([])), true);
  let sends = 0;
  const tell = new ArmTell(async value => { sends++; return keepOwnArms(entry, value); });
  const page = new StagePage({ shownOnStage: () => tell.tell() } as never);
  tell.attach(report(['cheek']));
  await tick();
  assert.equal(sends, 1);
  for (let i = 0; i < 40; i++) { page.receive({ self: 'second', present: 2, others: [] }, i + 1); await tick(); }
  assert.ok(sends <= 2, `sent ${sends} times for 40 shown stage views`);
  assert.equal(tell.told, false);
});

test('a refusal before she is shown is retried on the first stage view, then taken', async () => {
  let shown = false; const sent: boolean[] = [];
  const tell = new ArmTell(async () => { sent.push(shown); return shown; });
  tell.attach(report([])); await tick();
  shown = true; tell.tell(); await tick(); tell.tell(); await tick();
  assert.deepEqual(sent, [false, true]);
  assert.equal(tell.told, true);
});

test('a new report (a rebuilt figure) on the same page gets one more try after a refusal while shown', async () => {
  let sends = 0;
  const tell = new ArmTell(async () => { sends++; return false; });
  tell.attach(report([])); await tick();
  for (let i = 0; i < 5; i++) { tell.tell(); await tick(); }
  const before = sends;
  tell.attach(report(['cheek'])); await tick();
  for (let i = 0; i < 5; i++) { tell.tell(); await tick(); }
  assert.equal(sends - before, 2, 'attach plus one stage-view try for the new figure');
});
