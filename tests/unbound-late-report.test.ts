// Leaving the full screen with several on stage (docs/claude/2026-12-27-box-and-import.md, T-2061): a page's report of her body that was on its
// way when its window was closed was refused and logged as a stranger's. It is let fall, for that report and our own closed windows only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { IpcFanout } from '../electron/unbound/company/ipc-fanout';
import type { UnboundIpcEvent, UnboundIpcMain } from '../electron/unbound/host-ports';
import { UNBOUND_STAGE_REQUESTS } from '../shared/unbound/company/wire';

function world() {
  const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>(), ran: string[] = [];
  const fanout = new IpcFanout({ handle: (c: string, run: never) => { handlers.set(c, run); }, removeHandler: (c: string) => { handlers.delete(c); } } as unknown as UnboundIpcMain);
  const port = (name: string) => {
    const made = fanout.port();
    for (const channel of [UNBOUND_STAGE_REQUESTS.body, UNBOUND_STAGE_REQUESTS.left]) made.ipcMain.handle(channel, () => { ran.push(`${name} ${channel}`); });
    return made;
  };
  const send = (channel: string, id: number) => handlers.get(channel)!({ sender: { id } } as unknown as UnboundIpcEvent);
  return { port, send, ran };
}
const refused = { message: '请求来源未授权。' };

test('a body report still on its way when its window closed does nothing and is not an error', () => {
  const w = world(), first = w.port('first'), other = w.port('other');
  first.own(1); other.own(2);
  w.send(UNBOUND_STAGE_REQUESTS.body, 2);
  assert.deepEqual(w.ran, [`other ${UNBOUND_STAGE_REQUESTS.body}`]);
  // Leaving: the first one's window closes; someone else's host also takes its listeners off.
  first.disown(1); other.disown(2); for (const channel of Object.values(UNBOUND_STAGE_REQUESTS)) other.ipcMain.removeHandler(channel);
  w.ran.length = 0;
  assert.equal(w.send(UNBOUND_STAGE_REQUESTS.body, 1), undefined);
  assert.equal(w.send(UNBOUND_STAGE_REQUESTS.body, 2), undefined);
  assert.deepEqual(w.ran, [], 'nobody hears it');
});

test('a stranger is refused as before, and so is anything else from a closed window', () => {
  const w = world(), first = w.port('first'); w.port('other');
  first.own(1);
  assert.throws(() => w.send(UNBOUND_STAGE_REQUESTS.body, 9), refused, 'never one of ours');
  first.disown(9);
  assert.throws(() => w.send(UNBOUND_STAGE_REQUESTS.body, 9), refused, 'letting go of what was never owned makes it nobody\'s still');
  first.disown(1);
  assert.throws(() => w.send(UNBOUND_STAGE_REQUESTS.left, 1), refused);
  assert.deepEqual(w.ran, []);
});
