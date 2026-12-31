// Finding: CompanionService.flush() (the quit path) never awaits the speech-beats archive.
// It flushes memory, mood, relationship, her life and her needs, but SpeechBeatArchive has its own
// `flush()` (electron/brain/speech-beats/archive.ts:99, "tests, and the quit path") that nothing calls.
// A reply's beats/cut record still in flight when the app quits is lost.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { writeFile as fsWriteFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CompanionService } from '../electron/brain/companion';
import { SpeechBeatArchive } from '../electron/brain/speech-beats/archive';
import type { ProviderConfig } from '../shared/foundation/settings';

const provider: ProviderConfig = { kind: 'claude', baseUrl: 'https://flush.invalid/v1', model: 'fixture' };

test('quit flush waits for a pending speech-beats.json write', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-flush-speech-beats-'));
  const service = new CompanionService(directory, () => {});
  let wrote = false, flushCalled = false;
  const slowWrite = async (file: string, data: string) => {
    await new Promise(resolve => setTimeout(resolve, 50));
    await fsWriteFile(file, data, 'utf8');
    wrote = true;
  };
  const archive = new SpeechBeatArchive(directory, slowWrite);
  const originalFlush = archive.flush.bind(archive);
  archive.flush = () => { flushCalled = true; return originalFlush(); };
  try {
    await service.load(); await service.context('gene', provider, 'Gene');
    (service as unknown as { speechBeats: { archive: SpeechBeatArchive } }).speechBeats.archive = archive;
    void archive.record(service.currentScope(), 'turn-1', { beats: [{ word: 'v', at: 0 }], line: '£¨Ïë±È¸ö V£©', performanceOnly: true });
    await service.flush();
    assert.equal(flushCalled, true, 'companion.flush() must call/await the speech-beats archive flush');
    assert.equal(wrote, true, 'the pending speech-beats.json write is on disk when flush() resolves');
  } finally {
    await archive.flush().catch(() => {});
    await rm(directory, { recursive: true, force: true });
  }
});
