/** One picture at a time: decode, shrink as textures.ts does on the page, hand the pixels back (texture-resize.ts). */
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<{ bytes: ArrayBuffer; width: number; height: number }>) => void) | null;
  postMessage(message: ImageData | null, transfer?: Transferable[]): void;
};
scope.onmessage = async ({ data: { bytes, width, height } }) => {
  try {
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
    if (!context) { bitmap.close(); scope.postMessage(null); return; }
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    const pixels = context.getImageData(0, 0, width, height);
    scope.postMessage(pixels, [pixels.data.buffer]);
  } catch { scope.postMessage(null); }
};
export {}; // a module, so a test can import it
