import { randomBytes } from "node:crypto";
import { realpath, stat } from "node:fs/promises";
import path from "node:path";
import type { AssetRef } from "../../shared/foundation/settings";
import { MODEL_FILE_EXTENSIONS } from "../../shared/foundation/model-format";

export class AssetRegistry {
  private roots = new Map<string, string>();
  /** The files handed out: what the disk said of each then, and the token its address got. */
  private files = new Map<string, { stamp: string; token: string }>();
  /**
   * An address stands for these bytes: everything that shows or remembers a file by its address (the stage, the previews, her body model)
   * loads it again when the address is another one. So a file replaced in place since it was last handed out gets a new address (c638-4);
   * the old one still opens. Seen from the size and times the check below asks for anyway: no file is read for this. Files beside it (a
   * texture) are not looked at.
   *
   * `guard` (agent channel) runs after the file checks and right before the folder is granted to the renderer. */
  async register(filePath: string, guard?: () => void, retryUrl?: string): Promise<AssetRef> {
    const file = await realpath(filePath);
    const info = await stat(file);
    if (!info.isFile()) throw new Error("所选资源不是文件。");
    guard?.();
    const root = path.dirname(file);
    const stamp = `${info.size}:${info.mtimeMs}:${info.ctimeMs}`, known = this.files.get(file);
    const address = (id: string) => `mmd-asset://${id}/${encodeURIComponent(path.basename(file))}`;
    // Explicit repick after missing textures: refresh just this model, not the folder or the old URL.
    const token =
      known && address(known.token) === retryUrl ? randomBytes(16).toString("hex") :
      known?.stamp === stamp ? known.token
      : (known ? undefined : [...this.roots].find(([, dir]) => dir === root)?.[0]) ?? randomBytes(16).toString("hex");
    this.roots.set(token, root);
    this.files.set(file, { stamp, token });
    return {
      path: file,
      name: path.basename(file),
      url: address(token),
    };
  }
  async resolve(urlString: string): Promise<string> {
    const url = new URL(urlString);
    if (url.protocol !== "mmd-asset:" || url.search || url.hash)
      throw new Error("资源地址不正确。");
    const root = this.roots.get(url.hostname);
    if (!root) throw new Error("资源未授权。");
    const relativePath = decodeURIComponent(url.pathname).replace(/^\/+/, "");
    if (
      relativePath.includes("\0") ||
      relativePath.includes(":") ||
      path.isAbsolute(relativePath)
    )
      throw new Error("资源路径不正确。");
    const candidate = await realpath(path.resolve(root, relativePath));
    const relative = path.relative(root, candidate);
    if (
      !relative ||
      relative.startsWith(`..${path.sep}`) ||
      relative === ".." ||
      path.isAbsolute(relative)
    )
      throw new Error("不能访问模型目录以外的文件。");
    if (!(await stat(candidate)).isFile()) throw new Error("资源不是文件。");
    const ext = path.extname(candidate).toLowerCase();
    if (
      ![
        ...MODEL_FILE_EXTENSIONS, // .pmx .pmd .vrm (I-152: a .vrm carries its textures inside)
        ".vmd",
        ".png",
        ".jpg",
        ".jpeg",
        ".bmp",
        ".tga",
        ".gif",
        ".webp",
        ".sph",
        ".spa",
      ].includes(ext)
    )
      throw new Error("不支持的资源类型。");
    return candidate;
  }
  clear(): void {
    this.roots.clear();
    this.files.clear();
  }
}
