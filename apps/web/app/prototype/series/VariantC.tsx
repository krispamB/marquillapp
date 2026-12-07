"use client";
// PROTOTYPE (#302), variant C: a Series is one page you read top to bottom and add to at the end.
import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { AlertTriangle, ArrowLeft, ArrowRight, ArrowUp, BookOpen, ChevronsUpDown, ExternalLink, MoreHorizontal, PenLine, Plus, Trash2, Undo2, X } from "lucide-react";
import MarquillMark from "../../../components/brand/MarquillMark";
import MarquillSelect from "../../../components/ui/MarquillSelect";
import { artifactTypeIcons, artifactTypeLabels } from "../../redesign/artifactPresentation";
import RedesignShell from "../../redesign/Shell";
import { shellProps } from "./shellProps";
import { formatDate, LIMITS, TODAY, type Artifact, type ArtifactType, type Entry, type Series, type SeriesStore } from "./store";
import css from "./VariantC.module.css";

type View = { kind: "story"; id: string } | { kind: "new" } | { kind: "library" };
type Confirm = { title: string; body: string; keep: string; action: string; run: () => void };
type Notice = { text: string; action?: string; run?: () => void };
type Tools = { store: SeriesStore; go: (view: View) => void; ask: (confirm: Confirm) => void; tell: (notice: Notice) => void };

/** Posts shown when a Series opens, and how many each unfold adds. */
const RECENT = 4;
const UNFOLD = 10;
const BRIEF_HINT = "Say who the Series is for and what it covers. Mark reads this for every post, so a distinctive phrase here tends to turn up in all of them.";
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const types = (["POST", "POLL", "DOCUMENT"] as const).map((value) => {
  const Icon = artifactTypeIcons[value];
  return { value, label: artifactTypeLabels[value], icon: <Icon size={14} /> };
});

/** Taking an Artifact out deletes its entry, so it asks first when there is one. */
function takeOut({ store, ask, tell }: Tools, artifact: Artifact) {
  const from = store.series.find((s) => s.id === artifact.seriesId);
  const run = () => {
    store.setArtifactSeries(artifact.id, undefined);
    tell({ text: `"${artifact.title}" is out of ${from?.name}. It's still in Artifacts.` });
  };
  if (!store.entries.some((e) => e.artifactId === artifact.id)) return run();
  ask({
    title: `Take "${artifact.title}" out of ${from?.name}?`,
    body: "This deletes its memory entry, including anything you edited. The artifact and its LinkedIn post stay.",
    keep: "Keep it here", action: "Take it out", run,
  });
}

function move({ store, go, tell }: Tools, artifact: Artifact, seriesId: string) {
  store.setArtifactSeries(artifact.id, seriesId);
  tell({
    text: `"${artifact.title}" is now in ${store.series.find((s) => s.id === seriesId)?.name}.`,
    action: "Open", run: () => go({ kind: "story", id: seriesId }),
  });
}

/** Whether an element is on screen below the top bar. */
function useOnScreen(ref: RefObject<HTMLElement | null>, onChange: (visible: boolean) => void) {
  const report = useRef(onChange);
  useEffect(() => { report.current = onChange; });
  useEffect(() => {
    if (!ref.current) return;
    const observer = new IntersectionObserver(([entry]) => report.current(entry.isIntersecting), { rootMargin: "-48px 0px 0px 0px" });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ref]);
}

/** Text written straight onto the page: grows with its content and shows a counter. */
function PageText({ label, value, onChange, max, placeholder, className = "", autoFocus, fieldRef, onKeyDown }: {
  label: string; value: string; onChange: (value: string) => void; max: number; placeholder?: string; className?: string;
  autoFocus?: boolean; fieldRef?: RefObject<HTMLTextAreaElement | null>; onKeyDown?: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
}) {
  const own = useRef<HTMLTextAreaElement>(null);
  const ref = fieldRef ?? own;
  const id = useId();
  useLayoutEffect(() => {
    const field = ref.current;
    if (!field) return;
    field.style.height = "auto";
    field.style.height = `${field.scrollHeight}px`;
  }, [ref, value]);
  useEffect(() => {
    if (!autoFocus) return;
    ref.current?.focus({ preventScroll: true });
    ref.current?.setSelectionRange(ref.current.value.length, ref.current.value.length);
  }, [autoFocus, ref]);
  return (
    <div className={css.pageText}>
      <div className={css.fieldHead}>
        <label htmlFor={id}>{label}</label>
        <span id={`${id}-count`}>{value.length.toLocaleString("en-GB")} / {max.toLocaleString("en-GB")}</span>
      </div>
      <textarea
        id={id} ref={ref} rows={1} className={className} value={value} maxLength={max} placeholder={placeholder}
        aria-describedby={`${id}-count`} onChange={(event) => onChange(event.target.value)} onKeyDown={onKeyDown}
      />
    </div>
  );
}

/** Wraps in-place editors: Escape cancels, Ctrl or Cmd + Enter saves. */
function EditForm({ onSave, onCancel, saveLabel = "Save", canSave = true, hint, children }: {
  onSave: () => void; onCancel: () => void; saveLabel?: string; canSave?: boolean; hint?: string; children: ReactNode;
}) {
  return (
    <form
      className={css.editForm}
      onSubmit={(event) => { event.preventDefault(); if (canSave) onSave(); }}
      onKeyDown={(event) => {
        if (event.key === "Escape") onCancel();
        if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); if (canSave) onSave(); }
      }}
    >
      {children}
      {hint ? <p className={css.hint}>{hint}</p> : null}
      <div className={css.actions}>
        <button type="submit" className="mq-primary-button" disabled={!canSave}>{saveLabel}</button>
        <button type="button" className={css.quiet} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

type MenuItem = { label: string; icon: ReactNode; danger?: boolean; run: () => void };
function Menu({ label, items }: { label: string; items: MenuItem[] }) {
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const isOpen = position !== null;

  useEffect(() => {
    if (!isOpen) return;
    const options = () => Array.from(root.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? []);
    options()[0]?.focus({ preventScroll: true });
    const close = () => setPosition(null);
    const onPointer = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) close(); };
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape" || event.key === "Tab") { close(); trigger.current?.focus(); }
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      event.preventDefault();
      const all = options();
      const step = event.key === "ArrowDown" ? 1 : -1;
      all[(all.indexOf(document.activeElement as HTMLElement) + step + all.length) % all.length]?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", close, true);
    };
  }, [isOpen]);

  function toggle() {
    const rect = trigger.current?.getBoundingClientRect();
    if (isOpen || !rect) return setPosition(null);
    const height = items.length * 36 + 12;
    setPosition({
      top: rect.bottom + 4 + height > window.innerHeight ? rect.top - 4 - height : rect.bottom + 4,
      left: Math.max(8, rect.right - 220),
    });
  }

  return (
    <div ref={root} className={css.menu}>
      <button ref={trigger} type="button" className="mq-icon-button" aria-label={label} aria-haspopup="menu" aria-expanded={isOpen} onClick={toggle}>
        <MoreHorizontal size={16} />
      </button>
      {position ? (
        <div role="menu" aria-label={label} className={`mq-post-row-menu-list ${css.menuList}`} style={position}>
          {items.map((item) => (
            <button key={item.label} type="button" role="menuitem" className={item.danger ? "is-danger" : ""} onClick={() => { trigger.current?.focus({ preventScroll: true }); setPosition(null); item.run(); }}>
              {item.icon} {item.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function ConfirmDialog({ confirm, onClose }: { confirm: Confirm; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref} role="dialog" className={`mq-feedback-backdrop ${css.dialog}`} aria-labelledby="series-confirm-title"
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onMouseDown={(event) => { if (event.currentTarget === event.target) onClose(); }}
    >
      <section className="mq-feedback-modal mq-delete-modal">
        <div className="mq-feedback-result">
          <span className="mq-feedback-result-icon is-error"><AlertTriangle size={24} /></span>
          <h2 id="series-confirm-title" className={css.wrap}>{confirm.title}</h2>
          <p>{confirm.body}</p>
          <div className="mq-delete-actions">
            <button type="button" className="mq-secondary-button" onClick={onClose}>{confirm.keep}</button>
            <button type="button" className="mq-delete-button" onClick={() => { onClose(); confirm.run(); }}>{confirm.action}</button>
          </div>
        </div>
      </section>
    </dialog>
  );
}

function SeriesSwitcher({ store, id, go, className }: Pick<Tools, "store" | "go"> & { id: string; className: string }) {
  return (
    <MarquillSelect
      className={className} value={id} ariaLabel="Series" dropdownHeader="Your Series"
      options={[...store.series.map((s) => ({ value: s.id, label: s.name })), { value: "new", label: "New Series", icon: <Plus size={14} /> }]}
      onChange={(value) => go(value === "new" ? { kind: "new" } : { kind: "story", id: value })}
    />
  );
}

/** One post in the story: a published entry, or an Artifact that has left no entry. */
function Passage({ tools, entry, artifact }: { tools: Tools; entry?: Entry; artifact?: Artifact }) {
  const { store, ask } = tools;
  const [draft, setDraft] = useState<{ said: string; told: string; focus: "said" | "told" } | null>(null);
  const [moving, setMoving] = useState(false);
  const root = useRef<HTMLElement>(null);
  const { title, type } = (entry ?? artifact)!;
  const unwritten = entry?.status === "unwritten";
  const upcoming = artifact && artifact.state !== "published";
  const others = store.series.filter((s) => s.id !== artifact?.seriesId);

  const edit = (focus: "said" | "told") => setDraft({ said: entry!.said, told: entry!.told, focus });
  const stopEditing = () => {
    setDraft(null);
    requestAnimationFrame(() => root.current?.querySelector<HTMLElement>("[data-text]")?.focus({ preventScroll: true }));
  };
  const items: MenuItem[] = [];
  if (artifact) {
    if (others.length) items.push({ label: "Move to another Series", icon: <ArrowRight size={14} />, run: () => setMoving(true) });
    items.push({ label: "Take out of this Series", icon: <Undo2 size={14} />, run: () => takeOut(tools, artifact) });
  }
  if (entry) {
    const stays = artifact
      ? "The post stays in this Series, but Mark won't know about it when he writes the next one."
      : entry.artifactId ? "The post stays on LinkedIn." : "The original post stays where you published it.";
    items.push({
      label: "Delete memory entry", icon: <Trash2 size={14} />, danger: true,
      run: () => ask({
        title: `Delete the memory of "${title}"?`, body: `It can't be written again. ${stays}`,
        keep: "Keep entry", action: "Delete entry", run: () => store.deleteEntry(entry.id),
      }),
    });
  }

  return (
    <article ref={root} id={entry?.id ?? artifact?.id} tabIndex={-1} className={`${css.passage} ${upcoming ? css.upcoming : ""} ${!entry || unwritten ? css.hollow : ""}`}>
      <header className={css.passageHead}>
        <p className={css.meta}>
          <span>{entry ? formatDate(entry.publishedOn) : upcoming ? (artifact.date ? `Scheduled for ${formatDate(artifact.date)}` : "Draft") : formatDate(artifact!.date!)}</span>
          <span>{artifactTypeLabels[type]}</span>
          {entry?.publications.map((p) => (
            <a key={p.account} href={p.url} target="_blank" rel="noreferrer" aria-label={`Open on LinkedIn, published by ${p.account} on ${formatDate(p.date)}`}>
              {p.account}{p.date === entry.publishedOn ? "" : `, ${formatDate(p.date)}`} <ExternalLink size={11} />
            </a>
          ))}
          {entry?.pastedUrl ? <a href={entry.pastedUrl} target="_blank" rel="noreferrer">LinkedIn <ExternalLink size={11} /></a> : null}
          {entry && !entry.artifactId ? <span className={css.mark}>Added by hand</span> : null}
          {entry?.artifactDeleted ? <span className={css.mark}>Artifact deleted</span> : null}
          {unwritten ? <span className={css.warn}>Not written yet</span> : null}
          {!entry && !upcoming ? <span className={css.mark}>Entry deleted</span> : null}
        </p>
        <Menu label={`Actions for ${title}`} items={items} />
      </header>
      <h2>{title}</h2>

      {draft && entry ? (
        <EditForm
          onCancel={stopEditing}
          // Text in "How it was told" alone would be lost: an entry without "What it said" counts as unwritten.
          canSave={Boolean(draft.said.trim())}
          onSave={() => { store.updateEntry(entry.id, { said: draft.said.trim(), told: draft.told.trim() }); stopEditing(); }}
        >
          <PageText label="What it said" value={draft.said} max={LIMITS.said} autoFocus={draft.focus === "said"} placeholder="The points it made and anything it promised." onChange={(said) => setDraft({ ...draft, said })} />
          <PageText label="How it was told" value={draft.told} max={LIMITS.told} autoFocus={draft.focus === "told"} placeholder="How it opened, how it was shaped and how it ended." className={css.toldText} onChange={(told) => setDraft({ ...draft, told })} />
        </EditForm>
      ) : entry && unwritten ? (
        <button type="button" data-text className={`${css.text} ${css.blank}`} onClick={() => edit("said")}>
          Mark skips this post until it has text. Click to write what it said.
        </button>
      ) : entry ? (
        <>
          <button type="button" data-text className={css.text} title="Click to edit" onClick={() => edit("said")}>
            <span className="mq-sr-only">Edit what it said: </span>{entry.said}
          </button>
          <button type="button" className={`${css.text} ${css.told}`} title="Click to edit" onClick={() => edit("told")}>
            <span className="mq-sr-only">Edit how it was told: </span>{entry.told || "Add how it was told."}
          </button>
        </>
      ) : upcoming ? null : <p className={css.told}>Mark doesn&apos;t read this post.</p>}

      {moving && artifact ? (
        <div className={css.inlineRow}>
          <MarquillSelect value="" placeholder="Move to" ariaLabel={`Move ${title} to`} options={others.map((s) => ({ value: s.id, label: s.name }))} onChange={(id) => move(tools, artifact, id)} />
          <button type="button" className={css.quiet} onClick={() => setMoving(false)}>Cancel</button>
        </div>
      ) : null}
    </article>
  );
}

function Opening({ tools, series, titleRef }: { tools: Tools; series: Series; titleRef: RefObject<HTMLElement | null> }) {
  const { store, go, ask } = tools;
  const [name, setName] = useState<string | null>(null);
  const [brief, setBrief] = useState<string | null>(null);
  const briefButton = useRef<HTMLButtonElement>(null);
  const entryCount = store.entriesOf(series.id).length;
  const stopBrief = () => { setBrief(null); requestAnimationFrame(() => briefButton.current?.focus({ preventScroll: true })); };
  const remove = () => ask({
    title: `Delete "${series.name}"?`,
    body: `This deletes ${[series.brief && "the brief", entryCount && plural(entryCount, "memory entry", "memory entries")].filter(Boolean).join(" and ") || "the Series"}. Your posts and artifacts stay.`,
    keep: "Keep Series", action: "Delete Series",
    run: () => {
      const next = store.series.find((s) => s.id !== series.id);
      store.deleteSeries(series.id);
      go(next ? { kind: "story", id: next.id } : { kind: "library" });
      tools.tell({ text: `"${series.name}" is deleted.` });
    },
  });

  return (
    <header ref={titleRef} className={css.opening}>
      {name === null ? (
        <div className={css.titleRow}>
          <h1><SeriesSwitcher store={store} go={go} id={series.id} className={css.title} /></h1>
          <Menu label="Series actions" items={[
            { label: "Rename", icon: <PenLine size={14} />, run: () => setName(series.name) },
            { label: "Delete Series", icon: <Trash2 size={14} />, danger: true, run: remove },
          ]} />
        </div>
      ) : (
        <EditForm canSave={Boolean(name.trim())} onCancel={() => setName(null)} onSave={() => { store.updateSeries(series.id, { name: name.trim() }); setName(null); }}>
          <PageText label="Name" value={name} max={LIMITS.name} autoFocus className={css.titleText} onChange={(value) => setName(value.replace(/\n/g, " "))} />
        </EditForm>
      )}
      {brief === null ? (
        <button ref={briefButton} type="button" className={`${css.text} ${css.brief} ${series.brief ? "" : css.blank}`} title="Click to edit" onClick={() => setBrief(series.brief)}>
          {series.brief ? <span className="mq-sr-only">Edit the brief: </span> : null}
          {series.brief || "Add a brief: who this Series is for and what it covers."}
        </button>
      ) : (
        <EditForm hint={BRIEF_HINT} onCancel={stopBrief} onSave={() => { store.updateSeries(series.id, { brief: brief.trim() }); stopBrief(); }}>
          <PageText label="Brief" value={brief} max={LIMITS.brief} autoFocus onChange={setBrief} />
        </EditForm>
      )}
    </header>
  );
}

function Composer({ tools, series }: { tools: Tools; series: Series }) {
  const { store, go, tell } = tools;
  const [target, setTarget] = useState(series.id);
  const [type, setType] = useState<ArtifactType>("POST");
  const [prompt, setPrompt] = useState("");
  const [status, setStatus] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const into = store.series.find((s) => s.id === target);
  useLayoutEffect(() => {
    if (!field.current) return;
    field.current.style.height = "auto";
    field.current.style.height = `${field.current.scrollHeight}px`;
  }, [prompt]);

  let reads = "This one stands alone, so Mark won't read any Series.";
  if (into) {
    const { read, unwritten, scheduled } = store.reads(into.id);
    const posts = read === LIMITS.entriesRead ? `the newest ${read} published posts` : plural(read, "published post");
    const what = [into.brief && "the brief", read && posts].filter(Boolean).join(" and ");
    reads = [
      what ? `Mark will read ${what}.` : "Mark has nothing to read in this Series yet.",
      unwritten ? `${plural(unwritten, "post")} ${unwritten === 1 ? "has" : "have"} no text, so he skips ${unwritten === 1 ? "it" : "them"}.` : "",
      scheduled ? `${plural(scheduled, "scheduled post")} ${scheduled === 1 ? "isn't" : "aren't"} included yet.` : "",
    ].filter(Boolean).join(" ");
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!prompt.trim()) return;
    store.generate(into?.id, type, prompt);
    setPrompt("");
    if (into?.id === series.id) setStatus("Your draft is in the story, just above.");
    else tell(into
      ? { text: `Your draft is in ${into.name}.`, action: "Open", run: () => go({ kind: "story", id: into.id }) }
      : { text: "Your draft is in Artifacts, outside any Series.", action: "Open", run: () => go({ kind: "library" }) });
  }

  return (
    <form onSubmit={submit}>
      <p id="series-reads" className={css.reads}>{reads}</p>
      <div className="mq-artifact-prompt-card">
        <label htmlFor="series-prompt" className="mq-sr-only">Describe the next one</label>
        <textarea
          id="series-prompt" ref={field} rows={1} maxLength={2000} value={prompt} aria-describedby="series-reads"
          placeholder={into ? "What happens next?" : "What should Mark write?"}
          onChange={(event) => { setPrompt(event.target.value); setStatus(""); }}
        />
        <div className={`mq-artifact-prompt-footer ${css.composerFooter}`}>
          <div className={css.composerChoices}>
            <span className="mq-artifact-studio-select">
              <MarquillSelect value={type} options={types} ariaLabel="Type" onChange={(value) => setType(value as ArtifactType)} />
            </span>
            <span className="mq-artifact-studio-select">
              <MarquillSelect
                value={target} ariaLabel="Series" onChange={setTarget}
                options={[...store.series.map((s) => ({ value: s.id, label: s.name })), { value: "", label: "No Series" }]}
              />
            </span>
          </div>
          <button type="submit" className={`mq-artifact-submit${prompt.trim() ? " is-ready" : ""}`} disabled={!prompt.trim()} aria-label="Write it"><ArrowUp size={18} /></button>
        </div>
      </div>
      <p role="status" className={css.hint}>{status}</p>
    </form>
  );
}

function PasteForm({ store, seriesId, onSee, onClose }: { store: SeriesStore; seriesId: string; onSee: (entryId: string) => void; onClose: () => void }) {
  const [text, setText] = useState("");
  const [date, setDate] = useState("");
  const [link, setLink] = useState("");
  const [addedOn, setAddedOn] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const pasted = store.entriesOf(seriesId).filter((e) => !e.artifactId);
  const full = pasted.length >= LIMITS.pasted;
  const ready = Boolean(text.trim() && date) && !full;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready) return;
    store.pastePost(seriesId, text, date, link || undefined);
    setAddedOn(date);
    setText(""); setDate(""); setLink("");
    field.current?.focus();
  }

  return (
    <form className={`${css.editForm} ${css.paste}`} onSubmit={submit}>
      <p className={css.hint}>Mark writes a memory entry from the text and puts it at its date. {pasted.length} of {LIMITS.pasted} added.</p>
      {full ? <p className={css.warn} role="alert">This Series has {LIMITS.pasted} posts added by hand, the most it can hold. Delete one to add another.</p> : null}
      <PageText label="Post text" fieldRef={field} value={text} max={LIMITS.pastedText} autoFocus placeholder="Paste the whole post." className={css.pasteText} onChange={setText} />
      <div className={css.pasteFields}>
        <label>Published on<input type="date" required max={TODAY} value={date} onChange={(event) => setDate(event.target.value)} /></label>
        <label>LinkedIn link (optional)<input type="url" pattern="https://.*linkedin\.com/.+" title="A link that starts with https:// and goes to linkedin.com" value={link} placeholder="https://www.linkedin.com/" onChange={(event) => setLink(event.target.value)} /></label>
      </div>
      <div className={css.actions}>
        <button type="submit" className="mq-secondary-button" disabled={!ready}>Add to the story</button>
        <button type="button" className={css.quiet} onClick={onClose}>Done</button>
      </div>
      <p role="status" className={css.hint}>
        {addedOn ? <>Added at {formatDate(addedOn)}. <button type="button" className={css.link} onClick={() => { const added = pasted.filter((e) => e.publishedOn === addedOn).at(-1); if (added) onSee(added.id); }}>Show it</button></> : null}
      </p>
    </form>
  );
}

function AddExisting({ tools, series, onSee, onClose }: { tools: Tools; series: Series; onSee: (artifactId: string) => void; onClose: () => void }) {
  const { store } = tools;
  const [picked, setPicked] = useState("");
  const [addedId, setAddedId] = useState("");
  const nameOf = (id?: string) => store.series.find((s) => s.id === id)?.name;
  const options = store.artifacts.filter((a) => a.seriesId !== series.id);
  const artifact = options.find((a) => a.id === picked);
  const from = nameOf(artifact?.seriesId);
  const hasEntry = store.entries.some((e) => e.artifactId === picked);

  return (
    <form className={`${css.editForm} ${css.paste}`} onSubmit={(event) => {
      event.preventDefault();
      if (!artifact) return;
      store.setArtifactSeries(artifact.id, series.id);
      setAddedId(artifact.id);
      setPicked("");
    }}>
      {options.length ? (
        <MarquillSelect
          value={picked} placeholder="Choose an artifact" ariaLabel="Artifact to add" onChange={setPicked}
          options={options.map((a) => ({ value: a.id, label: a.seriesId ? `${a.title} (in ${nameOf(a.seriesId)})` : a.title }))}
        />
      ) : <p className={css.hint}>Every artifact you have is already in this Series.</p>}
      <p className={css.hint}>
        {!artifact ? "Published ones take their place by date. Drafts and scheduled ones wait at the end."
          : from ? `This moves it out of ${from}${hasEntry ? ", along with its memory entry" : ""}.`
          : artifact.state === "published" ? `It goes in at ${formatDate(artifact.date!)}, and Mark writes its memory entry.`
          : "It joins Mark's memory once it's published."}
      </p>
      <div className={css.actions}>
        <button type="submit" className="mq-secondary-button" disabled={!artifact}>{from ? "Move it here" : "Add to the story"}</button>
        <button type="button" className={css.quiet} onClick={onClose}>Done</button>
      </div>
      <p role="status" className={css.hint}>{addedId ? <>Added. <button type="button" className={css.link} onClick={() => onSee(addedId)}>Show it</button></> : null}</p>
    </form>
  );
}

type Place = { entry?: Entry; artifact?: Artifact; date: string };
function Story({ tools, series, onTitle, onComposer }: { tools: Tools; series: Series; onTitle: (visible: boolean) => void; onComposer: (visible: boolean) => void }) {
  const { store } = tools;
  const [shown, setShown] = useState(RECENT);
  const [adding, setAdding] = useState<"paste" | "existing" | null>(null);
  const titleRef = useRef<HTMLElement>(null);
  const composerRef = useRef<HTMLElement>(null);
  useOnScreen(titleRef, onTitle);
  useOnScreen(composerRef, onComposer);
  // Open at the end, where the next post goes.
  useLayoutEffect(() => { window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }); }, []);

  // The form opens below the composer, which is usually already at the bottom of the screen.
  useEffect(() => { if (adding) composerRef.current?.scrollIntoView({ block: "end" }); }, [adding]);

  const entries = store.entriesOf(series.id);
  const artifacts = store.artifactsOf(series.id);
  const past: Place[] = [
    ...entries.map((entry) => ({ entry, artifact: artifacts.find((a) => a.id === entry.artifactId), date: entry.publishedOn })),
    ...artifacts.filter((a) => a.state === "published" && !entries.some((e) => e.artifactId === a.id)).map((artifact) => ({ artifact, date: artifact.date! })),
  ].sort((a, b) => a.date.localeCompare(b.date));
  // Scheduled posts by date, then drafts, oldest first.
  const ahead = artifacts.filter((a) => a.state !== "published").reverse().sort((a, b) => (a.date ?? "9999").localeCompare(b.date ?? "9999"));

  // Folding away one or two posts saves nothing.
  const folded = past.length - shown < 3 ? 0 : past.length - shown;
  const foldedBlank = past.slice(0, folded).filter((p) => p.entry?.status === "unwritten").length;
  const written = entries.filter((e) => e.status === "written");
  const firstRead = written.length > LIMITS.entriesRead ? written[written.length - LIMITS.entriesRead].id : null;

  function see(id: string) {
    const index = past.findIndex((p) => p.entry?.id === id || p.artifact?.id === id);
    if (index >= 0) setShown((n) => Math.max(n, past.length - index));
    const target = past[index]?.entry?.id ?? id;
    requestAnimationFrame(() => {
      const passage = document.getElementById(target);
      passage?.scrollIntoView({ block: "center" });
      passage?.focus({ preventScroll: true });
    });
  }

  return (
    <div className={css.story}>
      <Opening tools={tools} series={series} titleRef={titleRef} />
      <div className={css.line}>
        {folded || (shown > RECENT && past.length - RECENT >= 3) ? (
          <button type="button" className={css.fold} onClick={() => setShown(folded ? shown + UNFOLD : RECENT)}>
            <ChevronsUpDown size={14} />
            {folded ? (
              <span>
                <strong>{plural(folded, "earlier post")}</strong>, {formatDate(past[0].date)} to {formatDate(past[folded - 1].date)}
                {foldedBlank ? `. ${foldedBlank} not written yet` : ""}
                {folded > UNFOLD ? `. Show ${UNFOLD}` : ""}
              </span>
            ) : <span>Fold earlier posts</span>}
          </button>
        ) : null}
        {past.slice(folded).map(({ entry, artifact }) => (
          <div key={entry?.id ?? artifact!.id}>
            {entry && entry.id === firstRead ? <p className={css.divider}><span>Mark reads from here on, the newest {LIMITS.entriesRead} entries</span></p> : null}
            <Passage tools={tools} entry={entry} artifact={artifact} />
          </div>
        ))}
        {past.length ? (
          <p className={css.divider}><span>Mark&apos;s memory ends here. He reads the newest {LIMITS.entriesRead} entries.</span></p>
        ) : (
          <p className={css.empty}>Nothing is published in this Series yet. Write the first one below, or add posts you&apos;ve already published so Mark knows the story so far.</p>
        )}
        {ahead.length ? (
          <div className={css.ahead}>
            {ahead.map((artifact) => <Passage key={artifact.id} tools={tools} artifact={artifact} />)}
          </div>
        ) : null}
      </div>
      <section ref={composerRef} className={css.next} aria-label="Write the next one">
        <span className={css.nextMark}><MarquillMark size={20} theme="auto" /></span>
        <Composer tools={tools} series={series} />
        <div className={css.addRow}>
          <button type="button" className={css.quiet} aria-expanded={adding === "paste"} onClick={() => setAdding(adding === "paste" ? null : "paste")}>Paste a post from elsewhere</button>
          <button type="button" className={css.quiet} aria-expanded={adding === "existing"} onClick={() => setAdding(adding === "existing" ? null : "existing")}>Add an existing artifact</button>
        </div>
        {adding === "paste" ? <PasteForm store={store} seriesId={series.id} onSee={see} onClose={() => setAdding(null)} /> : null}
        {adding === "existing" ? <AddExisting tools={tools} series={series} onSee={see} onClose={() => setAdding(null)} /> : null}
      </section>
    </div>
  );
}

function BlankPage({ store, go }: Pick<Tools, "store" | "go">) {
  const [name, setName] = useState("");
  const [brief, setBrief] = useState("");
  const briefField = useRef<HTMLTextAreaElement>(null);
  const full = store.series.length >= LIMITS.series;
  return (
    <div className={`${css.story} ${css.blankPage}`}>
      <h1 className="mq-sr-only">New Series</h1>
      {full ? <p className="mq-alert" role="alert">You have {LIMITS.series} Series, the most you can keep. Delete one to start another.</p> : null}
      <EditForm
        saveLabel="Start Series" canSave={Boolean(name.trim()) && !full} hint={BRIEF_HINT}
        onCancel={() => go(store.series.length ? { kind: "story", id: store.series[0].id } : { kind: "library" })}
        onSave={() => { const id = store.createSeries(name.trim(), brief.trim()); if (id) go({ kind: "story", id }); }}
      >
        <PageText
          label="Name" value={name} max={LIMITS.name} autoFocus className={css.titleText} placeholder="Name this Series"
          onChange={(value) => setName(value.replace(/\n/g, " "))}
          onKeyDown={(event) => { if (event.key === "Enter" && !event.metaKey && !event.ctrlKey) { event.preventDefault(); briefField.current?.focus(); } }}
        />
        <PageText label="Brief (optional)" fieldRef={briefField} value={brief} max={LIMITS.brief} placeholder="Who is it for, and what does it cover?" onChange={setBrief} />
      </EditForm>
    </div>
  );
}

/** Stands in for the Artifacts page, to show the way in and an Artifact's own Series control. */
function Library({ tools }: { tools: Tools }) {
  const { store, go } = tools;
  return (
    <div className={css.story}>
      <h1 className="mq-h1-dup">Artifacts</h1>
      <nav className={css.chips} aria-label="Series">
        {store.series.map((s) => <button key={s.id} type="button" className="mq-chip-button" onClick={() => go({ kind: "story", id: s.id })}><BookOpen size={14} /><span>{s.name}</span></button>)}
        <button type="button" className={css.quiet} onClick={() => go({ kind: "new" })}><Plus size={14} /> New Series</button>
      </nav>
      <ul className={css.library}>
        {store.artifacts.map((artifact) => (
          <li key={artifact.id}>
            <div>
              <h2>{artifact.title}</h2>
              <p className={css.meta}>
                <span>{artifactTypeLabels[artifact.type]}</span>
                <span>{artifact.state === "draft" ? "Draft" : `${artifact.state === "scheduled" ? "Scheduled for" : "Published"} ${formatDate(artifact.date!)}`}</span>
              </p>
            </div>
            <MarquillSelect
              value={artifact.seriesId ?? ""} ariaLabel={`Series for ${artifact.title}`} dropdownHeader="Series"
              options={[...store.series.map((s) => ({ value: s.id, label: s.name })), { value: "", label: "No Series" }]}
              onChange={(id) => (id ? move(tools, artifact, id) : takeOut(tools, artifact))}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function VariantC({ store }: { store: SeriesStore }) {
  const [view, setView] = useState<View>({ kind: "story", id: "s1" });
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [titleVisible, setTitleVisible] = useState(true);
  const [composerVisible, setComposerVisible] = useState(true);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 8000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const go = (next: View) => {
    setNotice(null);
    setTitleVisible(true);
    setComposerVisible(true);
    setView(next);
    if (next.kind !== "story") window.scrollTo({ top: 0, behavior: "instant" });
  };
  const tools: Tools = { store, go, ask: setConfirm, tell: setNotice };
  const series = view.kind === "story" ? store.series.find((s) => s.id === view.id) : undefined;

  function writeNext() {
    const field = document.getElementById("series-prompt");
    field?.scrollIntoView({ block: "center" });
    field?.focus({ preventScroll: true });
  }

  return (
    <RedesignShell
      {...shellProps} active="artifacts"
      title={view.kind === "library" ? "Artifacts" : (
        <span className={css.topTitle}>
          <button type="button" className="mq-topbar-back" aria-label="All artifacts" onClick={() => go({ kind: "library" })}><ArrowLeft size={18} /></button>
          {series && !titleVisible ? <SeriesSwitcher store={store} go={go} id={series.id} className={css.topSwitch} /> : "Artifacts"}
        </span>
      )}
      topbarExtra={series && !composerVisible ? <button type="button" className="mq-secondary-button" onClick={writeNext}>Write next</button> : null}
    >
      <div className={css.notice} role="status">
        {notice ? (
          <div>
            <span>{notice.text}</span>
            {notice.action ? <button type="button" className={css.link} onClick={notice.run}>{notice.action}</button> : null}
            <button type="button" className={css.quiet} aria-label="Dismiss" onClick={() => setNotice(null)}><X size={14} /></button>
          </div>
        ) : null}
      </div>
      {series ? <Story key={series.id} tools={tools} series={series} onTitle={setTitleVisible} onComposer={setComposerVisible} />
        : view.kind === "new" ? <BlankPage store={store} go={go} /> : <Library tools={tools} />}
      {confirm ? <ConfirmDialog confirm={confirm} onClose={() => setConfirm(null)} /> : null}
    </RedesignShell>
  );
}
