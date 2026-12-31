// The hidden marks of her finished reply (electron/wiring/brain-reply-marks-wiring.ts): handed on once, with whose reply it was, and not at all when the
// reply was stopped. The app's own chat turn; made-up words only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { chatWorld, evaluate, settle } from './helpers/chat-world';
import { wiringFunction } from './helpers/wiring-source';

test('a finished reply hands its marks on, with her card and whose reply it was; a stopped one hands on nothing', async () => {
  const handed: { markers: readonly string[]; card: { id: string }; owner: string | undefined }[] = [];
  const stream = ['好呀。', '⟪milestone⟫'], env = { handReplyMarks: (given: typeof handed[number]) => { handed.push({ ...given, markers: [...given.markers] }); } };
  const whole = chatWorld({ stream, beats: true, passThrough: true, env });
  whole.send('whole', '在吗'); await settle(() => whole.settled('whole'), 'whole');
  assert.equal(handed.length, 1); assert.deepEqual(handed[0].markers, ['milestone']); assert.equal(typeof handed[0].card.id, 'string'); assert.equal(handed[0].owner, handed[0].card.id);
  const stopped = chatWorld({ stream, beats: true, passThrough: true, hold: true, env });
  stopped.send('stopped', '在吗'); await settle(() => stopped.tasks.length > 0, 'asked'); stopped.pending.get('stopped')!.controller.abort(); stopped.release(); await settle(() => stopped.settled('stopped'), 'stopped');
  assert.equal(handed.length, 1, 'nothing of a reply the user stopped');
});

test('every keeper of a mark is handed them, with her card or whose reply it was', () => {
  const kept: unknown[] = [], keeper = (name: string) => (...given: unknown[]) => { kept.push([name, ...given]); };
  const hand = evaluate<(marks: unknown) => void>(`${wiringFunction('handReplyMarks').replace(/^export /u, '')}\nreturn handReplyMarks;`,
    { milestoneReplyDone: keeper('milestone'), objectReplyDone: keeper('notes'), unboundPlaceMarks: keeper('place'), halfGesture: { replyDone: keeper('hand') }, hands: { host: { replyDone: keeper('high five') } } });
  const card = { id: 'her-b' }, relationship = {}, markers = ['half|left'];
  hand({ markers, card, relationship, owner: 'her-b' });
  assert.deepEqual(kept, [['milestone', card, relationship, markers], ['notes', card, relationship, markers], ['place', markers, 'her-b'], ['hand', markers, 'her-b'], ['high five', markers, 'her-b']]);
  kept.length = 0; hand({ markers: [], card, relationship, owner: undefined });
  assert.deepEqual(kept.slice(-2), [['hand', [], null], ['high five', [], null]], 'no one named: the desktop companion');
});
