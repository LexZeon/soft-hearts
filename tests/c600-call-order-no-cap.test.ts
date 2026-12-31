// c600 item 4: a turn is one Claude Code process and may make many host calls. The ids it saw are all kept (no cap), so a repeat is
// still refused and a new id with its own announcement is never refused for being late in a long turn.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CallAnnouncements } from '../electron/safety/assistant/call-order';
import { within } from './helpers/until';


test('a legitimate turn with many announced tool calls does not lose the later calls', async () => {
  const calls = new CallAnnouncements(1_000);
  for (let i = 0; i < 300; i++) {
    calls.announce({ tool: 'get_status', id: `k${i}` });
    assert.equal(await calls.wait('get_status', `k${i}`), 'own');
  }
  calls.announce({ tool: 'get_status', id: 'k-next' });
  assert.equal(await calls.wait('get_status', 'k-next'), 'own', 'a call late in a long turn with its own announced id was refused');
  calls.end();
});

test('after many calls every earlier id is still refused as a repeat', async () => {
  const calls = new CallAnnouncements(1_000);
  for (let i = 0; i < 300; i++) {
    calls.announce({ tool: 'get_status', id: `k${i}` });
    assert.equal(await calls.wait('get_status', `k${i}`), 'own');
  }
  for (const id of ['k0', 'k1', 'k150', 'k299']) assert.equal(await within(calls.wait('get_status', id)), 'mismatch', `${id} was forgotten`);
  calls.end();
});
