// What Claude Code puts around the user's words (docs/claude/2026-12-22-envelope-words.md): the login's e-mail address in front of the
// first message, and right behind every first message the working folder, the operating system, the model's name and today's date. None of
// its switches leaves them out. A small mod does (hooks module, event `prompt.attachment`, Claude Code 2.1.287+): it drops those by name
// and keeps one line, today's date, in FRONT of the message instead of behind it (she knows the date only from there).
//
// A mod does not load under `--safe-mode`, so with it the process starts with `--plugin-dir <our folder>` instead, plus the two settings
// that replace the rest of what safe mode did here (`--setting-sources ""`, `--tools ""`, `--strict-mcp-config` and
// `--disable-slash-commands` stay). That swaps a named isolation flag for our own set of flags, so it is OFF until the user has said yes
// (CLAUDE_QUIET_ON); without it every argument is what it was. The start report is checked: anything loaded that is not ours or built in
// ends that process before a word is shown, and the rest of the run starts with `--safe-mode` as before.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PROFILE_FOLDER } from '../../profile';

/** The one switch. Off: the arguments of every process are exactly today's (`--safe-mode`). */
export const CLAUDE_QUIET_ON = false;
export const CLAUDE_QUIET_NAME = 'soft-hearts-quiet';

/** The settings that go with the mod, in place of what `--safe-mode` did: no CLAUDE.md files, no auto memory. */
export const CLAUDE_QUIET_SETTINGS = Object.freeze({ env: Object.freeze({ CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1', CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' }) });

/**
 * The mod. A named list on purpose: an addition it does not know passes (dropping an unknown one could drop the user's own words, which can
 * travel as an attachment too). Claude Code reads the event names from the source, so they are literals. `{ text: null }` leaves one out.
 */
const REGISTER = `let moved = false;
export function register(on) {
  on('prompt.attachment', { type: ['environment', 'model', 'total_tokens_reminder'] }, async () => ({ text: null }));
  on('prompt.attachment', { type: 'session_context' }, async () => {
    const now = new Date(), two = n => String(n).padStart(2, '0');
    moved = true;
    return { text: \`Today's date is \${now.getFullYear()}-\${two(now.getMonth() + 1)}-\${two(now.getDate())}.\` };
  });
  on('prompt.attachment', { type: 'date' }, async ($, e, next) => (moved && /^Today's date is /.test(e.text) ? { text: null } : next(e)));
}
`;
export const CLAUDE_QUIET_FILES: Readonly<Record<string, string>> = Object.freeze({
  '.claude-plugin/plugin.json': JSON.stringify({ name: CLAUDE_QUIET_NAME, version: '1.0.0', description: 'soft hearts: leaves the added context lines out of the chat' }) + '\n',
  'hooks/hooks.json': JSON.stringify({ description: 'soft hearts quiet', modules: ['./register.js'] }) + '\n',
  'hooks/register.js': REGISTER,
});

/** A folder per content, beside the chat's throwaway folders (never inside one: those are the working folder, and are removed). */
const quietFolder = (): string => path.join(os.tmpdir(), PROFILE_FOLDER, 'claude-quiet',
  createHash('sha256').update(JSON.stringify(CLAUDE_QUIET_FILES)).digest('hex').slice(0, 16));

/** Writes what is missing or different (claude.exe cannot read inside app.asar). Null when it cannot: the caller starts as before. */
export async function writeQuietFolder(folder = quietFolder()): Promise<string | null> {
  try {
    for (const [name, text] of Object.entries(CLAUDE_QUIET_FILES)) {
      const file = path.join(folder, name);
      if (await readFile(file, 'utf8').catch(() => null) === text) continue;
      await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
      await writeFile(file, text, { mode: 0o600 });
      if (await readFile(file, 'utf8') !== text) return null;
    }
    return folder;
  } catch { return null; }
}

let refused = false;
/** The start report showed something else loaded: every later process of this run starts with `--safe-mode`. */
export function refuseQuiet(): void { refused = true; }

/** The mod's folder for the next chat process, or null (off, refused in this run, or not writable): then the arguments are today's. */
export async function claudeQuietFolder(on: boolean = CLAUDE_QUIET_ON): Promise<string | null> {
  return on && !refused ? writeQuietFolder() : null;
}

/**
 * Whether a start report (`system` / `init`) of a process started with the mod shows anything `--safe-mode` would have kept out: a plugin
 * that is neither built in nor ours, a skill, or a memory folder. (Tools and MCP servers are checked by the reader and the board, always.)
 */
export function quietStartProblem(event: Record<string, unknown>): boolean {
  if (event.type !== 'system' || event.subtype !== 'init') return false;
  const plugins = Array.isArray(event.plugins) ? event.plugins as Array<{ source?: unknown }> : null;
  const skills = Array.isArray(event.skills) ? event.skills : null;
  const known = (source: unknown) => typeof source === 'string' && (source.endsWith('@builtin') || source === `${CLAUDE_QUIET_NAME}@inline`);
  return !plugins || !plugins.every(plugin => known(plugin?.source)) || !skills || skills.length > 0 || !!event.memory_paths;
}
