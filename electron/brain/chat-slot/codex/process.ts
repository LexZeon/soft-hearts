// I-246 step 7 (soft hearts open): starting and ending `codex` for her chat. Every process goes through the brain's one launcher
// (claude-launch/: started and ended off the main thread; a maintainers' harness may put its stand-in in front), never through Node's
// child-process module here (tests/claude-launch-off-main.test.ts checks electron/brain for that). Ending one ends its whole tree:
// the launcher's own terminate (taskkill /T /F off the main thread on Windows), or taskkill from the worker by pid, or a plain kill.
import { launchClaude, taskkillOffMain, type ClaudeChild, type ClaudeLaunch, type ClaudeLaunchOptions } from '../../claude-launch';

/** The environment variables a Codex process keeps (case does not matter on Windows): what it needs to find its login and the network. */
const KEEP = new Set(['PATH', 'PATHEXT', 'SYSTEMROOT', 'WINDIR', 'LOCALAPPDATA', 'APPDATA', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'HOME',
  'CODEX_HOME', 'TMP', 'TEMP', 'TMPDIR', 'XDG_RUNTIME_DIR', 'XDG_CONFIG_HOME', 'LANG', 'LC_ALL', 'LC_CTYPE',
  'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY', 'SSL_CERT_FILE', 'SSL_CERT_DIR', 'CODEX_CA_CERTIFICATE']);

/**
 * Her chat's Codex environment: only the variables above, plus no colour and quiet logs. Nothing else of the app's environment gets
 * through: no internal channel pipe or token, no other CODEX_* setting, no key of any other service (plan section 7, lines 4 and 6).
 */
export function codexEnvironment(source: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const result: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(source)) if (value !== undefined && KEEP.has(key.toUpperCase())) result[key] = value;
  result.NO_COLOR = '1';
  result.RUST_LOG = 'error';
  return result;
}

/** Ends a child with its whole tree. */
export function terminateCodex(child: ClaudeChild): void {
  try {
    if (child.terminate) { child.terminate(); return; }
    if (process.platform === 'win32' && child.pid) { void taskkillOffMain(child.pid).catch(() => { try { child.kill(); } catch { /* gone */ } }); return; }
    child.kill();
  } catch { /* already gone */ }
}

export const codexLaunch: ClaudeLaunch = launchClaude;

export const launchOptions = (cwd: string, env: NodeJS.ProcessEnv): ClaudeLaunchOptions => ({ cwd, shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env });

export interface FinishedRun { code: number | null; stdout: string; stderr: string; error?: string }

/** Runs a short command to its end (the catalog and the zero-tool check): stdin closed at once, output kept, ended after `timeoutMs`. */
export function runToEnd(launch: ClaudeLaunch, file: string, args: readonly string[], options: ClaudeLaunchOptions, timeoutMs: number,
  terminate: (child: ClaudeChild) => void = terminateCodex, maxBytes = 16_000_000): Promise<FinishedRun> {
  return new Promise(resolve => {
    let stdout = '', stderr = '', settled = false, child: ClaudeChild;
    const finish = (run: FinishedRun) => { if (settled) return; settled = true; clearTimeout(timer); resolve(run); };
    const timer = setTimeout(() => { terminate(child); finish({ code: null, stdout, stderr, error: 'timed out' }); }, timeoutMs);
    timer.unref?.();
    try { child = launch(file, args, options); }
    catch (error) { finish({ code: null, stdout, stderr, error: error instanceof Error ? error.message : String(error) }); return; }
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', chunk => { stdout += chunk; if (stdout.length > maxBytes) { terminate(child); finish({ code: null, stdout: '', stderr, error: 'too much output' }); } });
    child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-8000); });
    child.once('error', error => finish({ code: null, stdout, stderr, error: error.message }));
    child.once('close', code => finish({ code, stdout, stderr }));
    child.stdin.on('error', () => {});
    try { child.stdin.end(); } catch { /* closed */ }
  });
}
