/** The main checkout of a git worktree; null when `repo` is not one. */
export function mainCheckoutOf(repo: string): string | null;
/** The private word list's path (environment, this checkout, then the main checkout of a worktree); this checkout's path when none exists. */
export function privateTermsFile(repo: string): string;
