"use client";

// PROTOTYPE (#302): Series memory alongside the Artifact Studio composer.
import { useLayoutEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowLeft, ArrowUp, BarChart3, Check, ChevronDown, FileText,
  GalleryHorizontal, Layers, Plus, X,
} from "lucide-react";
import MarquillLockup from "../../../components/brand/MarquillLockup";
import MarquillSelect from "../../../components/ui/MarquillSelect";
import { useBodyScrollLock } from "../../lib/bodyScrollLock";
import RedesignShell from "../../redesign/Shell";
import useMediaQuery from "../../redesign/useMediaQuery";
import { shellProps } from "./shellProps";
import { formatDate, LIMITS, TODAY, type Artifact, type ArtifactType, type Entry, type Series, type SeriesStore } from "./store";
import styles from "./VariantB.module.css";

const formats = {
  POST: { label: "Post", description: "Write a LinkedIn post", Icon: FileText },
  POLL: { label: "Poll", description: "Start a conversation", Icon: BarChart3 },
  DOCUMENT: { label: "Carousel", description: "Build a swipeable story", Icon: GalleryHorizontal },
} satisfies Record<ArtifactType, { label: string; description: string; Icon: typeof FileText }>;

const artifactTypes: ArtifactType[] = ["POST", "POLL", "DOCUMENT"];
const typeLabel = (type: ArtifactType) => type === "DOCUMENT" ? "Document" : formats[type].label;
const count = (total: number, noun: string, plural = `${noun}s`) => `${total} ${total === 1 ? noun : plural}`;
const briefHint = "Who is this series for? What will it cover? Mark may repeat distinctive phrases from the brief in every post.";

type View =
  | { name: "choose" | "memory" | "create" | "editSeries" | "paste" | "artifacts" }
  | { name: "entry" | "editEntry" | "membership"; id: string };

type Confirmation = { title: string; detail: string; label: string; confirm: () => void };

function SeriesForm({ series, onSave, onCancel }: {
  series?: Series;
  onSave: (name: string, brief: string) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(series?.name ?? "");
  const [brief, setBrief] = useState(series?.brief ?? "");

  return (
    <form className={styles.form} onSubmit={(event) => {
      event.preventDefault();
      if (name.trim()) onSave(name.trim(), brief.trim());
    }}>
      <label className={styles.field}>
        <span>Name</span>
        <input required maxLength={LIMITS.name} value={name} onChange={(event) => setName(event.target.value)} />
      </label>
      <label className={styles.field}>
        <span>Brief <span className={styles.meta}>(optional)</span></span>
        <textarea
          rows={4}
          maxLength={LIMITS.brief}
          value={brief}
          aria-describedby="variant-b-brief-hint"
          onChange={(event) => setBrief(event.target.value)}
        />
      </label>
      <p className={styles.meta} id="variant-b-brief-hint">{briefHint}</p>
      <div className={styles.formActions}>
        <button type="button" className="mq-secondary-button" onClick={onCancel}>Cancel</button>
        <button type="submit" className="mq-primary-button" disabled={!name.trim()}>
          {series ? "Save changes" : "Create series"}
        </button>
      </div>
    </form>
  );
}

function EntrySource({ entry }: { entry: Entry }) {
  const { publications, pastedUrl } = entry;
  return (
    <div className={styles.meta}>
      <p>{typeLabel(entry.type)} · <time dateTime={entry.publishedOn}>{formatDate(entry.publishedOn)}</time></p>
      {publications.map(({ account, date, url }) => (
        <p key={`${account}-${date}`}>
          {account} · <time dateTime={date}>{formatDate(date)}</time> ·{" "}
          <a href={url} target="_blank" rel="noreferrer">LinkedIn post</a>
        </p>
      ))}
      {pastedUrl && <a href={pastedUrl} target="_blank" rel="noreferrer">LinkedIn post</a>}
    </div>
  );
}

function EntryForm({ entry, onSave, onCancel }: {
  entry: Entry;
  onSave: (said: string, told: string) => void;
  onCancel: () => void;
}) {
  const [said, setSaid] = useState(entry.said);
  const [told, setTold] = useState(entry.told);

  return (
    <form className={styles.form} onSubmit={(event) => {
      event.preventDefault();
      if (said.trim()) onSave(said.trim(), told.trim());
    }}>
      <p className={styles.itemTitle}>{entry.title}</p>
      <EntrySource entry={entry} />
      <label className={styles.field}>
        <span>What it said</span>
        <textarea
          required rows={4} maxLength={LIMITS.said} value={said}
          aria-describedby="variant-b-said-count" onChange={(event) => setSaid(event.target.value)}
        />
      </label>
      <p className={styles.counter} id="variant-b-said-count">{said.length} / {LIMITS.said}</p>
      <label className={styles.field}>
        <span>How it was told</span>
        <textarea
          rows={4} maxLength={LIMITS.told} value={told}
          aria-describedby="variant-b-told-count" onChange={(event) => setTold(event.target.value)}
        />
      </label>
      <p className={styles.counter} id="variant-b-told-count">{told.length} / {LIMITS.told}</p>
      <div className={styles.formActions}>
        <button type="button" className="mq-secondary-button" onClick={onCancel}>Cancel</button>
        <button type="submit" className="mq-primary-button" disabled={!said.trim()}>Save entry</button>
      </div>
    </form>
  );
}

function PasteForm({ total, onAdd }: {
  total: number;
  onAdd: (text: string, publishedOn: string, url?: string) => void;
}) {
  const [post, setPost] = useState("");
  const [date, setDate] = useState("");
  const [link, setLink] = useState("");
  const [error, setError] = useState("");
  const [added, setAdded] = useState(false);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const full = total >= LIMITS.pasted;

  function addPost(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (full || !post.trim() || !date || date > TODAY) return;
    const url = link.trim() ? URL.parse(link.trim()) : null;
    if (link.trim() && (!url || url.protocol !== "https:" || !/(^|\.)linkedin\.com$/i.test(url.hostname))) {
      setError("Enter a LinkedIn post link, or leave it blank.");
      return;
    }

    onAdd(post.trim(), date, url?.href);
    setPost("");
    setDate("");
    setLink("");
    setError("");
    setAdded(true);
    if (total + 1 < LIMITS.pasted) textRef.current?.focus();
  }

  return (
    <form className={styles.form} onSubmit={addPost}>
      {full ? <p role="status" className={styles.meta}>This series has reached the limit of {LIMITS.pasted} pasted posts.</p> : (
        <>
          <label className={styles.field}>
            <span>Published post text</span>
            <textarea
              ref={textRef} required rows={5} maxLength={LIMITS.pastedText} value={post}
              aria-describedby="variant-b-paste-count"
              onChange={(event) => { setPost(event.target.value); setAdded(false); }}
            />
          </label>
          <p className={styles.counter} id="variant-b-paste-count">{post.length} / {LIMITS.pastedText}</p>
          <label className={styles.field}>
            <span>Publish date</span>
            <input type="date" required max={TODAY} value={date} onChange={(event) => setDate(event.target.value)} />
          </label>
          <label className={styles.field}>
            <span>LinkedIn link <span className={styles.meta}>(optional)</span></span>
            <input type="url" value={link} onChange={(event) => { setLink(event.target.value); setError(""); }} />
          </label>
          {error && <p className={styles.error} role="alert">{error}</p>}
          <div className={styles.formActions}>
            <button type="submit" className="mq-primary-button" disabled={!post.trim() || !date}>Add post</button>
          </div>
        </>
      )}
      {added && <p className={styles.meta} role="status">Post added. Mark will read it once its memory entry is written.</p>}
    </form>
  );
}

function MembershipForm({ artifact, series, selectedSeries, isSheet, onSave }: {
  artifact: Artifact;
  series: Series[];
  selectedSeries: Series;
  isSheet: boolean;
  onSave: (seriesId: string) => void;
}) {
  const [destination, setDestination] = useState(selectedSeries.id);
  const options = [{ value: "", label: "No series" }, ...series.map(({ id, name }) => ({ value: id, label: name }))];

  return (
    <form className={styles.form} onSubmit={(event) => {
      event.preventDefault();
      if (destination !== (artifact.seriesId ?? "")) onSave(destination);
    }}>
      <div>
        <p className={styles.itemTitle}>{artifact.title}</p>
        <p className={styles.meta}>Current series · {series.find(({ id }) => id === artifact.seriesId)?.name ?? "No series"}</p>
      </div>
      <div className={styles.field}>
        <label htmlFor="variant-b-destination">Series</label>
        {isSheet ? (
          <select id="variant-b-destination" value={destination} onChange={(event) => setDestination(event.target.value)}>
            {options.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
          </select>
        ) : (
          <MarquillSelect id="variant-b-destination" ariaLabel="Series" value={destination} options={options} onChange={setDestination} />
        )}
      </div>
      <div className={styles.formActions}>
        <button type="submit" className="mq-primary-button" disabled={destination === (artifact.seriesId ?? "")}>
          {destination ? artifact.seriesId ? "Move artifact" : "Add artifact" : "Remove from series"}
        </button>
      </div>
    </form>
  );
}

export default function VariantB({ store }: { store: SeriesStore }) {
  const isSheet = useMediaQuery("(max-width: 960px)");
  const [seriesId, setSeriesId] = useState("");
  const [type, setType] = useState<ArtifactType>();
  const [prompt, setPrompt] = useState("");
  const [draftStatus, setDraftStatus] = useState("");
  const [view, setView] = useState<View | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [createError, setCreateError] = useState("");
  const [retired, setRetired] = useState<string[]>([]);
  const sheetRef = useRef<HTMLDialogElement>(null);
  const sheetTrigger = useRef<HTMLButtonElement>(null);
  const panelHeading = useRef<HTMLHeadingElement>(null);
  const panelBody = useRef<HTMLDivElement>(null);
  const selected = store.series.find(({ id }) => id === seriesId);
  const entries = selected ? store.entriesOf(selected.id).reverse() : [];
  const memberArtifacts = selected ? store.artifactsOf(selected.id) : [];
  const activeEntry = view && "id" in view ? entries.find(({ id }) => id === view.id) : undefined;
  const activeArtifact = view?.name === "membership" ? store.artifacts.find(({ id }) => id === view.id) : undefined;
  const selectedFormat = type ? formats[type] : undefined;
  const viewName = view?.name;
  const focusedPanel = Boolean(view);
  const sheetOpen = isSheet && focusedPanel;
  const panelOpen = !isSheet && focusedPanel;
  const atSeriesLimit = store.series.length >= LIMITS.series;
  const showMemory = () => setView({ name: selected ? "memory" : "choose" });
  const showChooser = () => setView({ name: "choose" });

  useBodyScrollLock(sheetOpen);

  // The stub recreates an entry when a published Artifact rejoins a Series.
  // In this variant, keep an explicitly deleted entry out of Mark's memory.
  useLayoutEffect(() => {
    for (const entry of store.entries) {
      if (entry.artifactId && retired.includes(entry.artifactId)) store.deleteEntry(entry.id);
    }
  }, [retired, store]);

  useLayoutEffect(() => {
    const dialog = sheetRef.current;
    if (!sheetOpen || !dialog) return;
    dialog.showModal();
    return () => { dialog.close(); };
  }, [sheetOpen]);

  useLayoutEffect(() => {
    if (!viewName) return;
    panelHeading.current?.focus({ preventScroll: true });
    if (panelBody.current) panelBody.current.scrollTop = 0;
  }, [viewName, confirmation, isSheet]);

  function closePanel() {
    setView(null);
    setConfirmation(null);
    sheetTrigger.current?.focus();
  }

  function selectSeries(id: string) {
    setSeriesId(id);
    setDraftStatus("");
    if (id) setView({ name: "memory" });
    else closePanel();
  }

  function saveSeries(name: string, brief: string) {
    if (viewName === "editSeries" && selected) {
      store.updateSeries(selected.id, { name, brief });
      showMemory();
      return;
    }

    const id = store.createSeries(name, brief);
    if (id) selectSeries(id);
    else setCreateError(`You can have up to ${LIMITS.series} series. Delete one before creating another.`);
  }

  function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!type || !prompt.trim()) return;
    store.generate(selected?.id, type, prompt.trim());
    setPrompt("");
    setDraftStatus(selected ? `Draft added to ${selected.name}.` : "Draft created.");
  }

  function discardEntry(entry: Entry) {
    if (entry.artifactId) {
      const artifactId = entry.artifactId;
      setRetired((previous) => [...previous, artifactId]);
    }
    store.deleteEntry(entry.id);
  }

  function saveMembership(artifact: Artifact, destination: string) {
    if (destination) {
      store.setArtifactSeries(artifact.id, destination);
      setView({ name: "artifacts" });
      return;
    }

    const entry = store.entries.find(({ artifactId }) => artifactId === artifact.id);
    const currentSeries = store.series.find(({ id }) => id === artifact.seriesId);
    setConfirmation({
      title: `Remove “${artifact.title}” from the series?`,
      detail: entry
        ? "This deletes its memory entry. The artifact and any published posts stay."
        : `The artifact will leave ${currentSeries?.name ?? "its series"}.`,
      label: "Remove artifact",
      confirm: () => {
        if (entry) discardEntry(entry);
        store.setArtifactSeries(artifact.id, undefined);
        setView({ name: "artifacts" });
      },
    });
  }

  function confirmDeleteSeries(series: Series) {
    setConfirmation({
      title: `Delete “${series.name}”?`,
      detail: `This deletes the brief and ${count(entries.length, "memory entry", "memory entries")}. Your artifacts and published posts stay.`,
      label: "Delete series",
      confirm: () => {
        store.deleteSeries(series.id);
        selectSeries("");
      },
    });
  }

  function confirmDeleteEntry(entry: Entry) {
    setConfirmation({
      title: `Delete the memory entry for “${entry.title}”?`,
      detail: "This permanently removes the entry from the series.",
      label: "Delete entry",
      confirm: () => {
        discardEntry(entry);
        showMemory();
      },
    });
  }

  let readSummary = "";
  let skippedSummary = "";
  if (selected) {
    const { read, scheduled, unwritten } = store.reads(selected.id);
    const sources = [
      selected.brief && "the brief",
      read && count(read, "memory entry", "memory entries"),
    ].filter(Boolean);
    readSummary = sources.length ? `Mark will read ${sources.join(" and ")}.` : "Mark has no series memory to read yet.";
    const skipped = [
      scheduled && count(scheduled, "scheduled artifact"),
      unwritten && count(unwritten, "unwritten entry", "unwritten entries"),
    ].filter(Boolean);
    if (skipped.length) skippedSummary = `Mark skips ${skipped.join(" and ")}.`;
  }

  const title = confirmation?.title ?? (
    viewName === "create" ? "Create a series" :
    viewName === "editSeries" ? "Edit name and brief" :
    viewName === "entry" ? "Memory entry" :
    viewName === "editEntry" ? "Edit memory entry" :
    viewName === "paste" ? "Add a published post" :
    viewName === "artifacts" ? "Series artifacts" :
    viewName === "membership" ? "Change series" :
    viewName === "memory" ? selected?.name : "Choose a series"
  );

  const fromMemory = viewName !== "memory" && viewName !== "choose";
  const goBack = viewName === "create" ? showChooser :
    viewName === "membership" ? () => setView({ name: "artifacts" }) :
    viewName === "editEntry" && activeEntry ? () => setView({ name: "entry", id: activeEntry.id }) :
    showMemory;

  const panel = (
    <>
      <header className={styles.panelHeader}>
        <div className={styles.headingRow}>
          {fromMemory && !confirmation && (
            <button type="button" className={`mq-ghost-button ${styles.iconButton}`} onClick={goBack} aria-label="Go back">
              <ArrowLeft size={16} aria-hidden="true" />
            </button>
          )}
          <div className={styles.headingText}>
            {viewName === "memory" && !confirmation && <p className={styles.meta}>Series memory</p>}
            <h2 id="variant-b-panel-title" ref={panelHeading} tabIndex={-1}>{title}</h2>
          </div>
          {!confirmation && (isSheet || !selected) && (
            <button type="button" className={`mq-ghost-button ${styles.iconButton}`} onClick={closePanel} aria-label="Close series panel">
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </div>
        {selected && viewName === "memory" && !confirmation && (
          <div className={styles.headerActions}>
            <button type="button" className="mq-secondary-button mq-button-small" onClick={showChooser}>Change series</button>
            <button type="button" className="mq-secondary-button mq-button-small" onClick={() => setView({ name: "artifacts" })}>Manage artifacts</button>
          </div>
        )}
      </header>

      <div className={styles.panelBody} ref={panelBody}>
        {confirmation ? (
          <div className={styles.form}>
            <p>{confirmation.detail}</p>
            <div className={styles.formActions}>
              <button type="button" className="mq-secondary-button" onClick={() => setConfirmation(null)}>Cancel</button>
              <button type="button" className="mq-delete-button" onClick={() => {
                confirmation.confirm();
                setConfirmation(null);
              }}>{confirmation.label}</button>
            </div>
          </div>
        ) : (
          <>
            {viewName === "choose" && (
              <>
                <ul className={styles.choices}>
                  {store.series.map(({ id, name }) => (
                    <li key={id}>
                      <button
                        type="button"
                        aria-pressed={id === seriesId}
                        className={styles.choice}
                        onClick={() => selectSeries(id)}
                      >
                        <span>{name}</span>
                        {id === seriesId && <Check size={16} aria-hidden="true" />}
                      </button>
                    </li>
                  ))}
                  <li>
                    <button type="button" aria-pressed={!seriesId} className={styles.choice} onClick={() => selectSeries("")}>
                      <span>No series</span>
                      {!seriesId && <Check size={16} aria-hidden="true" />}
                    </button>
                  </li>
                </ul>
                <div className={styles.formActions}>
                  <button
                    type="button" className="mq-primary-button" disabled={atSeriesLimit}
                    onClick={() => { setCreateError(""); setView({ name: "create" }); }}
                  >
                    <Plus size={14} aria-hidden="true" /> New series
                  </button>
                </div>
                {atSeriesLimit && <p className={styles.meta}>You can have up to {LIMITS.series} series. Delete one before creating another.</p>}
              </>
            )}

            {(viewName === "create" || viewName === "editSeries") && (
              <>
                <SeriesForm
                  key={viewName}
                  series={viewName === "editSeries" ? selected : undefined}
                  onSave={saveSeries}
                  onCancel={goBack}
                />
                {viewName === "create" && createError && <p className={styles.error} role="alert">{createError}</p>}
                {viewName === "editSeries" && selected && (
                  <div className={styles.dangerZone}>
                    <button type="button" className={`mq-ghost-button ${styles.danger}`} onClick={() => confirmDeleteSeries(selected)}>Delete series</button>
                  </div>
                )}
              </>
            )}

            {viewName === "memory" && selected && (
              <>
                <section className={styles.brief} aria-labelledby="variant-b-brief-title">
                  <div className={styles.sectionHeading}>
                    <h3 id="variant-b-brief-title">Brief</h3>
                    <button type="button" className="mq-secondary-button mq-button-small" onClick={() => setView({ name: "editSeries" })}>
                      {selected.brief ? "Edit name and brief" : "Edit series"}
                    </button>
                  </div>
                  <p className={selected.brief ? styles.readingText : styles.meta}>
                    {selected.brief || "No brief yet. Add one to tell Mark who this series is for."}
                  </p>
                </section>
                <section aria-labelledby="variant-b-memory-title">
                  <div className={styles.sectionHeading}>
                    <h3 id="variant-b-memory-title">Memory entries</h3>
                    <button type="button" className="mq-secondary-button mq-button-small" onClick={() => setView({ name: "paste" })}>
                      <Plus size={14} aria-hidden="true" /> Paste post
                    </button>
                  </div>
                  {entries.length === 0 ? (
                    <p className={styles.meta}>No entries yet. Publish an artifact in this series or paste a post you already published.</p>
                  ) : (
                    <ul className={styles.choices}>
                      {entries.map((entry) => (
                        <li key={entry.id}>
                          <button type="button" className={styles.choice} onClick={() => setView({ name: "entry", id: entry.id })}>
                            <span>
                              <strong className={styles.itemTitle}>{entry.title}</strong>
                              <span className={styles.meta}>
                                {formatDate(entry.publishedOn)} · {typeLabel(entry.type)}
                                {entry.status === "unwritten" && " · Unwritten"}
                                {entry.artifactDeleted && " · Artifact deleted"}
                                {!entry.artifactId && " · Pasted post"}
                              </span>
                              {entry.said && <span className={styles.preview}>{entry.said}</span>}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </>
            )}

            {(viewName === "entry" || viewName === "editEntry") && activeEntry && (
              viewName === "editEntry" ? (
                <EntryForm
                  key={activeEntry.id}
                  entry={activeEntry}
                  onCancel={goBack}
                  onSave={(said, told) => {
                    store.updateEntry(activeEntry.id, { said, told });
                    goBack();
                  }}
                />
              ) : (
                <div className={styles.form}>
                  <p className={styles.itemTitle}>{activeEntry.title}</p>
                  <EntrySource entry={activeEntry} />
                  {activeEntry.artifactDeleted && <p className={styles.meta}>The original artifact was deleted.</p>}
                  {!activeEntry.artifactId && <p className={styles.meta}>Added by pasting a published post.</p>}
                  {activeEntry.status === "unwritten" ? (
                    <p className={styles.readingText}>Mark skips this entry until it has text. You can write it now.</p>
                  ) : (
                    <dl className={styles.entryText}>
                      <dt>What it said</dt>
                      <dd>{activeEntry.said}</dd>
                      <dt>How it was told</dt>
                      <dd>{activeEntry.told || "No notes on how it was told."}</dd>
                    </dl>
                  )}
                  <div className={styles.formActions}>
                    <button type="button" className={`mq-ghost-button ${styles.danger}`} onClick={() => confirmDeleteEntry(activeEntry)}>Delete entry</button>
                    <button type="button" className="mq-primary-button" onClick={() => setView({ name: "editEntry", id: activeEntry.id })}>
                      {activeEntry.status === "unwritten" ? "Write entry" : "Edit entry"}
                    </button>
                  </div>
                </div>
              )
            )}

            {viewName === "paste" && selected && (
              <PasteForm
                key={selected.id}
                total={entries.filter(({ artifactId }) => !artifactId).length}
                onAdd={(post, date, link) => store.pastePost(selected.id, post, date, link)}
              />
            )}

            {viewName === "artifacts" && selected && (
              <div className={styles.artifactGroups}>
                {[
                  { heading: "In this series", artifacts: memberArtifacts },
                  { heading: "Other artifacts", artifacts: store.artifacts.filter((artifact) => artifact.seriesId !== selected.id) },
                ].map(({ heading, artifacts }) => (
                  <section key={heading}>
                    <h3 className={styles.groupHeading}>{heading}</h3>
                    {artifacts.length === 0 ? <p className={styles.meta}>No artifacts here yet.</p> : (
                      <ul className={styles.choices}>
                        {artifacts.map((artifact) => (
                          <li key={artifact.id}>
                            <button type="button" className={styles.choice} onClick={() => setView({ name: "membership", id: artifact.id })}>
                              <span>
                                <strong className={styles.itemTitle}>{artifact.title}</strong>
                                <span className={styles.meta}>
                                  {typeLabel(artifact.type)} · <span className={styles.status}>{artifact.state}</span>
                                  {artifact.seriesId && artifact.seriesId !== selected.id &&
                                    ` · ${store.series.find(({ id }) => id === artifact.seriesId)?.name ?? ""}`}
                                </span>
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                ))}
              </div>
            )}

            {viewName === "membership" && selected && activeArtifact && (
              <MembershipForm
                key={activeArtifact.id}
                artifact={activeArtifact}
                series={store.series}
                selectedSeries={selected}
                isSheet={isSheet}
                onSave={(destination) => saveMembership(activeArtifact, destination)}
              />
            )}
          </>
        )}
      </div>

      {viewName === "memory" && !confirmation && (
        <footer className={styles.panelFooter}>
          <p className={styles.meta}>Mark reads the newest {LIMITS.entriesRead} written entries.</p>
          {isSheet && <button type="button" className="mq-primary-button" onClick={closePanel}>Back to writing</button>}
        </footer>
      )}
    </>
  );

  const recent = [...store.artifacts]
    .sort((a, b) => (b.date ?? TODAY).localeCompare(a.date ?? TODAY))
    .slice(0, 3);

  return (
    <RedesignShell {...shellProps} active="artifacts" title="Artifact Studio" topbar={{ credits: {} }}>
      <section
        className={`mq-artifact-studio ${styles.studio} ${panelOpen ? styles.studioWithPanel : ""}`}
        aria-labelledby="variant-b-studio-title"
      >
        <div className={`mq-artifact-studio-hero ${styles.composer}`}>
          <span className="mq-artifact-studio-spacer mq-artifact-studio-spacer-top" aria-hidden="true" />
          <MarquillLockup size={28} theme="auto" className="mq-artifact-studio-logo" />
          <div className="mq-artifact-studio-heading">
            <h1 id="variant-b-studio-title">What will we make today?</h1>
          </div>
          <span className="mq-artifact-studio-spacer mq-artifact-studio-spacer-bottom" aria-hidden="true" />

          {isSheet && recent.length > 0 && (
            <section className={`mq-card mq-studio-recent ${styles.recent}`} aria-label="Recent artifacts">
              <div className="mq-studio-recent-head">Recent</div>
              {recent.map(({ id, title, type, date, state }) => {
                const { Icon } = formats[type];
                return (
                  <div key={id} className="mq-list-row mq-studio-recent-row">
                    <span className="mq-row-icon" aria-hidden="true"><Icon /></span>
                    <strong>{title}</strong>
                    {date ? <time dateTime={date}>{formatDate(date)}</time> : <span className={styles.meta}>{state === "draft" ? "Draft" : ""}</span>}
                  </div>
                );
              })}
            </section>
          )}

          <form className="mq-artifact-studio-form" onSubmit={generate}>
            <div className="mq-artifact-prompt-card">
              <label htmlFor="variant-b-prompt" className="sr-only">Describe the artifact you want to create</label>
              <textarea
                id="variant-b-prompt"
                className={styles.prompt}
                rows={1}
                maxLength={2000}
                value={prompt}
                placeholder="Describe what you want Mark to draft"
                onChange={(event) => { setPrompt(event.target.value); setDraftStatus(""); }}
              />
              <div className="mq-artifact-prompt-footer">
                <button
                  ref={sheetTrigger}
                  type="button"
                  className={`mq-chip-button ${styles.seriesTrigger}`}
                  aria-label={selected ? `Series memory for ${selected.name}` : "Choose a series"}
                  aria-expanded={focusedPanel}
                  aria-haspopup={isSheet ? "dialog" : undefined}
                  aria-controls={focusedPanel ? "variant-b-panel" : undefined}
                  onClick={showMemory}
                >
                  <Layers size={14} aria-hidden="true" />
                  <span>{selected?.name ?? "Series"}</span>
                  <ChevronDown size={14} aria-hidden="true" />
                </button>
                {selectedFormat && (
                  <button
                    type="button"
                    className="mq-artifact-type-selection"
                    onClick={() => setType(undefined)}
                    aria-label={`Change format from ${selectedFormat.label}`}
                  >
                    <span className="mq-artifact-selection-icon" aria-hidden="true">
                      <selectedFormat.Icon className="mq-artifact-selection-type-icon" size={16} />
                      <X className="mq-artifact-selection-cancel-icon" size={14} />
                    </span>
                    <strong>{selectedFormat.label}</strong>
                  </button>
                )}
                <button
                  type="submit"
                  className={`mq-artifact-submit ${type && prompt.trim() ? "is-ready" : ""} ${styles.submit}`}
                  disabled={!type || !prompt.trim()}
                  aria-label="Create artifact"
                  aria-describedby={selected ? "variant-b-reads" : undefined}
                >
                  <ArrowUp size={18} aria-hidden="true" />
                </button>
              </div>
              {selected && (
                <div className={styles.readSummary} id="variant-b-reads" aria-live="polite">
                  <p>{readSummary}</p>
                  {skippedSummary && <p className={styles.meta}>{skippedSummary}</p>}
                </div>
              )}
            </div>

            {!selectedFormat && (
              <fieldset className="mq-artifact-type-options">
                <legend className="sr-only">Artifact format</legend>
                {artifactTypes.map((option) => {
                  const { Icon, label, description } = formats[option];
                  return (
                    <button key={option} type="button" aria-label={label} onClick={() => setType(option)}>
                      <Icon size={16} aria-hidden="true" />
                      <span><strong>{label}</strong><small>{description}</small></span>
                    </button>
                  );
                })}
              </fieldset>
            )}

            {draftStatus && <p className={styles.draftStatus} role="status">{draftStatus}</p>}
          </form>
          {!draftStatus && (
            <p className="mq-artifact-studio-note">Choose a format and describe what you want Mark to draft.</p>
          )}
        </div>

        {panelOpen && (
          <aside className={`mq-card ${styles.panel}`} id="variant-b-panel" aria-labelledby="variant-b-panel-title">
            {panel}
          </aside>
        )}

        {isSheet && (
          <dialog
            id="variant-b-panel"
            ref={sheetRef}
            className={`mq-card ${styles.panel} ${styles.sheet}`}
            role="dialog"
            aria-labelledby="variant-b-panel-title"
            onCancel={(event) => {
              event.preventDefault();
              if (confirmation) setConfirmation(null);
              else closePanel();
            }}
          >
            {sheetOpen && panel}
          </dialog>
        )}
      </section>
    </RedesignShell>
  );
}
