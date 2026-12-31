// Second exam: is the time she last saw the screen kept off the disk while 「允许记录」 is off (or not known)? The branch's own host and store,
// a temp folder, made-up character id. Run: tsx scripts/dev/knows-its-off-exam/privacy2.ts
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { SwitchedOffHost, type SwitchedOffPorts } from '../../../electron/brain/switched-off/host';
import { RelationshipHost } from '../../../electron/memory/relationship/host';

for (const recording of [false, null, 'throws', true] as const) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-off-exam-'));
  try {
    const relationship = new RelationshipHost({ directory, developerMode: () => true });
    await relationship.setNickname('c1', '阿栗');
    const ports: SwitchedOffPorts = { ownSpeech: () => true, expressions: () => true, cardAllows: () => true, sees: () => false, hears: () => false, together: () => false,
      recording: () => { if (recording === 'throws') throw Error('x'); return recording; }, readAloud: () => true, call: () => false, grave: () => false,
      sharing: () => false, news: () => relationship.names, now: () => Date.now() };
    const host = new SwitchedOffHost(ports);
    host.sawScreen('c1'); host.turn('c1', false, 'zh-CN').done();
    await new Promise(resolve => setTimeout(resolve, 300));
    const text = await readFile(path.join(directory, 'relationship', 'c1.json'), 'utf8');
    console.log(String(recording), 'sawScreen on disk:', text.includes('sawScreen'), 'heard on disk:', text.includes('"heard"'), 'line:', host.turn('c1', false, 'zh-CN').line);
  } finally { await rm(directory, { recursive: true, force: true }); }
}
