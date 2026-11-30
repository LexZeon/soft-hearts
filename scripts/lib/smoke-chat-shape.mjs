// I-246 third batch (2026-11-28): what the packaged smoke (scripts/smoke.mjs) expects of the chat program's processes, by the process
// shape the edition's stand-in declares (scripts/lib/smoke-stand-in.mjs `process`). Before, the smoke assumed the Claude edition's shape
// for every edition: one process per conversation, a follow-up on the same process sending only what it has not seen, a new conversation
// on a new process. open keeps one app-server for the whole run; a block may also start one process per turn. The checks below are the
// same checks for each shape, only what "right" means differs; the Claude edition's ('per-conversation') are the smoke's checks before
// the move, word for word. Pure; one of the smoke harness files pinned to the trusted updater's bytes.
//
// A turn record is the stand-in's log turn: { spawn, opening, historyLength }. Each function returns the failures (empty: all right).

/**
 * The shapes. In the brief's words: 'per-turn' 每句一个, 'whole-run' 常驻一个 (one for the whole run, warmed or not), 'per-conversation'
 * 常驻并预热 (resident for one conversation, a spare warmed ahead: the Claude edition and gem).
 *   followUpSameProcess  the second turn of a conversation runs on the first turn's process;
 *   followUp             'unseen': the second turn sends only what the process has not seen (no opening, empty history window);
 *                        'window': every turn opens with the whole window (the second turn carries the first exchange);
 *   newConversation      'new-process': a new conversation must not continue the old process; 'any': its process may be the same one
 *                        (a new thread) or a new one (the old one was ended to stop a turn);
 *   chatLaunches         [least, most] chat launches over the smoke's three messages and one new conversation (a spare may be warmed).
 */
export const PROCESS_SHAPES = Object.freeze({
  'per-conversation': Object.freeze({ followUpSameProcess: true, followUp: 'unseen', newConversation: 'new-process', chatLaunches: Object.freeze([2, 4]) }),
  'whole-run': Object.freeze({ followUpSameProcess: true, followUp: 'window', newConversation: 'any', chatLaunches: Object.freeze([1, 2]) }),
  'per-turn': Object.freeze({ followUpSameProcess: false, followUp: 'window', newConversation: 'new-process', chatLaunches: Object.freeze([3, 5]) }),
});

const shapeOf = name => {
  const shape = PROCESS_SHAPES[name];
  if (!shape || !Object.hasOwn(PROCESS_SHAPES, name)) throw new Error(`unknown process shape: ${String(name).slice(0, 40)}`);
  return shape;
};

/** The first turn after 「新对话」: it opens the conversation with an empty history window, whatever the shape. */
export function firstTurnFailures(name, first) {
  shapeOf(name);
  return first.opening && first.historyLength === 0 ? [] : ['A new conversation opens its Claude Code session with an empty history window.'];
}

/** The held second turn ('WAIT') of the same conversation. */
export function followUpFailures(name, first, waiting) {
  const shape = shapeOf(name), failures = [];
  if (shape.followUpSameProcess && waiting.spawn !== first.spawn) failures.push('The next message must reuse the conversation\'s persistent Claude Code process.');
  if (!shape.followUpSameProcess && waiting.spawn === first.spawn) failures.push('Every message must start its own process on this edition.');
  if (shape.followUp === 'unseen' && !(!waiting.opening && waiting.historyLength === 0)) failures.push('A follow-up turn sends only what the session has not seen.');
  if (shape.followUp === 'window' && !(waiting.opening && waiting.historyLength > 0)) failures.push('A follow-up turn opens with the whole window, the first exchange included.');
  return failures;
}

/**
 * The first turn after the second 「新对话」. Long chat (I-134) on: it opens with today's chat from the local records; off: with an empty
 * window. In both, it never continues the old conversation.
 */
export function newConversationFailures(name, first, next, longChat) {
  const shape = shapeOf(name), failures = [];
  if (shape.newConversation === 'new-process' && next.spawn === first.spawn) failures.push('A new conversation must not continue the old Claude Code process.');
  if (!(next.opening && (longChat ? next.historyLength > 0 : next.historyLength === 0))) failures.push(longChat
    ? 'Long chat: the new session opens with today\'s chat from the local records (one conversation per character).'
    : 'History cleared: the new session opens with an empty history window.');
  return failures;
}

/** How many chat launches the three messages made. */
export function chatLaunchFailures(name, chatLaunches, judgeLaunches) {
  const [least, most] = shapeOf(name).chatLaunches;
  return chatLaunches >= least && chatLaunches <= most ? [] : [`Unexpected number of Claude Code chat launches (${chatLaunches} chat, ${judgeLaunches} reaction judge).`];
}

/**
 * Every launch, as the interposer saw it (`spawned`: index, model, findings) and as its fake logged its start (`fakeSpawns`: index,
 * start { argvOk, model, reactionJudge, helper }, cwdEmpty, unexpected), against the stand-in. A fake may mark a launch `helper`: a model
 * catalog or a tool check the block runs before chat (open's); it is neither chat nor a reaction judge, needs no model, and at most 4 are
 * allowed. The Claude edition's fake marks none, so these are the smoke's old launch checks.
 */
export function launchFailures(standIn, spawned, fakeSpawns, messages) {
  const failures = [], helper = index => fakeSpawns.some(spawn => spawn.index === index && spawn.start?.helper === true);
  const expected = standIn.findings, keys = Object.keys(expected);
  // Where the model is said (stand-in `modelOn`). 'argv': on the command line, as the interposer read it. 'conversation': the program is
  // told per conversation over its protocol, so its command line carries none; the fake's start must then report it (checked below).
  const byConversation = standIn.modelOn === 'conversation', argvModel = byConversation ? '' : standIn.model;
  for (const spawn of spawned) {
    if (!helper(spawn.index) && spawn.model !== argvModel) failures.push(byConversation
      ? `The chat program started with a model on its command line (${spawn.model}); this edition sets ${standIn.model} per conversation.`
      : `Claude Code started with model ${spawn.model}, not ${standIn.model}.`);
    const seen = spawn.findings ?? {};
    if (Object.keys(seen).length !== keys.length || !keys.every(key => Object.hasOwn(seen, key) && seen[key] === expected[key]))
      failures.push('Claude Code must start hidden, in its empty turn folder, with the sanitized environment.');
  }
  const judges = fakeSpawns.filter(spawn => spawn.start?.reactionJudge === true).length, helpers = fakeSpawns.filter(spawn => spawn.start?.helper === true).length;
  failures.push(...chatLaunchFailures(standIn.process, fakeSpawns.length - judges - helpers, judges));
  if (judges > messages + 2) failures.push(`At most one reaction-judge launch per sent message, plus the warm judge and one rebuild (${judges}).`);
  if (helpers > 4) failures.push(`At most 4 helper launches before chat (${helpers}).`);
  for (const spawn of fakeSpawns) if (!(spawn.start?.argvOk === true && (spawn.start.helper === true || spawn.start.model === standIn.model) && spawn.cwdEmpty === true && spawn.unexpected === 0))
    failures.push('The fake Claude Code saw the exact isolation flags, the selected model, an empty folder and only stream-json input.');
  return failures;
}

/** The smoke report's check names for this shape (the Claude edition's are the names it always had). */
export function chatShapeChecks(name) {
  const shape = shapeOf(name);
  return [shape.followUpSameProcess ? 'persistent session reused for the next message' : 'a process per message',
    shape.newConversation === 'new-process' ? 'history cleared; new conversation opens a fresh process' : 'history cleared; new conversation opens a fresh thread'];
}
