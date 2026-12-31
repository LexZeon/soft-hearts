/**
 * Credentials and machine paths never belong in the private profile sidecar (entries or diary). A web link is neither: a drive letter
 * has no letter right before it ("https://" is not drive S). STORED_PRIVATE_LITERAL is what a file already on disk is judged by: a rule
 * made stricter later must never stop an earlier diary or profile from opening.
 */
export const STORED_PRIVATE_LITERAL = /(?:\bsk-[A-Za-z0-9._-]{8,}|Bearer\s+\S+|(?:api[_ -]?key|password|secret|token)\s*[:=]\s*\S+|(?<![A-Za-z])[A-Za-z]:[\\/]|file:\/\/|\/Users\/|\/home\/)/i;
/** What new text is judged by: also a network share (two backslashes and a host name), which was kept until 2026-12-25. */
export const PRIVATE_LITERAL = new RegExp(`${STORED_PRIVATE_LITERAL.source}|\\\\\\\\[A-Za-z0-9][A-Za-z0-9._-]+`, 'i');
