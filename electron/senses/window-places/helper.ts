/**
 * 知道你别的程序的窗口在哪: the helper's program and its lines.
 *
 * Windows PowerShell (as the full-screen watch and the front-program reader), with one small loop in C#. Once a second it asks Windows for
 * the top-level windows a person can see, in their order from the front, and prints numbers only: which one is in front, and each one's
 * rectangle. It has no call that could read a title, a program's name, a path or a picture, not even into a passing variable
 * (tests/window-places.test.ts holds the list of calls). This app's own windows are left out by this app's own process number.
 *
 * What counts as a window you can see: shown, not minimised, not put away by Windows itself (another virtual desktop, a sleeping store app:
 * "cloaked"), not a tool strip, not a click-through overlay, not one that never takes the keyboard, not the desktop. Rectangles are screen
 * pixels without the invisible border; the loop's thread reads them per monitor, so displays of different scales are right.
 *
 * Lines: "w <front> <number>,<left>,<top>,<right>,<bottom>;..." when anything changed ("o": this app is in front, "-": no window is),
 * "=" when nothing did, "?" when it could not tell. A window's number is made up here (1, 2, 3...) and says nothing about it.
 */
export const PLACES_POLL_MS = 1_000;
/** More windows than this are not told (the ones in front are). */
export const MOST_PLACES = 32;

const SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text; using System.Threading;
public static class SoftHeartsPlaces {
  [StructLayout(LayoutKind.Sequential)] struct RECT { public int L, T, R, B; }
  delegate bool Each(IntPtr window, IntPtr extra);
  [DllImport("user32.dll")] static extern bool EnumWindows(Each each, IntPtr extra);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern IntPtr GetShellWindow();
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr window, uint kind);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr window, uint kind);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr window, int index);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window, out RECT rect);
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out RECT rect, int size);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out int value, int size);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, uint processId);
  [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr handle, uint milliseconds);

  static bool Ours(IntPtr window, uint parent) { uint owner; GetWindowThreadProcessId(window, out owner); return owner == parent; }
  static bool Seen(IntPtr window) {
    if (window == GetShellWindow() || !IsWindowVisible(window) || IsIconic(window)) return false;
    int style = GetWindowLong(window, -20), cloaked;
    if ((style & 0x80) != 0 || (style & 0x20) != 0 || (style & 0x08000000) != 0) return false;
    return DwmGetWindowAttribute(window, 14, out cloaked, 4) != 0 || cloaked == 0;
  }
  static bool Place(IntPtr window, out RECT r) {
    if (DwmGetWindowAttribute(window, 9, out r, 16) != 0 && !GetWindowRect(window, out r)) return false;
    return r.R - r.L >= 80 && r.B - r.T >= 60;
  }
  public static void Run(uint parent, int poll, int most) {
    try { SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch (EntryPointNotFoundException) { }
    IntPtr app = OpenProcess(0x00100000, false, parent);
    var numbers = new Dictionary<IntPtr, int>(); int next = 0; string last = null;
    while (true) {
      if (app != IntPtr.Zero && WaitForSingleObject(app, 0) != 0x102) return;
      string line;
      try {
        var found = new List<IntPtr>(); var rects = new List<RECT>(); RECT at;
        IntPtr front = GetForegroundWindow(), root = front == IntPtr.Zero ? front : GetAncestor(front, 3);
        bool ours = front != IntPtr.Zero && Ours(front, parent);
        Each each = delegate(IntPtr window, IntPtr extra) {
          bool owned = GetWindow(window, 4) != IntPtr.Zero && (GetWindowLong(window, -20) & 0x40000) == 0;
          if (Seen(window) && (!owned || window == front) && !Ours(window, parent) && found.Count < most) { RECT r; if (Place(window, out r)) { found.Add(window); rects.Add(r); } }
          return true;
        };
        EnumWindows(each, IntPtr.Zero); GC.KeepAlive(each);
        if (root != front && found.Contains(root)) { int own = found.IndexOf(front); if (own >= 0) { found.RemoveAt(own); rects.RemoveAt(own); } front = root; }
        var gone = new List<IntPtr>(); foreach (IntPtr known in numbers.Keys) if (!found.Contains(known)) gone.Add(known);
        foreach (IntPtr old in gone) numbers.Remove(old);
        var text = new StringBuilder("w "); string rest = "";
        for (int i = 0; i < found.Count; i++) {
          int number; if (!numbers.TryGetValue(found[i], out number)) numbers[found[i]] = number = ++next;
          at = rects[i]; rest += (i == 0 ? " " : ";") + number + "," + at.L + "," + at.T + "," + at.R + "," + at.B;
        }
        int first; text.Append(ours ? "o" : numbers.TryGetValue(front, out first) ? first.ToString() : "-").Append(rest);
        line = text.ToString();
      } catch (Exception) { line = "?"; }
      Console.Out.WriteLine(line == last ? "=" : line); Console.Out.Flush(); last = line;
      Thread.Sleep(poll);
    }
  }
}
'@
[SoftHeartsPlaces]::Run([uint32]$ParentPid, $PollMs, $Most)`;

/** The program with this app's process number put in (numbers only). */
export function placesHelperScript(parentPid: number, pollMs = PLACES_POLL_MS): string {
  if (!Number.isSafeInteger(parentPid) || parentPid <= 0 || !Number.isSafeInteger(pollMs) || pollMs < 250 || pollMs > 60_000) throw new Error('窗口位置读取参数不正确。');
  return `$ParentPid = ${parentPid}\n$PollMs = ${pollMs}\n$Most = ${MOST_PLACES}\n${SCRIPT}`;
}

/** Screen pixels as read; front to back. */
export interface PixelPlace { readonly id: number; readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }
export type PlacesLine = 'same' | 'unknown' | { readonly front: number | 'ours' | null; readonly windows: readonly PixelPlace[] };

const PLACE = /^(\d{1,9}),(-?\d{1,6}),(-?\d{1,6}),(-?\d{1,6}),(-?\d{1,6})$/;
/** One line → what it says. Numbers only: a line with anything else in it (a word, a name) is not used at all. undefined: an empty line. */
export function readPlacesLine(line: string): PlacesLine | undefined {
  const text = line.trim();
  if (!text) return undefined;
  if (text === '=') return 'same';
  const [mark, front, rest, ...more] = text.split(' ');
  if (mark !== 'w' || more.length || !front || !/^(?:o|-|\d{1,9})$/.test(front)) return 'unknown';
  const windows: PixelPlace[] = [];
  for (const part of rest ? rest.split(';') : []) {
    const m = PLACE.exec(part);
    if (!m || windows.length >= MOST_PLACES) return 'unknown';
    const [id, left, top, right, bottom] = m.slice(1).map(Number) as [number, number, number, number, number];
    if (right <= left || bottom <= top || windows.some(w => w.id === id)) return 'unknown';
    windows.push({ id, left, top, right, bottom });
  }
  const at = front === 'o' ? 'ours' as const : front === '-' ? null : Number(front);
  return typeof at === 'number' && !windows.some(w => w.id === at) ? 'unknown' : { front: at, windows };
}
