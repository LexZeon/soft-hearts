/**
 * Unbound U1: is a full-screen program in front? Information only (I-199; 11-15: she does not make
 * way): her window is never hidden, moved or demoted for it; she is raised once when one arrives (electron/unbound/host.ts), and the
 * reading reaches her as a fact (her free time's signals, her peek's reasons to wait, the 「你从全屏程序里出来」 moment). A small Windows PowerShell helper,
 * started while she is in Unbound and stopped with it, asks Windows once a second what its notifications would do
 * (SHQueryUserNotificationState): QUNS_BUSY (a full-screen program), QUNS_RUNNING_D3D_FULL_SCREEN (a full-screen game) and
 * QUNS_PRESENTATION_MODE mean someone is using the whole screen. QUNS_BUSY alone is not enough (2026-12-30: a click-through mask over
 * the whole screen keeps Windows "busy" all day): it counts only when the front window really covers its screen and is neither
 * click-through (WS_EX_TRANSPARENT) nor the desktop itself. That is all it reads: the front window's rectangle (I-297: so each display
 * can tell whether it is the one covered), its screen's, that one style bit and whether it is the desktop's window: no title or program
 * name. Her own window never takes focus, so it is never the program in front; the box you type to her in does, and covers no screen.
 * It ends with this app's process and when its output closes. Nothing is ever closed or ended.
 */
import { windowsPowerShell } from '../senses';
import type { Rect } from '../../shared/unbound/world';
import { spawnOffMain, type HelperProcess, type HelperSpawn } from './off-main-spawn';

/** 'unknown': the helper is gone, so nothing is known (not "clear": the program may still be in front). */
export type FullscreenReading = 'fullscreen' | 'clear' | 'unknown';
/**
 * I-297: a reading says where the program in front is: its window's rectangle in Electron's coordinates (so the
 * listener can tell whether it is on the display she is on, fullscreen-display.ts). Absent: not known, which counts as on her display.
 */
export type FullscreenListener = (value: FullscreenReading, where?: Rect) => void;
export interface FullscreenProbe {
  start(reading: FullscreenListener): void;
  stop(): void;
}
export const FULLSCREEN_POLL_MS = 1_000;
/** A helper that ended on its own is started again after this, twice as long each time it ends without a word, at most the second. She may be out for days. */
export const FULLSCREEN_AGAIN_MS = 5_000, FULLSCREEN_AGAIN_MOST_MS = 5 * 60_000;
/** A helper that said this many lines (one each poll: ten minutes) is a good one: its end counts as the first. One line is not enough. */
export const FULLSCREEN_GOOD_LINES = 600;
/** QUNS_BUSY, QUNS_RUNNING_D3D_FULL_SCREEN, QUNS_PRESENTATION_MODE. */
const FULLSCREEN_STATES = new Set([2, 3, 4]);

const SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -Namespace SoftHearts -Name Notify -MemberDefinition @'
[DllImport("shell32.dll")] public static extern int SHQueryUserNotificationState(out int state);
[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr window, out RECT rect);
[StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
[DllImport("user32.dll", EntryPoint="GetWindowLongW")] public static extern int GetWindowLong(IntPtr window, int index);
[DllImport("user32.dll")] public static extern IntPtr GetShellWindow();
[DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr window, System.Text.StringBuilder name, int count);
[DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr window, uint flags);
[StructLayout(LayoutKind.Sequential)] public struct MONITORINFO { public int Size; public RECT Monitor; public RECT Work; public uint Flags; }
[DllImport("user32.dll", EntryPoint="GetMonitorInfoW")] public static extern bool GetMonitorInfo(IntPtr monitor, ref MONITORINFO info);
[DllImport("kernel32.dll")] public static extern IntPtr OpenProcess(uint access, bool inherit, uint processId);
[DllImport("kernel32.dll")] public static extern uint WaitForSingleObject(IntPtr handle, uint milliseconds);
'@
$api = [SoftHearts.Notify]
try { [void]$api::SetProcessDPIAware() } catch { }
$parent = $api::OpenProcess(0x00100000, $false, [uint32]$ParentPid)
while ($true) {
  if ($parent -ne [IntPtr]::Zero -and $api::WaitForSingleObject($parent, 0) -ne 0x102) { exit 0 }
  $state = 0
  try { if ($api::SHQueryUserNotificationState([ref]$state) -ne 0) { $state = 0 } } catch { $state = 0 }
  $where = ''
  try {
    $rect = [Activator]::CreateInstance([SoftHearts.Notify+RECT])
    $front = $api::GetForegroundWindow()
    if ($api::GetWindowRect($front, [ref]$rect)) {
      $info = [Activator]::CreateInstance([SoftHearts.Notify+MONITORINFO])
      $info.Size = [System.Runtime.InteropServices.Marshal]::SizeOf([type][SoftHearts.Notify+MONITORINFO])
      $where = " $($rect.Left) $($rect.Top) $($rect.Right) $($rect.Bottom)"
      if ($api::GetMonitorInfo($api::MonitorFromWindow($front, 2), [ref]$info)) {
        $kind = [System.Text.StringBuilder]::new(64); [void]$api::GetClassName($front, $kind, 64)
        $through = [int](($api::GetWindowLong($front, -20) -band 0x20) -ne 0)
        $desktop = [int]($front -eq $api::GetShellWindow() -or "$kind" -eq 'Progman' -or "$kind" -eq 'WorkerW')
        $screen = $info.Monitor
        $where += " $through $desktop $($screen.Left) $($screen.Top) $($screen.Right) $($screen.Bottom)"
      }
    }
  } catch { $where = '' }
  [Console]::Out.WriteLine("$state$where")
  [Console]::Out.Flush()
  Start-Sleep -Milliseconds $PollMs
}`;

export interface FullscreenSample { value: 'fullscreen' | 'clear'; /** The front window's rectangle in screen pixels (full-screen readings only). */ rect?: Rect }

/** QUNS_BUSY: the one state that also needs the front window to prove it. */
const BUSY = 2;

/** The front window's own facts: it covers the whole of its screen, clicks do not go through it, and it is not the desktop. */
function reallyFull(found: RegExpExecArray): boolean {
  if (found[6] === undefined) return false;
  const [left, top, right, bottom, through, desktop, ml, mt, mr, mb] = found.slice(2, 12).map(Number);
  return through === 0 && desktop === 0 && mr > ml && mb > mt && left <= ml && top <= mt && right >= mr && bottom >= mb;
}

/**
 * One helper line ("state", then the front window: "left top right bottom", then "click-through desktop" and its screen's four) → a
 * sample; undefined for anything else (state 0: unknown, no change).
 */
export function readFullscreenSample(line: string): FullscreenSample | undefined {
  const found = /^(\d{1,2})(?: (-?\d{1,6}) (-?\d{1,6}) (-?\d{1,6}) (-?\d{1,6})(?: ([01]) ([01]) (-?\d{1,6}) (-?\d{1,6}) (-?\d{1,6}) (-?\d{1,6}))?)?$/.exec(line.trim());
  if (!found) return undefined;
  const state = Number(found[1]);
  if (state === 0) return undefined;
  if (!FULLSCREEN_STATES.has(state) || (state === BUSY && !reallyFull(found))) return { value: 'clear' };
  if (found[2] === undefined) return { value: 'fullscreen' };
  const [left, top, right, bottom] = [found[2], found[3], found[4], found[5]].map(Number);
  return right > left && bottom > top ? { value: 'fullscreen', rect: { x: left, y: top, width: right - left, height: bottom - top } } : { value: 'fullscreen' };
}

/** One helper line → a reading; undefined for anything that is not a state number (0: unknown, no change). */
export function readFullscreenLine(line: string): 'fullscreen' | 'clear' | undefined { return readFullscreenSample(line)?.value; }

export function fullscreenHelperScript(parentPid: number, pollMs = FULLSCREEN_POLL_MS): string {
  if (!Number.isSafeInteger(parentPid) || parentPid <= 0 || !Number.isSafeInteger(pollMs) || pollMs < 250 || pollMs > 60_000) throw new Error('全屏检测参数不正确。');
  return `$ParentPid = ${parentPid}\n$PollMs = ${pollMs}\n${SCRIPT}`;
}

/**
 * The real watcher (Windows only; elsewhere it never reports). The helper is started off the main thread (off-main-spawn.ts): starting
 * PowerShell on it held every mouse event for 26-152 ms each time she went full screen (step 6, 2026-11-23).
 */
export class WindowsFullscreenProbe implements FullscreenProbe {
  private child: HelperProcess | null = null;
  private generation = 0;
  private ends = 0;
  private again: unknown = null;
  /** `toDip`: the helper's screen pixels → Electron's coordinates (screen.screenToDipRect); without it the rectangle is left out. */
  constructor(private readonly spawn: HelperSpawn = spawnOffMain, private readonly platform: string = process.platform, private readonly toDip?: (rect: Rect) => Rect,
    private readonly timers: { set(run: () => void, ms: number): unknown; clear(handle: unknown): void } = { set: (run, ms) => { const timer = setTimeout(run, ms); timer.unref?.(); return timer; }, clear: handle => clearTimeout(handle as ReturnType<typeof setTimeout>) }) {}
  start(reading: FullscreenListener): void {
    this.stop();
    if (this.platform !== 'win32') return;
    this.ends = 0;
    this.run(reading);
  }
  private run(reading: FullscreenListener): void {
    const generation = ++this.generation;
    let child: HelperProcess;
    try { child = this.spawn(windowsPowerShell(), ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(fullscreenHelperScript(process.pid), 'utf16le').toString('base64')]); }
    catch { return; }
    this.child = child;
    let buffer = '', last = '', lines = 0;
    child.onData((chunk: string) => {
      if (generation !== this.generation) return;
      buffer += chunk;
      for (let at = buffer.indexOf('\n'); at >= 0; at = buffer.indexOf('\n')) {
        const sample = readFullscreenSample(buffer.slice(0, at)); buffer = buffer.slice(at + 1);
        if (!sample) continue;
        if (++lines === FULLSCREEN_GOOD_LINES) this.ends = 0;
        let where: Rect | undefined;
        try { where = sample.rect && this.toDip ? this.toDip(sample.rect) : undefined; } catch { where = undefined; }
        const key = where ? `${sample.value} ${where.x} ${where.y} ${where.width} ${where.height}` : sample.value; // a program that moves to another display is a new reading
        if (key !== last) { last = key; reading(sample.value, where); }
      }
      if (buffer.length > 256) buffer = '';
    });
    // The helper ended on its own (not by stop()): what it last said is no longer kept up, so tell it now instead of leaving it standing.
    child.onExit(() => {
      if (this.child === child) this.child = null;
      if (generation !== this.generation) return;
      last = 'unknown';
      this.generation++; // a line still in its pipe can come after its end: nobody would ever take that one back
      this.again = this.timers.set(() => { this.again = null; this.run(reading); }, Math.min(FULLSCREEN_AGAIN_MOST_MS, FULLSCREEN_AGAIN_MS * 2 ** Math.min(10, this.ends++)));
      try { reading('unknown'); } catch { /* a listener's trouble is not the watcher's */ }
    });
  }
  stop(): void {
    this.generation++;
    if (this.again !== null) { this.timers.clear(this.again); this.again = null; }
    const child = this.child; this.child = null;
    if (child && !child.ended) { try { child.kill(); } catch { /* gone */ } }
  }
}
