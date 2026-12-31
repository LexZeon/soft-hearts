// Whom a typed line is for is settled when it is sent (T-2075-01), and a line that came back into its box can always be sent again
// (docs/claude/2026-12-28-returned-line.md). The page's real sendChat with the host's own ledger; no model is called.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setHandedLineGate } from '../electron/brain/handed-line-gate';
import { stageTurn } from '../electron/brain/turn-owner/stage-turn';
import { chatWorld, settle } from './helpers/chat-world';
import { deferred, sender, tick } from './helpers/page-sender';

test('the chat page keeps the addressee from before waiting for a shared frame', async () => {
  for (const retrying of [false, true]) {
    const s = sender(), frame = deferred<unknown[]>();
    const card = (id: string) => ({ id, name: id, personality: '沉稳', voice: { provider: 'system', voiceId: '' },
      greeting: '', description: '', scenario: '', examples: '', systemPrompt: '', understandingNotes: '' });
    const w = chatWorld({ env: { characterCards: { getActive: () => card('c1'), getCard: card } } });
    (w.env.companion as { speechScopeOf?: (id: string) => string }).speechScopeOf = id => 'seat ' + id;
    let selected = 'c2';
    setHandedLineGate({ open: () => true, sent() {}, addressee: () => selected });
    try {
      s.input.value = '看这里';
      const here = { currentScope: () => ({ characterId: 'c1' }), speechScopeOf: (id?: string) => 'seat ' + id };
      s.ports.note = async (id, retry) => { if (id) stageTurn.announce(here, 1, id, retry); };
      s.ports.shared = () => frame.promise;
      s.ports.chat = async request => { await w.chat(1, request); };
      if (retrying) {
        s.ports.save = async () => false;
        assert.equal(await s.send(false, true), 'save-failed');
        s.setActive(null); // our fake onStream records the save error instead of clearing its turn
        selected = 'c3'; s.ports.save = async () => true;
      }
      const result = s.send(false, true);
      await tick(); selected = 'c3'; frame.resolve([]);
      assert.equal(await result, 'sent');
      await settle(() => w.settled(retrying ? 'id-2' : 'id-1'), 'answered');
      assert.equal((w.env.turnOptions as { characterId?: string }).characterId, 'c2');
    } finally { setHandedLineGate(null); }
  }
});

test('an address belongs to one window and one attempt, and never falls to somebody else unasked', () => {
  const here = (id: string, there: readonly string[] = ['c1', 'c2']) => ({ currentScope: () => ({ characterId: id }), speechScopeOf: (who?: string) => { if (!there.includes(who!)) throw Error('不在'); return who!; } });
  const request = (id: string) => ({ reserved: true, id });
  stageTurn.announce(here('c1'), 2, 'pin-1');
  assert.throws(() => stageTurn.receive(1, request('pin-1')), /已改变/, 'another window');
  assert.equal(stageTurn.receive(2, request('pin-1')), 'c1');
  assert.throws(() => stageTurn.receive(2, request('pin-1')), /已改变/, 'once only');
  for (let i = 0; i < 128; i++) stageTurn.announce(here('c1'), 2, 'newer-' + i);
  stageTurn.announce(here('c2'), 2, 'pin-2', 'pin-1');
  assert.throws(() => stageTurn.receive(2, request('pin-2')), /已改变/, 'a line the host knows nothing of any more is not given to the one who is here');
  stageTurn.announce(here('c1'), 2, 'pin-3');
  stageTurn.announce(here('c2'), 2, 'pin-4', 'pin-3');
  assert.equal(stageTurn.receive(2, request('pin-4')), 'c1', 'she still stands there: it stays hers');
  stageTurn.announce(here('c2', ['c2']), 2, 'pin-5', 'pin-4');
  assert.throws(() => stageTurn.receive(2, request('pin-5')), /再发一次就说给现在这位/, 'she left: said once');
  stageTurn.announce(here('c2', ['c2']), 2, 'pin-6', 'pin-5');
  assert.equal(stageTurn.receive(2, request('pin-6')), 'c2', 'and then it is for the one who is here');
});

test('at the real door: the one it was for has left, the line comes back once and its next try is for the one who is here', async () => {
  const w = chatWorld(), gone = new Set<string>();
  const here = { currentScope: () => ({ characterId: 'c1' }), speechScopeOf: (id?: string) => { if (gone.has(id!)) throw Error('不在'); return 'seat ' + id; } };
  (w.env.companion as { speechScopeOf?: (id: string) => string }).speechScopeOf = here.speechScopeOf;
  const line = (id: string) => ({ id, reserved: true, messages: [{ role: 'user', content: '只说给你' }], attachments: [] });
  setHandedLineGate({ open: () => true, sent() {}, addressee: () => (gone.has('c2') ? null : 'c2') });
  try {
    stageTurn.announce(here, 9, 'door-1'); gone.add('c2');
    await assert.rejects(async () => { await w.chat(9, line('door-1')); }, /再发一次就说给现在这位/);
    stageTurn.announce(here, 9, 'door-2', 'door-1');
    let to: string | null = null; try { to = stageTurn.receive(9, line('door-2')); } catch { /* refused a second time */ }
    assert.equal(to, 'c1', 'told once, not twice');
  } finally { setHandedLineGate(null); }
});

let windows = 100;
/** The page and the host's own ledger of whom a line is for, joined as electron/wiring does it; each its own window (the ledger is the host's one). */
function talkingTo(who: string) {
  const s = sender(), went: [string, string][] = [], from = ++windows;
  const at = { who, gone: new Set<string>(), changing: false, down: false };
  const companion = {
    currentScope: () => { if (at.changing) throw Error('正在更换角色。'); return { characterId: at.who }; },
    speechScopeOf: (id?: string) => { if (at.changing || at.gone.has(id!)) throw Error('不在'); return 'seat ' + id; },
    currentSpeechScope: () => 'seat ' + at.who,
  };
  s.ports.note = async (id, retry) => { if (id) stageTurn.announce(companion, from, id, retry); };
  s.ports.chat = async request => {
    const to = stageTurn.receive(from, request)!, left = stageTurn.left(companion as never, to);
    if (left) await left.catch(error => { stageTurn.refused(from, request); throw error; });
    if (at.down) throw Error('连接失败');
    went.push([request.messages.at(-1).content, to]);
  };
  const press = async () => { const outcome = await s.send(); s.setActive(null); return outcome; };
  return { s, at, went, press };
}

test('a line that came back can always be sent again: after a long outage, with more written behind it, after a change of character', async t => {
  await t.test('an outage of ten minutes, the same words', async () => {
    const { s, at, went, press } = talkingTo('c1'), now = Date.now;
    at.down = true; s.input.value = '在吗';
    assert.equal(await press(), 'host-refused'); assert.equal(s.input.value, '在吗');
    try { Date.now = () => now() + 600_000; at.down = false; assert.equal(await press(), 'sent'); } finally { Date.now = now; }
    assert.deepEqual(went, [['在吗', 'c1']]);
  });
  await t.test('more was written while it was on its way, nobody changed: it all goes at the next press', async () => {
    const { s, at, went, press } = talkingTo('c1');
    at.down = true; s.input.value = '在吗';
    const first = press(); await tick(); s.input.value = '想你了';
    assert.equal(await first, 'host-refused'); assert.equal(s.input.value, '在吗\n想你了');
    at.down = false; assert.equal(await press(), 'sent');
    assert.deepEqual(went, [['在吗\n想你了', 'c1']]);
  });
  await t.test('sent in the middle of a change: refused once, then it goes to the one who came', async () => {
    const { s, at, went, press } = talkingTo('c1');
    at.changing = true; s.input.value = '你好';
    assert.equal(await press(), 'host-refused');
    at.changing = false; at.who = 'c2'; assert.equal(await press(), 'sent');
    assert.deepEqual(went, [['你好', 'c2']]);
  });
});

test('words meant for someone who is no longer there go to nobody else unasked: refused once and said, sent at the next press', async t => {
  await t.test('the line itself', async () => {
    const { s, at, went, press } = talkingTo('c1');
    at.down = true; s.input.value = '只说给你'; await press();
    at.down = false; at.who = 'c2'; at.gone.add('c1');
    assert.equal(await press(), 'host-refused'); assert.deepEqual(went, []); assert.equal(s.input.value, '只说给你');
    assert.match(String(s.events.at(-1).text), /再发一次就说给现在这位/);
    assert.equal(await press(), 'sent'); assert.deepEqual(went, [['只说给你', 'c2']]);
  });
  await t.test('she left while it was at the door: told once, not twice', async () => {
    const { s, at, went, press } = talkingTo('c1'), note = s.ports.note;
    s.input.value = '只说给你'; s.ports.note = async (id, retry) => { await note(id, retry); at.who = 'c2'; at.gone.add('c1'); };
    assert.equal(await press(), 'host-refused'); s.ports.note = note;
    assert.equal(await press(), 'sent'); assert.deepEqual(went, [['只说给你', 'c2']]);
  });
  await t.test('a line for one and a draft for another', async () => {
    const { s, at, went, press } = talkingTo('c1');
    at.down = true; s.input.value = '给乙的';
    const first = press(); await tick(); s.input.value = '给丙的'; await first;
    at.down = false; at.who = 'c2'; // c1 still stands beside her
    assert.equal(await press(), 'host-refused'); assert.deepEqual(went, []); assert.equal(s.input.value, '给乙的\n给丙的');
    assert.equal(await press(), 'sent'); assert.deepEqual(went, [['给乙的\n给丙的', 'c2']]);
  });
  await t.test('she is still there: the same words still go to her, whoever was clicked since', async () => {
    const { s, at, went, press } = talkingTo('c1');
    at.down = true; s.input.value = '给乙的'; await press();
    at.down = false; at.who = 'c2'; assert.equal(await press(), 'sent');
    assert.deepEqual(went, [['给乙的', 'c1']]);
  });
});
