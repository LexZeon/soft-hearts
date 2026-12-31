/** Part of the pages' bridge (preload.ts): the user profile page with 「允许记录」 and what it keeps, and the two switches about what you are doing: 「知道你是不是在忙」 and 「知道你别的程序的窗口在哪」. On or off and why; no reading crosses here. Also the character page's look at (and button for) the short sounds kept from her earlier voices, and the small window's word that a half line from the full screen is in its box: here because preload.ts may only get smaller. */
import type { UserActivitySwitchView, WindowPlacesView } from '../../shared/senses';
import type { UserProfileDeleteRequest, UserProfileEditRequest, UserProfileToggleRequest, UserRecordedEraseRequest } from '../../shared/memory';
import type { createSubscriber } from './preload-subscribe';

export const activityApi = (invoke: (method: string, ...args: unknown[]) => Promise<any>, subscribe: ReturnType<typeof createSubscriber>) => ({
  keptCallFillers: (characterId: string, clear: boolean) => invoke('keptCallFillers', characterId, clear),
  tookHalfLine: (groupId: string) => invoke('tookHalfLine', groupId),
  getUserActivity: () => invoke('getUserActivity'),
  setUserActivity: (enabled: boolean) => invoke('setUserActivity', enabled),
  onUserActivity: (callback: (view: UserActivitySwitchView) => void) => subscribe('desk:user-activity', callback),
  getWindowPlaces: () => invoke('getWindowPlaces'),
  setWindowPlaces: (enabled: boolean) => invoke('setWindowPlaces', enabled),
  onWindowPlaces: (callback: (view: WindowPlacesView) => void) => subscribe('desk:window-places', callback),
});

/** 「允许记录」 off keeps everything unread; `eraseRecorded` is the user's own second choice (docs/claude/2026-12-25-off-is-not-delete.md). */
export const profileApi = (invoke: (method: string, ...args: unknown[]) => Promise<any>) => ({
  getUserProfile: () => invoke('getUserProfile'),
  setUserProfileEnabled: (request: UserProfileToggleRequest) => invoke('setUserProfileEnabled', request),
  eraseRecorded: (request: UserRecordedEraseRequest) => invoke('eraseRecorded', request),
  editUserProfile: (request: UserProfileEditRequest) => invoke('editUserProfile', request),
  deleteUserProfile: (request: UserProfileDeleteRequest) => invoke('deleteUserProfile', request),
});
