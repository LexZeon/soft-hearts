// I-286 step 2: the hold-out split. Tune only on sentences 1-14 of each voice; 15-20 are the final numbers.
export const TRAIN_MAX = 14;
export const sentenceNo = (s) => Number(/(\d+)$/.exec(s.id)?.[1] ?? 0);
export const splitSet = (set) => ({ train: set.filter((s) => sentenceNo(s) <= TRAIN_MAX), held: set.filter((s) => sentenceNo(s) > TRAIN_MAX), all: set });
