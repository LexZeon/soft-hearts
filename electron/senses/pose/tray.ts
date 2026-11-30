import { appIconPixels } from '../../../shared/foundation/app-icon.mjs';

/**
 * The 24×24 tray bitmap. Off: the app icon (I-253, the heart with half-closed eyes, thick weight; it replaced the plain dot on
 * 2026-11-27). A camera switch on: the same icon with a small "eye" in the corner, so the user can always see that the camera
 * is being looked at. I-036: the eye shows while either camera switch is on, 「姿势识别」 (while sensing runs)
 * or 「发图片」. The eye has a dark rim so it stands out on the light icon and on a dark taskbar alike.
 * Pixels are Electron's createFromBitmap format on Windows: BGRA, premultiplied alpha.
 */
export const TRAY_SIZE = 24;
/** The eye: centre, and the radii of its dark rim, white and dark pupil (pixels). */
export const TRAY_EYE = { x: 18, y: 18, rim: 6.2, white: 4.6, pupil: 2.2 } as const;

export const TRAY_TIPS = {
  off: 'soft hearts · Ctrl+Alt+P 显示/隐藏',
  pose: 'soft hearts · 摄像头感知开启中（画面只在本机处理）',
  images: 'soft hearts · 摄像头发图片开启中（叫她看时附图）',
  both: 'soft hearts · 摄像头开启中：发图片 + 姿势识别',
} as const;

/** The eye and tooltip of the tray from the two camera switches; `apply` runs only when either changes. */
export class CameraTrayEye {
  private posed = false;
  private imaged = false;
  private shown: string | null = null;
  constructor(private readonly apply: (eye: boolean, tip: string) => void) {}
  pose(on: boolean): void { this.posed = on; this.sync(); }
  images(on: boolean): void { this.imaged = on; this.sync(); }
  get eye(): boolean { return this.posed || this.imaged; }
  private sync(): void {
    const tip = this.posed && this.imaged ? TRAY_TIPS.both : this.posed ? TRAY_TIPS.pose : this.imaged ? TRAY_TIPS.images : TRAY_TIPS.off;
    if (tip === this.shown) return;
    this.shown = tip;
    this.apply(this.eye, tip);
  }
}

let iconPixels: Uint8ClampedArray | null = null;

export function trayBitmap(sensing: boolean): Buffer {
  iconPixels ??= appIconPixels(TRAY_SIZE, 'thick');
  const pixels = Buffer.alloc(TRAY_SIZE * TRAY_SIZE * 4);
  for (let y = 0; y < TRAY_SIZE; y++)
    for (let x = 0; x < TRAY_SIZE; x++) {
      const i = (y * TRAY_SIZE + x) * 4, a = iconPixels[i + 3];
      pixels[i] = Math.round((iconPixels[i + 2] * a) / 255);
      pixels[i + 1] = Math.round((iconPixels[i + 1] * a) / 255);
      pixels[i + 2] = Math.round((iconPixels[i] * a) / 255);
      pixels[i + 3] = a;
      if (!sensing) continue;
      const d = Math.hypot(x + 0.5 - TRAY_EYE.x, y + 0.5 - TRAY_EYE.y);
      if (d < TRAY_EYE.rim) { pixels[i] = pixels[i + 1] = pixels[i + 2] = d < TRAY_EYE.pupil || d >= TRAY_EYE.white ? 36 : 255; pixels[i + 3] = 255; }
    }
  return pixels;
}
