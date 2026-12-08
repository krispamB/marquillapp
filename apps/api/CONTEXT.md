# LinkGen

LinkGen turns a user's intent into versioned, publishable LinkedIn content.

## Document generation

**Design System**:
A reusable visual constraint profile that guides AI generation of a document's layout and styling.
_Avoid_: Template, theme

**App-Owned Design System**:
A Design System curated and made available by LinkGen. All Design Systems at launch are app-owned.
_Avoid_: Default template, built-in theme

**Design System Definition**:
The canonical YAML text of a Design System, parsed and validated against a versioned contract before use.
_Avoid_: Prompt fragment, template configuration

**Design System Version**:
An immutable snapshot of a Design System Definition. Each Document Version records the Design System Version that guided its generation.
_Avoid_: Current theme, design revision

**Candidate Source**:
The HTML and CSS a generation attempt produces, before the app has accepted it. It is what the Document Source contract validates; it becomes a Document Source only once it passes and is assembled.
_Avoid_: Draft HTML, raw output

**Document Source**:
The complete, self-contained HTML and CSS of one Document Version, assembled from a validated Candidate Source by adding the app-derived frame stylesheet, fonts (inlined as data URLs, or the Google Fonts link when inlining fails), and inline icons. Frozen with its version and never re-validated.
_Avoid_: Template output, slide fields

**Document Version**:
An immutable snapshot of a generated document: its Document Source, the Candidate Source it was assembled from, its derived PDF, and the Design System Version it is pinned to. Only its commentary may change after it becomes `READY`; any change to the document itself is a new version.
_Avoid_: Edit, revision

**Attempt**:
A version of an Artifact that has not become `READY`: either `GENERATING`, or `FAILED` and kept as content-less history. An Artifact has at most one `GENERATING` Attempt at a time, and a failed Attempt is never resumed.
_Avoid_: Draft version, pending version

**Current Version**:
The newest `READY` version of an Artifact. An Artifact has none until its first version becomes `READY`, and an Attempt never replaces it.
_Avoid_: Latest attempt, head

**Refinement**:
A user-requested AI regeneration of the Current Version that appends a new immutable version of an Artifact. It carries the Current Version's Design System Version forward unless the user explicitly switches Design System.
_Avoid_: Edit, fix, patch

**Repair**:
A backend-initiated model turn, inside one Attempt, that produces a revised Candidate Source, as edits or in full, to fix the violations the app found in it. Bounded by a shared budget, never requested by the user, and never creates a version.
_Avoid_: Refinement, retry, revision

## Series

**Series**:
A named, user-owned run of Artifacts meant to be read as one continuing story, such as one post per weekly release. An Artifact belongs to at most one Series, whatever its type. A Series belongs to no connected account. It carries a brief and the memory its published Posts leave behind, and Mark reads both when generating or refining an Artifact in it.
_Avoid_: Campaign, Collection, Thread, Project, Memory

**Memory Entry**:
A Series' short record of one published Artifact, or of one post published outside Marquill that the user pasted in: what it said and how it was told, plus when and where it was published. For an Artifact, it is created at the first publish, or on joining the Series if already published, and later publishes add to it. It lasts while the Artifact stays in the Series and has a published Post, even if the Artifact itself is deleted. The user can edit or delete it; it is never the published text itself.
_Avoid_: Digest, summary, Series entry, memory
