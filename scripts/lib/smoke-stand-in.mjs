// I-246 shared pieces (item 9, third batch 2026-11-28): the chat stand-in the packaged smoke (scripts/smoke.mjs) and the pretrial
// (scripts/pretrial/launcher.mjs) talk to, by the agent the edition file plugs into the chat slot. Neither ever reaches a real agent: the
// app's own launch code starts a fake program instead, which writes what it received and did into a log the harness reads back.
//
// The Claude edition's stand-in is the fake Claude Code (scripts/lib/fake-claude.mjs), exactly as before. Another edition's chat block
// declares its own in `scripts/editions/<edition id>/smoke-stand-in.mjs` (allowed by scripts/dev/edition-thin.json), exporting
// SMOKE_STAND_IN with this shape (the first four required, the rest optional, unset meaning the Claude Code stand-in's):
//   script    the fake program, a repository path run with Node by the interposer (instead of the program the block would start);
//   marker    the first argument the interposer gives the fake, so the fake knows it is one;
//   reply     the pieces the fake answers a chat turn with, in order (the smoke checks the screen shows exactly these);
//   readLogs  (folder) => { spawns, turns }: what each fake process received and did, in fake-claude.mjs's log shape. A turn carries
//             `spawn`, `key`, `opening`, `historyLength`, `parsed`, `replies`, `interrupted`; a spawn `start` (with `argvOk`, `model`,
//             `reactionJudge` for a small call's own process), `cwdEmpty`, `stdinEnded`, `unexpected`;
//   launch    what the interposer checks of the block's argv ({ first, flags, pairs, empty, turnFolder }; null: Claude Code's shape);
//   model     the model the block starts its program with (the smoke profile selects `haiku`);
//   modelOn   where that model is said (I-246 fourth shared batch; open called it 'thread', deep `modelOnCommandLine: false`):
//             'argv' (default: `--model` on the command line, which the interposer reads: Claude Code, agy) or 'conversation' (the
//             program serves every model and is told one per conversation over its own protocol: open's app-server per thread, deep's
//             Harness per session). Then the command line must carry no `--model`, and the fake's start record must report the model
//             its conversation turns ran on, held to `model` (scripts/lib/smoke-chat-shape.mjs launchFailures checks both);
//   findings  what the interposer must see of every launch (smoke.mjs compares it exactly);
//   maxSpawns how many launches the interposer allows (null: 8);
//   process   the block's process shape (scripts/lib/smoke-chat-shape.mjs PROCESS_SHAPES): 'per-conversation' (the Claude edition's:
//             one process per conversation, follow-ups send only what it has not seen, a new conversation starts a new one, a spare
//             may be warmed ahead), 'whole-run' (one process for the app's whole run, every turn its own thread with the whole window),
//             'per-turn' (a process per turn, each with the whole window);
//   programVariable  the environment variable the block finds its program by (default CLAUDE_PATH); the harness points it at its inert
//             placeholder, the only file the interposer turns into the fake;
//   workPlaceVariable  (fifth shared batch) the environment variable the block reads for the folder it works in (`<NAME>_WORK_ROOT`,
//             smoke-isolation.mjs checkedWorkPlaceVariable; null: none). The smoke and the pretrial point it at a folder inside their own
//             throw-away folder, so a run leaves nothing in a shared place (open made its thread folder under %PUBLIC%);
//   programs  more program names the interposer refuses to start for real (beyond its own list of every agent's);
//   pretrial  { script, marker }: the fake the pretrial's relay mode runs (it speaks the block's protocol to the app and relays each
//             turn over the pipe named in <log folder>/relay.json, as scripts/lib/fake-claude-relay.mjs does); null: the pretrial
//             refuses to start this edition's chat (no real agent in an isolated profile).
//   realCount (2026-11-29, docs/claude/2026-11-29-i246-edition-real-chat.md) what one real model call of this edition's agent looks like, so
//             the chat acceptance (scripts/pretrial/chat-acceptance.mjs --real-edition) can count them against the same ceiling as the
//             Claude edition's; null: no real chat for this edition at all. Checked by checkRealCount below:
//               programs      the program file names that are this agent (lower case, as the launch names them: 'agy.exe', 'codex.exe');
//               commandShell  true when the block may start one of them through `cmd.exe /d /s /c` (a .cmd install: deep's dsh.cmd);
//               line          one stdin line written to that program that is one model call: a regular expression anchored at the start
//                             of a JSON line (`^\{`), short, plain characters only (no lookarounds), without wildcards, back
//                             references or a repeated group;
//               sample        one such line as the block writes it (it must match `line`);
//               liveVariable  the block's own switch that lets its real program start in an isolated profile (SOFT_HEARTS_<X>_LIVE), or null;
//               traces        where this agent keeps things outside the isolated profile ({ under: 'home' | 'public', path: [names] }):
//                             counted and dated before and after the run, never opened, never deleted.
// With no stand-in the smoke stops at once and says so, instead of failing on the first chat check.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { EDITION } from '../../shared/foundation/edition.mjs';
import { FAKE_CLAUDE_MARKER, FAKE_CLAUDE_REPLY, readFakeClaudeLogs } from './fake-claude.mjs';
import { PROCESS_SHAPES } from './smoke-chat-shape.mjs';
import { SMOKE_CLAUDE_MODEL, checkedProgramVariable, checkedWorkPlaceVariable } from './smoke-isolation.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** The Claude Code block's stand-in, built into the shared code. The relay marker is fake-claude-relay.mjs's (a test keeps them equal). */
export const CLAUDE_CODE_STAND_IN = Object.freeze({ agent: 'claude-code', script: 'scripts/lib/fake-claude.mjs', marker: FAKE_CLAUDE_MARKER, reply: FAKE_CLAUDE_REPLY, readLogs: readFakeClaudeLogs,
  launch: null, model: SMOKE_CLAUDE_MODEL, modelOn: 'argv', maxSpawns: null, process: 'per-conversation', programVariable: 'CLAUDE_PATH', workPlaceVariable: null, programs: Object.freeze([]),
  findings: Object.freeze({ electronRunAsNode: false, sessionVariables: 0, configDirMatches: true, noColor: true, noAutoUpdater: true, ownedTurnFolder: true, hidden: true }),
  pretrial: Object.freeze({ script: 'scripts/lib/fake-claude-relay.mjs', marker: '--soft-hearts-fake-claude-relay' }) });

/** Where an edition's own stand-in lives (a repository path). */
export function standInFile(edition = EDITION) { return `scripts/editions/${edition.id}/smoke-stand-in.mjs`; }

const repositoryScript = value => typeof value === 'string' && /^scripts\/[A-Za-z0-9._/-]+\.mjs$/.test(value) && !value.includes('..');
const flagMarker = value => typeof value === 'string' && /^--[a-z0-9-]{4,64}$/.test(value);

/** Programs a count may never be keyed on: shells and interpreters run everything (a .cmd agent is `commandShell`), Claude Code is the Claude edition's own counter's. */
const NOT_AN_AGENT = /^(?:cmd|powershell|pwsh|bash|sh|wsl|node|wscript|cscript|python\d*|py|conhost|claude)(?:\.[a-z]{2,3})?$/;
/** Words a trace path may not name: credentials and logins live there (a trace is counted and dated only, but never next to those). */
const SECRET_WORD = /auth|cred|token|secret|key|oauth|account|passw|cookie|login|session-?key/i;

/**
 * Checks a stand-in's `realCount` (see the header); returns a frozen copy, or null when none is declared. Every rule is a reason to refuse
 * the real chat rather than count wrongly: a count that matches nothing would leave the ceiling at 0 forever (spending without a limit),
 * one that matches too much stops a run early (only safe), so the line must be anchored and plain.
 */
export function checkRealCount(raw, where = 'realCount') {
  if (raw === null || raw === undefined) return null;
  const fail = what => { throw new Error(`真聊计数声明（${where}）${what}`); };
  if (typeof raw !== 'object' || Array.isArray(raw)) fail('必须是一个对象。');
  const { programs, commandShell = false, line, sample, liveVariable = null, traces } = raw;
  if (!Array.isArray(programs) || programs.length < 1 || programs.length > 6 || !programs.every(name => typeof name === 'string' && /^[a-z0-9][a-z0-9._-]{0,39}$/.test(name))) fail('的 programs 必须是 1～6 个小写的程序文件名。');
  if (programs.some(name => NOT_AN_AGENT.test(name))) fail('的 programs 不能是命令行外壳、解释器或 Claude Code（.cmd 装的用 commandShell）。');
  if (typeof commandShell !== 'boolean') fail('的 commandShell 只能是 true 或 false。');
  if (typeof line !== 'string' || line.length < 6 || line.length > 160) fail('的 line 必须是 6～160 个字符的正则。');
  if (!line.startsWith('^\\{')) fail('的 line 必须从一行 JSON 的开头认（以 ^\\{ 开头）。');
  if (!/^[A-Za-z0-9 _:/{}"\\,.^$*+?()[\]|-]+$/.test(line)) fail('的 line 里有不认得的字符。');
  if (/\.[*+]|\.\{\d*,\}/.test(line)) fail('的 line 不能用不限长的通配（.* .+）。');
  if (/\\[1-9]/.test(line)) fail('的 line 不能用回指。'); // lookarounds need = ! < and never get past the characters above
  if (/\)[*+?{]/.test(line)) fail('的 line 不能让一组整个重复。');
  let pattern;
  try { pattern = new RegExp(line); } catch { fail('的 line 不是一个能用的正则。'); }
  if (pattern.test('') || pattern.test('{}') || pattern.test('{"type":"control_request"}')) fail('的 line 太宽（空行、空对象也算）。');
  if (typeof sample !== 'string' || sample.length > 400 || !pattern.test(sample)) fail('的 sample 必须是 line 认得的一行（400 个字符以内）。');
  try { if (!JSON.parse(sample) || typeof JSON.parse(sample) !== 'object') throw Error(); } catch { fail('的 sample 必须是一行 JSON 对象。'); }
  if (liveVariable !== null && (typeof liveVariable !== 'string' || !/^SOFT_HEARTS_[A-Z0-9_]{2,40}_LIVE$/.test(liveVariable))) fail('的 liveVariable 必须是 SOFT_HEARTS_<名字>_LIVE。');
  if (!Array.isArray(traces) || traces.length < 1 || traces.length > 6) fail('的 traces 必须写 1～6 处这个 agent 在隔离配置外面留东西的地方。');
  const placeName = part => typeof part === 'string' && /^[A-Za-z0-9._ -]{1,64}$/.test(part) && part !== '.' && part !== '..' && !SECRET_WORD.test(part);
  for (const trace of traces) {
    if (!trace || (trace.under !== 'home' && trace.under !== 'public') || !Array.isArray(trace.path) || trace.path.length < 1 || trace.path.length > 6 || !trace.path.every(placeName)) {
      fail('的 traces 每一处都要是 { under: home 或 public, path: [1～6 个普通的名字] }，不能指向凭据、登录一类的东西。');
    }
  }
  return Object.freeze({ programs: Object.freeze([...programs]), commandShell, line, sample, liveVariable,
    traces: Object.freeze(traces.map(trace => Object.freeze({ under: trace.under, path: Object.freeze([...trace.path]) }))) });
}

/** Checks a stand-in's shape; returns a frozen copy. */
export function checkStandIn(raw, where) {
  const fail = what => { throw new Error(`冒烟用的假程序（${where}）${what}`); };
  if (!raw || typeof raw !== 'object') fail('没有导出 SMOKE_STAND_IN。');
  if (!repositoryScript(raw.script)) fail('的 script 必须是仓库里 scripts/ 下的一个 .mjs。');
  if (!flagMarker(raw.marker)) fail('的 marker 必须是一个 --开头的参数。');
  if (!Array.isArray(raw.reply) || !raw.reply.length || !raw.reply.every(piece => typeof piece === 'string' && piece)) fail('的 reply 必须是一串不空的文字。');
  if (typeof raw.readLogs !== 'function') fail('的 readLogs 必须是函数。');
  // A flag or a bare word (`--strict-mcp-config`, `-c`, `app-server`); a pair's value may also be a switch (`features.web_search=false`).
  const words = list => Array.isArray(list) && list.every(word => typeof word === 'string' && /^-{0,2}[a-z0-9][a-z0-9.-]{0,39}$/.test(word));
  const values = list => Array.isArray(list) && list.every(word => typeof word === 'string' && /^[\w.:/=,[\]{}-]{1,80}$/.test(word));
  const base = CLAUDE_CODE_STAND_IN;
  const { launch = null, model = base.model, modelOn = base.modelOn, findings = base.findings, maxSpawns = null, process: shape = base.process, programVariable = base.programVariable,
    workPlaceVariable = null, programs = [], pretrial = null } = raw;
  if (launch !== null && (!launch || (launch.first !== null && !words([launch.first])) || !words(launch.flags) || !words(launch.empty) || !Array.isArray(launch.pairs)
    || !launch.pairs.every(pair => Array.isArray(pair) && pair.length === 2 && words([pair[0]]) && values([pair[1]])) || typeof launch.turnFolder !== 'string' || !launch.turnFolder.endsWith('$') || launch.turnFolder.length > 200)) fail('的 launch 必须写清 first、flags、pairs、empty 和 turnFolder。');
  if (launch !== null && launch.flags.length + launch.pairs.length + launch.empty.length === 0) fail('的 launch 至少要查一个关掉工具的参数。');
  if (typeof model !== 'string' || !/^[\w.:-]{1,80}$/.test(model)) fail('的 model 必须是一个型号名。');
  if (modelOn !== 'argv' && modelOn !== 'conversation') fail('的 modelOn 只能是 argv（型号写在命令行上）或 conversation（按会话设型号）。');
  if (!findings || typeof findings !== 'object' || !Object.values(findings).every(value => typeof value === 'boolean' || Number.isSafeInteger(value))) fail('的 findings 必须是一组是/否或个数。');
  if (maxSpawns !== null && (!Number.isSafeInteger(maxSpawns) || maxSpawns < 1 || maxSpawns > 64)) fail('的 maxSpawns 必须是 1～64。');
  if (!Object.hasOwn(PROCESS_SHAPES, shape)) fail(`的 process 只能是 ${Object.keys(PROCESS_SHAPES).join('、')}。`);
  try { checkedProgramVariable(programVariable); if (workPlaceVariable !== null) checkedWorkPlaceVariable(workPlaceVariable); } catch (error) { fail(`：${error.message}`); }
  if (!Array.isArray(programs) || programs.length > 8 || !programs.every(name => typeof name === 'string' && /^[a-z0-9][a-z0-9.-]{0,39}$/.test(name))) fail('的 programs 必须是几个程序名。');
  if (pretrial !== null && (!pretrial || !repositoryScript(pretrial.script) || !flagMarker(pretrial.marker))) fail('的 pretrial 必须写清 script 和 marker。');
  return Object.freeze({ agent: String(raw.agent ?? ''), script: raw.script, marker: raw.marker, reply: Object.freeze([...raw.reply]), readLogs: raw.readLogs,
    launch, model, modelOn, findings: Object.freeze({ ...findings }), maxSpawns, process: shape, programVariable, workPlaceVariable, programs: Object.freeze([...programs]),
    pretrial: pretrial === null ? null : Object.freeze({ script: pretrial.script, marker: pretrial.marker }), realCount: checkRealCount(raw.realCount ?? null, where) });
}

/** This edition's chat stand-in. Throws a plain sentence when the chat block declared none. */
export async function smokeChatStandIn(edition = EDITION, root = ROOT) {
  const agent = edition.slots.chat;
  if (agent === CLAUDE_CODE_STAND_IN.agent) return CLAUDE_CODE_STAND_IN;
  const file = standInFile(edition);
  if (!existsSync(path.join(root, file))) throw new Error(`这一版的聊天块（${agent}）没有声明冒烟用的假程序：在 ${file} 导出 SMOKE_STAND_IN（见 scripts/lib/smoke-stand-in.mjs）。冒烟没有跑。`);
  const loaded = await import(pathToFileURL(path.join(root, file)).href);
  const standIn = checkStandIn(loaded.SMOKE_STAND_IN, file);
  if (!existsSync(path.join(root, standIn.script))) throw new Error(`冒烟用的假程序 ${standIn.script} 不存在。`);
  if (standIn.pretrial && !existsSync(path.join(root, standIn.pretrial.script))) throw new Error(`预试用的假程序 ${standIn.pretrial.script} 不存在。`);
  return standIn;
}
