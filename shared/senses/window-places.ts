/**
 * 知道你别的程序的窗口在哪: what a reading is, for whoever uses it (her looking: shared/behaviors/real-looking/windows.ts), and
 * what the settings page shows. Places only: a number made up for this run, a rectangle in Electron's coordinates, the order from the
 * front. There is no field for a title, a program or a picture, and there must never be one.
 */
export interface PlaceRect { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
export interface OtherWindow { readonly id: number; readonly rect: PlaceRect }
export interface WindowPlacesReading {
  /** Which start of the helper this is from: every start numbers the windows anew, so a number means nothing in the reading of another. */
  readonly run?: number;
  /** The one in front; 'ours': this app is; null: none is. */
  readonly front: number | 'ours' | null;
  /** From the front to the back. */
  readonly windows: readonly OtherWindow[];
}

/** 'unsupported': not on this system; 'off': the switch is off; 'reading'; 'waiting': on, but nothing is read now (locked, you are away, she sleeps or is not shown, or the helper is being started again); 'no-use': on, but 「她真的看过去」 is off, so nothing is read. */
export type WindowPlacesState = 'unsupported' | 'off' | 'reading' | 'waiting' | 'no-use';
export interface WindowPlacesView { readonly enabled: boolean; readonly state: WindowPlacesState }
