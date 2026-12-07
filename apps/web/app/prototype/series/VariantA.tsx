"use client";
// PROTOTYPE (#302), variant A: Series is its own section, management first.
import { useLayoutEffect, useRef, useState, type FormEvent, type MouseEvent, type ReactNode } from "react";
import { AlertTriangle, ArrowUp, BarChart3, BookOpen, ChevronRight, ExternalLink, FileText, GalleryHorizontal, Orbit, PenLine, Plus, Search, X } from "lucide-react";
import MarquillLockup from "../../../components/brand/MarquillLockup";
import MarquillSelect from "../../../components/ui/MarquillSelect";
import { useBodyScrollLock } from "../../lib/bodyScrollLock";
import { StylePreset } from "../../lib/types";
import RedesignShell from "../../redesign/Shell";
import useMediaQuery from "../../redesign/useMediaQuery";
import { shellProps } from "./shellProps";
import { formatDate, LIMITS, TODAY, type Artifact, type ArtifactType, type Entry, type Series, type SeriesStore } from "./store";
import s from "./VariantA.module.css";

type View = { page: "index" } | { page: "artifacts" } | { page: "series"; id: string; tab: Tab } | { page: "studio"; seriesId: string };
type Tab = "memory" | "artifacts" | "details";
type Draft = { said: string; told: string };
type Confirm = { title: string; body: string; keep: string; action: string; run: () => void };

const types = {
  POST: { label: "Post", description: "Write a LinkedIn post", Icon: FileText },
  POLL: { label: "Poll", description: "Start a conversation", Icon: BarChart3 },
  DOCUMENT: { label: "Carousel", description: "Build a swipeable story", Icon: GalleryHorizontal },
};
const typeKeys = Object.keys(types) as ArtifactType[];
const styleOptions = [
  { value: StylePreset.PROFESSIONAL, label: "Professional" },
  { value: StylePreset.STORYTELLING, label: "Storytelling" },
  { value: StylePreset.EDUCATIONAL, label: "Educational" },
  { value: StylePreset.BOLD, label: "Bold" },
  { value: StylePreset.CONTRARIAN, label: "Contrarian" },
  { value: StylePreset.FOUNDER, label: "Founder" },
];
const OUT = "__out__";
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const matches = (query: string, ...texts: string[]) => texts.some((text) => text.toLowerCase().includes(query.trim().toLowerCase()));
const capMessage = `You have ${LIMITS.series} series, which is the most you can have. Delete one you no longer use, then create a new one.`;

/* Small parts ------------------------------------------------------------- */

function TypeIcon({ type }: { type: ArtifactType }) {
  const { Icon, label } = types[type];
  return <Icon size={16} className={s.icon} role="img" aria-label={label} />;
}

function SearchBox({ label, placeholder = label, value, onChange }: { label: string; placeholder?: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className={s.search}>
      <Search size={14} aria-hidden="true" />
      <input type="search" value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} aria-label={label} />
    </label>
  );
}

function Segments<T extends string>({ label, value, items, onChange, className = "" }: {
  label: string; value: T; items: [T, string][]; onChange: (value: T) => void; className?: string;
}) {
  return (
    <div className={`mq-segmented ${className}`} role="group" aria-label={label}>
      {items.map(([key, text]) => (
        <button key={key} type="button" aria-pressed={value === key} className={value === key ? "is-active" : ""} onClick={() => onChange(key)}>{text}</button>
      ))}
    </div>
  );
}

function TextField({ id, label, value, max, onChange, rows, hint, autoFocus }: {
  id: string; label: string; value: string; max: number; onChange: (value: string) => void; rows?: number; hint?: string; autoFocus?: boolean;
}) {
  const props = {
    id, value, maxLength: max, "aria-describedby": hint ? `${id}-hint` : undefined, "data-autofocus": autoFocus || undefined,
  };
  return (
    <div className={s.field}>
      <div className={s.labelRow}>
        <label htmlFor={id}>{label}</label>
        <span>{value.length.toLocaleString("en-GB")}/{max.toLocaleString("en-GB")}</span>
      </div>
      {rows
        ? <textarea {...props} rows={rows} onChange={(event) => onChange(event.target.value)} />
        : <input {...props} onChange={(event) => onChange(event.target.value)} />}
      {hint ? <p id={`${id}-hint`} className={s.hint}>{hint}</p> : null}
    </div>
  );
}

function BriefField({ id, value, onChange }: { id: string; value: string; onChange: (value: string) => void }) {
  return (
    <TextField id={id} label="Brief (optional)" value={value} max={LIMITS.brief} rows={5} onChange={onChange}
      hint="Say who the series is for and what it covers. Leave out slogans and catchphrases: Mark reads this every time, so they tend to turn up in every post." />
  );
}

/** A native modal dialog, so focus stays inside and returns on close. */
function Dialog({ titleId, className = "", onClose, children }: { titleId: string; className?: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useBodyScrollLock(true);
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    dialog?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    return () => dialog?.close();
  }, []);
  return (
    <dialog ref={ref} className={`mq-feedback-backdrop ${s.dialog}`} role="dialog" aria-labelledby={titleId} onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <section className={`mq-feedback-modal ${className}`}>
        <button type="button" className="mq-feedback-close" onClick={onClose} aria-label="Close"><X size={17} /></button>
        {children}
      </section>
    </dialog>
  );
}

function ConfirmDialog({ confirm, onClose }: { confirm: Confirm; onClose: () => void }) {
  return (
    <Dialog titleId="a-confirm" className="mq-delete-modal" onClose={onClose}>
      <div className="mq-feedback-result">
        <span className="mq-feedback-result-icon is-error"><AlertTriangle size={24} /></span>
        <h2 id="a-confirm">{confirm.title}</h2>
        <p>{confirm.body}</p>
        <div className="mq-delete-actions">
          <button type="button" className="mq-secondary-button" data-autofocus onClick={onClose}>{confirm.keep}</button>
          <button type="button" className="mq-delete-button" onClick={() => { onClose(); confirm.run(); }}>{confirm.action}</button>
        </div>
      </div>
    </Dialog>
  );
}

function CreateDialog({ onClose, onCreate }: { onClose: () => void; onCreate: (name: string, brief: string) => void }) {
  const [name, setName] = useState("");
  const [brief, setBrief] = useState("");
  return (
    <Dialog titleId="a-create" onClose={onClose}>
      <h2 id="a-create">New series</h2>
      <form className={`${s.form} ${s.dialogForm}`} onSubmit={(event) => { event.preventDefault(); if (name.trim()) onCreate(name.trim(), brief.trim()); }}>
        <TextField id="a-new-name" label="Name" value={name} max={LIMITS.name} onChange={setName} autoFocus />
        <BriefField id="a-new-brief" value={brief} onChange={setBrief} />
        <div className={s.formActions}>
          <button type="button" className={`mq-secondary-button ${s.push}`} onClick={onClose}>Cancel</button>
          <button type="submit" className="mq-primary-button" disabled={!name.trim()}>Create series</button>
        </div>
      </form>
    </Dialog>
  );
}

/** Moves an Artifact to another Series or takes it out. */
function MoveSelect({ store, title, seriesId, onMove }: { store: SeriesStore; title: string; seriesId: string; onMove: (target: string) => void }) {
  return (
    <MarquillSelect className={s.move} value="" placeholder="Move" ariaLabel={`Move ${title}`} dropdownHeader="Move to" onChange={onMove}
      options={[...store.series.filter((x) => x.id !== seriesId).map((x) => ({ value: x.id, label: x.name })), { value: OUT, label: "Take out of series" }]} />
  );
}

function ArtifactState({ artifact, extra }: { artifact: Artifact; extra?: ReactNode }) {
  const label = { draft: "Draft", scheduled: "Scheduled", published: "Published" }[artifact.state];
  return <span className={s.state}><span className={s.meta}>{label}{artifact.date ? ` ${formatDate(artifact.date)}` : ""}</span>{extra}</span>;
}

/* Index ------------------------------------------------------------------- */

function SeriesIndex({ store, onOpen, onCreate }: { store: SeriesStore; onOpen: (id: string) => void; onCreate: () => void }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "attention">("all");
  const all = store.series.map((series) => {
    const entries = store.entriesOf(series.id);
    const withoutEntry = store.artifactsOf(series.id).filter((a) => a.state === "published" && !entries.some((e) => e.artifactId === a.id));
    const dates = [...entries.map((e) => e.publishedOn), ...withoutEntry.map((a) => a.date ?? "")].sort();
    const { unwritten } = store.reads(series.id);
    return {
      series, posts: dates.length, last: dates.at(-1),
      attention: unwritten ? count(unwritten, "unwritten entry", "unwritten entries") : "",
    };
  }).sort((a, b) => (b.last ?? b.series.createdOn).localeCompare(a.last ?? a.series.createdOn));
  const needing = all.filter((row) => row.attention).length;
  const rows = all.filter((row) => (filter === "all" || row.attention) && matches(query, row.series.name, row.series.brief));

  if (!all.length) {
    return (
      <div className={`mq-card ${s.empty}`}>
        <h2>No series yet</h2>
        <p>A series is a run of posts that read as one story. Mark remembers what each one said, so the next one can pick up from there.</p>
        <button type="button" className="mq-primary-button" onClick={onCreate}>New series</button>
      </div>
    );
  }
  return (
    <>
      <div className={s.toolbar}>
        <SearchBox label="Search series" value={query} onChange={setQuery} />
        <Segments label="Show" value={filter} onChange={setFilter} items={[["all", "All"], ["attention", `Needs attention ${needing}`]]} />
        <div className={s.actions}>
          <button type="button" className="mq-primary-button" onClick={onCreate}><Plus size={15} /> New series</button>
        </div>
      </div>
      <div className={`mq-card ${s.card}`}>
        <div className={`${s.head} ${s.indexRow}`} aria-hidden="true"><span>Name</span><span>Published</span><span>Last published</span><span>Needs attention</span></div>
        <ul className={s.list}>
          {rows.map(({ series, posts, last, attention }) => (
            <li key={series.id}>
              <button type="button" className={`${s.row} ${s.indexRow}`} onClick={() => onOpen(series.id)}>
                <span className={s.name}><span className={s.title}>{series.name}</span><span className={s.preview}>{series.brief || "No brief"}</span></span>
                <span className={s.meta}>{count(posts, "post")}</span>
                <span className={s.meta}>{last ? <><span className={s.cellLabel}>Last </span>{formatDate(last)}</> : "Not yet"}</span>
                <span className={s.attention}>{attention ? <><i />{attention}</> : null}</span>
                <ChevronRight size={16} className={`${s.icon} ${s.go}`} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
        {rows.length ? null : <p className="mq-empty">{query ? `No series match "${query}".` : "Nothing needs attention."}</p>}
      </div>
      <p className={s.count}>{all.length} of {LIMITS.series} series</p>
    </>
  );
}

/* Memory ------------------------------------------------------------------ */

const entryKinds: { value: string; label: string; test: (entry: Entry) => boolean }[] = [
  { value: "all", label: "All entries", test: () => true },
  { value: "unwritten", label: "Unwritten", test: (e) => e.status === "unwritten" },
  { value: "deleted", label: "Artifact deleted", test: (e) => Boolean(e.artifactDeleted) },
  { value: "hand", label: "Added by hand", test: (e) => !e.artifactId },
];

function EntryRow({ entry, draft, onDraft, onSave, onDelete, move }: {
  entry: Entry; draft?: Draft; onDraft: (draft?: Draft) => void; onSave: (draft: Draft) => void; onDelete: () => void; move?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const value = draft ?? { said: entry.said, told: entry.told };
  const dirty = value.said !== entry.said || value.told !== entry.told;
  const close = () => { setOpen(false); toggle.current?.focus(); };
  const panelId = `a-entry-${entry.id}`;
  return (
    <li>
      <button ref={toggle} type="button" className={`${s.row} ${s.entryRow} ${open ? s.open : ""}`} aria-expanded={open} aria-controls={open ? panelId : undefined} onClick={() => setOpen(!open)}>
        <TypeIcon type={entry.type} />
        <span className={s.entryName}><span className={s.title}>{entry.title}</span>
        <span className={s.tags}>
          {dirty && !open ? <span className={`${s.tag} ${s.tagWarn}`}>Unsaved</span> : null}
          {entry.status === "unwritten" ? <span className={`${s.tag} ${s.tagWarn}`}>Unwritten</span> : null}
          {entry.artifactDeleted ? <span className={s.tag}>Artifact deleted</span> : null}
          {entry.artifactId ? null : <span className={s.tag}>Added by hand</span>}
        </span></span>
        <span className={s.preview}>{entry.status === "unwritten" ? "Mark skips this until it has text" : entry.said}</span>
        <span className={s.meta}>{formatDate(entry.publishedOn)}</span>
        <ChevronRight size={16} className={s.chevron} aria-hidden="true" />
      </button>
      {open ? (
        <form id={panelId} className={s.editor} aria-label={`Memory entry for ${entry.title}`} onSubmit={(event) => { event.preventDefault(); onSave(value); close(); }}>
          <div className={s.facts}>
            <span>{types[entry.type].label}, first published {formatDate(entry.publishedOn)}</span>
            {entry.publications.map((p) => (
              <a key={p.account} href={p.url} target="_blank" rel="noreferrer">{p.account}, {formatDate(p.date)} <ExternalLink size={12} aria-label="Opens LinkedIn" /></a>
            ))}
            {entry.pastedUrl ? <a href={entry.pastedUrl} target="_blank" rel="noreferrer">View on LinkedIn <ExternalLink size={12} aria-hidden="true" /></a> : null}
          </div>
          {entry.status === "unwritten" ? <p className={s.hint}>This entry has no text yet, so Mark skips it. You can write it yourself.</p> : null}
          {entry.artifactDeleted ? <p className={s.hint}>You deleted this artifact. Its post is still on LinkedIn, so Mark still reads this entry.</p> : null}
          <TextField id={`${panelId}-said`} label="What it said" value={value.said} max={LIMITS.said} rows={2} onChange={(said) => onDraft({ ...value, said })}
            hint={entry.said && !value.said.trim() ? "If you save this empty, Mark will skip the entry." : undefined} />
          <TextField id={`${panelId}-told`} label="How it was told" value={value.told} max={LIMITS.told} rows={2} onChange={(told) => onDraft({ ...value, told })} />
          <div className={s.formActions}>
            <button type="submit" className="mq-primary-button mq-button-small" disabled={!dirty}>Save</button>
            <button type="button" className="mq-secondary-button mq-button-small" onClick={() => { onDraft(undefined); close(); }}>{dirty ? "Discard changes" : "Close"}</button>
            <span className={s.spacer} />
            {move}
            <button type="button" className={s.danger} onClick={onDelete}>Delete entry</button>
          </div>
        </form>
      ) : null}
    </li>
  );
}

function PasteForm({ used, onAdd, onClose }: { used: number; onAdd: (text: string, date: string, url?: string) => void; onClose: () => void }) {
  const [text, setText] = useState("");
  const [date, setDate] = useState("");
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [added, setAdded] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const full = used >= LIMITS.pasted;
  useLayoutEffect(() => { form.current?.querySelector("textarea")?.focus(); }, []);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (url && !/^https:\/\/([a-z]+\.)?linkedin\.com\//i.test(url.trim())) return setError("Use a link that starts with https://www.linkedin.com/, or leave it out.");
    if (date > TODAY) return setError("The publish date can't be in the future.");
    onAdd(text.trim(), date, url.trim() || undefined);
    setAdded(`Added the post from ${formatDate(date)}. Paste another, or choose Done.`);
    setText(""); setDate(""); setUrl(""); setError("");
    form.current?.querySelector("textarea")?.focus();
  }
  return (
    <section className={`mq-card ${s.panel}`} aria-labelledby="a-paste">
      <form ref={form} className={s.form} onSubmit={submit}>
        <div className={s.sideHead}><h2 id="a-paste">Paste a published post</h2><span className={s.meta}>{used} of {LIMITS.pasted} added</span></div>
        {full ? (
          <p className={s.hint}>This series has {LIMITS.pasted} pasted posts, which is the most it can hold. Delete one to add another.</p>
        ) : (
          <>
            <TextField id="a-paste-text" label="Post text" value={text} max={LIMITS.pastedText} rows={4} onChange={setText} hint="Mark writes a memory entry from this text. He doesn't post it." />
            <div className={s.pair}>
              <div className={s.field}><label htmlFor="a-paste-date">Publish date</label><input id="a-paste-date" type="date" max={TODAY} required value={date} onChange={(event) => setDate(event.target.value)} /></div>
              <div className={s.field}><label htmlFor="a-paste-url">LinkedIn link (optional)</label><input id="a-paste-url" inputMode="url" value={url} aria-invalid={Boolean(error)} onChange={(event) => setUrl(event.target.value)} /></div>
            </div>
          </>
        )}
        {error ? <p className={s.error} role="alert">{error}</p> : null}
        <p className={s.hint} role="status" hidden={!added || full}>{added}</p>
        <div className={s.formActions}>
          {full ? null : <button type="submit" className="mq-primary-button" disabled={!text.trim() || !date}>Add post</button>}
          <button type="button" className="mq-secondary-button" onClick={onClose}>Done</button>
        </div>
      </form>
    </section>
  );
}

/* One series -------------------------------------------------------------- */

function AddExisting({ store, series, onAdd, onClose }: { store: SeriesStore; series: Series; onAdd: (artifact: Artifact) => void; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const nameOf = (id?: string) => store.series.find((x) => x.id === id)?.name;
  const rows = store.artifacts.filter((a) => a.seriesId !== series.id && matches(query, a.title)).sort((a, b) => Number(Boolean(a.seriesId)) - Number(Boolean(b.seriesId)));
  return (
    <Dialog titleId="a-add" onClose={onClose}>
      <h2 id="a-add">Add to {series.name}</h2>
      <p className="mq-feedback-intro">Published artifacts get a memory entry. Ones already in another series move here.</p>
      <div className={s.picker}>
        <SearchBox label="Search artifacts" value={query} onChange={setQuery} />
        <ul className={s.list}>
          {rows.map((artifact) => (
            <li key={artifact.id} className={`${s.row} ${s.artifactRow}`}>
              <TypeIcon type={artifact.type} />
              <span className={s.two}>
                <span className={s.title}>{artifact.title}</span>
                <span className={s.preview}>{artifact.seriesId ? `In ${nameOf(artifact.seriesId)}` : artifact.date ? `${artifact.state === "published" ? "Published" : "Scheduled"} ${formatDate(artifact.date)}` : "Draft"}</span>
              </span>
              <button type="button" className="mq-secondary-button mq-button-small" aria-label={`${artifact.seriesId ? "Move" : "Add"} ${artifact.title}`} onClick={() => onAdd(artifact)}>{artifact.seriesId ? "Move here" : "Add"}</button>
            </li>
          ))}
        </ul>
        {rows.length ? null : <p className="mq-empty">{query ? `No artifacts match "${query}".` : "Every artifact is already in this series."}</p>}
      </div>
    </Dialog>
  );
}

function Details({ store, series, onDelete }: { store: SeriesStore; series: Series; onDelete: () => void }) {
  const [edit, setEdit] = useState<{ name: string; brief: string } | null>(null);
  const { read, unwritten, scheduled } = store.reads(series.id);
  const start = () => setEdit({ name: series.name, brief: series.brief });
  return (
    <aside className={`mq-card ${s.side}`} aria-label="Series details">
      <section>
        {edit ? (
          <form className={s.form} onSubmit={(event) => { event.preventDefault(); store.updateSeries(series.id, { name: edit.name.trim(), brief: edit.brief.trim() }); setEdit(null); }}>
            <TextField id="a-name" label="Name" value={edit.name} max={LIMITS.name} onChange={(name) => setEdit({ ...edit, name })} />
            <BriefField id="a-brief" value={edit.brief} onChange={(brief) => setEdit({ ...edit, brief })} />
            <div className={s.formActions}>
              <button type="submit" className="mq-primary-button mq-button-small" disabled={!edit.name.trim()}>Save</button>
              <button type="button" className="mq-secondary-button mq-button-small" onClick={() => setEdit(null)}>Cancel</button>
            </div>
          </form>
        ) : (
          <>
            <div className={s.sideHead}><h2>Brief</h2><button type="button" className="mq-chip-button" aria-label="Edit name and brief" onClick={start}>{series.brief ? "Edit" : "Add brief"}</button></div>
            {series.brief ? <p className={s.brief}>{series.brief}</p> : <p className={s.hint}>Tell Mark who this series is for and what it covers.</p>}
          </>
        )}
      </section>
      <section>
        <div className={s.sideHead}><h2>What Mark reads</h2></div>
        <dl className={s.reads}>
          <div><dt>Brief</dt><dd>{series.brief ? "Yes" : "None"}</dd></div>
          <div><dt>Published posts</dt><dd>{read}</dd></div>
          {unwritten ? <div><dt>Skipped, unwritten</dt><dd>{unwritten}</dd></div> : null}
          {scheduled ? <div><dt>Scheduled, not read yet</dt><dd>{scheduled}</dd></div> : null}
        </dl>
        <p className={s.hint}>Mark reads the newest {LIMITS.entriesRead} entries.</p>
      </section>
      <section><button type="button" className={s.danger} onClick={onDelete}>Delete series</button></section>
    </aside>
  );
}

function SeriesPage({ store, series, tab, onTab, onNew, setArtifactSeries, ask, onDeleted, notify, drafts, setDraft }: {
  store: SeriesStore; series: Series; tab: Tab; onTab: (tab: Tab) => void; onNew: () => void;
  setArtifactSeries: (artifact: Artifact, target?: string) => void; ask: (confirm: Confirm) => void; onDeleted: () => void; notify: (text: string) => void;
  drafts: Record<string, Draft | undefined>; setDraft: (id: string, draft?: Draft) => void;
}) {
  const narrow = useMediaQuery("(max-width: 1020px)");
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("all");
  const [pasting, setPasting] = useState(false);
  const [adding, setAdding] = useState(false);
  const entries = store.entriesOf(series.id).reverse();
  const artifacts = store.artifactsOf(series.id).sort((a, b) => (b.date ?? "9999").localeCompare(a.date ?? "9999"));
  const shown = tab === "details" && !narrow ? "memory" : tab;
  const rows = entries.filter((e) => entryKinds.find((k) => k.value === kind)!.test(e) && matches(query, e.title, e.said, e.told));
  // Newest first, so everything after the 50th written entry goes unread.
  const firstUnread = entries.filter((e) => e.status === "written")[LIMITS.entriesRead];

  const deleteSeries = () => {
    const goes = [series.brief ? "the brief" : "", entries.length ? count(entries.length, "memory entry", "memory entries") : ""].filter(Boolean).join(" and ");
    ask({
      title: `Delete ${series.name}?`, body: `${goes ? `This deletes ${goes}, and can't be undone.` : "This can't be undone."} Your posts and artifacts stay.`,
      keep: "Keep series", action: "Delete series", run: () => { store.deleteSeries(series.id); onDeleted(); },
    });
  };
  const deleteEntry = (entry: Entry) => ask({
    title: `Delete the entry for "${entry.title}"?`, body: "Mark will no longer know what this post said, and the entry can't be generated again. The post itself stays.",
    keep: "Keep entry", action: "Delete entry", run: () => { store.deleteEntry(entry.id); notify("Entry deleted."); },
  });

  return (
    <div className={`${s.page} ${narrow ? s.pageNarrow : ""}`}>
      <div>
        <h1 className="sr-only">{series.name}</h1>
        <div className={s.toolbar}>
          <Segments label="Series view" className={s.seriesTabs} value={shown} onChange={onTab}
            items={[["memory", `Memory ${entries.length}`], ["artifacts", `Artifacts ${artifacts.length}`], ...(narrow ? [["details", "Details"] as [Tab, string]] : [])]} />
          <div className={s.actions}>
            {shown === "memory" && entries.length && !pasting ? <button type="button" className="mq-secondary-button" onClick={() => setPasting(true)}>Paste a post</button> : null}
            {shown === "artifacts" ? <button type="button" className="mq-secondary-button" onClick={() => setAdding(true)}>Add existing</button> : null}
            <button type="button" className="mq-primary-button" onClick={onNew}><Plus size={15} /> New artifact</button>
          </div>
        </div>

        {shown === "memory" ? (
          <>
            {pasting ? (
              <PasteForm used={entries.filter((e) => !e.artifactId).length} onClose={() => setPasting(false)} onAdd={(text, date, url) => store.pastePost(series.id, text, date, url)} />
            ) : null}
            {entries.length ? (
              <div className={`mq-card ${s.card}`}>
                <div className={s.filters}>
                  <SearchBox label="Search memory" placeholder="Search" value={query} onChange={setQuery} />
                  <MarquillSelect value={kind} onChange={setKind} ariaLabel="Show entries" options={entryKinds.map((k) => ({ value: k.value, label: k.value === "all" ? k.label : `${k.label} (${entries.filter(k.test).length})` }))} />
                </div>
                <ul className={s.list}>
                  {rows.map((entry) => {
                    const artifact = store.artifacts.find((a) => a.id === entry.artifactId);
                    const row = (
                      <EntryRow key={entry.id} entry={entry} draft={drafts[entry.id]} onDraft={(draft) => setDraft(entry.id, draft)}
                        onSave={(draft) => { store.updateEntry(entry.id, { said: draft.said.trim(), told: draft.told.trim() }); setDraft(entry.id); }}
                        onDelete={() => deleteEntry(entry)}
                        move={artifact ? <MoveSelect store={store} title={entry.title} seriesId={series.id} onMove={(target) => setArtifactSeries(artifact, target === OUT ? undefined : target)} /> : null} />
                    );
                    return entry === firstUnread ? [<li key="cutoff" className={s.cutoff}>Mark doesn&apos;t read the entries below. He reads the newest {LIMITS.entriesRead}.</li>, row] : row;
                  })}
                </ul>
                {rows.length ? null : <p className="mq-empty">No entries match. <button type="button" className="mq-ghost-button underline" onClick={() => { setQuery(""); setKind("all"); }}>Show all</button></p>}
              </div>
            ) : pasting ? null : (
              <div className={`mq-card ${s.empty}`}>
                <h2>Nothing to remember yet</h2>
                <p>Each post in this series leaves an entry here once it&apos;s published. If the story already started on LinkedIn, paste those posts so Mark can continue it.</p>
                <button type="button" className="mq-secondary-button" onClick={() => setPasting(true)}>Paste a post</button>
              </div>
            )}
          </>
        ) : null}

        {shown === "artifacts" ? (
          <div className={`mq-card ${s.card}`}>
            {artifacts.length ? (
              <ul className={s.list}>
                {artifacts.map((artifact) => (
                  <li key={artifact.id} className={`${s.row} ${s.artifactRow}`}>
                    <TypeIcon type={artifact.type} />
                    <span className={s.title}>{artifact.title}</span>
                    <ArtifactState artifact={artifact} extra={artifact.state === "published" && !entries.some((e) => e.artifactId === artifact.id) ? <span className={s.tag}>Entry deleted</span> : null} />
                    <span className={s.control}><MoveSelect store={store} title={artifact.title} seriesId={series.id} onMove={(target) => setArtifactSeries(artifact, target === OUT ? undefined : target)} /></span>
                  </li>
                ))}
              </ul>
            ) : (
              <div className={s.empty}><h2>No artifacts in this series</h2><p>Make a new one, or add one you already have.</p></div>
            )}
          </div>
        ) : null}

        {narrow && shown === "details" ? <Details store={store} series={series} onDelete={deleteSeries} /> : null}
      </div>
      {narrow ? null : <Details store={store} series={series} onDelete={deleteSeries} />}
      {adding ? <AddExisting store={store} series={series} onClose={() => setAdding(false)} onAdd={(artifact) => setArtifactSeries(artifact, series.id)} /> : null}
    </div>
  );
}

/* Artifacts and the Studio ------------------------------------------------ */

function ArtifactList({ store, setArtifactSeries, onNew }: { store: SeriesStore; setArtifactSeries: (artifact: Artifact, target?: string) => void; onNew: () => void }) {
  const [query, setQuery] = useState("");
  const rows = store.artifacts.filter((a) => matches(query, a.title));
  return (
    <>
      <div className={s.toolbar}>
        <SearchBox label="Search artifacts" value={query} onChange={setQuery} />
        <div className={s.actions}><button type="button" className="mq-primary-button" onClick={onNew}><Plus size={15} /> New artifact</button></div>
      </div>
      <div className={`mq-card ${s.card}`}>
        <ul className={s.list}>
          {rows.map((artifact) => (
            <li key={artifact.id} className={`${s.row} ${s.artifactRow} ${s.library}`}>
              <TypeIcon type={artifact.type} />
              <span className={s.title}>{artifact.title}</span>
              <ArtifactState artifact={artifact} />
              <span className={s.control}>
                <MarquillSelect value={artifact.seriesId ?? OUT} ariaLabel={`Series for ${artifact.title}`} onChange={(value) => setArtifactSeries(artifact, value === OUT ? undefined : value)}
                  options={[{ value: OUT, label: "No series" }, ...store.series.map((x) => ({ value: x.id, label: x.name }))]} />
              </span>
            </li>
          ))}
        </ul>
        {rows.length ? null : <p className="mq-empty">No artifacts match &quot;{query}&quot;.</p>}
      </div>
    </>
  );
}

function willRead(store: SeriesStore, series: Series) {
  const { read, unwritten, scheduled } = store.reads(series.id);
  const posts = read ? (read === LIMITS.entriesRead ? `the newest ${read} published posts` : count(read, "published post")) : "";
  const parts = [series.brief ? "the brief" : "", posts].filter(Boolean).join(" and ");
  return [
    parts ? `Mark will read ${parts}.` : "Mark has nothing to read in this series yet.",
    parts && !read ? "It has no published posts to read yet." : "",
    unwritten ? `${count(unwritten, "unwritten entry", "unwritten entries")} will be skipped.` : "",
    scheduled ? `${count(scheduled, "scheduled post")} ${scheduled === 1 ? "isn't" : "aren't"} included yet.` : "",
  ].filter(Boolean).join(" ");
}

function Studio({ store, initialSeriesId, onOpen, onCreated }: {
  store: SeriesStore; initialSeriesId: string; onOpen: (id: string) => void; onCreated: (seriesId: string) => void;
}) {
  const [seriesId, setSeriesId] = useState(initialSeriesId);
  const [type, setType] = useState<ArtifactType>();
  const [prompt, setPrompt] = useState("");
  const [research, setResearch] = useState(false);
  const [style, setStyle] = useState<string>(StylePreset.PROFESSIONAL);
  const promptRef = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const field = promptRef.current;
    if (!field) return;
    field.style.height = "auto";
    field.style.height = `${field.scrollHeight}px`;
  }, [prompt]);
  const series = store.series.find((x) => x.id === seriesId);
  const ready = Boolean(type && prompt.trim());
  const SelectedIcon = type ? types[type].Icon : null;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!type || !prompt.trim()) return;
    store.generate(seriesId || undefined, type, prompt);
    onCreated(seriesId);
  }
  return (
    <section className="mq-artifact-studio" aria-labelledby="a-studio-title">
      <div className="mq-artifact-studio-hero">
        <span className="mq-artifact-studio-spacer mq-artifact-studio-spacer-top" aria-hidden="true" />
        <MarquillLockup size={28} theme="auto" className="mq-artifact-studio-logo" />
        <div className="mq-artifact-studio-heading"><span className="mq-eyebrow">The Artifact Studio</span><h1 id="a-studio-title">What will we make today?</h1></div>
        <span className="mq-artifact-studio-spacer mq-artifact-studio-spacer-bottom" aria-hidden="true" />
        <form className={`mq-artifact-studio-form ${s.studioForm}`} onSubmit={submit}>
          <div className="mq-artifact-prompt-card">
            <label htmlFor="a-prompt" className="sr-only">Describe the artifact you want to create</label>
            <textarea id="a-prompt" ref={promptRef} value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="Ask Mark to create something worth sharing..." maxLength={2000} rows={1} aria-describedby="a-will-read" />
            <div className={`mq-artifact-prompt-footer ${s.studioFooter}`}>
              <div className="mq-artifact-prompt-modes">
                <button type="button" role="switch" aria-checked={research} aria-label="Research" className={`mq-artifact-research-toggle${research ? " is-active" : ""}`} onClick={() => setResearch(!research)}>
                  <span className="mq-artifact-switch" aria-hidden="true"><i /></span><Orbit size={14} aria-hidden="true" /><span className="mq-artifact-research-label">Research</span>
                </button>
                {type && SelectedIcon ? (
                  <button type="button" className="mq-artifact-type-selection" onClick={() => setType(undefined)} aria-label={`Cancel ${types[type].label} selection`}>
                    <span className="mq-artifact-selection-icon" aria-hidden="true"><SelectedIcon className="mq-artifact-selection-type-icon" size={16} /><X className="mq-artifact-selection-cancel-icon" size={14} /></span>
                    <strong>{types[type].label}</strong>
                  </button>
                ) : null}
              </div>
              <div className="mq-artifact-prompt-controls">
                <label className={`mq-artifact-studio-select ${s.seriesPick}`}>
                  <BookOpen size={14} />
                  <MarquillSelect value={seriesId} onChange={setSeriesId} ariaLabel="Series" options={[{ value: "", label: "No series" }, ...store.series.map((x) => ({ value: x.id, label: x.name }))]} />
                </label>
                {type === "POST" ? (
                  <label className="mq-artifact-studio-select"><PenLine size={14} /><MarquillSelect value={style} onChange={setStyle} options={styleOptions} ariaLabel="Writing style" /></label>
                ) : null}
                <button type="submit" className={`mq-artifact-submit${ready ? " is-ready" : ""}`} disabled={!ready} aria-label="Create artifact" title={ready ? "Create artifact" : "Choose a format and describe your idea"}><ArrowUp size={18} /></button>
              </div>
            </div>
          </div>
          <p id="a-will-read" className={s.willRead} aria-live="polite">
            {series ? <>{willRead(store, series)} <button type="button" onClick={() => onOpen(series.id)}>View memory</button></> : "Not in a series, so Mark won't read any earlier posts."}
          </p>
          {type ? null : (
            <fieldset className={`mq-artifact-type-options ${s.typeOptions}`}>
              <legend className="sr-only">Choose one artifact type</legend>
              {typeKeys.map((key) => {
                const { Icon, label, description } = types[key];
                return <button key={key} type="button" onClick={() => setType(key)}><Icon size={16} /><span><strong>{label}</strong><small>{description}</small></span></button>;
              })}
            </fieldset>
          )}
        </form>
      </div>
    </section>
  );
}

/* Variant ----------------------------------------------------------------- */

export default function VariantA({ store }: { store: SeriesStore }) {
  const [view, setView] = useState<View>({ page: "index" });
  const [creating, setCreating] = useState(false);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Unsaved entry edits survive leaving the page.
  const [drafts, setDrafts] = useState<Record<string, Draft | undefined>>({});
  const series = view.page === "series" ? store.series.find((x) => x.id === view.id) : undefined;

  const go = (next: View, message: string | null = null) => { setView(next); setNotice(message); window.scrollTo(0, 0); };
  const open = (id: string, tab: Tab = "memory", message: string | null = null) => go({ page: "series", id, tab }, message);
  const startCreating = () => (store.series.length >= LIMITS.series ? setNotice(capMessage) : setCreating(true));

  /** The shell's own links, kept inside the prototype. */
  function onShellLink(event: MouseEvent) {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    const href = (event.target as Element).closest("a")?.getAttribute("href");
    if (!href) return;
    if (href === "/artifacts") go({ page: "artifacts" });
    else if (href === "/artifacts/new") go({ page: "studio", seriesId: series?.id ?? "" });
    else if (href === "/series") go({ page: "index" });
    else if (href.startsWith("/series/")) open(href.slice(8));
    else return;
    event.preventDefault();
  }

  /** Put in, move or take out. Taking out deletes the entry, so it asks first. */
  function setArtifactSeries(artifact: Artifact, target?: string) {
    const from = store.series.find((x) => x.id === artifact.seriesId)?.name;
    const to = store.series.find((x) => x.id === target)?.name;
    const run = () => {
      store.setArtifactSeries(artifact.id, target);
      setNotice(to ? `${from ? "Moved" : "Added"} "${artifact.title}" to ${to}.` : `Took "${artifact.title}" out of ${from}.`);
    };
    if (target || !store.entries.some((e) => e.artifactId === artifact.id)) return run();
    setConfirm({
      title: `Take "${artifact.title}" out of ${from}?`, body: "This deletes its memory entry, including anything you edited. The artifact and its post stay.",
      keep: "Keep in series", action: "Take out", run,
    });
  }

  const back = view.page === "series" ? { href: "/series", label: "All series" }
    : view.page === "studio" && view.seriesId ? { href: `/series/${view.seriesId}`, label: "Back to series" } : undefined;
  const inSection = view.page === "index" || view.page === "series";
  const title = view.page === "studio" ? "Artifact Studio" : view.page === "artifacts" ? "Artifacts" : series?.name ?? "Series";

  return (
    <div className="contents" onClickCapture={onShellLink}>
      <RedesignShell {...shellProps} active="artifacts" title={title} topbar={{ back }}
        prototypeNav={{ label: "Series", icon: <BookOpen size={18} />, isActive: inSection, onClick: () => go({ page: "index" }) }}>
        {view.page === "index" || view.page === "artifacts" ? (
          <>
            <h1 className="mq-h1-dup">{title}</h1>
            <Segments label="Library" className={s.phoneSwitch} value={view.page} onChange={(page) => go({ page })} items={[["artifacts", "Artifacts"], ["index", "Series"]]} />
          </>
        ) : null}
        {notice ? <div className={`mq-alert ${s.notice}`} role="status"><span>{notice}</span><button type="button" aria-label="Dismiss" onClick={() => setNotice(null)}><X size={14} /></button></div> : null}

        {view.page === "index" ? <SeriesIndex store={store} onOpen={open} onCreate={startCreating} /> : null}
        {view.page === "artifacts" ? <ArtifactList store={store} setArtifactSeries={setArtifactSeries} onNew={() => go({ page: "studio", seriesId: "" })} /> : null}
        {view.page === "series" && series ? (
          <SeriesPage key={series.id} store={store} series={series} tab={view.tab} onTab={(tab) => { setView({ ...view, tab }); setNotice(null); }} onNew={() => go({ page: "studio", seriesId: series.id })}
            setArtifactSeries={setArtifactSeries} ask={setConfirm} notify={setNotice} drafts={drafts} setDraft={(id, draft) => setDrafts((current) => ({ ...current, [id]: draft }))}
            onDeleted={() => go({ page: "index" }, `Deleted ${series.name}.`)} />
        ) : null}
        {view.page === "studio" ? (
          <Studio store={store} initialSeriesId={view.seriesId} onOpen={open}
            onCreated={(id) => (id ? open(id, "artifacts", "Draft created. It joins memory once it's published.") : go({ page: "artifacts" }, "Draft created."))} />
        ) : null}

        {creating ? <CreateDialog onClose={() => setCreating(false)} onCreate={(name, brief) => {
          const id = store.createSeries(name, brief);
          setCreating(false);
          if (id) open(id); else setNotice(capMessage);
        }} /> : null}
        {confirm ? <ConfirmDialog confirm={confirm} onClose={() => setConfirm(null)} /> : null}
      </RedesignShell>
    </div>
  );
}
