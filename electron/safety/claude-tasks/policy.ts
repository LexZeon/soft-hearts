// R20 permission policy for a Claude Code task process. Pure decisions plus a narrow,
// injectable file system: no Electron, no process. Claude Code itself already auto-allows
// reads inside its working folder and refuses file tools outside it (--restricted); every
// request that still reaches the app's permission tool is decided here:
//   read tools inside the folder  -> allow without asking
//   anything outside the folder   -> deny without asking
//   file changes inside the folder and every shell command -> ask the user, one at a time
//   network and every other tool  -> deny
import { statSync } from 'node:fs';
import path from 'node:path';
import { readFile, readlink, realpath, stat } from 'node:fs/promises';
import type { CodexTaskApproval, CodexTaskFileChange, CodexTaskMode } from '../../../shared/safety/codex-tasks';
import { SLOT_AGENTS } from '../../../shared/foundation/edition.mjs';
import { previewNote } from '../../../shared/foundation/task-preview-notes';
import { textLines } from './change-lines';
import { shownChange, type ShownChange } from './change-preview';
import { plain, plainName, shownPath } from './hidden-characters';
import { lookalikeWords } from './lookalike';

export { changeSummary } from './change-preview';

export interface PermissionRequest { tool_name: string; input: Record<string, unknown>; tool_use_id?: string }
export type ApprovalDraft = Pick<CodexTaskApproval, 'kind' | 'reason' | 'command' | 'workingDirectory' | 'files' | 'permissionWarning'>;
export type PolicyOutcome =
  | { kind: 'allow' }
  | { kind: 'deny'; message: string }
  /** `stillSame`: whether the file is as it was when the card was drawn; asked again when the user presses allow. */
  | { kind: 'ask'; approval: ApprovalDraft; stillSame?: () => boolean };

export const READ_TOOLS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  Read: ['file_path'], Glob: ['path'], Grep: ['path'], LS: ['path'], NotebookRead: ['notebook_path'],
});
export const WRITE_TOOLS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  Write: ['file_path'], Edit: ['file_path'], MultiEdit: ['file_path'], NotebookEdit: ['notebook_path'],
});
/** Bash, and the PowerShell tool Claude Code uses on Windows without Git Bash. */
export const COMMAND_TOOLS: readonly string[] = Object.freeze(['Bash', 'PowerShell']);
export const NETWORK_TOOLS: readonly string[] = Object.freeze(['WebFetch', 'WebSearch']);
/** Fields that may name a path but are optional (absent means the working folder). */
const OPTIONAL_PATHS = new Set(['Glob.path', 'Grep.path', 'LS.path']);

export const DENY_OUTSIDE = '只能在你选定的文件夹里操作；这个位置在文件夹以外，已拒绝。';
export const DENY_NETWORK = '桌宠任务不允许联网（WebFetch / WebSearch）。';
export const DENY_TOOL = '这个工具在桌宠任务里不可用。';
export const DENY_READ_ONLY = '这次任务是只读的，不能修改文件。需要修改时，请让用户以“可以修改”重新开始或继续任务。';
export const DENY_BACKGROUND = '桌宠任务不支持后台命令，请直接运行命令。';
const MAX_COMMAND = 16_000;

export interface PolicyFs {
  realpath(file: string): Promise<string>;
  /** The target written in a link (symlink or junction), not followed; rejects (EINVAL / ENOENT) when `file` is not a link. */
  readlink(file: string): Promise<string>;
  /** Text of an existing file up to `limit` bytes (`\0large:<bytes>` above it), or null when it does not exist; rejects when it is there and cannot be read. */
  readText(file: string, limit: number): Promise<string | null>;
  /** Changes when the file is written, made or removed. Absent: not checked. */
  stamp?(file: string): string;
}
export const nodePolicyFs: PolicyFs = {
  realpath: file => realpath(file),
  readlink: file => readlink(file),
  stamp(file) {
    try { const info = statSync(file); return `${info.mtimeMs}:${info.size}:${info.ino}`; } catch (error) { return (error as NodeJS.ErrnoException).code ?? 'unknown'; }
  },
  async readText(file, limit) {
    let info;
    try { info = await stat(file); } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null; throw error; }
    if (!info.isFile()) throw new Error('not a file');
    if (info.size > limit) return `\0large:${info.size}`;
    return readFile(file, 'utf8');
  },
};

export interface PolicyContext {
  /** Real (canonical) path of the user-selected folder. */
  folder: string;
  mode: CodexTaskMode;
  platform?: NodeJS.Platform;
  fs?: PolicyFs;
}

const pathApi = (platform: NodeJS.Platform) => platform === 'win32' ? path.win32 : path.posix;
const caseless = (platform: NodeJS.Platform) => platform === 'win32' || platform === 'darwin';

/** True when `candidate` is the folder itself or below it (lexically; both already canonical). */
export function isWithin(folder: string, candidate: string, platform: NodeJS.Platform = process.platform): boolean {
  const api = pathApi(platform);
  const fold = (value: string) => caseless(platform) ? value.toLowerCase() : value;
  const relative = api.relative(fold(api.resolve(folder)), fold(api.resolve(candidate)));
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${api.sep}`) && !api.isAbsolute(relative));
}

/** Path shapes never accepted: NUL, Windows device/UNC paths and alternate data streams. */
export function unsafePathShape(value: string, platform: NodeJS.Platform = process.platform): boolean {
  if (!value || value.length > 4096 || value.includes('\0')) return true;
  if (platform !== 'win32') return false;
  if (/^[\\/]{2}/.test(value)) return true;
  return value.slice(/^[a-zA-Z]:/.test(value) ? 2 : 0).includes(':');
}

/**
 * Canonical form of a path that may not exist yet: realpath of the deepest existing ancestor. A link on the way whose target does not
 * exist yet (realpath says ENOENT, but the link itself is there) is followed by hand to where a write would land (2026-11-26 sweep, lead #20:
 * it used to count as "a new file in the folder"); a loop of links gives null.
 */
export async function canonicalPath(candidate: string, platform: NodeJS.Platform, fs: PolicyFs): Promise<string | null> {
  const api = pathApi(platform);
  let current = candidate;
  const rest: string[] = [];
  let hops = 0;
  for (let depth = 0; depth < 128; depth++) {
    try {
      const real = await fs.realpath(current);
      return rest.length ? api.join(real, ...rest.reverse()) : real;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code;
      if (code !== 'ENOENT' && code !== 'ENOTDIR') return null;
      const target = await fs.readlink(current).then(value => value, () => null);
      if (target !== null) {
        if (++hops > 40) return null;
        current = api.resolve(api.dirname(current), target); // again from the target; the parts below the link (`rest`) still follow
        continue;
      }
      const parent = api.dirname(current);
      if (parent === current) return null;
      rest.push(api.basename(current));
      current = parent;
    }
  }
  return null;
}

/**
 * Resolves a tool path against the folder and proves it stays inside, following symlinks. Returns where it really is (links followed), so an
 * approval names the file a write lands in, not a link's name (2026-11-26 sweep, lead #20).
 */
export async function resolveInside(raw: unknown, context: PolicyContext): Promise<string | null> {
  const platform = context.platform ?? process.platform, fs = context.fs ?? nodePolicyFs, api = pathApi(platform);
  if (typeof raw !== 'string' || unsafePathShape(raw, platform)) return null;
  const absolute = api.resolve(context.folder, raw);
  if (!isWithin(context.folder, absolute, platform)) return null;
  const canonical = await canonicalPath(absolute, platform, fs);
  return canonical && isWithin(context.folder, canonical, platform) ? canonical : null;
}

/** The static directory part of a glob pattern (before the first wildcard). */
function globBase(pattern: string, platform: NodeJS.Platform): string | null {
  const api = pathApi(platform);
  const parts = pattern.split(/[\\/]/);
  if (parts.includes('..')) return null;
  if (!api.isAbsolute(pattern)) return '.';
  const fixed: string[] = [];
  for (const part of parts) { if (/[*?[\]{}]/.test(part)) break; fixed.push(part); }
  return fixed.join(api.sep) || api.sep;
}

const object = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};

async function pathsInside(tool: string, fields: readonly string[], input: Record<string, unknown>, context: PolicyContext): Promise<string[] | null> {
  const platform = context.platform ?? process.platform;
  const resolved: string[] = [];
  for (const field of fields) {
    const value = input[field];
    if (value === undefined && OPTIONAL_PATHS.has(`${tool}.${field}`)) continue;
    const inside = await resolveInside(value, context);
    if (!inside) return null;
    resolved.push(inside);
  }
  if (tool === 'Glob') {
    if (typeof input.pattern !== 'string') return null;
    const base = globBase(input.pattern, platform);
    if (base === null || (base !== '.' && !(await resolveInside(base, context)))) return null;
  }
  return resolved;
}

export async function classifyPermission(request: PermissionRequest, context: PolicyContext): Promise<PolicyOutcome> {
  const platform = context.platform ?? process.platform;
  const tool = typeof request?.tool_name === 'string' ? request.tool_name : '';
  const input = object(request?.input);
  if (Object.hasOwn(READ_TOOLS, tool))
    return (await pathsInside(tool, READ_TOOLS[tool], input, context)) ? { kind: 'allow' } : { kind: 'deny', message: DENY_OUTSIDE };
  if (Object.hasOwn(WRITE_TOOLS, tool)) {
    const paths = await pathsInside(tool, WRITE_TOOLS[tool], input, context);
    if (!paths?.length) return { kind: 'deny', message: DENY_OUTSIDE };
    if (context.mode !== 'workspace-write') return { kind: 'deny', message: DENY_READ_ONLY };
    // Taken before the file is read, so a change while the card is being drawn counts too.
    const fs = context.fs ?? nodePolicyFs, stamp = fs.stamp?.(paths[0]);
    const file = await describeFileChange(tool, input, paths[0], context);
    const added = Array.isArray(input.edits) ? input.edits.map(edit => object(edit).new_string) : [input.content, input.new_string, input.new_source];
    return { kind: 'ask', ...(stamp === undefined ? {} : { stillSame: () => fs.stamp!(paths[0]) === stamp }), approval: {
      kind: 'file', reason: previewNote('asksFile', SLOT_AGENTS.tasks.name), files: [file],
      permissionWarning: withLookalikes(sensitivePath(paths[0], context.folder, platform)
        ? previewNote('affectsTools', SLOT_AGENTS.tasks.program) : previewNote('onlyThisTime'),
      [path.relative(context.folder, paths[0]), ...added.filter((value): value is string => typeof value === 'string')]),
    } };
  }
  if (COMMAND_TOOLS.includes(tool)) {
    const command = input.command;
    if (typeof command !== 'string' || !command.trim() || command.length > MAX_COMMAND) return { kind: 'deny', message: DENY_TOOL };
    if (input.run_in_background === true) return { kind: 'deny', message: DENY_BACKGROUND };
    const description = typeof input.description === 'string' ? plain(input.description.slice(0, 400).replace(/\s+/g, ' ')).trim() : '';
    return { kind: 'ask', approval: {
      kind: 'command', command: plain(command.replace(/\r\n/g, '\n')), workingDirectory: plainName(context.folder), // shown only: what runs is the request itself
      reason: description ? previewNote('asksCommandFor', SLOT_AGENTS.tasks.name, description) : previewNote('asksCommand', SLOT_AGENTS.tasks.name),
      permissionWarning: withLookalikes(commandWarning(platform, context.mode), [command]),
    } };
  }
  if (NETWORK_TOOLS.includes(tool)) return { kind: 'deny', message: DENY_NETWORK };
  return { kind: 'deny', message: DENY_TOOL };
}
/** The warning under a card, with a line for words whose letters only look English. */
function withLookalikes(warning: string, texts: readonly string[]): string {
  const words = lookalikeWords(texts);
  return words.length ? `${warning}\n${previewNote('lookalike', words.join(', '))}` : warning;
}
export function commandWarning(platform: NodeJS.Platform, mode: CodexTaskMode): string {
  const base = platform === 'win32' ? previewNote('noSandbox', SLOT_AGENTS.tasks.program) : previewNote('runsAsYou');
  return mode === 'read-only' ? `${base}\n${previewNote('readOnlyCommand')}` : base; // one note a line: the page looks each up
}

function sensitivePath(file: string, folder: string, platform: NodeJS.Platform): boolean {
  const api = pathApi(platform);
  const parts = api.relative(folder, file).split(/[\\/]/).map(part => part.toLowerCase());
  const name = parts.at(-1) ?? '';
  return parts.some(part => ['.git', '.claude', '.vscode', '.husky', '.github', '.idea'].includes(part))
    || ['.mcp.json', 'claude.md', 'agents.md', '.gitattributes', '.gitmodules'].includes(name);
}

/** At most this many places of a MultiEdit are shown one by one; the rest is counted, and in the whole text. */
const EDITS_SHOWN = 8;

export async function describeFileChange(tool: string, input: Record<string, unknown>, file: string, context: PolicyContext): Promise<CodexTaskFileChange> {
  const platform = context.platform ?? process.platform, fs = context.fs ?? nodePolicyFs, api = pathApi(platform);
  const text = (value: unknown) => typeof value === 'string' ? value : '';
  const named = api.relative(context.folder, file) || api.basename(file), name = shownPath(named), whole = name.left ? { path: plainName(named) } : {};
  const one = (lead: string, before: string, after: string, numbered = false) => shownChange(lead, [{ title: '', before, after, numbered }], whole);
  let shown: ShownChange;
  if (tool === 'Write') {
    // Only "there is no such file" is a new file; one that is there and cannot be read is still about to be replaced.
    const existing = await fs.readText(file, 512 * 1024).catch(() => undefined);
    const content = text(input.content), count = textLines(content).length;
    if (existing === null) shown = one(previewNote('created', count), '', content);
    else if (existing === undefined) shown = one(previewNote('overwrittenUnread', count), '', content);
    else if (existing.startsWith('\0large:')) shown = one(previewNote('overwrittenLarge', existing.slice(7), count), '', content);
    else {
      const old = textLines(existing), lead = previewNote('overwritten', old.length, count), next = textLines(content);
      if (existing === content) shown = shownChange(`${lead}\n${previewNote('same')}`, [], whole);
      else if (old.length === next.length && old.every((line, index) => line === next[index])) shown = shownChange(`${lead}\n${previewNote('sameLines')}`, [], whole);
      else shown = one(lead, existing, content, true);
    }
  } else if (tool === 'Edit') {
    shown = one(previewNote(input.replace_all === true ? 'replaceAll' : 'replaceOne'), text(input.old_string), text(input.new_string));
  } else if (tool === 'MultiEdit') {
    const edits = (Array.isArray(input.edits) ? input.edits.map(object) : []).map(edit => ({ all: edit.replace_all === true, before: text(edit.old_string), after: text(edit.new_string) }));
    shown = shownChange(previewNote('edits', edits.length),
      edits.map((edit, index) => ({ title: previewNote(edit.all ? 'editAll' : 'edit', index + 1), before: edit.before, after: edit.after })), { listed: EDITS_SHOWN, ...whole });
  } else {
    const word = (value: unknown, length: number) => plain(text(value).replace(/\s+/g, ' ').trim().slice(0, length)); // one line: it stands inside a note
    shown = one(previewNote('cell', word(input.cell_id, 80) || previewNote('newCell'), word(input.edit_mode, 40) || 'replace'), '', text(input.new_source));
  }
  return { path: name.path, ...(name.left ? { pathCut: previewNote('pathCut', name.left) } : {}), ...shown };
}
