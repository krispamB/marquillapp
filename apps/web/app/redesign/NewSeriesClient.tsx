"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { ConnectedAccount, SubscriptionTier, UserProfile } from "../lib/types";
import { InPlaceForm, PageTextField } from "./InPlaceEdit";
import RedesignShell from "./Shell";
import { createSeries, fetchSeriesList } from "./seriesRequests";
import { BRIEF_HINT, SERIES_LIMITS, studioHref } from "./seriesTypes";
import useAuthedLoad from "./useAuthedLoad";

/**
 * The Series page before there is a Series: type the title, then the brief.
 * Opened from the Studio, it goes back there, where the prompt is waiting.
 */
export function NewSeriesForm({ fromStudio = false }: { fromStudio?: boolean }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [brief, setBrief] = useState("");
  const briefRef = useRef<HTMLTextAreaElement>(null);
  // Only to say the limit before anything is typed. The API enforces it, so a failed load changes nothing.
  const { data: existing } = useAuthedLoad(fetchSeriesList);
  const isFull = (existing?.length ?? 0) >= SERIES_LIMITS.perUser;

  async function save() {
    const series = await createSeries({ name, brief });
    // Replaced, so Back never returns to an empty form.
    router.replace(fromStudio ? studioHref(series.id) : `/series/${encodeURIComponent(series.id)}`);
  }

  return (
    <div className="mq-series-page mq-series-blank">
      <h1 className="mq-sr-only">New Series</h1>
      {isFull ? (
        <p className="mq-alert" role="alert">
          You have {SERIES_LIMITS.perUser} Series, the most you can keep. Delete one to start another.
        </p>
      ) : null}
      <InPlaceForm
        saveLabel="Start Series"
        busyLabel="Starting…"
        canSave={Boolean(name.trim()) && !isFull}
        hint={BRIEF_HINT}
        onSave={save}
        onCancel={() => router.push(fromStudio ? "/artifacts/new" : "/series")}
      >
        <PageTextField
          label="Name"
          value={name}
          onChange={setName}
          maxLength={SERIES_LIMITS.name}
          placeholder="Name this Series"
          className="mq-series-title-field"
          autoFocus
          singleLine
          onEnter={() => briefRef.current?.focus()}
        />
        <PageTextField
          label="Brief (optional)"
          value={brief}
          onChange={setBrief}
          maxLength={SERIES_LIMITS.brief}
          placeholder="Who is it for, and what does it cover?"
          fieldRef={briefRef}
        />
      </InPlaceForm>
    </div>
  );
}

export default function NewSeriesClient({
  user,
  connectedAccounts,
  primaryAccountId,
  subscription,
  fromStudio = false,
}: {
  user: UserProfile;
  connectedAccounts: ConnectedAccount[];
  primaryAccountId?: string;
  subscription?: SubscriptionTier | null;
  fromStudio?: boolean;
}) {
  return (
    <RedesignShell
      user={user}
      accounts={connectedAccounts}
      selectedAccountId={primaryAccountId}
      subscription={subscription}
      active="series"
      title="New Series"
      topbar={{
        back: fromStudio ? { href: "/artifacts/new", label: "Back to the Studio" } : { href: "/series", label: "All Series" },
        credits: {},
      }}
      showAccountSelector={false}
    >
      <NewSeriesForm fromStudio={fromStudio} />
    </RedesignShell>
  );
}
