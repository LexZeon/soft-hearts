// 寄放她这 and the help card (I-117): the same local check as anything said to her (shared/safety/detect.ts: no model, nothing kept), on what the user seals.

/**
 * A letter she has not read: only the help card may come of it (`sealed`, electron/safety/wiring.ts). The softer readings end in lines for her about what the user
 * "said" (shared/safety/state.ts), and she has not read it. Words given to her to read are read like anything said to her (`read`).
 */
export function leftDanger(sealed: (id: string, text: string) => void, read: (id: string, text: string) => void): (text: string, sealedNow: boolean) => void {
  let count = 0;
  return (text, sealedNow) => { (sealedNow ? sealed : read)(`left-with-her-${++count}`, text); };
}
