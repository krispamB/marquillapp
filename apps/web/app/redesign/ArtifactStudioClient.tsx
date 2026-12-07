"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { BookOpen, Plus } from "lucide-react";
import MarquillLockup from "../../components/brand/MarquillLockup";
import MarquillSelect from "../../components/ui/MarquillSelect";
import { isSeriesEnabled } from "../lib/flags";
import type { ConnectedAccount, SubscriptionTier, UserProfile } from "../lib/types";
import ArtifactComposer from "./ArtifactComposer";
import SeriesReads from "./SeriesReads";
import StorageQuotaBanner from "./StorageQuotaBanner";
import type { ArtifactType } from "./artifactTypes";
import {
  readArtifactDesignSystem,
  readArtifactPrompt,
  storeStudioDraft,
  takeStudioDraft,
} from "./artifactStudioStorage";
import { fetchSeriesList } from "./seriesRequests";
import { NEW_SERIES_FROM_STUDIO, type SeriesSummary } from "./seriesTypes";
import { storageBannerLevel } from "./storageThresholds";
import StudioRecent from "./StudioRecent";
import RedesignShell from "./Shell";
import { canUseResearch } from "./tier-access";
import useArtifactComposer, { PROMPT_MAX_LENGTH } from "./useArtifactComposer";
import useAuthedLoad from "./useAuthedLoad";
import useMediaQuery from "./useMediaQuery";

const NEW_SERIES = "new";
const loadNoSeries = async (): Promise<SeriesSummary[]> => [];

/** The Series the Studio writes into, and the choices. One that no longer exists counts as none. */
function useSeriesChoice(initialSeriesId?: string) {
  const enabled = isSeriesEnabled();
  const [picked, pick] = useState(initialSeriesId);
  const { data: all, error } = useAuthedLoad(enabled ? fetchSeriesList : loadNoSeries);
  const seriesId = enabled && picked && (!all || all.some(({ id }) => id === picked)) ? picked : undefined;
  const options = useMemo(() => [
    { value: "", label: "No Series" },
    ...(all ?? []).map(({ id, name }) => ({ value: id, label: name })),
    // Until the list loads there is no name for it. The API still checks it.
    ...(seriesId && !all ? [{ value: seriesId, label: error ? "Chosen Series" : "Loading…" }] : []),
    { value: NEW_SERIES, label: "New Series", icon: <Plus size={14} /> },
  ], [all, error, seriesId]);
  return { enabled, seriesId, pick, options };
}

/** The Artifact Studio: a prompt, its settings, and the Series to write into. */
export function ArtifactStudio({
  researchAvailable,
  initialType,
  initialSeriesId,
  restoreKey,
}: {
  researchAvailable: boolean;
  initialType?: ArtifactType;
  initialSeriesId?: string;
  /** A failed artifact whose prompt to start from. */
  restoreKey?: string;
}) {
  const router = useRouter();
  const isMobile = useMediaQuery("(max-width: 700px)");
  const series = useSeriesChoice(initialSeriesId);
  const pickSeries = series.pick;
  const composer = useArtifactComposer({ researchAvailable, initialType, seriesId: series.seriesId });
  const { settings, storageSummary, update } = composer;

  // After hydration, because the server has no session storage.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (restoreKey) {
        const prompt = readArtifactPrompt(restoreKey);
        // An id the list no longer offers falls back to the default in resolveDesignSystemId.
        update({
          ...(prompt ? { prompt: prompt.slice(0, PROMPT_MAX_LENGTH) } : {}),
          designSystemId: readArtifactDesignSystem(restoreKey),
        });
        return;
      }
      // Back from creating a Series. What the link asks for wins.
      const draft = takeStudioDraft();
      if (!draft) return;
      const { seriesId, ...kept } = draft;
      update({ ...kept, type: initialType ?? kept.type });
      if (!initialSeriesId) pickSeries(seriesId);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [initialSeriesId, initialType, pickSeries, restoreKey, update]);

  function chooseSeries(value: string) {
    if (value !== NEW_SERIES) return pickSeries(value || undefined);
    storeStudioDraft({ ...settings, seriesId: series.seriesId });
    router.push(NEW_SERIES_FROM_STUDIO);
  }

  return (
    <section className="mq-artifact-studio" aria-labelledby="mq-artifact-studio-title">
      {storageSummary ? (
        <StorageQuotaBanner
          level={storageBannerLevel(
            storageSummary.usedBytes,
            storageSummary.limitBytes,
            storageSummary.overQuota,
          )}
          usedBytes={storageSummary.usedBytes}
          limitBytes={storageSummary.limitBytes}
        />
      ) : null}
      <div className="mq-artifact-studio-hero">
        <span className="mq-artifact-studio-spacer mq-artifact-studio-spacer-top" aria-hidden="true" />
        <MarquillLockup size={28} theme="auto" className="mq-artifact-studio-logo" />
        <div className="mq-artifact-studio-heading">
          <span className="mq-eyebrow">The Artifact Studio</span>
          <h1 id="mq-artifact-studio-title">What will we make today?</h1>
        </div>
        <span className="mq-artifact-studio-spacer mq-artifact-studio-spacer-bottom" aria-hidden="true" />

        {isMobile ? <StudioRecent /> : null}

        <ArtifactComposer
          composer={composer}
          placeholder="Ask Mark to create something worth sharing..."
          seriesPicker={series.enabled ? (
            <label className="mq-artifact-studio-select mq-studio-series">
              <BookOpen size={14} aria-hidden="true" />
              <MarquillSelect
                value={series.seriesId ?? ""}
                onChange={chooseSeries}
                options={series.options}
                ariaLabel="Series"
                dropdownHeader="Series"
                disabled={composer.isCreating}
              />
            </label>
          ) : null}
          seriesNote={series.seriesId ? <SeriesReads key={series.seriesId} seriesId={series.seriesId} /> : null}
        />

        <p className="mq-artifact-studio-note">
          Choose one format, describe the idea, and Mark will shape the first draft.
        </p>
      </div>
    </section>
  );
}

export default function ArtifactStudioClient({
  user,
  connectedAccounts,
  primaryAccountId,
  subscription,
  initialType,
  initialSeriesId,
  restoreKey,
}: {
  user: UserProfile;
  connectedAccounts: ConnectedAccount[];
  primaryAccountId?: string;
  subscription?: SubscriptionTier | null;
  initialType?: ArtifactType;
  initialSeriesId?: string;
  restoreKey?: string;
}) {
  return (
    <RedesignShell
      user={user}
      accounts={connectedAccounts}
      selectedAccountId={primaryAccountId}
      subscription={subscription}
      active="artifacts"
      title="Artifact Studio"
      topbar={{ credits: {} }}
      showAccountSelector={false}
    >
      <ArtifactStudio
        researchAvailable={canUseResearch(subscription ?? user.tier)}
        initialType={initialType}
        initialSeriesId={initialSeriesId}
        restoreKey={restoreKey}
      />
    </RedesignShell>
  );
}
