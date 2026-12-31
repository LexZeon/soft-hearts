// Every word a feature left on the disk, for "this sentence is nowhere": all files under a throw-away folder as text, and what is carried inside them as
// base64 too (the recycle bin keeps whole files that way, one inside another).
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

const opened = (text: string): string => text + [...text.matchAll(/[A-Za-z0-9+/]{40,}={0,2}/gu)].map(one => opened(Buffer.from(one[0], 'base64').toString('utf8'))).join('\n');

/** A file being written has another name until it is whole, and may be gone by now: its words are in the file it became, read by the next look. */
const gone = (error: NodeJS.ErrnoException): string => { if (error.code === 'ENOENT') return ''; throw error; };

export async function wordsOnDisk(folder: string): Promise<string> {
  const read = async (at: string): Promise<string[]> => (await Promise.all((await readdir(at, { withFileTypes: true })).map(async one => one.isDirectory() ? read(path.join(at, one.name)) : [await readFile(path.join(at, one.name), 'utf8').catch(gone)]))).flat();
  return (await read(folder)).map(opened).join('\n');
}
