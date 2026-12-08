/**
 * Series limits (docs/series-spec.md, section 1). The same on every plan, so
 * they are constants and not `Tier` features.
 */
export const MAX_SERIES_PER_USER = 50;
export const SERIES_NAME_MAX_LENGTH = 100;
export const SERIES_BRIEF_MAX_LENGTH = 1000;
export const MAX_MEMORY_ENTRIES_READ = 50;
/** *How it was told* is read on only this many, the newest. */
export const MAX_HOW_IT_WAS_TOLD_READ = 10;
export const WHAT_IT_SAID_MAX_LENGTH = 600;
export const HOW_IT_WAS_TOLD_MAX_LENGTH = 400;
export const MAX_PASTED_POSTS_PER_SERIES = 50;
export const PASTED_TEXT_MAX_LENGTH = 3000;
export const PASTED_LINK_MAX_LENGTH = 1000;
