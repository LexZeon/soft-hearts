// Which e-mail address Claude Code puts in front of her first message (docs/claude/2026-12-22-envelope-words.md): asked of Claude Code
// itself in the background, kept in memory only; without an answer the last gate takes any address for it (tests/reply-envelope.test.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { claudeLoginAddress, LOGIN_ADDRESS_TIMES, loginAddressOf } from '../electron/brain/claude-login-address';
import { hostEnvelopeValues, provideLoginAddress } from '../electron/brain/envelope-values';
import { connectLoginAddress } from '../electron/wiring/chat-slot-wiring';
import { EDITION } from '../shared/foundation/edition.mjs';
import { DEVELOPMENT_PROFILE_FOLDER } from '../electron/profile';

const SIGNED_IN = JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', email: 'sam.lee@example.com' });

test('the answer: an address, none (a key or a token), or not known', () => {
  assert.equal(loginAddressOf(SIGNED_IN), 'sam.lee@example.com');
  assert.equal(loginAddressOf('{"loggedIn":true,"authMethod":"oauth_token"}'), null);
  for (const answer of ['{"loggedIn":false}', '{"loggedIn":false,"email":"sam.lee@example.com"}', '{"loggedIn":true,"email":7}', '{"loggedIn":true,"email":"no address"}', 'null', '', 'Not logged in'])
    assert.equal(loginAddressOf(answer), undefined, answer);
});

test('asked some seconds after the start, never before; a failed look is tried again and keeps what was known', async () => {
  let now = 0, asked = 0, first: (() => void) | null = null, wait = -1, answer: () => Promise<string> = async () => { throw new Error('gone'); };
  const read = claudeLoginAddress({ now: () => now, ask: () => { asked++; return answer(); }, later: (run, ms) => { first = run; wait = ms; } });
  const settle = () => new Promise(resolve => setImmediate(resolve));
  now = 1e9; assert.equal(read(), undefined); assert.equal(asked, 0); assert.equal(wait, LOGIN_ADDRESS_TIMES.firstMs);
  first!(); await settle(); assert.equal(asked, 1); assert.equal(read(), undefined); assert.equal(asked, 1, 'not again at once');
  now += LOGIN_ADDRESS_TIMES.retryMs; answer = async () => SIGNED_IN; read(); read(); await settle();
  assert.equal(asked, 2, 'one at a time'); assert.equal(read(), 'sam.lee@example.com');
  now += LOGIN_ADDRESS_TIMES.againMs - 1; read(); assert.equal(asked, 2);
  now += 1; answer = async () => '{"loggedIn":false}'; assert.equal(read(), 'sam.lee@example.com'); await settle();
  assert.equal(asked, 3); assert.equal(read(), 'sam.lee@example.com', 'signed out: the process that runs was still told it');
});

test('the gate reads it with this computer\'s own values; a reader that throws is "not known"', t => {
  t.after(() => provideLoginAddress(() => undefined));
  assert.equal(hostEnvelopeValues().address, undefined);
  provideLoginAddress(() => 'sam.lee@example.com');
  const values = hostEnvelopeValues();
  assert.equal(values.address, 'sam.lee@example.com'); assert.equal(values.platform, process.platform);
  assert.match(values.folder, /claude-chat$/); assert.ok(values.systemVersion && values.systemNames.length);
  provideLoginAddress(() => { throw new Error('x'); }); assert.equal(hostEnvelopeValues().address, undefined);
});

test('connected only where her chat is Claude Code, and only in the user\'s own profiles (a test profile starts no process)', t => {
  t.after(() => provideLoginAddress(() => undefined));
  let made = 0; const reader = () => { made++; return () => 'sam.lee@example.com'; };
  assert.equal(connectLoginAddress('C:/tmp/soft-hearts-test-1', EDITION, reader), false);
  assert.equal(connectLoginAddress(`C:/data/${DEVELOPMENT_PROFILE_FOLDER}`, { ...EDITION, slots: { ...EDITION.slots, chat: 'another-agent' } } as typeof EDITION, reader), false);
  assert.equal(made, 0); assert.equal(hostEnvelopeValues().address, undefined);
  assert.equal(connectLoginAddress(`C:/data/${DEVELOPMENT_PROFILE_FOLDER}`, EDITION, reader), true);
  assert.equal(hostEnvelopeValues().address, 'sam.lee@example.com');
});
