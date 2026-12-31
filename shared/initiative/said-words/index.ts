/** I-309 状态原话, shared side: her marks, the words she reads, the shapes. */
export * from './interface';
export { SAID_WORDS_KNOBS, saidWordsOn } from './knobs';
export { parseSaidMark, pieceRange, saidMarksIn, sentenceRange, wholeRange, SAID_MARK_WORD, type SaidRange } from './parse';
export { saidOwnText, saidShownWords, saidTurnText, saidWhen } from './words';
