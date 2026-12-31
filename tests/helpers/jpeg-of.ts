/** A JPEG header of the given size (enough for the size to be read; no real image), with a word in a comment so tests can tell two apart. */
export function jpegOf(width: number, height: number, word = 'frame'): string {
  const note = Buffer.from(word.padEnd(8, ' '), 'ascii');
  const word16 = (value: number) => [value >> 8, value & 0xff];
  const bytes = Buffer.from([0xff, 0xd8, 0xff, 0xfe, ...word16(note.length + 2), ...note,
    0xff, 0xc0, ...word16(17), 8, ...word16(height), ...word16(width), 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xd9]);
  return `data:image/jpeg;base64,${bytes.toString('base64')}`;
}
