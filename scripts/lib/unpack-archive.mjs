// Unpacking a git archive: one way for the export, the test builds and the packages (2026-12-26: the last two had their own, without the
// file names' encoding, and a record with a Chinese name stopped the real-machine check).
import fs from 'node:fs';
import path from 'node:path';

/**
 * The tar that reads Windows paths. Started from Git Bash, a bare `tar` is GNU tar, which takes `C:\…` for a remote host
 * ("Cannot connect to C:"); Windows' own tar (bsdtar) does not.
 */
export function tarProgram(platform = process.platform, systemRoot = process.env.SystemRoot ?? process.env.windir) {
  if (platform !== 'win32' || !systemRoot) return 'tar';
  const own = path.join(systemRoot, 'System32', 'tar.exe');
  return fs.existsSync(own) ? own : 'tar';
}

/**
 * Extraction arguments. Windows' own tar (bsdtar) reads the archive's file names in the system code page unless told otherwise,
 * and git writes them in UTF-8: on a Chinese Windows `tools/presence-tray/安装托盘.cmd` came out as mojibake and would have been
 * published under that name (found 2026-11-26 before the 0.2.0 test upload). GNU tar has no such option and needs none.
 */
export function tarExtractArguments(program, tar, tree) {
  const bsd = /[\\/]System32[\\/]tar\.exe$/i.test(program);
  return ['-xf', tar, '-C', tree, ...(bsd ? ['--options', 'hdrcharset=UTF-8'] : [])];
}
