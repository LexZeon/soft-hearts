// soft hearts open (I-246 step 7, joined to main's third batch 11-28): the packaged smoke's and the pretrial's chat stand-in for this
// edition's Codex block (scripts/lib/smoke-stand-in.mjs reads SMOKE_STAND_IN from here). The fake program is ./fake-codex.mjs in its smoke
// mode: the interposer runs `node fake-codex.mjs --soft-hearts-fake-codex <log> <codex arguments>`, it plays `debug models`,
// `debug prompt-input` and the app-server (./fake-app-server.mjs), answers an ordinary chat turn with FAKE_CODEX_REPLY, and logs what it
// received in fake-claude.mjs's log shape (scripts/lib/fake-claude.mjs readFakeClaudeLogs reads it).
//   launch    what the interposer checks of every launch: the one switch the catalog, the zero-tool check and the app-server share
//             (`--no-daemon`: never the user's running Codex background server), in the block's own work folder; every tool switch
//             is checked by the fake itself (./fake-codex-args.mjs: a launch that lost one has no `argvOk`, and the smoke fails on it)
//   model     the model her chat runs when nothing is chosen (the smoke profile's `haiku` is no model of this edition's table:
//             electron/brain/chat-slot/codex/models.ts), said per conversation (`modelOn: 'conversation'`): the app-server's command line has none
//   findings  what the interposer sees of a launch: hidden, in the work folder, colour off, no app or Claude plumbing in the environment
//             (codexEnvironment keeps only what Codex needs for its login and the network)
//   process   'whole-run': one app-server for the whole run, every turn its own thread with the whole window
//   programVariable  CODEX_PATH (the block finds codex by it; the harness points it at its inert placeholder)
//   pretrial  ./pretrial-codex.mjs: the same app-server protocol, each turn's words from the pretrial's runner
import { readFakeClaudeLogs } from '../../lib/fake-claude.mjs';

export const FAKE_CODEX_MARKER = '--soft-hearts-fake-codex';
export const PRETRIAL_CODEX_MARKER = '--soft-hearts-pretrial-codex';
/** What it answers an ordinary chat turn with under the smoke (the smoke checks the screen shows exactly these). */
export const FAKE_CODEX_REPLY = Object.freeze(['你好，', '桌面伙伴已连接。']);

/**
 * What each fake process received and did, in fake-claude.mjs's log shape: { spawns, turns }. The app-server's start carries no model (it
 * takes one per thread); its start record is given the model its first conversation turn ran on, which the smoke holds to `model`.
 */
export function readFakeCodexLogs(directory) {
  const logs = readFakeClaudeLogs(directory);
  const spawns = logs.spawns.map(spawn => {
    if (!spawn.start || spawn.start.helper === true || spawn.start.model) return spawn;
    const chat = logs.turns.find(turn => turn.spawn === spawn.index && turn.parsed === true);
    return { ...spawn, start: { ...spawn.start, model: chat?.model ?? null } };
  });
  return { spawns, turns: logs.turns };
}

export const SMOKE_STAND_IN = Object.freeze({
  agent: 'codex',
  script: 'scripts/editions/open/fake-codex.mjs',
  marker: FAKE_CODEX_MARKER,
  reply: FAKE_CODEX_REPLY,
  readLogs: readFakeCodexLogs,
  launch: Object.freeze({ first: null, flags: Object.freeze(['--no-daemon']), pairs: Object.freeze([]), empty: Object.freeze([]),
    turnFolder: '[\\\\/]soft-hearts-codex-[^\\\\/]+[\\\\/]chat$' }),
  model: 'gpt-6.2-sol',
  modelOn: 'conversation',
  findings: Object.freeze({ electronRunAsNode: false, sessionVariables: 0, configDirMatches: false, noColor: true, noAutoUpdater: false, ownedTurnFolder: true, hidden: true }),
  process: 'whole-run',
  programVariable: 'CODEX_PATH',
  workPlaceVariable: 'OPEN_WORK_ROOT', // workroot.ts CODEX_WORK_ROOT_VARIABLE: a run leaves nothing under C:\Users\Public\soft-hearts-open
  // The real-chat entry (chat-acceptance --real-edition): a model call is one turn/start line written to the app-server's stdin by rpc.ts
  // (`{"id":N,"method":"turn/start","params":{...}}`, no jsonrpc member, id first; checked against rpc.ts write()). The block has no
  // refusal of a real codex in an isolated profile, so no liveVariable. Her folder normally lives under %PUBLIC%\soft-hearts-open (the
  // smoke and pretrial move it with OPEN_WORK_ROOT), so a real run is expected to leave something there: the trace reports it as it is.
  realCount: Object.freeze({
    programs: Object.freeze(['codex.exe', 'codex']),
    commandShell: false,
    line: '^\\{"id":\\d{1,9},"method":"turn/start","params":\\{',
    sample: '{"id":7,"method":"turn/start","params":{"threadId":"t","input":[]}}',
    liveVariable: null,
    traces: Object.freeze([Object.freeze({ under: 'home', path: Object.freeze(['.codex', 'sessions']) }), Object.freeze({ under: 'public', path: Object.freeze(['soft-hearts-open']) })]),
  }),
  pretrial: Object.freeze({ script: 'scripts/editions/open/pretrial-codex.mjs', marker: PRETRIAL_CODEX_MARKER }),
});
