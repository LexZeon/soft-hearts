// The rest of what the end of the Windows session cut off (docs/claude/2026-12-25-more-quitrest.md): stores that wrote their file by themselves instead of
// through electron/foundation/at-once.ts. Each case asks its real store for one change and lets the session end at many moments of it; what counts is
// what the disk holds after the promise continuations and before any turn of the event loop, because the process is gone then.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { pbkdf2 } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import fsp, { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { within as bounded } from './helpers/until';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { lastWrites, removeWhole, within } from '../electron/foundation/at-once';
import { MotionWeightStore } from '../electron/actions/motion-weights';
import { CharacterAvatarStore } from '../electron/cards/character-avatars';
import { MemoryRecycleBin } from '../electron/memory/memory-recycle-bin';
import { UserProfileStore } from '../electron/memory/user-profile';
import { BlushCalibrationStore } from '../electron/mood/blush-calibration';
import { InterconnectStore } from '../electron/safety/agent-channel/interconnect';
import { AssistantStore } from '../electron/safety/assistant/store';
import { ClaudeTaskSwitch } from '../electron/safety/claude-tasks/ipc';
import { FACE_DATA_FILE, FaceDataStore } from '../electron/senses/face/store';
import { VOICEPRINT_DATA_FILE, VoiceprintDataStore } from '../electron/senses/voiceprint/store';
import { AudioReadingArchive } from '../electron/voice/audio-reading-archive';
import { DEFAULT_BLUSH_CALIBRATION } from '../shared/mood/blush';
import { encodePng } from './helpers/soft-render';

const root = await mkdtemp(path.join(tmpdir(), 'soft-session-end-rest-'));
test.after(() => rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
const turn = () => new Promise<void>(resolve => { setImmediate(resolve); });
/** Tests only: another session of the same process. The app never takes the end of a session back. */
const anotherSession = () => { (lastWrites as unknown as { ended: boolean }).ended = false; };
/** The disk once every continuation the end left has run, with no turn of the loop in between. Its threads are kept busy: what is handed to them from here on does not get done by luck before the look. */
const atTheEnd = <T>(look: () => T): Promise<T> => new Promise((resolve, reject) => {
  for (let thread = 0; thread < 8; thread++) pbkdf2('busy', 'threads', 20_000, 32, 'sha256', () => {});
  lastWrites.begin();
  queueMicrotask(() => process.nextTick(() => { try { resolve(look()); } catch (error) { reject(error as Error); } }));
});

interface Case { go(): Promise<unknown>; look(): unknown }
/** The session ends 0, 1, 2, 3, 5, 8 … turns of the loop after the change was asked, until the change is over before the end comes. */
async function whereverItEnds(prepare: (directory: string) => Promise<Case>, wanted: unknown): Promise<void> {
  let before = false, cuts = 0;
  for (let turns = 0, next = 1; !before && turns < 400_000; [turns, next] = [next, Math.ceil(next * 1.5) + 1]) {
    const directory = await mkdtemp(path.join(root, 'profile-')), one = await prepare(directory);
    let over = false;
    const going = one.go().then(() => { over = true; }, () => { over = true; });
    for (let at = 0; at < turns && !over; at++) await turn();
    before = over;
    if (!before) cuts++;
    try {
      assert.deepEqual(await atTheEnd(() => one.look()), wanted, `${turns} turns after it was asked`);
      await going; await turn(); // whatever was cut off goes on here (in the app it does not): nothing older lands
      assert.deepEqual(one.look(), wanted, `${turns} turns, and nothing older came back`);
    } finally { anotherSession(); }
  }
  assert.ok(before && cuts, `cut off at ${cuts} moments, and once it came after it was all over`);
}
const json = (...file: string[]): any => existsSync(path.join(...file)) ? JSON.parse(readFileSync(path.join(...file), 'utf8')) : null;
const SCOPE = { characterId: 'context-character', providerScope: 'context-provider' };
const CARD = '11111111-1111-4111-8111-111111111111';

test('「允许记录」 turned off just before the shutdown stays off', () => whereverItEnds(async directory => {
  const store = new UserProfileStore(directory);
  await store.activate(SCOPE); store.setEnabled(true); await store.settled();
  return { go: () => { store.setEnabled(false); return store.settled(); }, look: () => json(directory, 'recording.json').on };
}, false));

test('「允许记录」 chosen for the first time just before the shutdown is kept too', () => whereverItEnds(async directory => {
  const store = new UserProfileStore(path.join(directory, 'user-profiles'));
  await store.activate(SCOPE);
  return { go: () => { store.setEnabled(true); return store.settled(); }, look: () => json(directory, 'user-profiles', 'recording.json')?.on };
}, true));

test('a new picture of her', async () => {
  const picture = (shade: number) => new Uint8Array(encodePng({ width: 2, height: 2, rgba: new Uint8Array(16).fill(shade) }));
  await whereverItEnds(async directory => {
    const store = new CharacterAvatarStore(directory);
    await store.save(CARD, picture(40));
    return { go: () => store.save(CARD, picture(200)), look: () => readFileSync(path.join(directory, 'character-avatars', `${CARD}.png`)).equals(Buffer.from(picture(200))) };
  }, true);
});

test('「三方互通」 turned off', () => whereverItEnds(async directory => {
  const store = new InterconnectStore(path.join(directory, 'profile'));
  await store.load(); await store.setEnabled(true);
  return { go: () => store.setEnabled(false), look: () => json(directory, 'profile', 'interconnect.json').enabled };
}, false));

test('「Claude 任务」 turned off, and turned on', async () => {
  for (const wanted of [false, true]) await whereverItEnds(async directory => {
    const store = new ClaudeTaskSwitch(directory, null);
    await store.set(!wanted);
    return { go: () => store.set(wanted), look: () => json(directory, 'claude-tasks.json')?.enabled === true };
  }, wanted);
});

test('the faces, the voice and the talk with the assistant the user had deleted', async () => {
  const secret = { isEncryptionAvailable: () => true, encryptString: (text: string) => Buffer.from(text), decryptString: (bytes: Buffer) => bytes.toString() };
  const clears = [[FACE_DATA_FILE, (directory: string) => new FaceDataStore(directory, secret).deleteAll()], [VOICEPRINT_DATA_FILE, (directory: string) => new VoiceprintDataStore(directory, secret).deleteAll()],
    ['assistant/history.json', (directory: string) => new AssistantStore(directory).clearHistory()]] as const;
  for (const [name, clear] of clears) await whereverItEnds(async directory => {
    const file = path.join(directory, name);
    await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, '{}');
    return { go: () => clear(directory), look: () => existsSync(file) };
  }, false);
});

test('deleted while a save of the same thing was still under way (two at once)', async () => {
  const secret = { isEncryptionAvailable: () => true, encryptString: (text: string) => Buffer.from(text), decryptString: (bytes: Buffer) => bytes.toString() };
  const said = [{ id: 'a', role: 'user', at: 1, parts: [{ kind: 'text', text: 'A public sentence.' }] }] as never;
  const pairs: [string, (directory: string) => () => Promise<unknown>][] = [
    [FACE_DATA_FILE, directory => { const store = new FaceDataStore(directory, secret); return () => Promise.all([store.save({ enabled: false, faces: [] }), store.deleteAll()]); }],
    [VOICEPRINT_DATA_FILE, directory => { const store = new VoiceprintDataStore(directory, secret); return () => Promise.all([store.save({ enabled: false, print: null }), store.deleteAll()]); }],
    ['assistant/history.json', directory => { const store = new AssistantStore(directory); return () => Promise.all([store.saveHistory(said), store.clearHistory()]); }]];
  for (const [name, both] of pairs) await whereverItEnds(async directory => {
    const file = path.join(directory, name);
    await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, '{"version":1,"faces":"kept","print":"kept","messages":[]}');
    return { go: both(directory), look: () => existsSync(file) };
  }, false);
});

test('the tags of a motion', () => whereverItEnds(async directory => {
  const asset = { packId: 'gene' as const, motionId: 'stand', assetKey: 'mmdagent-ex/gene@revision/stand', sha256: 'a'.repeat(64) };
  // The motions are looked up on the disk before the tags are written, and once more after.
  const store = new MotionWeightStore(path.join(directory, 'motion-tag-annotations.json'), { assets: async () => { await turn(); await turn(); return [{ ...asset }]; } });
  const first = await store.read(7, 'gene', 'stand'), tags = (weight: number) => [{ dimension: 'mood', tag: 'gentle', weight }];
  const one = await store.save(7, { token: first.token, revision: 0, tags: tags(0.2) });
  return { go: () => Promise.all([store.save(7, { token: one.token, revision: 1, tags: tags(0.5) }), store.save(7, { token: one.token, revision: 2, tags: tags(0.9) })]),
    look: () => json(directory, 'motion-tag-annotations.json').records.map((row: any) => [row.revision, row.tags[0].weight]) };
}, [[3, 0.9]]));

test('the tags of a motion the user has left meanwhile are not written by the end of the session either', async () => {
  const directory = await mkdtemp(path.join(root, 'profile-')), asset = { packId: 'gene' as const, motionId: 'stand', assetKey: 'mmdagent-ex/gene@revision/stand', sha256: 'a'.repeat(64) };
  let looks = 0, last!: () => void;
  const reached = new Promise<void>(resolve => { last = resolve; });
  const store = new MotionWeightStore(path.join(directory, 'motion-tag-annotations.json'), { assets: async () => { if (++looks === 3) { last(); await new Promise(() => {}); } return [{ ...asset }]; } });
  const { token } = await store.read(7, 'gene', 'stand');
  void store.save(7, { token, revision: 0, tags: [{ dimension: 'mood', tag: 'gentle', weight: 0.5 }] }).catch(() => {});
  await reached; // all is written beside its place; only the name is left
  store.dropOwner(7);
  try { assert.deepEqual(await atTheEnd(() => readdirSync(directory)), []); } finally { anotherSession(); }
});

test('where she blushes on this model', () => whereverItEnds(async directory => {
  const store = new BlushCalibrationStore(directory);
  await store.load(); await store.set('b'.repeat(64), { ...DEFAULT_BLUSH_CALIBRATION, eyeOffsetX: 0.1 });
  return { go: () => store.set('b'.repeat(64), { ...DEFAULT_BLUSH_CALIBRATION, eyeOffsetX: 0.2 }), look: () => json(directory, 'blush-calibrations.json').profiles[0].calibration.eyeOffsetX };
}, 0.2));

test('where she blushes, asked the way the app asks it: the model is looked at first', () => whereverItEnds(async directory => {
  const model = path.join(directory, 'one.pmx'), store = new BlushCalibrationStore(directory);
  await writeFile(model, 'not really a model'); await store.load();
  const set = async (eyeOffsetX: number) => store.set(await store.keyForModel(model), { ...DEFAULT_BLUSH_CALIBRATION, eyeOffsetX });
  await set(0.1);
  return { go: () => set(0.2), look: () => json(directory, 'blush-calibrations.json').profiles[0].calibration.eyeOffsetX };
}, 0.2));

test('what was heard last', () => whereverItEnds(async directory => {
  const store = new AudioReadingArchive(directory, { now: () => 100_000 });
  await store.load();
  const hear = (segmentId: string) => store.appendReading(SCOPE, { scopeId: 'listening-a', source: 'system-audio', epoch: 1, captureId: 'capture-a', segmentId, sequence: 1, startedAtMs: 95_000, endedAtMs: 96_000,
    origin: 'ambient', text: `A public sentence, ${segmentId}.`, purposes: ['music'], signal: new AbortController().signal, currentPurposes: () => ['music'], finish: () => {} } as never,
  { status: 'detected', language: 'en', source: 'provider' });
  await hear('one');
  return { go: () => Promise.all([hear('two'), hear('three')]), look: () => json(directory, 'audio-reading-v2.json').records.map((row: any) => row.text) };
}, ['A public sentence, one.', 'A public sentence, two.', 'A public sentence, three.']));

// ---- the recycle bin: what the user just asked of it
const entry = (part: 'chat' | 'character' | 'nickname', label: string) => ({ characterId: CARD, characterName: '测试', part, count: 1, label });
const inTheBin = (directory: string) => { const folder = path.join(directory, 'recycle-bin', CARD); return existsSync(folder) ? readdirSync(folder).filter(name => !name.endsWith('.tmp')).sort() : []; };

test('the bin: how many days it keeps things', () => whereverItEnds(async directory => {
  const bin = new MemoryRecycleBin(directory); await bin.load();
  return { go: () => bin.setRetentionDays(20), look: () => json(directory, 'recycle-bin', 'settings.json')?.days };
}, 20));

test('the bin: deleted for good is gone, and a deleted character does not bring it back', () => {
  let gone = '';
  return whereverItEnds(async directory => {
    const bin = new MemoryRecycleBin(directory); await bin.load();
    bin.finalize = async () => {};
    const holder = await bin.put(entry('character', '她'), { rows: {} }), one = await bin.put(entry('nickname', '昵称'), { nickname: '小测' });
    gone = one.id;
    return { go: () => bin.deleteForGood(one.id), look: () => [inTheBin(directory).some(name => name.includes(one.id)), json(directory, 'recycle-bin', 'over.json')?.over[holder.id]?.includes(gone) ?? false] };
  }, [false, true]);
});

test('the bin: her profile on its way in is in the bin and gone from its place, or not touched at all; never in both', async () => {
  const seen = new Set<string>();
  await whereverItEnds(async directory => {
    const bin = new MemoryRecycleBin(directory); await bin.load();
    const profiles = path.join(directory, 'user-profiles'), store = new UserProfileStore(profiles);
    await store.activate({ characterId: CARD, providerScope: 'p' }); store.setEnabled(true); await store.settled();
    const there = () => readdirSync(profiles).some(name => /^profile-.*\.json$/.test(name));
    assert.ok(there());
    return { go: () => store.forgetScope({ characterId: CARD, providerScope: 'p' }, async stored => { await bin.put(entry('chat', '画像'), stored); }),
      look: () => { const kept = inTheBin(directory).length; seen.add(`${there()} ${kept}`); return there() ? kept === 0 : kept === 2; } };
  }, true).finally(() => assert.ok([...seen].every(state => ['true 0', 'false 2'].includes(state)), [...seen].join(', ')));
});

test('the bin: found back is back and out of the bin', () => whereverItEnds(async directory => {
  const bin = new MemoryRecycleBin(directory); await bin.load();
  const one = await bin.put(entry('nickname', '昵称'), { on: true }), switches = new InterconnectStore(directory); await switches.load();
  return { go: async () => { const { data } = await bin.read(one.id); await switches.setEnabled((data as { on: boolean }).on); await bin.remove(one.id); },
    look: () => [json(directory, 'interconnect.json')?.enabled ?? false, inTheBin(directory).length] };
}, [true, 0]));

test('the bin: what a cut-off write of an entry left (the deleted words are in it) goes at the next start, by its old name and its new one', async () => {
  const directory = await mkdtemp(path.join(root, 'profile-')), folder = path.join(directory, 'recycle-bin', CARD);
  const bin = new MemoryRecycleBin(directory); await bin.load();
  const one = await bin.put(entry('nickname', '昵称'), { nickname: '小测' });
  for (const tail of ['4321.0123abcd', CARD]) await writeFile(path.join(folder, `${CARD}.data.json.${tail}.tmp`), 'cut');
  await new MemoryRecycleBin(directory).load();
  assert.deepEqual(readdirSync(folder).sort(), [`${one.id}.data.json`, `${one.id}.json`].sort());
});

test('standing still for a held file is counted in time, not in tries', () => {
  let tries = 0;
  assert.equal(within(() => { tries++; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 120); return false; }), false);
  assert.ok(tries <= 4, `${tries} tries of 120 ms`);
});

test('a file another program holds for a moment is still taken away', { skip: process.platform !== 'win32' }, async () => {
  const file = path.join(await mkdtemp(path.join(root, 'held-')), 'held.json');
  await writeFile(file, '{}');
  const holder = spawn('powershell.exe', ['-NoProfile', '-Command',
    "$ErrorActionPreference = 'Stop'; $h = [IO.File]::Open($env:HELD_FILE, 'Open', 'Read', 'Read'); try { 'held'; $null = [Console]::In.ReadLine() } finally { $h.Close() }"],
  { env: { ...process.env, HELD_FILE: file } });
  const lines = createInterface({ input: holder.stdout }), closed = once(holder, 'close');
  const real = fsp.rm;
  let refusals = 0;
  // Keep the real Windows lock until removeWhole has actually retried. Its next attempt must still do the deletion.
  const observe: typeof rm = async (target, options) => {
    try { await real(target, options); }
    catch (error) {
      if (target === file && ['EBUSY', 'EPERM', 'EACCES'].includes((error as NodeJS.ErrnoException).code ?? '') && ++refusals === 2) {
        holder.stdin.end('release\n');
        assert.deepEqual(await closed, [0, null]);
      }
      throw error;
    }
  };
  try {
    assert.equal(await bounded(Promise.race([once(lines, 'line').then(([line]) => line), closed.then(() => 'closed')])), 'held');
    Object.assign(fsp, { rm: observe }); syncBuiltinESMExports();
    await assert.doesNotReject(removeWhole(file));
    assert.ok(refusals >= 2, 'the first deletion and at least one retry met the lock');
    assert.equal(existsSync(file), false);
  } finally {
    Object.assign(fsp, { rm: real }); syncBuiltinESMExports();
    lines.close();
    if (holder.stdin.writable) holder.stdin.end();
    await closed;
  }
});

test('a usual quit waits for these too: nobody else does', async () => {
  const directory = await mkdtemp(path.join(root, 'profile-')), switches = new InterconnectStore(directory), tasks = new ClaudeTaskSwitch(directory, null), bin = new MemoryRecycleBin(directory);
  await switches.load(); await tasks.set(true); await bin.load();
  const one = await bin.put(entry('nickname', '昵称'), { nickname: '小测' });
  void switches.setEnabled(false); void tasks.set(false); void bin.deleteForGood(one.id); void bin.setRetentionDays(20);
  await turn();
  await lastWrites.settled(); // what the quit waits for once every step had its turn (electron/wiring/quit-wiring.ts)
  assert.deepEqual([json(directory, 'interconnect.json')?.enabled, existsSync(path.join(directory, 'claude-tasks.json')), inTheBin(directory), json(directory, 'recycle-bin', 'settings.json')?.days], [false, false, [], 20]);
});

// ---- a new store that writes by itself is found here
/** Who may write without at-once.ts, and what the end of the session costs there. Anything else: electron/foundation/atomic-file.ts, or lastWrites.run around it. */
const WRITES_BY_ITSELF: Readonly<Record<string, string>> = {
  'electron/mood/mood-file.ts': 'goes through lastWrites itself',
  'electron/memory/archive-file.ts': 'the lines do; only a new, empty archive is made here',
  'electron/memory/app-session/host.ts': 'the last write of a session is synchronous',
  'electron/memory/recycle/ports.ts': 'found back from the bin: what does not get back in time is still in the bin',
  'electron/actions/motion-library.ts': 'downloaded; a file that is not whole is seen by its checksum and fetched again',
  'electron/senses/pose/component-store.ts': 'downloaded, checked, put in place as a whole',
  'electron/stage/model-profile-store.ts': 'worked out again when it is missing',
  'electron/safety/agent-channel/credentials.ts': 'made anew at every start',
  'electron/brain/claude-quiet/index.ts': 'made for one process',
  'electron/safety/assistant/endpoint.ts': 'made for one process',
  'electron/safety/claude-tasks/permission-server.ts': 'made for one process',
  'electron/safety/codex-images.ts': 'made for one process',
  'electron/safety/codex.ts': 'made for one process',
  'electron/brain/reply-latency.ts': 'a line of timings',
  'electron/safety/agent-channel/audit.ts': 'a line of the log of calls',
  'electron/desktop-shortcut.ts': 'the shortcut is looked at again at the next start',
  'electron/wiring/cards-wiring.ts': 'an export into a file the user chose',
  'electron/cards/character-sticker-store.ts': 'nobody can make a sticker now (cards-ready-wiring.ts)',
  'electron/initiative/give/store.ts': 'a thing given in that very moment is not kept; the ones before it are',
  'electron/initiative/her-folder/store.ts': 'a file she writes in that very moment; the version before it stays',
  'electron/voice/voice-keep/host.ts': 'a line of notes of a tool for comparing voices (its switch is written synchronously)',
  'electron/voice/voice-keep/store.ts': 'the sentence she is saying, of the same tool',
};

test('every store that writes by itself is known, with what that costs', () => {
  const found = (readdirSync('electron', { recursive: true }) as string[]).map(name => `electron/${name.replaceAll('\\', '/')}`)
    .filter(file => file.endsWith('.ts') && !file.startsWith('electron/foundation/'))
    .filter(file => /import \{[^}]*\b(?:writeFile|appendFile)\b[^}]*\} from ['"]node:fs\/promises['"]/.test(readFileSync(file, 'utf8')));
  assert.deepEqual(found.sort(), Object.keys(WRITES_BY_ITSELF).sort());
});
