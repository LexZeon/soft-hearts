// Types for edition-copies.mjs (the launcher lines and package.json names that are copies of the edition file).
import type { Edition } from '../../shared/foundation/edition.mjs';

export declare const LINES_FILE: string;
export declare const CATALOG_FILE: string;
/** The placeholder values for an edition, longest first where one holds another. */
export declare function placeholderValues(edition?: Edition): Record<string, string>;
export declare const render: (template: string, values: Readonly<Record<string, string>>) => string;
/** The listed launcher lines: file path → line templates. */
export declare const readLines: (root?: string) => Record<string, string[]>;
/** What package.json must say for this edition. */
export declare function packageNames(edition?: Edition): { name: string; appId: string; productName: string };
/** Problems: a listed line that is missing or stale, a line naming the edition that is not listed, package.json names. */
export declare function checkLaunchers(root?: string, edition?: Edition): string[];
/** Rewrites every listed line and package.json's names for `edition`; returns the files changed. */
export declare function writeLaunchers(root?: string, edition?: Edition): string[];
