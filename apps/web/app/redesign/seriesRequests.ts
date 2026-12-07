import { API_BASE, jsonRequest, readApi } from "./api";
import type { SeriesRef } from "./artifactTypes";
import type { MemoryEntry, SeriesDetail, SeriesSummary, UpcomingArtifact } from "./seriesTypes";

type Envelope<T> = { data: T };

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

/** Has Mark write a failed entry again. Returns it as `WRITING`. */
export async function retryEntry(seriesId: string, entryId: string) {
  return (await readApi<Envelope<MemoryEntry>>(`${entryUrl(seriesId, entryId)}/retry`, { method: "POST" })).data;
}

/** Puts an artifact in a Series, moves it there, or takes it out with `null`. */
export async function setArtifactSeries(artifactId: string, seriesId: string | null) {
  return (await readApi<Envelope<{ id: string; series?: SeriesRef }>>(
    `${API_BASE}/artifacts/${encodeURIComponent(artifactId)}/series`,
    jsonRequest({ seriesId }, { method: "PUT" }),
  )).data.series;
}
