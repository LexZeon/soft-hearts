// no-pet-ok-file: the parameter is the page handle of the small companion window, named `pet` by every script that calls these
type Page = any;
export declare function openChat(page: Page, options?: { timeout?: number }): Promise<void>;
export declare function readControl(page: Page, id: string): Promise<{ exists: boolean; visible: boolean; checked?: boolean | null; value?: string | null; text?: string | null; disabled?: boolean | null; pressed?: string | null; expanded?: string | null }>;
export declare function openControl(page: Page, id: string, options?: { tab?: string; timeout?: number }): Promise<string>;
export declare function revealWholePanel(page: Page, tab: string): Promise<void>;
export declare function openHeaderMenu(page: Page): Promise<void>;
export declare function closeHeaderMenu(page: Page): Promise<void>;
export declare function openMoreMenu(pet: Page): Promise<void>;
export declare function closeMoreMenu(pet: Page): Promise<void>;
export declare function showSenseStrip(pet: Page, options?: { timeout?: number }): Promise<void>;
export declare function petControl(pet: Page, id: string): Promise<any>;
export declare function foldAll(pet: Page): Promise<void>;
