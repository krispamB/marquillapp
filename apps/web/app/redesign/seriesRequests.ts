import { API_BASE, jsonRequest, readApi } from "./api";
import type { SeriesDetail, SeriesSummary } from "./seriesTypes";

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
