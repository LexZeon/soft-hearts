// Writes the app icon files from shared/foundation/app-icon.mjs (I-253):
//   assets/icons/soft-hearts.ico  Windows: the .exe (package.json build.win.icon) and the source-run desktop shortcut
//                                 (scripts/desktop-shortcut.ps1); PNG entries at ICO_SIZES, thick weight below 48 px
//   assets/icons/soft-hearts.png  1024 px, for the macOS and Linux packages (build.mac.icon, build.linux.icon)
//   assets/icons/soft-hearts.svg  the drawing itself
// node scripts/make-app-icon.mjs            write the three files
// node scripts/make-app-icon.mjs --check    exit 1 if the files on disk no longer match the drawing (tests/app-icon.test.ts runs it)
// No dependencies. Replaces the black placeholder (scripts/make-placeholder-icon.mjs, I-224).
import { deflateSync, inflateSync } from 'node:zlib';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { appIconPixels, appIconSvg } from '../shared/foundation/app-icon.mjs';

export const ICO_SIZES = Object.freeze([16, 20, 24, 32, 40, 48, 64, 96, 128, 256]);
export const PNG_SIZE = 1024;
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ICON_FILES = Object.freeze({
  ico: path.join(root, 'assets', 'icons', 'soft-hearts.ico'),
  png: path.join(root, 'assets', 'icons', 'soft-hearts.png'),
  svg: path.join(root, 'assets', 'icons', 'soft-hearts.svg'),
});

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function crc32(buffer) { let c = 0xffffffff; for (const byte of buffer) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0); out.write(type, 4, 'ascii'); data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
/** An 8-bit RGBA PNG (filter 0 on every row). */
export function rgbaPng(rgba, size) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0); header.writeUInt32BE(size, 4); header[8] = 8; header[9] = 6;
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) Buffer.from(rgba.buffer, rgba.byteOffset + y * size * 4, size * 4).copy(raw, y * (size * 4 + 1) + 1);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
/** Reads back a PNG written by rgbaPng: { size, rgba }. */
export function readRgbaPng(bytes) {
  let at = 8, size = 0; const data = [];
  while (at < bytes.length) {
    const length = bytes.readUInt32BE(at), type = bytes.toString('ascii', at + 4, at + 8), body = bytes.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') { size = body.readUInt32BE(0); if (body[8] !== 8 || body[9] !== 6) throw new Error('not an 8-bit RGBA PNG'); }
    if (type === 'IDAT') data.push(body);
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(data)), rgba = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) { if (raw[y * (size * 4 + 1)] !== 0) throw new Error('unexpected PNG filter'); raw.copy(rgba, y * size * 4, y * (size * 4 + 1) + 1, (y + 1) * (size * 4 + 1)); }
  return { size, rgba };
}
/** An .ico with one PNG entry per size. */
export function icoFile(pngs) {
  const directory = Buffer.alloc(6 + 16 * pngs.length);
  directory.writeUInt16LE(1, 2); directory.writeUInt16LE(pngs.length, 4);
  let offset = directory.length;
  pngs.forEach(({ size, bytes }, index) => {
    const at = 6 + 16 * index;
    directory[at] = size >= 256 ? 0 : size; directory[at + 1] = size >= 256 ? 0 : size;
    directory.writeUInt16LE(1, at + 4); directory.writeUInt16LE(32, at + 6);
    directory.writeUInt32LE(bytes.length, at + 8); directory.writeUInt32LE(offset, at + 12);
    offset += bytes.length;
  });
  return Buffer.concat([directory, ...pngs.map((p) => p.bytes)]);
}
/** The PNG entries of an .ico: [{ size, bytes }]. */
export function icoEntries(bytes) {
  const count = bytes.readUInt16LE(4), out = [];
  for (let i = 0; i < count; i++) {
    const at = 6 + 16 * i, length = bytes.readUInt32LE(at + 8), offset = bytes.readUInt32LE(at + 12);
    out.push({ size: bytes[at] || 256, bytes: bytes.subarray(offset, offset + length) });
  }
  return out;
}

export function buildIconFiles() {
  return {
    ico: icoFile(ICO_SIZES.map((size) => ({ size, bytes: rgbaPng(appIconPixels(size), size) }))),
    png: rgbaPng(appIconPixels(PNG_SIZE), PNG_SIZE),
    svg: appIconSvg('thin'),
  };
}

/** Problems found comparing the files on disk with the drawing; [] when they match. Pixels may differ by a few levels (float rounding). */
export function checkIconFiles(files = ICON_FILES) {
  const problems = [];
  const close = (a, b) => { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 20) return false; return true; };
  for (const [kind, file] of Object.entries(files)) if (!existsSync(file)) problems.push(`${kind}: missing ${file}`);
  if (problems.length) return problems;
  if (readFileSync(files.svg, 'utf8') !== appIconSvg('thin')) problems.push('svg: differs from appIconSvg()');
  const entries = icoEntries(readFileSync(files.ico));
  if (entries.map((e) => e.size).join() !== ICO_SIZES.join()) problems.push(`ico: sizes ${entries.map((e) => e.size).join()} (want ${ICO_SIZES.join()})`);
  for (const e of entries) { const { size, rgba } = readRgbaPng(e.bytes); if (size !== e.size || !close(rgba, appIconPixels(size))) problems.push(`ico: the ${e.size} px entry differs from the drawing`); }
  const png = readRgbaPng(readFileSync(files.png));
  if (png.size !== PNG_SIZE || !close(png.rgba, appIconPixels(PNG_SIZE))) problems.push('png: differs from the drawing');
  return problems;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--check')) {
    const problems = checkIconFiles();
    if (problems.length) { console.error(problems.join('\n') + '\nRun: node scripts/make-app-icon.mjs'); process.exit(1); }
    console.log('app icon files match the drawing');
  } else {
    const files = buildIconFiles();
    mkdirSync(path.dirname(ICON_FILES.ico), { recursive: true });
    for (const kind of ['ico', 'png', 'svg']) { writeFileSync(ICON_FILES[kind], files[kind]); console.log(`wrote ${path.relative(root, ICON_FILES[kind])} (${Buffer.byteLength(files[kind])} bytes)`); }
  }
}
