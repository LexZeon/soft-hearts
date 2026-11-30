// L-02 #5 (docs/claude/2026-11-26-l02-power-cut.md; the lead came from DeepSeek's L-02 report): a characters.json that is there but
// cannot be read stops the start ("启动失败", electron/main.ts) and keeps the file exactly as it was. That is the chosen trade: the
// cards hold every persona the user wrote, so an empty or default card written over them would lose them for good. No code changed for
// this item; this test pins the behaviour so a later "start anyway with a default card" cannot quietly overwrite the file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CharacterCardStore } from '../electron/cards/character-cards';

for (const [what, damage] of [
  ['half written', (text: string) => text.slice(0, Math.floor(text.length / 2))],
  ['zero filled', (text: string) => '\0'.repeat(text.length)],
  ['zero-byte', () => ''],
] as const) {
  test(`L-02 · a ${what} characters.json refuses to load and is never replaced by a default card`, async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-l02-cards-'));
    try {
      const file = path.join(directory, 'characters.json');
      const first = new CharacterCardStore(directory, 'legacy persona'); await first.load();
      await first.save({ name: '只有她的名字', description: '描述', personality: '', scenario: '', greeting: '', examples: '', systemPrompt: '' });
      const damaged = damage(await readFile(file, 'utf8'));
      await writeFile(file, damaged);
      const store = new CharacterCardStore(directory, 'legacy persona');
      await assert.rejects(store.load({ preinstalledGene: true, freshProfile: false }), /characters\.json/);
      assert.equal(await readFile(file, 'utf8'), damaged, 'the file is exactly as it was');
      assert.deepEqual(await readdir(directory), ['characters.json'], 'nothing else was written beside it');
    } finally { await rm(directory, { recursive: true, force: true }); }
  });
}
