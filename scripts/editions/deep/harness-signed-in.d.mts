export function signedInFrom(...lists: unknown[]): 'account' | 'no-account' | 'none' | 'unknown';
export function harnessSignedIn(program: string | null | undefined, options?: { work?: string | null; timeoutMs?: number }): Promise<'account' | 'no-account' | 'none' | 'unknown'>;
