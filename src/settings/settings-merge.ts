import { mergeChanges } from "../../shared/settings/merge-changes";

/** Keep edits made while an IPC save is pending, while accepting host normalization (the one rule: shared/settings/merge-changes.ts). */
export function mergeSettings<T>(sent: T, current: T, accepted: T): T {
  return mergeChanges(sent, current, accepted);
}
