// The environment an app under the stand-ins runs in (docs/claude/2026-12-25-trial-repairs-standin.md): only what node itself and the
// scenarios need. The home and app-data folders are inside the run's own folder, PATH holds no agent program, and CLAUDE_PATH names a
// file that does not exist, so no discovery can come to this computer's Claude Code or Codex.
import { existsSync } from 'node:fs';
import path from 'node:path';

const KEPT = /^(?:SystemRoot|SystemDrive|windir|ComSpec|PATHEXT|TEMP|TMP|TMPDIR|OS|NUMBER_OF_PROCESSORS|PROCESSOR_\w+|LANG|LC_\w+|TZ|CI|NODE_\w+|TSX_\w+|ESBUILD_\w+|SOFT_HEARTS_\w+|STAND_IN_\w+)$/i;
const AGENTS = ['claude', 'codex'].flatMap(name => [name, `${name}.exe`, `${name}.cmd`, `${name}.ps1`]);

export function standInEnvironment(base: NodeJS.ProcessEnv, root: string, platform: NodeJS.Platform = process.platform): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(base)) if (value !== undefined && KEPT.test(key)) env[key] = value;
  const separator = platform === 'win32' ? ';' : ':';
  const system = platform === 'win32' ? [path.join(base.SystemRoot ?? 'C:\\Windows', 'System32')] : ['/usr/bin', '/bin'];
  env.PATH = [path.dirname(process.execPath), ...system].filter(folder => !AGENTS.some(name => existsSync(path.join(folder, name)))).join(separator);
  const home = path.join(root, 'home');
  return Object.assign(env, { HOME: home, USERPROFILE: home, APPDATA: path.join(root, 'appdata'), LOCALAPPDATA: path.join(root, 'localappdata'),
    CLAUDE_PATH: path.join(root, 'no-claude-code-here'), CLAUDE_CONFIG_DIR: path.join(root, 'claude-home'),
    CODEX_PATH: path.join(root, 'no-codex-here'), CODEX_HOME: path.join(root, 'codex-home') });
}
