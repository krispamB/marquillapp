# Series UI prototype: shared brief (issue #302)

Throwaway code that helps the owner pick a layout for Series. Three variants must be **structurally different**, so follow your own variant's idea fully and don't drift towards a generic list-and-detail page. Don't look at the other variants' files.

## What a Series is

A named run of Artifacts (POST, POLL, DOCUMENT) meant to read as one continuing story, such as one LinkedIn post per weekly release. It has a required name and an optional free-text brief. Each published Artifact leaves a **Memory Entry**: *what it said* and *how it was told*. When Mark (Marquill's AI) writes the next Artifact in the Series, he reads the brief and the entries. Use the terms in `apps/api/CONTEXT.md`. In UI copy "memory" is fine; never "digest" or "campaign".

## What every variant must let the user do

1. See their Series, open one, and create one (name up to 100 characters, brief up to 1,000). The brief's hint steers people towards who the Series is for and what it covers, and warns that distinctive phrases tend to get repeated in every post. At 50 Series, creating another is refused with a clear message.
2. Start a new Artifact in a Series: choose the Series (or none), the type, and write the prompt. Before submitting, show what Mark will read, for example "Mark will read 6 published posts. 1 scheduled post isn't included yet." `store.reads()` gives the counts.
3. View a Series: edit its name and brief, and read its entries.
4. Edit an entry (600 and 400 characters, with counters; date, type, account and link are read-only) or delete it. Deleted entries can't be regenerated.
5. Tell these entries apart: unwritten (Mark skips it until it has text; the user can fill it in), its Artifact was deleted, and added by hand (pasted).
6. Paste a post published elsewhere: text (up to 3,000) and publish date required, LinkedIn link optional. The form stays open for adding several. At most 50 per Series.
7. Put an existing Artifact in a Series, move it to another, or take it out. Taking it out deletes its entry, so confirm. Pasted entries can't move.
8. Delete a Series, with a confirmation that names it and says what goes and what stays, for example "This deletes the brief and 14 memory entries. Your posts and artifacts stay."
9. Know, somewhere unobtrusive, that Mark reads only the newest 50 entries.
10. Meet a sensible empty state: "Customer calls, weekly" in the stub data has no brief and no entries.

No plan limits or upgrade prompts.

## Rules

- Write only `Variant<X>.tsx` and `Variant<X>.module.css` in `apps/web/app/prototype/series/`. Change no other file. If the store lacks something, keep it in local state.
- The default export takes `{ store }: { store: SeriesStore }` and renders `RedesignShell` with `{...shellProps}`. All navigation is local state: no new routes and no API calls. The shell's optional `prototypeNav` prop adds a sidebar item after Artifacts; use it only if your idea calls for one.
- Follow `apps/web/docs/design-system.md` strictly. Reuse `.mq-*` classes from `app/globals.css` and components such as `components/ui/MarquillSelect.tsx`. For anything new, use the CSS module with the existing tokens only: no raw font sizes, heights, radii or colours. `ArtifactStudioClient.tsx` in `app/redesign/` shows the real composer markup and `DeleteConfirmModal.tsx` the real confirmation.
- Quiet and compact, one filled primary button per region, light and dark both work, no sideways scroll at 360px. On phones the sidebar is hidden, so Series must be reachable without it.
- Write UI copy in short, plain, specific sentences. No explanations of the prototype inside the UI.
- No em dashes in copy. Use `TODAY` and `formatDate` from `store.ts`, not the current time, so server and client render the same.
- No tests, no abstractions beyond what you need. Buttons and fields do need accessible names and keyboard support.

## Before you finish

From `apps/web`, run `bun run typecheck` and `bunx eslint app/prototype/series/Variant<X>.tsx`. Other agents are editing their own variant files in this same checkout, so ignore errors in files that aren't yours. A dev server is already running: your page is `http://localhost:3000/prototype/series?variant=<X>`. Check it returns 200. Don't start, stop or restart servers, install packages, or run any git command that changes state.

Reply with: how the layout works in a few sentences, anything from the list above that you couldn't do or that felt awkward, and any question the design raised that the spec should answer.
