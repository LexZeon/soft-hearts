// 2026-12-21: who makes a switch request (electron/senses/switch-hand.ts). A request without the marker is the user's own hand.

/** The senses that can be switched one by one (the permission bundle's items). */
export type SenseSwitchItem = 'camera' | 'images' | 'microphone' | 'screen' | 'listen' | 'face';
/**
 * user: the user's hand (a click anywhere, a card of hers they confirmed, their own Claude at their word);
 * page: a page's own step (its window left the screen, a setting changed under a running microphone);
 * page-failed: a page whose device did not open or was lost;
 * app: the host's own step (the permission bundle, going on after her window came back);
 * watch: the user turned on 「和她一起看」, which brings the screen and the computer's sound along for as long as it is on. Not the user turning
 *   those two on: what they turned off by itself stays marked, and goes off again with it.
 */
export type SwitchedBy = 'user' | 'page' | 'page-failed' | 'app' | 'watch';
/** What a page may put into its request (`by`); the user's click puts nothing. */
export type PageSwitchMark = { by?: 'page' | 'page-failed' | 'watch' };
