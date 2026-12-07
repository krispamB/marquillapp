"use client";
// PROTOTYPE (#302): the Series rules from #294-#305 as an in-memory store.
import { useState } from "react";

export const TODAY = "2026-12-07";
export const LIMITS = {
  series: 50, name: 100, brief: 1000, said: 600, told: 400,
  entriesRead: 50, toldRead: 10, pasted: 50, pastedText: 3000,
} as const;

export type ArtifactType = "POST" | "POLL" | "DOCUMENT";
export type Entry = {
  id: string;
  seriesId: string;
  title: string;
  type: ArtifactType;
  /** YYYY-MM-DD of the first publish. */
  publishedOn: string;
  said: string;
  told: string;
  /** "unwritten": the background job is running or failed, so Mark skips it. */
  status: "written" | "unwritten";
  /** Where it went; empty for a pasted post. */
  publications: { account: string; date: string; url: string }[];
  /** Absent for a pasted post, which cannot move between Series. */
  artifactId?: string;
  artifactDeleted?: boolean;
  pastedUrl?: string;
};
export type Artifact = {
  id: string;
  title: string;
  type: ArtifactType;
  state: "draft" | "scheduled" | "published";
  /** The scheduled or published date. */
  date?: string;
  seriesId?: string;
};
export type Series = { id: string; name: string; brief: string; createdOn: string };

const series: Series[] = [
  { id: "s1", name: "Shipping Marquill", createdOn: "2026-10-20", brief: "One post for each feature I ship in Marquill, for founders and solo marketers who want to post regularly but run out of time. First person and plain." },
  { id: "s2", name: "Hiring our first designer", createdOn: "2026-11-24", brief: "The search for our first design hire, from writing the role to the first week. For early-stage founders about to make the same hire." },
  { id: "s3", name: "Customer calls, weekly", createdOn: "2026-12-06", brief: "" },
];

const me = "Ada Martins";
const page = "Marquill";
const url = "https://www.linkedin.com/feed/update/example";
const entries: Entry[] = [
  { id: "e1", seriesId: "s1", title: "Why I started posting every week", type: "POST", publishedOn: "2026-10-13", status: "written", publications: [], pastedUrl: url, said: "I committed to posting about one shipped feature every week, and said why most build-in-public accounts go quiet.", told: "Opened with the number of posts I had written that year, then a short personal story. Ended without a question." },
  { id: "e2", seriesId: "s1", title: "Schedule in plain words", type: "POST", publishedOn: "2026-10-20", status: "written", artifactId: "a2", publications: [{ account: me, date: "2026-10-20", url }], said: "You can type \"next Tuesday 9am\" and the post is scheduled. It can be rescheduled or unscheduled, and every plan can schedule any number of posts.", told: "Opened with the exact phrase you type. Short paragraphs, one example, ended by asking which phrase people would try first." },
  { id: "e3", seriesId: "s1", title: "Watch Mark work", type: "POST", publishedOn: "2026-10-27", status: "written", artifactId: "a3", artifactDeleted: true, publications: [{ account: me, date: "2026-10-27", url }], said: "Each step of a run now shows as it happens: research, writing, rendering. When it finishes, the steps fold into one row with the time taken.", told: "Opened with the old spinner as the problem, then the fix. Ended on one plain sentence about waiting." },
  { id: "e4", seriesId: "s1", title: "Documents: one-pagers and carousels", type: "DOCUMENT", publishedOn: "2026-11-03", status: "written", artifactId: "a4", publications: [{ account: me, date: "2026-11-03", url }, { account: page, date: "2026-11-05", url }], said: "Mark can make a one-pager or a multi-slide carousel, rendered to PDF and published as a LinkedIn document.", told: "A carousel that contrasted the same idea as text and as slides. The last slide recapped when to use each." },
  { id: "e5", seriesId: "s1", title: "Which would you make first?", type: "POLL", publishedOn: "2026-11-10", status: "written", artifactId: "a5", publications: [{ account: me, date: "2026-11-10", url }], said: "Asked which format people would make first: a one-pager, a how-to carousel, a checklist or a comparison. Promised to share the result.", told: "Two lines of context, then the poll. Explained each option in a few words." },
  { id: "e6", seriesId: "s1", title: "Change one slide, keep the rest", type: "POST", publishedOn: "2026-11-17", status: "written", artifactId: "a6", publications: [{ account: me, date: "2026-11-17", url }], said: "When you ask for a change, Mark edits the document he already made, so the pages you liked stay put.", told: "Opened in the second person with a carousel coming back wrong. Walked through one edit. Ended on a rule of thumb." },
  { id: "e7", seriesId: "s1", title: "Six looks for your documents", type: "POST", publishedOn: "2026-12-01", status: "unwritten", artifactId: "a7", publications: [{ account: me, date: "2026-12-01", url }], said: "", told: "" },
  { id: "e8", seriesId: "s2", title: "We wrote the role three times", type: "POST", publishedOn: "2026-11-25", status: "written", artifactId: "a9", publications: [{ account: me, date: "2026-11-25", url }], said: "The role description went through three versions before it described the actual work instead of a wish list.", told: "Opened with a line from the first draft. Showed what changed in each version." },
  { id: "e9", seriesId: "s2", title: "What we ask for instead of a portfolio", type: "POST", publishedOn: "2026-12-02", status: "written", artifactId: "a10", publications: [{ account: me, date: "2026-12-02", url }], said: "Candidates walk through one past project on a call instead of sending a portfolio or doing a test task.", told: "Opened with the decision, then the reasons. Ended by asking hiring managers what they dropped." },
];

const artifacts: Artifact[] = [
  { id: "a2", title: "Schedule in plain words", type: "POST", state: "published", date: "2026-10-20", seriesId: "s1" },
  { id: "a4", title: "Documents: one-pagers and carousels", type: "DOCUMENT", state: "published", date: "2026-11-03", seriesId: "s1" },
  { id: "a5", title: "Which would you make first?", type: "POLL", state: "published", date: "2026-11-10", seriesId: "s1" },
  { id: "a6", title: "Change one slide, keep the rest", type: "POST", state: "published", date: "2026-11-17", seriesId: "s1" },
  { id: "a7", title: "Six looks for your documents", type: "POST", state: "published", date: "2026-12-01", seriesId: "s1" },
  { id: "a8", title: "Preview a look before you pick it", type: "POST", state: "scheduled", date: "2026-12-08", seriesId: "s1" },
  { id: "a9", title: "We wrote the role three times", type: "POST", state: "published", date: "2026-11-25", seriesId: "s2" },
  { id: "a10", title: "What we ask for instead of a portfolio", type: "POST", state: "published", date: "2026-12-02", seriesId: "s2" },
  { id: "a11", title: "Download your invoices", type: "POST", state: "published", date: "2026-11-12" },
  { id: "a12", title: "Posting from a company page", type: "DOCUMENT", state: "published", date: "2026-09-29" },
  { id: "a13", title: "Notes on pricing before tax", type: "POST", state: "draft" },
];

const byDate = (a: Entry, b: Entry) => a.publishedOn.localeCompare(b.publishedOn);
let nextId = 100;
const id = (prefix: string) => `${prefix}${nextId++}`;

export function useSeriesStore() {
  const [state, setState] = useState({ series, entries, artifacts });
  const update = (change: (s: typeof state) => typeof state) => setState(change);

  return {
    ...state,
    /** Oldest first. */
    entriesOf: (seriesId: string) => state.entries.filter((e) => e.seriesId === seriesId).sort(byDate),
    artifactsOf: (seriesId: string) => state.artifacts.filter((a) => a.seriesId === seriesId),
    /** What Mark gets when generating in this Series. */
    reads: (seriesId: string) => {
      const all = state.entries.filter((e) => e.seriesId === seriesId);
      return {
        read: Math.min(all.filter((e) => e.status === "written").length, LIMITS.entriesRead),
        unwritten: all.filter((e) => e.status === "unwritten").length,
        scheduled: state.artifacts.filter((a) => a.seriesId === seriesId && a.state === "scheduled").length,
      };
    },
    /** Returns the new id, or null at the 50-Series cap. */
    createSeries: (name: string, brief: string) => {
      if (state.series.length >= LIMITS.series) return null;
      const created = { id: id("s"), name, brief, createdOn: TODAY };
      update((s) => ({ ...s, series: [created, ...s.series] }));
      return created.id;
    },
    updateSeries: (seriesId: string, patch: Partial<Pick<Series, "name" | "brief">>) =>
      update((s) => ({ ...s, series: s.series.map((x) => (x.id === seriesId ? { ...x, ...patch } : x)) })),
    /** Deletes the brief and entries; Artifacts stay, in no Series. */
    deleteSeries: (seriesId: string) =>
      update((s) => ({
        series: s.series.filter((x) => x.id !== seriesId),
        entries: s.entries.filter((e) => e.seriesId !== seriesId),
        artifacts: s.artifacts.map((a) => (a.seriesId === seriesId ? { ...a, seriesId: undefined } : a)),
      })),
    /** Filling in an unwritten entry makes it written. */
    updateEntry: (entryId: string, patch: Pick<Entry, "said" | "told">) =>
      update((s) => ({ ...s, entries: s.entries.map((e) => (e.id === entryId ? { ...e, ...patch, status: patch.said.trim() ? "written" : "unwritten" } : e)) })),
    deleteEntry: (entryId: string) => update((s) => ({ ...s, entries: s.entries.filter((e) => e.id !== entryId) })),
    /** A post published outside Marquill. The job "writes" it after 1.5 s. */
    pastePost: (seriesId: string, text: string, publishedOn: string, pastedUrl?: string) => {
      const entryId = id("e");
      const title = text.trim().split("\n")[0].slice(0, 60);
      update((s) => ({ ...s, entries: [...s.entries, { id: entryId, seriesId, title, type: "POST", publishedOn, said: "", told: "", status: "unwritten", publications: [], pastedUrl }] }));
      setTimeout(() => update((s) => ({ ...s, entries: s.entries.map((e) => (e.id === entryId && e.status === "unwritten" ? { ...e, status: "written", said: `A short record of "${title}", written from the text you pasted.`, told: "How that post opened, how it was shaped and how it ended." } : e)) })), 1500);
    },
    /**
     * Puts an Artifact in a Series, moves it, or (undefined) takes it out. The
     * entry follows: created if already published, moved, or deleted.
     */
    setArtifactSeries: (artifactId: string, seriesId: string | undefined) =>
      update((s) => {
        const artifact = s.artifacts.find((a) => a.id === artifactId);
        if (!artifact) return s;
        const existing = s.entries.find((e) => e.artifactId === artifactId);
        let next = s.entries;
        if (!seriesId) next = next.filter((e) => e.artifactId !== artifactId);
        else if (existing) next = next.map((e) => (e.artifactId === artifactId ? { ...e, seriesId } : e));
        else if (artifact.state === "published")
          next = [...next, { id: id("e"), seriesId, title: artifact.title, type: artifact.type, publishedOn: artifact.date!, artifactId, status: "written", said: `A short record of "${artifact.title}".`, told: "How it opened, how it was shaped and how it ended.", publications: [{ account: me, date: artifact.date!, url }] }];
        return { ...s, entries: next, artifacts: s.artifacts.map((a) => (a.id === artifactId ? { ...a, seriesId } : a)) };
      }),
    /** Stub for generating: adds a draft Artifact to the Series. */
    generate: (seriesId: string | undefined, type: ArtifactType, prompt: string) =>
      update((s) => ({ ...s, artifacts: [{ id: id("a"), title: prompt.trim().slice(0, 60), type, state: "draft", seriesId }, ...s.artifacts] })),
  };
}
export type SeriesStore = ReturnType<typeof useSeriesStore>;

export const formatDate = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
