/**
 * Whether the Series UI is on. Off, nothing links to `/series` and its pages
 * are 404s. It is a build flag: Next inlines the value, so a change needs a
 * rebuild. Remove it after launch (apps/api/docs/series-spec.md, section 9).
 */
export function isSeriesEnabled() {
  return process.env.NEXT_PUBLIC_SERIES_ENABLED === "true";
}
