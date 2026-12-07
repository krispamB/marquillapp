import { API_BASE, jsonRequest, readApi } from "./api";
import type { SeriesRef } from "./artifactTypes";
import type { SeriesDetail, SeriesSummary, UpcomingArtifact } from "./seriesTypes";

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

/** The first `pageCount` pages of what is scheduled or still a draft, and whether there are more. */
export async function fetchUpcoming(id: string, pageCount: number, signal?: AbortSignal) {
  const items: UpcomingArtifact[] = [];
  let page = 1;
  let pages = 1;
  for (; page <= pageCount && page <= pages; page += 1) {
    const response = await readApi<Envelope<UpcomingArtifact[]> & { pages: number }>(
      `${seriesUrl(id)}/upcoming?page=${page}`,
      { signal },
    );
    items.push(...response.data);
    pages = response.pages;
  }
  return { items, hasMore: page <= pages };
}

/** Puts an artifact in a Series, moves it there, or takes it out with `null`. */
export async function setArtifactSeries(artifactId: string, seriesId: string | null) {
  return (await readApi<Envelope<{ id: string; series?: SeriesRef }>>(
    `${API_BASE}/artifacts/${encodeURIComponent(artifactId)}/series`,
    jsonRequest({ seriesId }, { method: "PUT" }),
  )).data.series;
}
