// A pause has no confirmed speaker. Use the real call host and its fake CLI. The extra
// full stop is insignificant to matching, but identifies the reply the CLI echoed.
import assert from 'node:assert/strict';
import test from 'node:test';
import { localDateKey } from '../electron/memory/diary/diary-dates';
import { CALL_UNSAID_NOTE_ZH } from '../shared/voice/call-unsaid-note';
import { CALL_TEST, callWorld, until, type CallWorld } from './helpers/call-add-on-harness';
import { steadyClock } from './helpers/steady-clock';

steadyClock(1, 12);
const character = 'fixture-character', paused = '我今天有点累', final = paused + '。';
const address = (name: string) => '用户同意你这样称呼用户：“' + name + '”。自然地用，不必每句都叫。';
const archived = (w: CallWorld) => (w.records() as { messages: { role: string; content: string }[] }[])
  .flatMap(record => record.messages.map(message => message.role + ':' + message.content));
const sent = async (w: CallWorld) => (await w.claude.inputs()).filter(row => row.user !== undefined);

async function turn(w: CallWorld, text: string) {
  const before = w.starts().length;
  await w.say(text);
  await until(() => w.starts().length > before, 'the turn to start');
  const id = w.starts().at(-1)!;
  await until(() => w.completed.includes(id), 'the reply to ' + text);
  w.voiced(id); w.quiet(); w.fire();
  await until(() => !w.host.busy, 'the turn to end');
  return id;
}

async function warm(w: CallWorld, named: boolean) {
  if (named) await w.service.relationship.setNickname(character, '小满');
  await turn(w, '你好呀');
  const first = await sent(w);
  assert.equal(first.length, 1);
  assert.equal(first[0].prompt!.includes(address('小满')), named);
}

async function pause(w: CallWorld) {
  const rewards = w.rewards.length, events = w.events.length, before = archived(w);
  assert.equal(before.length, 2);
  assert.equal(await w.pause(paused), true);
  await until(async () => (await sent(w)).length >= 2, 'the pause to reach the fake CLI');
  const rows = await sent(w);
  assert.equal(rows.length, 2);
  assert.equal(rows[1].pid, rows[0].pid);
  assert.equal(w.events.length, events);
  assert.equal(w.rewards.length, rewards);
  assert.deepEqual(archived(w), before);
  return rewards;
}

async function answer(w: CallWorld, used: boolean) {
  const id = await turn(w, final);
  const reply = '好哒，' + (used ? paused : final);
  assert.equal(w.text(id), reply);
  assert.equal(w.read.get(id), reply);
  assert.deepEqual(w.earlyRows.map(row => row.outcome), [used ? 'used' : 'changed']);
  assert.deepEqual(archived(w).slice(2), ['user:' + final, 'assistant:' + reply]);
  const rows = await sent(w);
  assert.equal(rows.length, used ? 2 : 3);
  return rows.at(-1)!.prompt!;
}

for (const named of [false, true]) {
  test('a pause on a warm call is used once, confirmed address=' + named, CALL_TEST, async () => {
    for (const longChat of [false, true]) await callWorld(async w => {
      await warm(w, named);
      const rewards = await pause(w);
      await answer(w, true);
      assert.equal(w.rewards.slice(rewards).filter(type => type === 'chat').length, 1);
      await turn(w, '嗯，陪我说说话');
      assert.equal((await w.claude.spawns()).length, 1);
      assert.ok(!(await sent(w)).some(row => row.prompt?.includes(CALL_UNSAID_NOTE_ZH.trim())));
    }, { early: () => true, longChat });
  });

  test('visitor identified after the pause gets a fresh answer, confirmed address=' + named, CALL_TEST, async () => {
    let visitor = false;
    await callWorld(async w => {
      await warm(w, named);
      await pause(w);
      visitor = true; // Keep early enabled to exercise the leg's own speaker check.
      const actual = await answer(w, false);
      assert.ok(!actual.includes('小满'));
      assert.ok(!actual.includes('用户同意你这样称呼用户'));
    }, { early: () => true, speaker: () => visitor ? 'visitor' : undefined });
  });
}

test('visitor cannot take a held leg even with identical words, no address and no prior history', CALL_TEST, async () => {
  await callWorld(async w => {
    const persona = '公开原创角色', groupId = 'same-words';
    const held = w.service.previewVoiceLeg(paused, persona);
    const group = await w.service.beginVoiceGroup(groupId, paused, persona, { speaker: 'visitor' });
    try {
      const leg = await group.beginLeg({ groupId, replyId: 'same-reply', epoch: 'same-call', kind: 'initial', merged: false,
        inputText: paused, priorUserText: '', fromSeq: 1, throughSeq: 1, canonicalUserText: paused, segments: [] }, () => {}, { held });
      assert.equal(leg.early, false);
    } finally { await group.finish('stopped'); }
  });
});

test('changing a confirmed address during the pause discards the old reply', CALL_TEST, async () => {
  await callWorld(async w => {
    await warm(w, true);
    await pause(w);
    await w.service.relationship.setNickname(character, '小雪');
    const actual = await answer(w, false);
    assert.ok(actual.includes(address('小雪')));
    assert.ok(!actual.includes('小满'));
  }, { early: () => true });
});

test('on day seven the warm preview carries the milestone without spending it', CALL_TEST, async () => {
  await callWorld(async w => {
    await warm(w, true);
    const relationship = w.service.relationship;
    const today = new Date(Date.now()), met = new Date(today.getTime());
    met.setDate(met.getDate() - 6);
    await relationship.seed(character, { ...await relationship.snapshot(character), metDate: localDateKey(met.getTime()) });
    const marks = async () => {
      await relationship.flush();
      return (await relationship.snapshot(character)).milestones;
    };
    const line = '今天是你们认识的第 7 天';
    assert.deepEqual(await marks(), []);
    await pause(w);
    assert.ok((await sent(w))[1].prompt!.includes(line));
    assert.deepEqual(await marks(), [], 'a preview alone cannot mark the occasion told');
    await answer(w, true);
    assert.deepEqual(await marks(), [localDateKey(today.getTime()) + '#day-7']);
    await turn(w, '聊聊明天吧');
    assert.ok(!(await sent(w)).at(-1)!.prompt!.includes(line));
  }, { early: () => true });
});
