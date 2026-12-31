// The data map says what a file really holds (electron/foundation/data-map-rows-app.ts).
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { dataStore } from '../electron/foundation/data-map';
import { createUserActivity } from '../electron/senses/user-activity';

test('user-activity.json holds the switch only, and the data map says so', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'holds-'));
  try {
    const host = createUserActivity({ directory: () => directory, idleSeconds: () => 3_600, windowFocused: () => false }) as any;
    await host.load?.();
    (host.setEnabled ?? host.set).call(host, false);
    await host.flush();
    const stored = JSON.parse(await readFile(path.join(directory, 'user-activity.json'), 'utf8'));
    assert.deepEqual(Object.keys(stored).sort(), ['enabled', 'version']);
    assert.match(dataStore('user-activity').holds, /开关/u);
  } finally { await rm(directory, { recursive: true, force: true }); }
});
