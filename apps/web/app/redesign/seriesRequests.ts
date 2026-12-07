import { API_BASE, ApiRequestError, jsonRequest, readApi } from "./api";
import type { SeriesRef } from "./artifactTypes";
import type { MemoryEntry, SeriesDetail, SeriesSummary, UpcomingArtifact } from "./seriesTypes";

type Envelope<T> = { data: T };

export const isNotFound = (reason: unknown) => reason instanceof ApiRequestError && reason.status === 404;

/** Why a request failed, in the user's terms. `known` has the caller's own words, by API error code or status. */
export function problemText(reason: unknown, known: Record<string, string> = {}) {
  if (reason instanceof ApiRequestError) {
    const { code = "", status } = reason;
    const text = known[code] ?? known[status];
    if (text) return text;
    if (status === 429) return "That's too many tries for now. Wait a while, then try again.";
  }
  return "That didn't work. Try again in a moment.";
}

const seriesUrl = (id: string) => `${API_BASE}/series/${encodeURIComponent(id)}`;

export async function fetchSeriesList(signal?: AbortSignal) {
  return (await readApi<Envelope<SeriesSummary[]>>(`${API_BASE}/series`, { signal })).data;
}

export async function fetchSeries(id: string, signal?: AbortSignal) {
  return (await readApi<Envelope<SeriesDetail>>(seriesUrl(id), { signal })).data;
}

export async function createSeries(body: { name: string; brief: string }) {
  return (await readApi<Envelope<SeriesDetail>>(`${API_BASE}/series`, jsonRequest(body, { method: "POST" }))).data;
}

/** Send only what changed. An empty brief clears it. */
export async function updateSeries(id: string, body: { name?: string; brief?: string }) {
  return (await readApi<Envelope<SeriesDetail>>(seriesUrl(id), jsonRequest(body, { method: "PATCH" }))).data;
}

export async function deleteSeries(id: string) {
  await readApi(seriesUrl(id), { method: "DELETE" });
}

/** The first `pageCount` pages of a list in the Series, and whether there are more. */
async function fetchPages<T>(url: string, pageCount: number, signal?: AbortSignal) {
  const items: T[] = [];
  let page = 1;
  let pages = 1;
  for (; page <= pageCount && page <= pages; page += 1) {
    const response = await readApi<Envelope<T[]> & { pages: number }>(`${url}?page=${page}`, { signal });
    items.push(...response.data);
    pages = response.pages;
  }
  return { items, hasMore: page <= pages };
}

/** What is scheduled, by date, then drafts. */
export const fetchUpcoming = (id: string, pageCount: number, signal?: AbortSignal) =>
  fetchPages<UpcomingArtifact>(`${seriesUrl(id)}/upcoming`, pageCount, signal);

/** What is published, newest first. */
export const fetchEntries = (id: string, pageCount: number, signal?: AbortSignal) =>
  fetchPages<MemoryEntry>(`${seriesUrl(id)}/entries`, pageCount, signal);

const entryUrl = (seriesId: string, entryId: string) => `${seriesUrl(seriesId)}/entries/${encodeURIComponent(entryId)}`;

export async function fetchEntry(seriesId: string, entryId: string, signal?: AbortSignal) {
  return (await readApi<Envelope<MemoryEntry>>(entryUrl(seriesId, entryId), { signal })).data;
}

/** Has Mark write an entry for a post published outside Marquill. `publishedOn` is a day, as `YYYY-MM-DD`. */
export async function pasteEntry(seriesId: string, body: { text: string; publishedOn: string; link: string }) {
  return (await readApi<Envelope<MemoryEntry>>(`${seriesUrl(seriesId)}/entries`, jsonRequest(body, { method: "POST" }))).data;
}

/** Has Mark write a failed entry again. Returns it as `WRITING`. */
export async function retryEntry(seriesId: string, entryId: string) {
  return (await readApi<Envelope<MemoryEntry>>(`${entryUrl(seriesId, entryId)}/retry`, { method: "POST" })).data;
}

/** Writes an entry by hand, whatever Mark has or is still writing. */
export async function updateEntry(seriesId: string, entryId: string, body: { whatItSaid: string; howItWasTold: string }) {
  return (await readApi<Envelope<MemoryEntry>>(entryUrl(seriesId, entryId), jsonRequest(body, { method: "PATCH" }))).data;
}

export async function deleteEntry(seriesId: string, entryId: string) {
  await readApi(entryUrl(seriesId, entryId), { method: "DELETE" });
}

/** The Series an artifact is in right now, if any. */
export async function fetchArtifactSeries(artifactId: string) {
  return (await readApi<Envelope<{ series?: SeriesRef }>>(`${API_BASE}/artifacts/${encodeURIComponent(artifactId)}`)).data.series;
}

/** Puts an artifact in a Series, moves it there, or takes it out with `null`. */
export async function setArtifactSeries(artifactId: string, seriesId: string | null) {
  return (await readApi<Envelope<{ id: string; series?: SeriesRef }>>(
    `${API_BASE}/artifacts/${encodeURIComponent(artifactId)}/series`,
    jsonRequest({ seriesId }, { method: "PUT" }),
  )).data.series;
}
