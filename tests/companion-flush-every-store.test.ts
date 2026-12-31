// On quit, flush() writes every store even when one of them fails, then reports the first failure. A corrupt mood file (its save is refused
// so the original stays for you to look at) used to stop flush() at the mood step: 熟悉度, her own life and her needs were never flushed, so a
// pending save of theirs was lost on quit, and their 1 s timers wrote into the folder afterwards (the ENOTEMPTY the companion test hit when it
// removed its folder, 12-21).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CompanionService } from '../electron/brain/companion';
import type { ProviderConfig } from '../shared/foundation/settings';

const provider: ProviderConfig = { kind: 'claude', baseUrl: 'https://first.example/v1', model: 'a' };

test('a mood store that cannot save does not stop 熟悉度, her life and her needs from being written on quit', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-flush-every-store-'));
  const service = new CompanionService(directory, () => {});
  try {
    await writeFile(path.join(directory, 'mood-state.json'), '{broken mood file');
    await service.load(); await service.context('gene', provider, '原创测试角色');
    const turn = await service.begin('flush-every-store', '你好', '原创测试角色', () => {});
    turn.push('delta', '我在。'); await turn.finish('complete');
    const flushed: string[] = [];
    const watch = <T extends object>(target: T, method: keyof T & string, name: string) => {
      const original = (target[method] as unknown as () => Promise<unknown>).bind(target);
      (target as Record<string, unknown>)[method] = async () => { try { return await original(); } finally { flushed.push(name); } };
    };
    watch(service.relationship, 'flush', '熟悉度'); watch(service.herLife, 'settle', 'her life'); watch(service.herNeeds, 'settle', 'her needs');
    await assert.rejects(service.flush(), 'the refused mood save is still reported');
    assert.deepEqual(flushed.sort(), ['her life', 'her needs', '熟悉度'], 'every other store was flushed and awaited before flush() answered');
  } finally {
    await service.flush().catch(() => {});
    await rm(directory, { recursive: true, force: true });
  }
});

test('the first failure is the one reported, after every store has been flushed', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-flush-every-store-'));
  const service = new CompanionService(directory, () => {});
  try {
    await service.load(); await service.context('gene', provider, '原创测试角色');
    const order: string[] = [];
    (service.memory as unknown as { flush: () => Promise<void> }).flush = async () => { order.push('memory'); throw new Error('memory refused'); };
    (service.mood as unknown as { flush: () => Promise<void> }).flush = async () => { order.push('mood'); throw new Error('mood refused'); };
    const life = service.herLife.settle.bind(service.herLife);
    service.herLife.settle = async () => { order.push('her life'); return life(); };
    await assert.rejects(service.flush(), /memory refused/);
    assert.deepEqual(order, ['memory', 'mood', 'her life'], 'mood and the rest still ran after memory failed');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

// DeepSeek c614 finding 6: the fatigue store is its own file, but it was written only after the mood file, so a mood write that failed
// (or was refused for an unreadable file) left the tiredness of this run unwritten on quit.
for (const [how, break_] of [
  ['the mood write fails', async (directory: string) => { await mkdir(path.join(directory, 'mood-state.json.tmp'), { recursive: true }); }],
  ['the mood file is unreadable', async (directory: string) => { await writeFile(path.join(directory, 'mood-state.json'), '{broken mood file'); }],
] as const) {
  test(`her tiredness is written on quit when ${how}`, async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-flush-every-store-'));
    const service = new CompanionService(directory, () => {});
    try {
      await break_(directory);
      await service.load(); await service.context('gene', provider, '原创测试角色');
      await assert.rejects(service.flush(), 'the mood failure is still reported');
      const fatigue = await readFile(path.join(directory, 'fatigue-state.json'), 'utf8').catch(() => '');
      assert.match(fatigue, /"characterId":"gene"/u, 'fatigue-state.json was written by that same flush');
    } finally {
      await service.flush().catch(() => {});
      await rm(directory, { recursive: true, force: true });
    }
  });
}
