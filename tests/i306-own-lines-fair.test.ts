/**
 * I-306 package 4 (docs/claude/2026-12-22-mood-own.md): her own lines are not held against the user unfairly. The app's own wiring is
 * evaluated as written (wireInitiativeInnerLoop, wireInitiativeMoments, the hands' creation) around a real MoodHost, moments, inner loop,
 * urge and wait; only the model, the windows and the other parts are stand-ins. Made-up lines only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { wiringNodes } from './helpers/wiring-source';
import { asksNoAnswer } from '../shared/behaviors/impulse/answered';
import ts from 'typescript';
import { DEFAULT_MOOD_PARAMETERS } from '../shared/foundation/mood';
import { app, MIN, SEC, flush, transpile } from './helpers/own-lines-app';

/** The wiring's own `hands = createHands({...})`, evaluated; what it was given. */
function handsOptions(needs: unknown): { answered?(characterId: string): void } {
  const found = wiringNodes((node, ast): node is import('typescript').BinaryExpression => ts.isBinaryExpression(node) && node.left.getText(ast) === 'hands' && node.right.getText(ast).startsWith('createHands('));
  assert.equal(found.length, 1);
  let got: object = {};
  new Function('__env', `with (__env) { ${transpile(`${found[0]!.node.getText(found[0]!.ast)};`)} }`)({ hands: null, needs, bodyHold: () => null, herClock: () => Date.now(), createHands: (options: object) => { got = options; return null; } });
  return got;
}

test('which lines ask for no answer: a reminder, her alarm, a watch-together remark, a reply to what you did; her openings ask', () => {
  for (const moment of ['reminder', 'her-alarm', 'screen', 'own-folder-reply', 'close-cut']) assert.equal(asksNoAnswer('moment', moment), true, moment);
  assert.equal(asksNoAnswer('touch', undefined), true);
  for (const moment of ['first-today', 'back', 'sitting', 'posture', 'fullscreen-back', 'own-folder', 'wait-answer', 'goodnight']) assert.equal(asksNoAnswer('moment', moment), false, moment);
  for (const focus of [undefined, 'mood', 'play', 'give', 'keepsake', 'rest']) assert.equal(asksNoAnswer(focus, 'reminder'), false, String(focus));
});

test('a promised reminder nobody answers costs her nothing, and still makes her wait longer before the next line; answered, it warms her as before', async () => {
  const a = await app();
  try {
    const before = { ...a.mood.get().snapshot.values };
    await a.reminder();
    assert.equal(a.mood.unansweredSpeech(), 1, 'counted as any line of hers (I-039: the next one comes after three times the wait)');
    await a.step(11 * 60);
    assert.equal(a.notes('spoke-unanswered'), 0);
    assert.ok(a.mood.get().snapshot.values.C <= before.C + 0.01);
  } finally { await a.done(); }
  const b = await app();
  try {
    await b.reminder();
    b.clock.now += MIN; b.mood.event({ type: 'chat', id: 'c1' }, 'gene'); await b.step(2);
    assert.equal(b.notes('spoke-answered'), 1);
  } finally { await b.done(); }
});

test('her own opening left alone still costs as before; her hand, what she gives and a wave each answer it instead', async () => {
  const open = async () => {
    const a = await app();
    a.chain(false); // the line is given to the urge as the inner loop's archive gives it
    assert.equal(a.mood.welcomeAttention(), true);
    a.impulse.spoke('在忙吗', 'line-1');
    return a;
  };
  const left = await open();
  try { await left.step(11 * 60); assert.deepEqual([left.notes('spoke-unanswered'), left.notes('spoke-answered'), left.mood.unansweredSpeech()], [1, 0, 1]); } finally { await left.done(); }
  const ways: [string, (a: Awaited<ReturnType<typeof app>>) => void][] = [
    ['her hand, a high five, a pinky', a => handsOptions(a.needs).answered?.('gene')],
    ['what she gives', a => { a.mood.moments.note('gave-taken', 'gene', 'g1'); }],
    ['a wave', a => { a.mood.moments.note('waved'); }],
  ];
  for (const [name, answer] of ways) {
    const a = await open();
    try {
      await a.step(30); answer(a); await a.step(2);
      assert.deepEqual([a.notes('spoke-unanswered'), a.notes('spoke-answered'), a.mood.unansweredSpeech()], [0, 1, 0], name);
      await a.step(11 * 60); assert.equal(a.notes('spoke-unanswered'), 0, name);
    } finally { await a.done(); }
  }
});

test('she waited for an answer and chose to say nothing: the same small let-down as an unanswered line, once', async () => {
  const a = await app();
  try {
    const before = { ...a.mood.get().snapshot.values };
    await a.wait();
    assert.equal(a.offered.length, 0, 'she said nothing');
    assert.equal(a.notes('spoke-unanswered'), 1);
    const after = a.mood.get().snapshot.values;
    assert.ok(after.D < before.D && after.C > before.C, JSON.stringify([before, after]));
    await a.wait();
    assert.equal(a.notes('spoke-unanswered'), 1, 'the shared cooldown');
  } finally { await a.done(); }
});

test('a line that asks nothing does not take the place of one still waiting for its answer', async () => {
  const a = await app();
  try {
    a.chain(false);
    a.impulse.spoke('在忙吗', 'line-1'); await a.step(5); a.impulse.spoke('水喝了', 'line-2', true);
    await a.step(11 * 60);
    assert.equal(a.notes('spoke-unanswered'), 1);
  } finally { await a.done(); }
});

test('answering your touch asks for none, and changes nothing about the lines still waiting', async () => {
  const a = await app();
  try {
    a.chain(false);
    assert.equal(a.mood.welcomeAttention(), true);
    a.impulse.spoke('在忙吗', 'line-1');
    await a.step(60);
    assert.equal(a.mood.touchAttention('capped', { gapMs: SEC, perHour: 9 }), true);
    const view = a.mood.get(), cue = view.snapshot.cue!;
    a.gate.setScope(`scope:${view.token}`);
    assert.equal(a.loop.loop.offerOpportunity(cue, 'touch'), true);
    await a.shown();
    assert.equal(a.mood.unansweredSpeech(), 1);
    // What she noticed you do while out takes the same road (focus touch) and is counted like any line of hers.
    await a.step(15 * 60);
    assert.equal(a.mood.unansweredSpeech(), 1);
    assert.equal(a.mood.touchAttention('free'), true);
    const noticed = a.mood.get();
    a.gate.setScope(`scope:${noticed.token}`);
    assert.equal(a.loop.loop.offerOpportunity(noticed.snapshot.cue, 'touch'), true);
    assert.equal(a.mood.unansweredSpeech(), 2);
    await a.shown();
    assert.equal(a.mood.unansweredSpeech(), 2);
    await a.step(11 * 60);
    assert.equal(a.notes('spoke-unanswered'), 1, 'only the line that asked');
  } finally { await a.done(); }
});

test('someone else on the full-screen stage who chose to say nothing is treated the same, in her own mood', async () => {
  for (const [outcome, count] of [['quiet', 1], ['dropped', 0]] as const) {
    const a = await app();
    try {
      a.mood.ensure('mumi', structuredClone(DEFAULT_MOOD_PARAMETERS));
      a.around.stageFollowUp = async () => outcome;
      await a.wait(() => {}, 'mumi');
      assert.equal(a.mood.moments.recent.filter(item => item.kind === 'spoke-unanswered' && item.applied && item.characterId === 'mumi').length, count, outcome);
    } finally { await a.done(); }
  }
});

test('not held against anyone: nobody there, she sleeps, the switch off, you took her hand meanwhile; a failed line is not a choice', async () => {
  const cases: [string, (a: Awaited<ReturnType<typeof app>>) => void][] = [
    ['away', a => a.setPresence('away')], ['switch off', a => { a.needs.store.current.waitForAnswer = false; }],
    ['her hand', a => { a.clock.now += SEC; handsOptions(a.needs).answered?.('gene'); }],
    ['quiet hours', a => { a.clock.now = new Date(2026, 11, 23, 2, 0).getTime(); }],
  ];
  for (const [name, between] of cases) {
    const a = await app();
    try { await a.wait(() => between(a)); assert.equal(a.notes('spoke-unanswered'), 0, name); } finally { await a.done(); }
  }
  // The same while she was thinking of it: the last check is made when her "nothing" comes back.
  for (const [name, between] of cases.filter(([label]) => label === 'away' || label === 'her hand')) {
    const a = await app();
    try { await a.wait(() => { a.thinking.during = () => between(a); }); assert.equal(a.notes('spoke-unanswered'), 0, `while thinking: ${name}`); } finally { await a.done(); }
  }
  const broken = await app(undefined, 'not json');
  try { await broken.wait(); assert.equal(broken.notes('spoke-unanswered'), 0, 'an unreadable answer'); } finally { await broken.done(); }
});
