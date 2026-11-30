// Data map rows of an edition's own block (I-246 fifth shared batch): what a block keeps under the profile that the shared code does not
// (deep: the DeepSeek Harness folder of the session in progress). The Claude edition keeps nothing of its own, so this table is empty
// here; an edition fills it on its branch (scripts/dev/edition-thin.json allows this file) instead of changing the shared rows. Every rule
// of tests/data-map.test.ts holds for these rows too (a row for every file the code writes, the recycle column, the backup); the shared
// rows' own pins (which rows skip the bin, and so on) are about the shared rows only.
import type { DataStoreRow } from './data-map-types';

export const EDITION_ROWS = [] as const satisfies readonly DataStoreRow[];
