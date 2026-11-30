// soft hearts gem: the packaging smoke's chat stand-in (scripts/lib/smoke-stand-in.mjs reads SMOKE_STAND_IN). The smoke's interposer starts
// the fake agy (./fake-agy.mjs) in place of the program the Antigravity block starts; the block reaches the interposer only because it
// starts agy through the app's launch hook and, in a harness, finds the harness's own inert placeholder
// (electron/brain/chat-slot/antigravity/process.ts harnessPlaceholder).
//   launch    what the interposer checks of the block's argv: agy's stream-json flags, the tool-less custom agent, a settings file
//   model     the model agy is started with: the settings page still offers the Claude edition's choices, and the block reads the
//             smoke profile's `haiku` as this edition's small model (models.ts agyModel)
//   findings  what the interposer sees of the launch: hidden, in its own session folder, no app or Claude plumbing in its environment
//             (agy's environment is the user's own, minus those: program.ts agyEnvironment, so no CLAUDE_CONFIG_DIR, NO_COLOR or
//             DISABLE_AUTOUPDATER either)
//   maxSpawns every small call is its own agy on this edition (no warm judge process), so a few more launches than the Claude edition's 8
//   process   not written: 'per-conversation' (one agy kept for her conversation, a new conversation starts a new one); programVariable
//             not written: CLAUDE_PATH (process.ts harnessPlaceholder finds the harness's placeholder by it)
//   pretrial  the pretrial's relay fake (./pretrial-agy.mjs): agy's stream-json to the app, each turn's words from the pretrial runner
import { FAKE_CLAUDE_REPLY, readFakeClaudeLogs } from '../../lib/fake-claude.mjs';
import { FAKE_AGY_MARKER } from './fake-agy.mjs';
import { PRETRIAL_AGY_MARKER } from './pretrial-agy.mjs';

export const SMOKE_STAND_IN = Object.freeze({
  agent: 'antigravity',
  script: 'scripts/editions/gem/fake-agy.mjs',
  marker: FAKE_AGY_MARKER,
  reply: FAKE_CLAUDE_REPLY,
  readLogs: readFakeClaudeLogs,
  launch: Object.freeze({ first: '--input-format', flags: Object.freeze(['--disable-slash-commands', '--settings']),
    pairs: Object.freeze([Object.freeze(['--input-format', 'stream-json']), Object.freeze(['--output-format', 'stream-json']), Object.freeze(['--agent', 'companion'])]),
    empty: Object.freeze([]), turnFolder: '[\\\\/]s-\\d+-[^\\\\/]+$' }),
  model: 'gemini-4-hydrogen-low',
  findings: Object.freeze({ electronRunAsNode: false, sessionVariables: 0, configDirMatches: false, noColor: false, noAutoUpdater: false, ownedTurnFolder: true, hidden: true }),
  maxSpawns: 24,
  pretrial: Object.freeze({ script: 'scripts/editions/gem/pretrial-agy.mjs', marker: PRETRIAL_AGY_MARKER }),
  // The real-chat entry (chat-acceptance --real-edition): a model call is one stream-json user line written to agy
  // (chat-slot/antigravity/session.ts). The conversation history agy keeps is not a trace here: the block names no folder for it
  // (only `agy conversations list`, which starts a real agy), so a count of files there is not something the code can vouch for.
  realCount: Object.freeze({
    programs: Object.freeze(['agy.exe', 'agy']),
    commandShell: false,
    line: '^\\{"event":"user","message":\\{',
    sample: '{"event":"user","message":{"content":"hi"}}',
    liveVariable: 'SOFT_HEARTS_GEM_AGY_LIVE',
    traces: Object.freeze([Object.freeze({ under: 'public', path: Object.freeze(['soft-hearts-gem-chat']) })]),
  }),
});
