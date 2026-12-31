// The order of the chat turn's information lines from other parts (brain-turn-facts-wiring.ts), in a file with no imports so tests can hold it
// (the wiring file itself pulls in Electron). Each part is one line or a few ('' when it has nothing to say); a part that is '' adds not one byte,
// so a turn without her day reads byte for byte as before it was added (I-287 step 1g).
export const TURN_FACT_PARTS = ['reminder', 'milestone', 'ownTime', 'object', 'half', 'highFive', 'left', 'touched', 'unseen', 'others', 'voice', 'herDay', 'off'] as const;
export type TurnFactPart = typeof TURN_FACT_PARTS[number];

/** The parts joined in the fixed order, each after a blank line (appended to the turn's persona as is). */
export function turnFactsText(parts: Partial<Record<TurnFactPart, string | null | undefined>>): string {
  return TURN_FACT_PARTS.map(part => parts[part] ?? '').filter(Boolean).map(line => '\n\n' + line).join('');
}
