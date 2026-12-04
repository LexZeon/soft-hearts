/**
 * I-086 "存下来": the stored picture's own bytes, to the place the user picked in the native dialog. 2026-11-26 sweep
 * (docs/claude/2026-11-26-sweep-data-loss.md, item 6): written beside the target first and renamed into place with the repository's atomic
 * writer, so a full disk or a failed write leaves a file the user chose to replace exactly as it was (it used to be cut short first). No Electron
 * import: tests/sweep-give-save-copy.test.ts drives it on a real folder.
 */
import { createAtomicFileWriter, type AtomicFileDependencies } from '../../foundation/atomic-file';

/** True when the copy is in place; false (the target untouched, nothing left beside it) when it could not be written. */
export async function savePictureCopy(target: string, bytes: Uint8Array, atomic: AtomicFileDependencies = {}): Promise<boolean> {
  // The writer hands its data straight to writeFile, which takes bytes as they are; its type says string because its other callers save text.
  try { await createAtomicFileWriter(atomic)(target, Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength) as unknown as string); return true; }
  catch { return false; }
}
