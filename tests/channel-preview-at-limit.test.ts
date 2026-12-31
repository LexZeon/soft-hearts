// The 试听 dialog says one thing about money (2026-12-25 review): past Drama 3's monthly limit the preview is read by her instrument voice, so
// the dialog and the line kept for the call must not also announce a paid call. Invented data only.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import { A } from './helpers/app-tools-world';
import { createAppTools } from '../electron/safety/agent-channel/app-tools';
import { truthWorld, type TruthWorld } from './helpers/app-tools-truth';

const root = mkdtempSync(path.join(os.tmpdir(), 'shn-preview-limit-'));
const worlds: TruthWorld[] = [];
after(async () => { for (const world of worlds) await world.host.dispose(); rmSync(root, { recursive: true, force: true }); });

async function preview(spentMicroUsd: number, unreadable = false) {
  const world = await truthWorld(path.join(root, String(worlds.length)), 'paid-fish'); worlds.push(world);
  delete world.card(A).voice;
  world.state.settings.tts = { ...world.state.settings.tts!, fishVoiceId: 'abc123', styleBindings: [], fishMonthlyCapUsd: 1 };
  world.state.fishBudget = { month: new Date().toISOString().slice(0, 7), bytes: 0, spentMicroUsd, ...(unreadable ? { unreadable: true } : {}) } as never;
  assert.equal((await world.call('voice_preview')).ok, true);
  assert.equal(world.asked.length, 1, 'a Drama 3 preview always asks in the app');
  return { detail: world.asked[0].detail, line: createAppTools(world.bridge, world.options).find(tool => tool.name === 'voice_preview')!.noticeDetail!('fish') ?? '' };
}

test('below the limit the dialog announces the paid call', async () => {
  const { detail, line } = await preview(0);
  assert.match(detail, /会用你的 Fish Audio 账号产生一次付费调用/);
  assert.doesNotMatch(detail, /不花钱/);
  assert.match(line, /一次付费调用/);
});

test('at the limit it says the instrument voice, free, and only a raised limit would pay', async () => {
  const { detail, line } = await preview(5_000_000);
  assert.doesNotMatch(detail, /账号产生一次付费调用（这一句/);
  assert.match(detail, /本月已经到每月上限：没有调高上限的话，这次会用她自己的乐器声试听，不花钱/);
  assert.match(detail, /调高了上限，就会用你的 Fish Audio 账号产生一次付费调用/);
  assert.doesNotMatch(line, /付费调用/);
  assert.match(line, /乐器声/);
});

test('a record that cannot be read is not called a reached limit', async () => {
  const { detail } = await preview(0, true);
  assert.doesNotMatch(detail, /账号产生一次付费调用（这一句/);
  assert.doesNotMatch(detail, /已经到每月上限/);
  assert.match(detail, /花费记录读写不了/);
  assert.match(detail, /不花钱/);
});
