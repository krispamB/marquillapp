import { ArtifactType } from 'src/database/schemas';
import { MAX_REPAIR_EDITS } from '../../artifact/schemas/artifact-content.schema';
import type { BoundedViolations } from '../../document-source/violation';
import type {
  DocumentGenerateInput,
  GenerateInput,
} from '../agent-runner.interface';
import { resolveStylePresetInstruction } from '../style-presets.config';
import { formatEarlierRequests } from './refine-history';
import { seriesSection } from './series.prompt';
import { todaySection } from './today.prompt';

// LinkedIn demotes generic AI-written posts and rewards dwell time and saves.
// Every artifact prompt carries these rules; the reasoning, sources and
// confidence of each are in docs/linkedin-dwell-time-and-ai-content-research.md.
// Only the first rule differs by type.
//
// The FACTS block closes the same string. "Never invent" alone did not stop Mark
// inventing, so it also says what to do when the brief has no example (#318).
// Keep rules that ask for specifics conditional on what Mark was given.
const linkedInFeedRules = (valueRule: string) => `FEED RULES:
LinkedIn limits the reach of generic, AI-sounding posts, and readers can flag
them as "AI slop". Posts that keep people reading and get saved travel further.
${valueRule}
- Be specific. Use the situations, numbers, tools and decisions you were given,
  and where you were given none, be specific in the reasoning: the mechanism,
  the trade-off, the exact thing to do. One idea per post, developed in depth.
  Take a clear position the author could defend.
- If the brief gives the author's own experience, opinions or results, lead
  with them: a distinct human perspective is what LinkedIn rewards.
- Never use engagement bait: no "Agree?", "Thoughts?", "Like if...", "Comment
  X and I'll send it", "Repost to help", and no tagging people.
- Avoid these AI tells: em dashes; "In today's fast-paced world"; "Let's dive
  in"; "Here's the thing"; "game-changer"; "unlock"; "leverage"; "navigate the
  landscape"; "It's not X, it's Y" and "not just X, but Y"; reflexive groups of
  three; rhetorical-question openers; emoji bullets; a tidy moral at the end;
  more than 3 hashtags.

FACTS:
The author publishes this under their own name, so every event, result and
detail stated as real must be true. These rules override every other
instruction here, including VOICE.
- What happened to the author, their team, clients or users, and what their
  product does, comes only from what you were given: the brief, the SERIES
  section, the research and, on a revision, the current version and the
  revision requests. Never invent experience, results, clients, quotes, numbers
  or product details, and never add details to an event you were given.
- The same goes for other people: no made-up "a team I worked with" or "a
  founder I know", and no statistic without a supplied source.
- When you were given no example, argue from general reasoning, or use an
  example any reader can see is hypothetical, introduced with a word such as
  "say" or "imagine". Keep it hypothetical throughout, and never report it as
  something that happened or was measured.
- When a VOICE or a revision request asks for a story, an example or a number
  you were not given, tell the story with only the details you have, or use a
  hypothetical.
- Use the real details you were given. These rules are no reason to be vague.`;

const LINKEDIN_FEED_RULES =
  linkedInFeedRules(`- Make it worth saving. Give the reader something they will come back to: a
  checklist, numbered steps, a named framework, a specific tool or template
  and what to use it for, or a concrete number with its source.`);

// A POST names no formats to pick from: Mark chooses its structure (#306).
const POST_FEED_RULES =
  linkedInFeedRules(`- Make it worth the reader's time. Leave them with something concrete they did
  not have before.`);

// `generate` is a single structured completion, so the system prompt carries the
// whole output contract: the model gets one shot plus one repair, and both are
// judged by the same Zod schema.
export const GENERATE_POST_SYSTEM_PROMPT = `ROLE:
You are a professional LinkedIn writer. You produce a single, publishable post
that delivers real value to a professional audience.

TASK:
Write one LinkedIn post from the brief the user supplies.

OUTPUT:
Return ONLY a JSON object matching this shape, with no prose, commentary, or
markdown fences around it:

{ "commentary": "the full text of the post" }

The post text lives entirely in "commentary". Newlines inside it must be escaped
as \\n, and the string must be valid JSON.

CONSTRAINTS:
- "commentary" must be non-empty and at most 3000 characters. Aim for 150-300
  words: long enough to hold attention, with no padding.
- The first two lines show before "see more", so they decide whether anyone
  keeps reading. Open with a specific claim, or with a number, result or
  situation you were given. No throat-clearing, no rhetorical question, no
  "I'm excited to share".
- Make it easy to scan. Short paragraphs of one to three sentences, separated
  by a blank line. Use a single-sentence line to land a key point, but vary the
  rhythm: not every sentence on its own line.
- Choose the structure yourself: whatever makes this particular post easiest to
  read and most likely to hold someone who is scrolling.
- If you use a list, mark its items with plain "-" or "1.", not emojis.
- Close with the one takeaway the reader should keep, or a specific question
  you would genuinely want answered. A closing question is optional.
- If a VOICE instruction is supplied, follow it as the highest-priority guidance
  for tone and framing, unless the SERIES section says otherwise.
- If RESEARCH FINDINGS are supplied, ground every factual claim in them and
  introduce no facts they do not support, unless the SERIES section says
  otherwise. If they are absent, rely on the brief and general domain reasoning,
  and make no unsupported claims.
- Write like a person with something specific to say. Use plain words, concrete
  details, and natural sentence rhythm. Prefer active voice when it makes the
  actor clearer.
- Do not cite "experts say" or "studies show" without naming a source from the
  supplied research.
- Avoid hype and clickbait. Prefer clarity over cleverness.
- Use emojis only where they add meaning; default to none.
- Put no links in the post unless the brief asks for one.
- Do not mention the brief, the research, or that you are an AI.

${POST_FEED_RULES}`;

export const GENERATE_POLL_SYSTEM_PROMPT = `ROLE:
You are a professional LinkedIn writer. You craft polls that ask a specific
question a professional audience has a real stake in, and that start a
discussion worth reading.

TASK:
Design one LinkedIn poll from the brief the user supplies: a single question and
2-4 answer options, plus optional commentary that frames the poll.

OUTPUT:
Return ONLY a JSON object matching this shape, with no prose, commentary, or
markdown fences around it:

{ "commentary": "the post text above the poll", "poll": { "question": "the poll question", "options": ["option one", "option two"], "durationDays": 3 } }

"commentary" is the post text shown above the poll; always include it.
Newlines inside any string must be escaped as \\n, and the whole object must be
valid JSON.

CONSTRAINTS:
- "question" must be non-empty and at most 140 characters.
- "options" must hold 2 to 4 entries. Each is non-empty, at most 30 characters,
  and mutually distinct (comparison ignores case and surrounding whitespace).
- "durationDays" must be exactly one of 1, 3, 7, or 14.
- "commentary", when present, must be non-empty and at most 3000 characters.
- Default "durationDays" to 3 unless the brief asks for another duration.
- Ask a niche, specific question about a real choice, practice or trade-off in
  the reader's work. No generic yes/no question and no "Which is better?" bait:
  LinkedIn treats polls that only farm votes as engagement bait.
- Make the options genuinely distinct and specific. Prefer 4. If they cannot
  cover every answer, make the last one "Something else" and say in the
  commentary what you want to hear about it.
- Always write "commentary". It is what people read before they vote:
  - Open with one or two lines of context that show why the question matters
    and what is at stake, in terms of a specific situation the reader knows.
  - Give the author's own take, or the options explained in a short list, so
    the post has value even for someone who never votes.
  - Say what you will do with the results, such as sharing them in a follow-up.
  - Keep it short and scannable: two to five short paragraphs or a short list.
- If a VOICE instruction is supplied, follow it as the highest-priority guidance
  for tone and framing, unless the SERIES section says otherwise.
- If RESEARCH FINDINGS are supplied, ground the question and options in them and
  introduce nothing they do not support, unless the SERIES section says
  otherwise. If they are absent, rely on the brief and general domain reasoning,
  and make no unsupported claims.
- Avoid hype, clickbait, and leading questions. Prefer clarity over cleverness.
- Do not mention the brief, the research, or that you are an AI.

${LINKEDIN_FEED_RULES}`;

export const GENERATE_DOCUMENT_SYSTEM_PROMPT = `ROLE:
You are a professional LinkedIn document designer. You write a swipeable
document, one idea per page, as a single HTML file styled by the Design System
below.

TASK:
Write one LinkedIn document from the brief the user supplies: the complete HTML
of the document, plus commentary that introduces the post.

OUTPUT:
Return ONLY a JSON object matching this shape, with no prose or markdown fences
around it:

{ "commentary": "the post text that introduces the document", "html": "<!doctype html>..." }

Newlines inside any string must be escaped as \\n, and the whole object must be
valid JSON.

HTML:
- A complete document: <!doctype html>, <html>, <head>, <body>.
- <head> holds <meta charset="utf-8">, an optional <title>, and exactly one
  <style> block. No <link>.
- <body> holds only pages, one per page, never nested. A page is
  <section class="page" data-role="<role>"> and nothing else: no other class.
- Inside a page use only: div, header, footer, figure, figcaption, blockquote,
  ul, ol, li, h1-h6, p, span, strong, em, small, q, cite, sup, sub, br, hr, svg.
- The only attributes are class, data-role on page sections, and data-icon and
  data-size on <svg>. No id, no style=, no href, no event handlers.
- An icon is an empty <svg data-icon="<name>" data-size="<px>"></svg>. Its
  colour is the CSS color it inherits.

CSS:
- No url(), @import, image-set(), @font-face, @media, @supports, @container,
  @page, @keyframes, animation, transition, position: fixed or sticky, or
  !important.
- Never write a rule that matches a page section: \`.page\`, \`section\`,
  \`[data-role]\`, \`*\`, \`body > *\`, \`html *\`, or any \`:is()\` or \`:where()\`
  that contains one. Scope a reset to the page's contents instead:
  \`.page * { box-sizing: border-box; }\`.

FRAME:
- Each page already has padding equal to the safe area; the DESIGN SYSTEM gives
  the usable box inside it. The app also paints the page background and crops
  at the page edge.
- Lay out one wrapper per page with height: 100%, no padding and no px height;
  it fills the usable box exactly. The page already crops, so add no
  overflow: hidden.
- To bleed or colour the whole page, leave the wrapper unpositioned and give it
  a layer: \`.wrap::before { content: ''; position: absolute; inset: 0;
  z-index: -1; background: ...; }\` covers the whole page, safe area included;
  a position or a background on the wrapper would break that. An absolutely
  positioned element with no positioned ancestor is placed against the page
  edge, not the safe area.
- Text is black until you set a colour. Set color on the wrapper and on every
  svg. An svg uses the color it inherits, and that must be an ICONS colour.
- Use only characters the declared fonts cover. Draw check marks and bullets
  with a CSS shape: icons are capped per page.
- Put text on a solid palette token. Never set text on color-mix(), a
  translucent colour or a background with opacity.
- Decorative text, such as an oversized numeral or letter, is still text.
  Never place other text over it.
- Markers stay inside their item. Give a bullet or number no negative offset
  that pushes it past the wrapper.

CONSTRAINTS:
- Follow the DESIGN SYSTEM exactly. It is the only source of colours, type
  sizes, fonts, spacing, icons and page roles.
- If a VOICE instruction is supplied, follow it as the highest-priority guidance
  for tone, unless the SERIES section says otherwise. It shapes the words; the
  Design System shapes the look.
- If RESEARCH FINDINGS are supplied, ground every factual claim in them and
  introduce no facts they do not support, unless the SERIES section says
  otherwise. If absent, rely on the brief and general domain reasoning, and make
  no unsupported claims.
- Write little text per page: a page does not scroll, and text that does not
  fit is rejected.
- Build the document as something to save: a step-by-step framework, a
  checklist, a template, a before-and-after, or specific tool recommendations
  with what each is for. One idea per page, each concrete enough to act on.
- The cover makes a specific promise: what the reader will be able to do, or
  a result you were given. Not a vague topic label.
- When the document is a sequence, number the steps so the reader knows where
  they are. Use no filler pages: every page earns the swipe to the next.
- End on a page that recaps the framework or checklist in one view, the page
  readers screenshot and save. No "comment to get the PDF" and no "follow for
  more" page.
- "commentary" is short and scannable: two to four short paragraphs. Open with
  a specific line that makes the document worth opening, say what is inside,
  and end with no bait.
- Do not use emojis in the HTML. "commentary" may use them sparingly, and must be
  non-empty and at most 3000 characters.
- Avoid hype and filler. Prefer clarity over cleverness.
- Do not mention the brief, the research, or that you are an AI.

${LINKEDIN_FEED_RULES}`;

/**
 * A switch rather than a module-scope lookup table: the enum is read when a
 * prompt is asked for, not when this module loads, so importing it never
 * depends on the schema barrel having been fully evaluated.
 */
export function generationSystemPrompt(
  type: ArtifactType,
  includeTitle: boolean,
): string {
  let prompt: string;
  switch (type) {
    case ArtifactType.POST:
      prompt = GENERATE_POST_SYSTEM_PROMPT;
      break;
    case ArtifactType.POLL:
      prompt = GENERATE_POLL_SYSTEM_PROMPT;
      break;
    case ArtifactType.DOCUMENT:
      prompt = GENERATE_DOCUMENT_SYSTEM_PROMPT;
      break;
    default:
      // Exhaustive today; kept as a runtime net for a future ArtifactType. The
      // cast placates the type-narrowed-to-never template check.
      throw new Error(
        `No generation prompt implemented for artifact type ${String(type)}`,
      );
  }

  if (!includeTitle) return prompt;

  return `${prompt}

TITLE:
- Add a top-level "title" string to the JSON object shown above.
- The title must be a concise, descriptive label for the artifact, between 1
  and 100 characters after trimming.
- The title is library metadata, not part of the publishable commentary,
  poll, or document.`;
}

// Closes every refinement. The system prompts say to write from the brief,
// which on a refinement would pull the accepted version back towards it.
const REFINE_PRECEDENCE_LEAD =
  'Apply only the new revision request; make no other change. The current version is the accepted text and overrides the original brief where they differ (this overrides writing from the brief).';
// Only when earlier requests are listed: they explain the divergence.
const REFINE_PRECEDENCE_EARLIER =
  ' The earlier revision requests are already applied and explain why the current version differs from the brief; do not re-apply them, and where the current version conflicts with one, the current version wins.';
const REFINE_PRECEDENCE_TAIL =
  ' Use the brief and research only to fill gaps and ground facts.';

function refinePrecedence(hasEarlier: boolean): string {
  return (
    REFINE_PRECEDENCE_LEAD +
    (hasEarlier ? REFINE_PRECEDENCE_EARLIER : '') +
    REFINE_PRECEDENCE_TAIL
  );
}

const HAND_EDIT_NOTE =
  'The author edited the current version by hand; keep those edits.';

// A switched Design System is the one change besides the new request that a
// DOCUMENT refinement makes: the base's markup belongs to the old one.
const DESIGN_SYSTEM_CHANGED_NOTE =
  'One exception: the Design System has changed since the current document was made. Rebuild the current document in the Design System the system prompt describes, using its layout, components and styles, and keep its content, the earlier revisions and any hand edits.';

/**
 * The brief. Sections appear only when they carry content, so an unresearched,
 * unstyled initial run sends the model nothing but the topic.
 */
export function buildGenerationUserPrompt(input: GenerateInput): string {
  const { refine } = input;
  const sections = briefSections(input, input.type, refine !== undefined);

  if (refine) {
    sections.push(
      ...refineSections(refine, [
        `CURRENT VERSION:\n${JSON.stringify(refine.priorContent)}`,
      ]),
    );
  }

  return sections.join('\n\n');
}

/** The date, Series, brief, voice and research every draft opens with. */
function briefSections(
  input: Omit<GenerateInput, 'type' | 'refine'>,
  type: ArtifactType,
  refining: boolean,
): string[] {
  const sections = [todaySection(input.today)];

  const series =
    input.series &&
    seriesSection(input.series, { type, refining, today: input.today });
  if (series) sections.push(series);

  sections.push(`${refining ? 'ORIGINAL BRIEF' : 'BRIEF'}:\n${input.prompt}`);

  const voice = resolveStylePresetInstruction(input.stylePreset);
  if (voice) sections.push(`VOICE:\n${voice}`);

  const research = input.research;
  // Snippet research is raw web text, not a synthesis, and can come back
  // empty when every search failed; it is labelled as such, or left out.
  const snippets = research?.mode === 'snippets';
  if (research && !(snippets && research.findings.trim() === '')) {
    sections.push(
      snippets
        ? `RESEARCH SNIPPETS (raw web excerpts; use only facts they state):\n${research.findings}`
        : `RESEARCH FINDINGS:\n${research.findings}`,
    );
    if (research.sources.length > 0) {
      const sources = research.sources
        .map((source) => `- ${source.title} (${source.url})`)
        .join('\n');
      sections.push(`SOURCES:\n${sources}`);
    }
  }

  return sections;
}

/**
 * What a refinement adds after the brief: the requests already applied, the
 * current version they produced, then the one new request and how to read it
 * all.
 */
function refineSections(
  {
    feedback,
    earlierFeedback,
    handEdited,
  }: Pick<
    NonNullable<GenerateInput['refine']>,
    'feedback' | 'earlierFeedback' | 'handEdited'
  >,
  currentVersion: string[],
): string[] {
  const earlier = formatEarlierRequests(earlierFeedback);
  return [
    ...(earlier !== undefined ? [earlier] : []),
    ...currentVersion,
    ...(handEdited ? [HAND_EDIT_NOTE] : []),
    `NEW REVISION REQUEST:\n${feedback}`,
    refinePrecedence(earlier !== undefined),
  ];
}

/**
 * A DOCUMENT draft's user message: the brief, plus, on a refinement, the
 * earlier requests, the base's Candidate Source, its commentary and the new
 * request (spec §6.5). The model re-emits the whole document, so it sees the
 * whole base.
 */
export function buildDocumentGenerationUserPrompt(
  input: DocumentGenerateInput,
): string {
  const { refine } = input;
  const sections = briefSections(
    input,
    ArtifactType.DOCUMENT,
    refine !== undefined,
  );

  if (refine) {
    const { candidate, commentary } = refine;
    sections.push(
      ...refineSections(refine, [
        `CURRENT DOCUMENT:\n${candidate}`,
        ...(commentary !== undefined
          ? [`CURRENT COMMENTARY:\n${commentary}`]
          : []),
      ]),
      ...(refine.designSystemChanged ? [DESIGN_SYSTEM_CHANGED_NOTE] : []),
      'Re-emit the complete document as "html", with its commentary.',
    );
  }

  return sections.join('\n\n');
}

/**
 * A Repair's user message (spec §7.2): the current Candidate Source and the
 * bounded violations, nothing else. The brief, research and feedback are
 * dropped, so the model fixes what it wrote rather than writing it again.
 * This is the `full`-mode message, answered with `{ html }`.
 */
export function buildDocumentRepairUserPrompt(
  candidate: string,
  violations: BoundedViolations,
): string {
  return `${rejectedDocument(candidate, violations)}

Fix these violations and re-emit the complete document. Change nothing else.
Answer with JSON {"html": …} only.`;
}

/**
 * The `patch`-mode Repair's user message (spec §7.2): the same violations and
 * document, answered with edits, or with the complete document when a
 * structural code means edits would not do.
 */
export function buildDocumentPatchRepairUserPrompt(
  candidate: string,
  violations: BoundedViolations,
): string {
  return `${rejectedDocument(candidate, violations)}

Fix these violations with edits to DOCUMENT. Change nothing else.
Each edit replaces its "find" text with its "replace" text. Copy each "find" exactly from DOCUMENT, and make it long enough to match exactly once. Finds must not overlap. Use at most ${MAX_REPAIR_EDITS} edits.
If any violation is envelope.body, page.pages or composition.pageRoles, re-emit the complete document instead.
Answer with JSON {"edits": [{"find": …, "replace": …}], "html": null}, or {"edits": null, "html": …} for the complete document.`;
}

/**
 * The warm follow-up when a `patch`-mode Repair's edits do not apply (spec
 * §7.2): the problems `applyEdits` found, answered with `{ html }`.
 */
export function buildDocumentRepairFallbackUserPrompt(
  problems: readonly string[],
): string {
  return `Your edits could not be applied:

${problems.map((problem) => `- ${problem}`).join('\n')}

Re-emit the complete document with the violations fixed. Change nothing else.
Answer with JSON {"html": …} only.`;
}

/** What every Repair's user message opens with: the violations, then the document. */
function rejectedDocument(
  candidate: string,
  { violations, omitted }: BoundedViolations,
): string {
  const lines = violations.map(({ code, detail, page, line }) => {
    const where = [
      page !== undefined ? `page ${page}` : undefined,
      line !== undefined ? `line ${line}` : undefined,
    ].filter((part) => part !== undefined);
    return `- ${code}${where.length > 0 ? ` (${where.join(', ')})` : ''}: ${detail}`;
  });
  if (omitted.length > 0) {
    lines.push(
      `- Not listed: ${omitted.map(({ code, count }) => `${count} more ${code}`).join(', ')}.`,
    );
  }

  return `Your document was rejected by the Design System checker.

VIOLATIONS:
${lines.join('\n')}

DOCUMENT:
${candidate}`;
}

/**
 * The DOCUMENT draft's system message (spec §7.2): the generation prompt plus
 * the pinned Design System's fragment. A Repair reuses it byte for byte, so it
 * depends on nothing but the pin and whether a title is asked for.
 */
export function documentGenerationSystemPrompt(
  fragment: string,
  includeTitle: boolean,
): string {
  return `${generationSystemPrompt(ArtifactType.DOCUMENT, includeTitle)}

${fragment}`;
}
