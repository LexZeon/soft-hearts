// Which output her voice comes from. Without this the browser tells a page about its sound outputs, and lets it
// choose one, only while a microphone is open in it: her voice came from the system default after every start, whatever the user's 「听」 list said.
// It covers outputs alone. Microphones and cameras stay without names and ids, and opening one still goes through the media rule
// (measured in Electron 45, docs/claude/2026-12-24-speaker-permission.md). Only the main frame of the app's own two windows.
// Chromium asks the session's CHECK handler for it and never the request handler, so the request handler goes on refusing it.
export const SPEAKER_SELECTION_PERMISSION = 'speaker-selection';

export function allowsSpeakerSelection(permission: string, isMainFrame: boolean, ownWindow: boolean): boolean {
  return permission === SPEAKER_SELECTION_PERMISSION && isMainFrame === true && ownWindow === true;
}
