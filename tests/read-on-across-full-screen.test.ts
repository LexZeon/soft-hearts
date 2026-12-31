/**
 * She is reading a reply and the user goes to the full screen, or leaves it (trial of f25fe70bf, B7; docs/claude/2026-12-26-night-readon.md):
 * with 'read-on' open she goes on from the next sentence and her words so far are in the bubble she is at; without it, both ways end the
 * reading, as before. The world is real except Electron's windows (tests/helpers/read-on-world.ts).
 */
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { readOnWorld, type ReadOnWorld, type ReadOnWorldOptions } from './helpers/read-on-world';

const BODY = '第一句。第二句。第三句。第四句。', FIRST = '第一句。';
const world = async (t: TestContext, options: ReadOnWorldOptions) => { const w = await readOnWorld(options); t.after(() => w.dispose()); return w; };
/** One sentence from asking to its end; its index, or null when none was given or none may sound. */
async function read(w: ReadOnWorld, prior?: number): Promise<number | null> {
  const piece = await w.ask(prior); if (!piece) return null;
  const heard = await w.sound(piece.index); heard?.stop(); return heard ? piece.index : null;
}
async function rest(w: ReadOnWorld, prior: number): Promise<number[]> { const out: number[] = []; for (let at: number | null = prior; (at = await read(w, at)) !== null;) out.push(at); return out; }

for (const reader of ['companion', 'controls'] as const) for (const way of ['out', 'home'] as const) {
  const start = async (t: TestContext, on: boolean) => { const w = await world(t, { on, reader }); if (way === 'home') await w.enter(); w.write(BODY, true); return w; };
  const change = (w: ReadOnWorld) => way === 'out' ? w.enter() : w.exit();

  test(`${reader} reads, ${way}: switched while a sentence sounds, every later one is read once and the bubble there has the words so far`, async t => {
    const w = await start(t, true);
    assert.equal(await read(w), 0);
    const piece = await w.ask(0), heard = await w.sound(piece!.index);
    await change(w);
    assert.deepEqual(w.cancelled, []);
    assert.equal(w.shows(), BODY.slice(0, 8), 'the two sentences she has said, not the ones to come');
    heard!.stop();
    assert.deepEqual(await rest(w, 1), [2, 3]);
    assert.equal(w.shows(), BODY); assert.deepEqual(w.cancelled, []);
  });

  test(`${reader} reads, ${way}, not opened: the switch ends the reading (as before)`, async t => {
    const w = await start(t, false);
    assert.equal(await read(w), 0);
    await change(w);
    assert.ok(w.cancelled.includes('switch') || w.cancelled.includes('hidden')); assert.equal(w.plans.busy, false);
    assert.equal(await read(w, 0), null);
  });

  test(`${reader} reads, ${way}: switched between a sentence given and its sound: that one sounds there, once`, async t => {
    const w = await start(t, true), piece = await w.ask();
    await change(w);
    const heard = await w.sound(piece!.index); assert.ok(heard, 'it may sound at the new bubble'); assert.equal(w.shows(), FIRST); heard.stop();
    assert.deepEqual(await rest(w, 0), [1, 2, 3]);
  });

  test(`${reader} reads, ${way}: switched while the reply is still being written: the later words are read too`, async t => {
    const w = await world(t, { on: true, reader }); if (way === 'home') await w.enter();
    w.write('第一句。第二句。第'); assert.equal(await read(w), 0);
    await change(w); assert.equal(w.shows(), FIRST);
    w.write('三句。第四句。', true);
    assert.deepEqual(await rest(w, 0), [1, 2, 3]); assert.equal(w.shows(), BODY);
  });
}

test('out while she is still thinking: her reply is read there from its first word', async t => {
  const w = await world(t, { on: true }); w.think(); await w.enter(); assert.equal(w.shows(), null);
  w.write(BODY, true); assert.equal(await read(w), 0); assert.deepEqual(await rest(w, 0), [1, 2, 3]); assert.equal(w.shows(), BODY);
});

test('switched while a sentence waits for a bubble: it is given out only once the bubble she has now shows this reply', async t => {
  const out = await world(t, { on: true }); out.face(false); out.write(BODY, true);
  let given: number | null | undefined; void out.ask().then(piece => { given = piece?.index ?? null; });
  await out.settle(); assert.equal(given, undefined, 'her small bubble is not in sight');
  await out.enter(); assert.equal(given, 0); assert.deepEqual(out.cancelled, []);

  const home = await world(t, { on: true }); await home.enter(); home.write(BODY, true); home.host.readAloud.ended('reply'); given = undefined;
  void home.ask().then(piece => { given = piece?.index ?? null; }); await home.settle(); assert.equal(given, undefined);
  home.face(false); await home.exit(); assert.equal(given, undefined, 'not at a bubble nobody can see');
  home.face(true); await home.settle(); assert.equal(given, 0); assert.deepEqual(home.cancelled, []);
});

test('there and back in one reading, and back again: no sentence twice, none lost', async t => {
  const w = await world(t, { on: true }); w.write(BODY, true); const heard = [await read(w)];
  await w.enter(); heard.push(await read(w, 0)); await w.exit(); heard.push(await read(w, 1)); await w.enter(); heard.push(await read(w, 2));
  assert.deepEqual(heard, [0, 1, 2, 3]); assert.equal(w.shows(), BODY);
});

test('her mouth moves at once where she went, while a sentence sounds; quiet, it does not', async t => {
  const w = await world(t, { on: true }); w.write(BODY, true);
  const piece = await w.ask(), heard = await w.sound(piece!.index); w.mouth.length = 0;
  await w.enter(); assert.deepEqual(w.mouth, [true]); heard!.stop();
  const quiet = await world(t, { on: true }); quiet.write(BODY, true); await read(quiet); quiet.mouth.length = 0; await quiet.enter(); assert.deepEqual(quiet.mouth, []);
});

test('a bubble that shows the whole text at once (it does not follow her voice) has it all there too', async t => {
  const w = await world(t, { on: true, follow: false }); w.write(BODY, true);
  await w.enter(); assert.equal(w.shows(), BODY); assert.deepEqual(w.cancelled, []);
});

test('nothing goes on: you pressed stop, she is someone else now, a call is on, someone else on the stage speaks', async t => {
  for (const way of ['out', 'home'] as const) for (const why of ['stop', 'character', 'call', 'other'] as const) {
    const w = await world(t, { on: true }); if (way === 'home') await w.enter();
    w.write(BODY, true); assert.equal(await read(w), 0);
    if (why === 'stop') w.wired.cancelCompletedReply(undefined, 'stop');
    if (why === 'character') w.plans.clear();
    if (why === 'call') w.call.on = true;
    if (why === 'other') w.styles.ownerOf = () => 'someone-else';
    if (way === 'out') await w.enter(); else await w.exit();
    assert.equal(await read(w, 0), null, `${way} ${why}`); assert.equal(w.plans.busy, false, `${way} ${why}`);
    if (way === 'out') assert.equal(w.host.bubbleHold.holding, null, `${why}: her full-screen bubble is not opened for it`);
  }
});

test('reading aloud is switched off: her reply has a plan nobody reads, and a later switch brings no bubble of it up', async t => {
  for (const way of ['out', 'home'] as const) {
    const w = await world(t, { on: true, voiceOff: true }); if (way === 'home') await w.enter();
    w.write(BODY, true);
    if (way === 'out') await w.enter(); else await w.exit();
    assert.deepEqual(w.cancelled, ['switch'], way);
    if (way === 'out') assert.equal(w.shows(), null);
  }
});

test('she cannot come out after all (her page there fails): she is still in the small window and reads on', async t => {
  const w = await world(t, { on: true }); w.write(BODY, true); assert.equal(await read(w), 0);
  await w.enter(false); assert.deepEqual(w.modes, ['entering', 'normal']); assert.equal(w.companion.visible, true);
  assert.deepEqual(await rest(w, 0), [1, 2, 3]); assert.deepEqual(w.cancelled, []);
});

test('nothing is being read: no bubble goes up by itself out there', async t => {
  const w = await world(t, { on: true }); await w.enter(); assert.equal(w.shows(), null); assert.deepEqual(w.mouth, []);
});

test('she is not to be seen at home (put away in the tray while out): it ends', async t => {
  const w = await world(t, { on: true }); await w.enter(); w.write(BODY, true); assert.equal(await read(w), 0);
  w.companion.showInactive = () => {}; await w.exit();
  assert.deepEqual(w.cancelled, ['switch']); assert.equal(await read(w, 0), null);
});

// The microphone turned on while she reads (src/voice/completed-reply-speech-queue.ts finishCurrent): that sentence plays out, nothing more of the
// reply is asked for, and the window says the reading is over. The host's plan is still there for a quarter of an hour.
const over = (w: ReadOnWorld) => { w.plans.noteHeard('reply', -1, 'over'); w.host.bubbleHold.release('reply', 'over'); }; // the wiring's two calls for that fact

test('she was cut short and the window said so: a later switch brings no old bubble up, either way', async t => {
  for (const way of ['out', 'home'] as const) {
    const w = await world(t, { on: true }); if (way === 'home') await w.enter();
    w.write(BODY, true); assert.equal(await read(w), 0); over(w);
    if (way === 'out') await w.enter(); else await w.exit();
    assert.deepEqual(w.cancelled, ['switch'], way); assert.equal(w.plans.busy, false, way);
    if (way === 'out') assert.equal(w.shows(), null, 'no bubble of what she stopped reading goes up out there');
  }
});

test('cut before her first sentence, while the reply is still being written: the switch does not take it up either', async t => {
  const w = await world(t, { on: true }); w.write('第一句。第'); over(w); w.write('二句。', true);
  await w.enter(); assert.equal(w.shows(), null); assert.deepEqual(w.cancelled, ['switch']);
});

test('after a cut reading, her next reply is carried over as ever', async t => {
  const w = await world(t, { on: true }); w.write(BODY, true); over(w); w.plans.clear();
  w.plans.record(100, 'reply', 'scope', BODY); assert.ok(w.plans.readingNow(), 'a new plan is read on');
});

test('T-1967: the second time out, the bubble again holds the sentences she has not come to', async t => {
  const w = await world(t, { on: true }); w.write(BODY, true); assert.equal(await read(w), 0);
  await w.enter(); assert.equal(w.shows(), FIRST); assert.equal(await read(w, 0), 1);
  await w.exit(); assert.equal(await read(w, 1), 2);
  await w.enter(); assert.equal(w.shows(), BODY.slice(0, 12), 'three said, the fourth not yet');
  assert.deepEqual(await rest(w, 2), [3]); assert.equal(w.shows(), BODY);
});
