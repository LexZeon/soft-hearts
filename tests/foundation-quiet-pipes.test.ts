// electron/foundation/quiet-pipes.ts: a console write that fails because whoever started the app stopped reading must not become an
// uncaught exception (in the app: a blocking "JavaScript error in the main process" dialog over her).
// The second test is the real thing: a child process whose standard output pipe the parent closes, with and without the guard.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { Writable } from 'node:stream';
import test from 'node:test';
import { quietBrokenPipes, swallowedPipeErrors } from '../electron/foundation/quiet-pipes';

const brokenPipe = () => Object.assign(new Error('write EPIPE'), { code: 'EPIPE' });

test('a failed console write is swallowed and counted; asking twice adds one listener', async () => {
  const stream = new Writable({ autoDestroy: false, write(_chunk, _encoding, done) { done(brokenPipe()); } });
  const before = swallowedPipeErrors();
  quietBrokenPipes([stream]);
  quietBrokenPipes([stream]);
  assert.equal(stream.listenerCount('error'), 1);
  stream.write('a line nobody reads');
  await new Promise(resolve => { setImmediate(resolve); });
  assert.equal(swallowedPipeErrors(), before + 1, 'without the listener this write is an uncaught exception and the test run dies');
});

interface Ended { code: number | null; stderr: string }

/** Runs the child, stops reading its standard output once it is ready, and waits for it to end. */
function runChild(mode: 'guard' | 'bare'): Promise<Ended> {
  const script = path.join(process.cwd(), 'tests', 'fixtures', 'quiet-pipes-child.ts');
  const child = spawn(process.execPath, ['--import', 'tsx', script, mode], { stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  let closed = false;
  child.stderr.on('data', chunk => {
    stderr += String(chunk);
    if (!closed && stderr.includes('ready')) { closed = true; child.stdout.destroy(); }
  });
  const limit = setTimeout(() => { child.kill(); }, 30_000);
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', code => { clearTimeout(limit); resolve({ code, stderr }); });
  });
}

test('a real pipe the parent stopped reading: with the guard the process lives on, without it the write takes it down', async () => {
  const guarded = await runChild('guard');
  assert.equal(guarded.code, 0, guarded.stderr);
  assert.match(guarded.stderr, /done swallowed=true/u, 'the writes really failed, and were swallowed');
  const bare = await runChild('bare');
  assert.notEqual(bare.code, 0, 'the control: this is the failure the guard is for');
  assert.match(bare.stderr, /EPIPE|EOF|broken pipe/iu);
});
