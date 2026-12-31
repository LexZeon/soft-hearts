export declare const TEST_HOME_VARIABLE: string;
export declare const TEST_HOME_MARKER: string;
export interface TestHomeOptions { keepSignIn?: boolean; keepPrograms?: boolean; localAppData?: string | null; platform?: NodeJS.Platform }
export declare function makeTestHome(home: string): string;
export declare function testHomeEnvironment(env: Record<string, string | undefined>, home: string, options?: TestHomeOptions): Record<string, string>;
export declare function withTestHome(env: Record<string, string | undefined>, home: string, options?: TestHomeOptions): Record<string, string>;
export declare function useTestHome(app: { setPath(name: any, folder: string): void }, env?: Record<string, string | undefined>): boolean;
