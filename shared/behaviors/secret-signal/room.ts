/** May she answer a signal with her body and her line now? Never over you, over herself, or while you are at something together. Pure. */
export interface SignalRoomFacts { asleep: boolean; onScreen: boolean; contact: boolean; game: boolean; call: boolean; talking: boolean; typing: boolean; replying: boolean; speaking: boolean; herLine: boolean }
export const signalRoom = (f: SignalRoomFacts): boolean =>
  f.onScreen && !f.asleep && !f.contact && !f.game && !f.call && !f.talking && !f.typing && !f.replying && !f.speaking && !f.herLine;
