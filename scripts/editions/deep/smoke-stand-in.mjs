// soft hearts deep: the packaging smoke's and the pretrial's chat stand-in (scripts/lib/smoke-stand-in.mjs reads SMOKE_STAND_IN): the fake
// DeepSeek Harness (./fake-dsh.mjs, ACP over stdio, the plugin's stderr lines) in place of `dsh --profile acp --patch chat-only.yml`;
// the pretrial's relay mode runs ./fake-dsh-relay.mjs. Nothing reaches DeepSeek or the user's own Harness.
//
// How main's harness reaches it: the block finds `dsh` by DSH_PATH first (electron/brain/chat-slot/deepseek-harness/program.ts), which
// the harness points at its inert placeholder; the block starts it through the brain's launch, whose hook (the interposer) turns exactly
// that placeholder with exactly these arguments into the fake. One process serves the whole run, every turn its own ACP session with the
// whole window ('whole-run'); small calls are sessions in the same process (the fake refuses them, the app falls back to its own).
import { FAKE_DSH_MARKER, FAKE_DSH_REPLY, readFakeDshLogs } from './fake-dsh.mjs';
import { FAKE_DSH_RELAY_MARKER } from './fake-dsh-relay.mjs';

export const SMOKE_STAND_IN = Object.freeze({
  agent: 'deepseek-harness',
  script: 'scripts/editions/deep/fake-dsh.mjs',
  marker: FAKE_DSH_MARKER,
  reply: FAKE_DSH_REPLY,
  readLogs: readFakeDshLogs,
  // `dsh --profile acp --patch chat-only.yml`, in the app's own folder for Harness; the patch is what turns every tool off.
  launch: Object.freeze({ first: '--profile', flags: Object.freeze([]), pairs: Object.freeze([Object.freeze(['--profile', 'acp']), Object.freeze(['--patch', 'chat-only.yml'])]),
    empty: Object.freeze([]), turnFolder: '[\\\\/]deepseek-harness$' }),
  // The model each session is set to (Harness picks the model per session over ACP, not on its command line).
  model: 'deepseek-flash',
  modelOn: 'conversation',
  // What the interposer sees of the launch: the agent environment (no Claude variables at all, so no CLAUDE_CONFIG_DIR and none of the
  // smoke's Claude session decoys), NO_COLOR, no Claude auto-updater switch, hidden, in its own folder.
  findings: Object.freeze({ electronRunAsNode: false, sessionVariables: 0, configDirMatches: false, noColor: true, noAutoUpdater: false, ownedTurnFolder: true, hidden: true }),
  // One for the run; a stop Harness does not honour, or a crash, starts one more. Each start is two launches: the tree check before it
  // (`--dump-config`, a helper launch: the fake logs it as one) and the process itself.
  maxSpawns: 6,
  process: 'whole-run',
  programVariable: 'DSH_PATH',
  // The real-chat acceptance (chat-acceptance --real-edition) counts the model calls this block makes: the ACP line it writes for a turn
  // (acp.ts: { jsonrpc, id, method, params }, in that key order). Harness from the desktop install is dsh.cmd, started through the shared
  // cmd.exe line. ~/.dsh is rewritten by Harness on every start (cordis.yml), so its trace "differs" each run; read the entry count.
  // No live switch: the block has no refusal of the real Harness in an isolated profile. The direct-key fallback is not reached there.
  realCount: Object.freeze({
    programs: Object.freeze(['dsh.cmd', 'dsh.exe', 'dsh']),
    commandShell: true,
    line: '^\\{"jsonrpc":"2\\.0","id":\\d{1,9},"method":"session/prompt","params":\\{',
    sample: '{"jsonrpc":"2.0","id":3,"method":"session/prompt","params":{"sessionId":"s","prompt":[]}}',
    liveVariable: null,
    traces: Object.freeze([Object.freeze({ under: 'home', path: Object.freeze(['.dsh']) })]),
  }),
  pretrial: Object.freeze({ script:'scripts/editions/deep/fake-dsh-relay.mjs', marker: FAKE_DSH_RELAY_MARKER }),
});
