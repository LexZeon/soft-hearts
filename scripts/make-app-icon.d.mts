export const ICO_SIZES: readonly number[];
export const PNG_SIZE: number;
export const ICON_FILES: Readonly<{ ico: string; png: string; svg: string }>;
export interface IcoEntry { size: number; bytes: Buffer }
export function rgbaPng(rgba: Uint8ClampedArray | Uint8Array, size: number): Buffer;
export function readRgbaPng(bytes: Buffer): { size: number; rgba: Buffer };
export function icoFile(pngs: readonly IcoEntry[]): Buffer;
export function icoEntries(bytes: Buffer): IcoEntry[];
export function buildIconFiles(): { ico: Buffer; png: Buffer; svg: string };
export function checkIconFiles(files?: Readonly<{ ico: string; png: string; svg: string }>): string[];
