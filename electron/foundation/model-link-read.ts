import { lastWrites } from './at-once';

/** A trial already put the asset in settings. A rejected link lets the same trial take it back. */
export class ModelRelinkRefused extends Error {}

/** Only wrap read-only work. Its late completion cannot enter the caller's commit path.
 * Windows session end cannot wait for a stream, or synchronously hash a user's model. */
export function modelLinkRead<T>(read: () => Promise<T>): Promise<T> {
  return lastWrites.run(read, () => { throw new ModelRelinkRefused('系统正在退出，模型关联未保存。'); });
}
