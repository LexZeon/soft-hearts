import { FEED_SOURCE_MAX_BYTES } from '../../shared/senses';

/** A dropped file that may be a snack: a picture by its name and its type, not too large. Its content is never read here. */
export function isSnackImage(file: Pick<File, "type" | "name" | "size">): boolean {
  if (!Number.isFinite(file.size) || file.size <= 0 || file.size > FEED_SOURCE_MAX_BYTES) return false;
  const extension = file.name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  const mime: Record<string, string[]> = { png: ["image/png"], jpg: ["image/jpeg"], jpeg: ["image/jpeg"], webp: ["image/webp"], gif: ["image/gif"], bmp: ["image/bmp", "image/x-ms-bmp"] };
  return Boolean(extension && mime[extension] && (!file.type || mime[extension].includes(file.type.toLowerCase())));
}
