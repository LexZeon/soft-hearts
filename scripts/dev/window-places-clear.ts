/**
 * For scripts/dev/window-places-tried.mjs: can the sample windows be told from the others on this desk right now? The app's own reader, once;
 * then it ends. Printed: yes or no and how many, never a place of another window.
 *   tsx scripts/dev/window-places-clear.ts '{"scale":2.5,"screens":[…],"left":{…},"right":{…}}'
 */
import { spawn } from 'node:child_process';
import { WindowsPlacesReader } from '../../electron/senses/window-places/reader';
import { meantWindow, seenSpot } from '../../shared/behaviors/real-looking';
import type { PlaceRect } from '../../shared/senses/window-places';

const { scale, screens, left, right } = JSON.parse(process.argv[2]!) as { scale: number; screens: PlaceRect[]; left: PlaceRect; right: PlaceRect };
const reader = new WindowsPlacesReader((command, args) => {
  const child = spawn(command, [...args], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true }); let ended = false; child.on('exit', () => { ended = true; });
  return { onData: l => { child.stdout.on('data', d => l(String(d))); }, onExit: l => { child.on('exit', l); }, kill: () => { child.kill(); }, get ended() { return ended; } };
}, r => ({ x: r.x / scale, y: r.y / scale, width: r.width / scale, height: r.height / scale }));
const end = (row: object, code = 0) => { console.log(JSON.stringify(row)); reader.stop(); process.exit(code); };
reader.start(r => {
  if (!r) return;
  const find = (b: PlaceRect) => r.windows.find(w => Math.abs(w.rect.x + w.rect.width / 2 - b.x - b.width / 2) < 12 && Math.abs(w.rect.width - b.width) < 24)?.id ?? null;
  const [l, m] = [find(left), find(right)];
  end({ others: r.windows.length - [l, m].filter(id => id !== null).length, left: { there: l !== null, toBeSeen: l !== null && seenSpot(l, r, screens) !== null, meant: l !== null && meantWindow('left', r, screens) === l },
    right: { there: m !== null, toBeSeen: m !== null && seenSpot(m, r, screens) !== null, meant: m !== null && meantWindow('right', r, screens) === m } });
}, () => end({ ended: true }, 1));
setTimeout(() => end({ heard: false }, 1), 15_000);
