/**
 * When a Drama 3 request counts as money spent (docs/claude/2026-12-23-drama-3-spending-counted.md).
 *
 * Looked up 2026-12-23: Fish prices TTS by the UTF-8 bytes of the text sent
 * (https://docs.fish.audio/developer-guide/models-pricing/pricing-and-rate-limits) and warns that a second request may be charged again
 * (https://docs.fish.audio/api-reference/errors.md). It does not say for TTS whether a request that is cut off, or that fails, is charged.
 * So the careful reading: a request is counted as it leaves, and taken back only when it is certain nothing was charged.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { subscribe } from 'node:diagnostics_channel';

/**
 * The statuses that refuse a request before anything is generated: bad request, key, balance, permission, unknown path or voice, body,
 * too many at once. Everything else (408, 5xx, a redirect) may have generated, so it stays counted.
 */
const REFUSED_BEFORE_GENERATING: ReadonlySet<number> = new Set([400, 401, 402, 403, 404, 405, 407, 413, 415, 422, 429]);
export const refusedUnbilled = (status: number): boolean => REFUSED_BEFORE_GENERATING.has(status);

/**
 * The failures of making a connection: looking the name up, reaching the server, the encrypted handshake and its certificate, a proxy that
 * would not let through. Node's fetch says which these are as it happens (undici's channel), before the request was ever given to that
 * connection. Asked this way rather than by the error's code, because the same codes (ERR_SSL_*, `read ECONNRESET`) also happen after the
 * words have left, where they must stay counted; and the codes differ between Node and Electron (docs/claude/2026-12-24-review-c628-money.md).
 * A runtime that told nothing would have every failure counted.
 */
const neverConnected = new WeakSet<object>();
subscribe('undici:client:connectError', told => {
  const { error } = told as { error?: unknown };
  if (error && typeof error === 'object') neverConnected.add(error);
});

/**
 * fetch failed without the request ever having left: the connection was never made. A reset or a closed socket of a connection that was made
 * is not this (the words may have arrived). Node's fetch puts the real error in `cause` (with several addresses, one error holding all).
 */
export function neverSent(error: unknown): boolean {
  const cause = (error as { cause?: unknown } | null | undefined)?.cause;
  return !!cause && typeof cause === 'object' && neverConnected.has(cause);
}

/**
 * A stop (or time running out) while the connection is still being made: fetch gives a bare AbortError with no connectError, and nothing was
 * sent. Node's fetch also says when it makes a request and when it writes that request's headers (just before the first byte goes out), so
 * one that was made and never written has not left, and an aborted one is never written later (measured in Node and Electron, both cases:
 * docs/claude/2026-12-24-review-c629-voice-money.md). A runtime that told nothing, or a request made out of sight, stays counted.
 */
interface Departure { made: boolean; left: boolean }
const departing = new AsyncLocalStorage<Departure>();
const departures = new WeakMap<object, Departure>();
subscribe('undici:request:create', told => {
  const departure = departing.getStore(), { request } = told as { request?: unknown };
  if (departure && request && typeof request === 'object') { departure.made = true; departures.set(request, departure); }
});
subscribe('undici:client:sendHeaders', told => {
  const departure = departures.get((told as { request: object }).request);
  if (departure) departure.left = true; // any one of them (a proxy's own request too): then it may have gone
});

/** One send, watched. `neverLeft` is true only when it is certain: asked once the send has failed. */
export function watchedSend(): { send<T>(start: () => T): T; neverLeft(): boolean } {
  const departure: Departure = { made: false, left: false };
  return { send: start => departing.run(departure, start), neverLeft: () => departure.made && !departure.left };
}
