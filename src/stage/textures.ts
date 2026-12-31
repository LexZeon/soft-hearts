import { Cache, ImageLoader, Texture, TextureLoader } from "three";
import { resizedOffThread } from "./texture-resize";

export const MAX_TEXTURE_SIZE = 1024;

/** Bound GPU/decoded texture cost while preserving aspect ratio and small toon maps. */
export function fitTextureSize(
  width: number,
  height: number,
  limit = MAX_TEXTURE_SIZE,
): { width: number; height: number } {
  const scale = Math.min(1, limit / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/**
 * The resized copy of a texture image, or null. Its 2D canvas is kept in ordinary memory (`willReadFrequently`): Chromium may otherwise
 * put a 2D canvas on the graphics card, and a graphics driver reset (GPU process crash) then wipes it, so when the WebGL context came
 * back her textures were uploaded again from blank canvases and she was drawn fully transparent (measured 2026-11-22 in the full-screen
 * Unbound page: 17 092 covered pixels before a GPU crash, 0 after; with the textures taken off, 17 054; docs/claude/2026-11-22-gpu-reset.md).
 */
export function resizedTextureCanvas(image: CanvasImageSource, size: { width: number; height: number },
  doc: Pick<Document, "createElement"> = document): HTMLCanvasElement | null {
  const canvas = doc.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, size.width, size.height);
  return canvas;
}

/**
 * Resized before the renderer can upload the source: the texture gets its picture only once it is at its size. A large one is shrunk off
 * the page's thread where that gives the same bytes (texture-resize.ts); the manager counts it as still loading until then.
 */
export class CappedTextureLoader extends TextureLoader {
  /** Tests: the shrinking off the page's thread. */
  offThread: typeof resizedOffThread = resizedOffThread;

  override load(
    url: string,
    onLoad?: (texture: Texture) => void,
    onProgress?: (event: ProgressEvent) => void,
    onError?: (error: unknown) => void,
  ): Texture {
    const texture = new Texture();
    const images = new ImageLoader(this.manager);
    images.setCrossOrigin(this.crossOrigin);
    images.setPath(this.path);
    images.load(
      url,
      (image) => {
        const hand = (source: HTMLImageElement | HTMLCanvasElement) => {
          // Cache is off by default; preserve images if a host opts into shared caching.
          if (source !== image && !Cache.enabled) image.removeAttribute("src");
          texture.image = source;
          texture.needsUpdate = true;
          onLoad?.(texture);
        };
        const size = fitTextureSize(image.width, image.height);
        if (size.width === image.width && size.height === image.height) { hand(image); return; }
        // The picture is never left out: whatever goes wrong off the thread, it is shrunk here, and failing that handed over as it is.
        const here = () => hand(resizedTextureCanvas(image, size) ?? image);
        const elsewhere = this.offThread(image.src, size);
        if (!elsewhere) { here(); return; }
        const pending = `${url} (resizing)`;
        this.manager.itemStart(pending);
        void elsewhere.catch(() => null)
          .then(canvas => canvas ? hand(canvas) : here())
          .finally(() => this.manager.itemEnd(pending));
      },
      onProgress,
      onError,
    );
    return texture;
  }
}
