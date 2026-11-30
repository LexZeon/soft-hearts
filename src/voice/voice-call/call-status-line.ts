/**
 * I-258: in a call the small window used to show two status lines at once: beside the hang-up button
 * 「通话中 · 在听」, and below the chat 「通话中：她在说话，你一开口她就停下来听」. Now only the one beside the button stays:
 * it says 「在听」 or 「她在说话」 (and its tooltip carries the "just start talking and she stops to listen" sentence). The voice status
 * line below the chat stays quiet while the call says the same thing. Only the small window (`merge`); other windows are unchanged.
 */
export interface CallStatusInput {
  /** This window is in a call and merges the lines (the small window). */
  merge: boolean;
  /** The voice status text MediaInput reports now (already translated). */
  message: string;
  /** The translated texts of the two calls' own lines: 「她在说话…」 and the routine 「正在聆听…」. */
  herTurnText: string;
  listeningText: string;
  /** I-259 step 1: the talk box takes the 「等待麦克风就绪…」 of the moment the call connects (it is the call's one status place). */
  waitingText?: string;
  foldWaiting?: boolean;
}
export interface CallStatusLine {
  /** What the voice status line shows (empty: hidden). */
  show: string;
  /** She is speaking now (the beside-the-button line says so). */
  herTurn: boolean;
  /** The microphone is not ready yet and the talk box says so (only with foldWaiting; the line below the chat stays quiet). */
  waiting?: true;
}

export function callStatusLine(input: CallStatusInput): CallStatusLine {
  if (!input.merge) return { show: input.message, herTurn: false };
  const herTurn = input.message === input.herTurnText;
  const waiting = input.foldWaiting === true && input.waitingText !== undefined && input.message === input.waitingText;
  return { show: herTurn || waiting || input.message === input.listeningText ? '' : input.message, herTurn, ...(waiting ? { waiting } : {}) };
}
