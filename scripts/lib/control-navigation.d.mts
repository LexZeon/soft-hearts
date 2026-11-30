import type { Edition, LackableFeature } from '../../shared/foundation/edition.mjs';
export type ControlRoot = 'chat' | 'characters' | 'appearance' | 'memory' | 'providers' | 'agent' | 'assistant' | 'privacy';
/** Every top-level page in sidebar order, before an edition takes away what it lacks. */
export declare const ALL_CONTROL_ROOTS: readonly ControlRoot[];
/** The page a feature an edition may lack lives on (equal to src/settings/control-navigation-state.ts PAGE_NEEDS by a test). */
export declare const CONTROL_PAGE_NEEDS: Readonly<Partial<Record<ControlRoot, LackableFeature>>>;
export declare function controlRootsFor(edition?: Edition): readonly ControlRoot[];
/** This edition's top-level pages in sidebar order (kept equal to src/settings/control-navigation-state.ts by a test). */
export declare const CONTROL_ROOTS: readonly ControlRoot[];
export declare function navigateControlPage(page: unknown, pageId: ControlRoot, options?: { target?: string; allowLegacy?: boolean }): Promise<void>;
