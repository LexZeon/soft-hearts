// deep edition: before her chat's Harness process starts, the app asks Harness for the tree that process would run
// (`dsh --profile acp --patch chat-only.yml --dump-config`: composed from the same layers, no session, no model call, no plugin started)
// and refuses to start when anything in it could give her chat a tool. Measured 2026-12-04 (docs/claude/2026-12-04-deep-acp-mcp.md):
// the chat-only patch turns Harness's own tool entries off by id, but an MCP client the user's own layer adds (the acp profile's
// cordis.patch.yml, or the home layer ~/.dsh/cordis.patch.yml) keeps its own id, so it stays in the tree; Harness then STARTS that
// server's process when her chat boots and lists its tools to the model. A patch can only name an entry by id, so this check is what
// closes it. The two guards after the fact (slot.ts: a tool list the plugin reports, any tool_call or request) stay as they are.
//
// What counts (any entry that is not disabled with a plain `true`; a `!!js` expression counts as on, since it cannot be known here):
//   - an MCP client, manager or resource plugin (any @deepseek-ai package with "mcp" in its name);
//   - a Harness tool plugin (`@deepseek-ai/dsh-tool-*`, except the native executor and the call-timeout policy, which add no tool)
//     and the other Harness packages whose code registers tools (TOOL_PACKAGES, read from Harness 0.2.2-rc.5's sources);
//   - any plugin that is not Harness's own (a file, another package), except the app's own plugin next to its patch;
//   - an include (`cordis:include`): the dump does not show what is in the included file.
// Groups (`cordis:group`) are looked into. A Harness too old to know --dump-config, a dump that fails or cannot be read: refused too
// (the safe side; the user can update Harness, or use the direct API key connection).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { HarnessProcess, HarnessSpawner } from './resident';

/** One entry of the composed tree, as far as this check needs it. */
export interface TreeEntry {
  readonly id: string | null;
  readonly name: string;
  /** 'yes': disabled with a plain `true`; 'expr': a `!!js` expression (unknown here); 'no': on. */
  readonly disabled: 'yes' | 'no' | 'expr';
  /** A group's own entries (cordis:group, or `group: true` with an entry list as its config); null otherwise. */
  readonly children: readonly TreeEntry[] | null;
}

export type TreeFindingKind = 'mcp' | 'tool' | 'unknown-plugin' | 'include';
export interface TreeFinding { readonly kind: TreeFindingKind; readonly id: string | null; readonly name: string }

export type TreeVerdict =
  | { readonly ok: true; readonly ms: number }
  | { readonly ok: false; readonly why: 'unsafe'; readonly findings: readonly TreeFinding[]; readonly ms: number }
  | { readonly ok: false; readonly why: 'old' | 'failed'; readonly detail: string; readonly ms: number };

export class TreeParseError extends Error {
  constructor(message: string, readonly line: number) { super(`${message} (line ${line + 1})`); this.name = 'TreeParseError'; }
}

/** Harness packages (besides `dsh-tool-*` and anything with "mcp") whose code registers tools: read from Harness 0.2.2-rc.5's sources. */
export const TOOL_PACKAGES = Object.freeze(['dsh-action-cards', 'dsh-cordis-host-runner', 'dsh-cua', 'dsh-experimental-liveshare',
  'dsh-experimental-tool-worktree', 'dsh-plan-mode', 'dsh-plugin-market', 'dsh-terminal-panel', 'dsh-plugin-manager/tools', 'dsh-client-ui-tool']);
/** `dsh-tool-*` packages that add no tool of their own (on in Harness's own acp tree). */
export const NOT_TOOLS = Object.freeze(['dsh-tool-executor-native', 'dsh-tool-call-timeout-policy']);
const HARNESS_SCOPE = '@deepseek-ai/';

// ---- reading the dump (js-yaml's block output: the subset Harness prints) ----

interface Line { readonly indent: number; readonly text: string; readonly at: number }

const BLANK_OR_COMMENT = /^\s*(?:#.*)?$/u;

/** The lines, each with its indentation in spaces (YAML indents with spaces only; a tab after them is content). */
function linesOf(text: string): Line[] {
  return text.replace(/\r\n?/gu, '\n').split('\n').map((raw, at) => {
    const indent = raw.length - raw.replace(/^ +/u, '').length;
    const rest = raw.slice(indent);
    return { indent, text: rest.trim() === '' ? '' : rest.replace(/\s+$/u, ''), at };
  });
}

/** One double-quoted YAML scalar's body (the escapes js-yaml writes). */
function unescapeDouble(body: string, at: number): string {
  const simple: Record<string, string> = { '0': '\0', a: '\x07', b: '\b', t: '\t', n: '\n', v: '\v', f: '\f', r: '\r', e: '\x1b', ' ': ' ', '"': '"', '/': '/', '\\': '\\', N: '\u0085', _: ' ', L: ' ', P: ' ' };
  let out = '';
  for (let i = 0; i < body.length; i++) {
    const char = body[i];
    if (char !== '\\') { out += char; continue; }
    const next = body[++i];
    if (next !== undefined && Object.hasOwn(simple, next)) { out += simple[next]; continue; }
    const width = next === 'x' ? 2 : next === 'u' ? 4 : next === 'U' ? 8 : 0;
    const hex = body.slice(i + 1, i + 1 + width);
    if (!width || !/^[0-9A-Fa-f]+$/u.test(hex) || hex.length !== width) throw new TreeParseError('unknown escape', at);
    out += String.fromCodePoint(parseInt(hex, 16));
    i += width;
  }
  return out;
}

/** A one-line scalar: plain, 'single' or "double" quoted. `[]` and `{}` are the empty collections. */
function inlineScalar(raw: string, at: number): string | { readonly empty: 'list' | 'map' } {
  const text = raw.trim();
  if (text === '[]') return { empty: 'list' };
  if (text === '{}') return { empty: 'map' };
  if (text.startsWith("'")) {
    if (!/^'(?:[^']|'')*'$/u.test(text)) throw new TreeParseError('unclosed single-quoted scalar', at);
    return text.slice(1, -1).replaceAll("''", "'");
  }
  if (text.startsWith('"')) {
    if (!/^"(?:[^"\\]|\\.)*"$/u.test(text)) throw new TreeParseError('unclosed double-quoted scalar', at);
    return unescapeDouble(text.slice(1, -1), at);
  }
  if (/^[[{&*!|>%@`]/u.test(text)) throw new TreeParseError('unsupported scalar', at);
  return text;
}

/** A block scalar (`|`, `>`, with chomping and indentation indicators) made of `lines` (already the deeper ones). */
function blockScalar(header: string, lines: readonly Line[], at: number): string {
  const match = /^([|>])([+-]?)(\d?)([+-]?)$/u.exec(header);
  if (!match) throw new TreeParseError('unsupported block scalar header', at);
  const content = lines.filter(line => line.text !== '');
  const base = content.length ? Math.min(...content.map(line => line.indent)) : 0;
  const rows = lines.map(line => line.text === '' ? '' : ' '.repeat(line.indent - base) + line.text);
  while (rows.length && rows[rows.length - 1] === '') rows.pop();
  if (match[1] === '|') return rows.join('\n');
  // Folded: lines join with a space; an empty line is a line break; a more-indented line keeps its break.
  let out = '';
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (i === 0) { out = row; continue; }
    const previous = rows[i - 1];
    out += row === '' ? '\n' : previous === '' || row.startsWith(' ') || previous.startsWith(' ') ? row : ' ' + row;
  }
  return out;
}

type Value =
  | { readonly kind: 'scalar'; readonly text: string; readonly js: boolean; readonly quoted: boolean }
  | { readonly kind: 'empty-list' }
  /** A nested block (a mapping or a list), read only when the entry turns out to be a group. */
  | { readonly kind: 'block'; readonly lines: readonly Line[] }
  | { readonly kind: 'other' };

class Reader {
  private at = 0;
  constructor(private readonly lines: readonly Line[]) {}

  /** The next line that is not blank or a comment, or null. */
  private peek(): Line | null {
    while (this.at < this.lines.length && BLANK_OR_COMMENT.test(this.lines[this.at].text)) this.at++;
    return this.at < this.lines.length ? this.lines[this.at] : null;
  }

  /** The lines deeper than `indent` (blank ones included), consumed: a value's block. */
  private deeper(indent: number, sequenceAtSameIndent: boolean): Line[] {
    const taken: Line[] = [];
    while (this.at < this.lines.length) {
      const line = this.lines[this.at];
      if (line.text === '' || line.indent > indent || (sequenceAtSameIndent && line.indent === indent && /^-(?:\s|$)/u.test(line.text))) {
        taken.push(line); this.at++; continue;
      }
      break;
    }
    while (taken.length && taken[taken.length - 1].text === '') taken.pop();
    return taken;
  }

  /** A sequence of entries whose dashes are at `indent`. */
  sequence(indent: number): TreeEntry[] {
    const entries: TreeEntry[] = [];
    for (;;) {
      const line = this.peek();
      if (!line || line.indent < indent) return entries;
      if (line.indent !== indent || !/^-(?:\s|$)/u.test(line.text)) throw new TreeParseError('expected a list entry', line.at);
      entries.push(this.entry(line));
    }
  }

  /** One `- key: value` mapping; its keys sit two columns after the dash. */
  private entry(first: Line): TreeEntry {
    const keyIndent = first.indent + 2;
    const fields = new Map<string, Value>();
    const rest = first.text.slice(1).trimStart();
    if (!rest) throw new TreeParseError('an entry that is not a mapping', first.at);
    this.at++;
    this.field(rest, first.indent + (first.text.length - rest.length), first.at, fields);
    for (;;) {
      const line = this.peek();
      if (!line || line.indent < keyIndent) break;
      if (line.indent !== keyIndent) throw new TreeParseError('unexpected indentation', line.at);
      if (/^-(?:\s|$)/u.test(line.text)) break; // the next entry of a sequence at keyIndent (cannot happen in js-yaml's output; ends it)
      this.at++;
      this.field(line.text, line.indent, line.at, fields);
    }
    const scalar = (key: string): Extract<Value, { kind: 'scalar' }> | null => { const value = fields.get(key); return value?.kind === 'scalar' ? value : null; };
    const name = scalar('name');
    if (!name || name.js) throw new TreeParseError('an entry without a plain name', first.at);
    const disabledValue = fields.get('disabled');
    let disabled: TreeEntry['disabled'] = 'no';
    if (disabledValue?.kind === 'scalar') disabled = disabledValue.js ? 'expr' : !disabledValue.quoted && /^(?:true|True|TRUE)$/u.test(disabledValue.text) ? 'yes'
      : !disabledValue.quoted && /^(?:false|False|FALSE|null|Null|NULL|~|)$/u.test(disabledValue.text) ? 'no' : 'expr';
    else if (disabledValue) disabled = 'expr';
    const id = scalar('id');
    const groupField = scalar('group');
    const group = name.text === 'cordis:group' || (!!groupField && !groupField.js && !groupField.quoted && /^(?:true|True|TRUE)$/u.test(groupField.text));
    const config = fields.get('config');
    let children: TreeEntry[] | null = null;
    if (group) {
      if (config?.kind === 'block') {
        const firstLine = config.lines.find(line => line.text !== '');
        if (!firstLine || !/^-(?:\s|$)/u.test(firstLine.text)) throw new TreeParseError('a group whose config is not an entry list', first.at);
        children = new Reader(config.lines).sequence(firstLine.indent);
      } else if (!config || config.kind === 'empty-list') children = [];
      else throw new TreeParseError('a group whose config is not an entry list', first.at);
    }
    return { id: id && !id.js ? id.text : null, name: name.text, disabled, children };
  }

  /** `key: value` at column `indent`; nested values (a block scalar, a list, a mapping) are the deeper lines after it. */
  private field(text: string, indent: number, at: number, fields: Map<string, Value>): void {
    const match = /^('(?:[^']|'')*'|"(?:[^"\\]|\\.)*"|[^\s'"#:][^:]*?)\s*:(?:\s+(.*))?$/u.exec(text);
    if (!match) throw new TreeParseError('expected key: value', at);
    const keyScalar = inlineScalar(match[1], at);
    if (typeof keyScalar !== 'string') throw new TreeParseError('unsupported key', at);
    const key = keyScalar;
    let raw = (match[2] ?? '').trim();
    let js = false;
    if (raw.startsWith('!!js')) { js = true; raw = raw.slice(4).trim(); }
    else if (raw.startsWith('!')) throw new TreeParseError('unsupported tag', at);
    if (fields.has(key)) throw new TreeParseError('a key given twice', at);
    if (raw === '') {
      const block = this.deeper(indent, true);
      fields.set(key, js ? { kind: 'scalar', text: '', js, quoted: false } : { kind: 'block', lines: block });
      return;
    }
    if (/^[|>]/u.test(raw)) { fields.set(key, { kind: 'scalar', text: blockScalar(raw, this.deeper(indent, false), at), js, quoted: true }); return; }
    // A flow collection js-yaml prints inline (`[]`, `{}`, `[a, b]` under a plugin's config): only an empty list matters here.
    if (/^[[{]/u.test(raw) && !js) { fields.set(key, raw === '[]' ? { kind: 'empty-list' } : { kind: 'other' }); return; }
    const value = inlineScalar(raw, at);
    if (typeof value !== 'string') { fields.set(key, value.empty === 'list' ? { kind: 'empty-list' } : { kind: 'other' }); return; }
    fields.set(key, { kind: 'scalar', text: value, js, quoted: /^['"]/u.test(raw) });
  }
}

/** The composed tree from `--dump-config`'s output. Throws TreeParseError on anything outside js-yaml's block output. Pure. */
export function parseComposedTree(text: string): TreeEntry[] {
  const lines = linesOf(text);
  const meaningful = lines.filter(line => !BLANK_OR_COMMENT.test(line.text));
  if (!meaningful.length) throw new TreeParseError('an empty tree', 0);
  if (meaningful.length === 1 && meaningful[0].text === '[]') return [];
  if (meaningful[0].indent !== 0) throw new TreeParseError('the tree does not start at the left edge', meaningful[0].at);
  return new Reader(lines).sequence(0);
}

/** Same file, compared the way the platform does (case-insensitively on Windows). */
function samePath(a: string, b: string, platform: NodeJS.Platform): boolean {
  const norm = (value: string) => { const resolved = (platform === 'win32' ? path.win32 : path.posix).resolve(value); return platform === 'win32' ? resolved.toLowerCase() : resolved; };
  return norm(a) === norm(b);
}

/** What kind of risk a plugin name is, or null when it adds no tool. Pure. */
export function pluginRisk(name: string, ownPlugin: string, platform: NodeJS.Platform = process.platform): TreeFindingKind | null {
  if (name.startsWith('file:')) {
    let file: string | null = null;
    try { file = fileURLToPath(name, { windows: platform === 'win32' }); } catch { file = null; }
    return file !== null && samePath(file, ownPlugin, platform) ? null : 'unknown-plugin';
  }
  if (!name.startsWith(HARNESS_SCOPE)) return 'unknown-plugin';
  const own = name.slice(HARNESS_SCOPE.length);
  if (/mcp/iu.test(own)) return 'mcp';
  if (TOOL_PACKAGES.includes(own)) return 'tool';
  if (/^dsh-tool-/u.test(own) && !NOT_TOOLS.includes(own)) return 'tool';
  return null;
}

/** Everything in the composed tree that could give her chat a tool (empty: none). `ownPlugin` is the app's plugin file. Pure. */
export function treeFindings(entries: readonly TreeEntry[], ownPlugin: string, platform: NodeJS.Platform = process.platform): TreeFinding[] {
  const found: TreeFinding[] = [];
  const walk = (list: readonly TreeEntry[]) => {
    for (const entry of list) {
      if (entry.disabled === 'yes') continue;
      if (entry.children) { walk(entry.children); continue; }
      if (entry.name === 'cordis:include') { found.push({ kind: 'include', id: entry.id, name: entry.name }); continue; }
      const risk = pluginRisk(entry.name, ownPlugin, platform);
      if (risk) found.push({ kind: risk, id: entry.id, name: entry.name });
    }
  };
  walk(entries);
  return found;
}

const SHOWN = /[^A-Za-z0-9@/._:+-]/gu;
const shown = (text: string) => text.replace(SHOWN, '').slice(0, 48);

/** The plain Chinese words for a refusal (shown where the board shows a failure's words). */
export const TREE_WORDS = Object.freeze({
  unsafe: (what: string) => `她的聊天特意不带任何工具；可 DeepSeek Harness 给她聊天用的 acp 配置里有${/^[A-Za-z]/u.test(what) ? ' ' : ''}${what}，会在她的聊天里启动，所以没有启动她的聊天。请把它从 acp 配置（~/.dsh/profiles/acp/cordis.patch.yml，或 ~/.dsh/cordis.patch.yml）里拿掉，只登记在你平时用的配置里，然后点「重试」；也可以在设置的「聊天连接」里改用 API 密钥直连。`,
  old: '这台电脑上的 DeepSeek Harness 太旧，没法先查看她的聊天会不会带上工具，所以没有启动她的聊天。请把 DeepSeek Harness 更新到最新版后点「重试」；也可以在设置的「聊天连接」里改用 API 密钥直连。',
  failed: '没能先查看 DeepSeek Harness 给她的聊天用的配置，所以没有启动她的聊天。请确认 DeepSeek Harness 能正常打开后点「重试」；也可以在设置的「聊天连接」里改用 API 密钥直连。',
});

/** The refusal's words for these findings. Pure. */
export function unsafeWords(findings: readonly TreeFinding[]): string {
  const label = (finding: TreeFinding) => {
    const id = finding.id ? shown(finding.id) : '';
    switch (finding.kind) {
      case 'mcp': return `MCP 服务器${id ? ` ${id}` : ''}`;
      case 'tool': return `工具 ${id || shown(finding.name)}`;
      case 'include': return `一个看不到内容的 include 条目${id ? ` ${id}` : ''}`;
      default: return `别的插件 ${id || shown(finding.name)}`;
    }
  };
  const named = findings.slice(0, 3).map(label);
  const more = findings.length > 3 ? `等 ${findings.length} 项` : '';
  return TREE_WORDS.unsafe(named.join('、') + more);
}

/** Harness's own words when it does not know the option (an older Harness). Pure. */
export function dumpUnknown(stderr: string): boolean {
  return /unknown option\s+['"]?--dump-config/iu.test(stderr);
}

/** The verdict from one dump run's outcome. Pure. */
export function treeVerdict(run: { code: number | null; stdout: string; stderr: string; timedOut?: boolean }, ownPlugin: string, ms = 0,
  platform: NodeJS.Platform = process.platform): TreeVerdict {
  if (run.timedOut) return { ok: false, why: 'failed', detail: 'the dump timed out', ms };
  if (run.code !== 0) return { ok: false, why: dumpUnknown(run.stderr) ? 'old' : 'failed', detail: `exit ${run.code}\n${run.stderr}`.slice(0, 2_000), ms };
  let entries: TreeEntry[];
  try { entries = parseComposedTree(run.stdout); } catch (error) { return { ok: false, why: 'failed', detail: error instanceof Error ? error.message : String(error), ms }; }
  // Harness's own tree always holds its agent loop: a dump without one is not a tree this check can vouch for.
  if (!entries.some(function has(entry): boolean { return entry.name === '@deepseek-ai/dsh-agent-loop' || !!entry.children?.some(has); }))
    return { ok: false, why: 'failed', detail: 'no agent loop in the dump', ms };
  const findings = treeFindings(entries, ownPlugin, platform);
  return findings.length ? { ok: false, why: 'unsafe', findings, ms } : { ok: true, ms };
}

const MAX_DUMP = 4_000_000;

/** Runs the dump with the resident's own spawner (same program, arguments, folder and environment) and collects it. Never throws. */
export function runTreeDump(spawn: HarnessSpawner, program: string, args: readonly string[], options: { cwd: string; env: NodeJS.ProcessEnv },
  timeoutMs: number, killTree: (child: HarnessProcess) => void): Promise<{ code: number | null; stdout: string; stderr: string; timedOut?: boolean }> {
  return new Promise(resolve => {
    let child: HarnessProcess;
    try { child = spawn(program, args, options); }
    catch (error) { resolve({ code: null, stdout: '', stderr: error instanceof Error ? error.message : String(error) }); return; }
    let stdout = '', stderr = '', done = false;
    const finish = (value: { code: number | null; stdout: string; stderr: string; timedOut?: boolean }) => { if (done) return; done = true; clearTimeout(timer); resolve(value); };
    const timer = setTimeout(() => { try { killTree(child); } catch { /* gone */ } finish({ code: null, stdout, stderr, timedOut: true }); }, timeoutMs);
    timer.unref?.();
    child.stdout.setEncoding?.('utf8');
    child.stderr.setEncoding?.('utf8');
    child.stdout.on('data', chunk => { if (stdout.length < MAX_DUMP) stdout += String(chunk); });
    child.stderr.on('data', chunk => { if (stderr.length < 20_000) stderr += String(chunk); });
    child.once('error', error => finish({ code: null, stdout, stderr: `${stderr}\n${error.message}` }));
    child.once('close', code => finish({ code, stdout, stderr }));
    try { child.stdin.end(); } catch { /* gone */ }
  });
}

/**
 * The whole check, as the resident runs it before every start of her chat's process: the dump with the same spawner, program, folder and
 * environment, then the verdict. `ownPlugin` is the app's plugin file in that folder. Never throws.
 */
export async function checkHarnessTree(spawn: HarnessSpawner, program: string, args: readonly string[], options: { cwd: string; env: NodeJS.ProcessEnv },
  ownPlugin: string, timeoutMs: number, killTree: (child: HarnessProcess) => void): Promise<TreeVerdict> {
  const started = Date.now();
  const run = await runTreeDump(spawn, program, args, options, timeoutMs, killTree);
  return treeVerdict(run, ownPlugin, Date.now() - started);
}
