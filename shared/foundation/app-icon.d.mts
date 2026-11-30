export type AppIconWeight = 'thin' | 'thick';
export const APP_ICON_INK: string;
export const APP_ICON_TILE: string;
export const APP_ICON_THICK_BELOW: number;
export function appIconWeight(size: number): AppIconWeight;
export function appIconSvg(weight?: AppIconWeight): string;
export function appIconPixels(size: number, weight?: AppIconWeight, samples?: number): Uint8ClampedArray;
