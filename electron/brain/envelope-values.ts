// What Claude Code hands over with the user's words, as THIS computer has it (docs/claude/2026-12-22-envelope-words.md): the last gate
// (./reply-envelope.ts) compares a line with these values and never with things that only look like them, so a shop's address, a path the
// user asked for or the name of an operating system stay what they are: her words.
// The address is kept in memory only: never written, logged or shown.
import os from 'node:os';
import path from 'node:path';
import { PROFILE_FOLDER } from '../profile';

export interface EnvelopeValues {
  /** The login's e-mail address; null: there is none (nothing is judged by an address); undefined: not known yet, any address counts. */
  readonly address?: string | null;
  /** Every chat process works in a folder under this one. */
  readonly folder: string;
  /** As Claude Code writes them: 'win32'; ['Windows 11 Pro', 'Windows_NT']; '10.0.28000'. */
  readonly platform: string;
  readonly systemNames: readonly string[];
  readonly systemVersion: string;
  /** The account's name on this computer: beside a value it is no word of a sentence. */
  readonly userName: string;
}

let own: Omit<EnvelopeValues, 'address'> | null = null;
let address: () => string | null | undefined = () => undefined;

/** Who knows the login's address (./claude-login-address.ts, connected by the wiring). Without it the address is not known. */
export function provideLoginAddress(read: () => string | null | undefined): void { address = read; }

export function hostEnvelopeValues(): EnvelopeValues {
  own ??= {
    folder: path.join(os.tmpdir(), PROFILE_FOLDER, 'claude-chat'), platform: process.platform,
    systemNames: [os.version(), os.type()], systemVersion: os.release(),
    userName: (() => { try { return os.userInfo().username; } catch { return ''; } })(),
  };
  let known: string | null | undefined;
  try { known = address(); } catch { /* not known */ }
  return { ...own, address: known };
}
