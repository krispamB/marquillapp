import { ArtifactType } from 'src/database/schemas';
import type {
  SeriesContext,
  SeriesContextEntry,
} from '../../series/series-context.interface';

// The wording is the spec's (docs/series-spec.md, section 5). Change it there too.
const INITIAL_RULES = [
  `Most readers will see this post on its own, not the posts before it, so write
it to make complete sense without them. Use the series memory for two things.
First, keep facts consistent with what earlier posts announced, and move the
story forward instead of explaining the same thing again. Second, when it gives
this reader something they need, make at most one reference to an earlier post,
naming what that post announced. Many posts need no reference at all.`,
  `Someone who follows the whole series should find this post fresh: open it and
shape it in the way that suits this post's subject and holds a scrolling reader,
which is rarely the way the recent posts did it.`,
];

const REFINE_RULES = [
  `Most readers will see this post on its own, not the posts before it, so write
it to make complete sense without them. Use the series memory for two things.
First, keep facts consistent with what earlier posts announced. Second, when it
gives this reader something they need, make at most one reference, unless the
new revision request asks for more, to an earlier post, naming what that post
announced. Many posts need no reference at all.`,
];

const EVIDENCE_RULE = `The memory records what earlier posts said. It is not evidence for anything
more: build no new numbers, results or stories on it. What the series memory
says earlier posts announced may be stated without support from the research.`;

const PRECEDENCE = `If the request below conflicts with the series brief, follow the request. If a
VOICE instruction conflicts with the series brief, follow the brief.`;

const REFINE_CLOSE = `The series brief and memory are background. Use them only where the new
revision request calls for it; they are not a reason to change anything else.`;

/** A switch, so the enum is read when asked for (see `generationSystemPrompt`). */
function typeRules(type: ArtifactType): string[] {
  switch (type) {
    case ArtifactType.POLL:
      return [
        "The series memory may inform the poll's question and commentary, never its answer options.",
      ];
    case ArtifactType.DOCUMENT:
      return [
        'The limit of one reference covers the slides and the commentary together. The Design System still decides how the document looks.',
      ];
    default:
      return [];
  }
}

/**
 * The SERIES section of a generation's user message, or nothing when the Series
 * has neither a brief nor entries: the first post then reads like one outside
 * any Series. `today` is the run's UTC date as `YYYY-MM-DD`.
 */
export function seriesSection(
  { name, brief, entries }: SeriesContext,
  {
    type,
    refining,
    today,
  }: { type: ArtifactType; refining: boolean; today: string },
): string | undefined {
  if (!brief && entries.length === 0) return undefined;

  return [
    `SERIES: ${keepInside(name)}${brief ? `\n${keepInside(brief)}` : ''}`,
    ...(entries.length > 0
      ? [
          `<series_memory>\n${entries.map((entry) => memoryPost(entry, today)).join('\n')}\n</series_memory>`,
          ...(refining ? REFINE_RULES : INITIAL_RULES),
          EVIDENCE_RULE,
          ...typeRules(type),
        ]
      : []),
    PRECEDENCE,
    ...(refining ? [REFINE_CLOSE] : []),
  ].join('\n\n');
}

function memoryPost(
  { publishedAt, whatItSaid, howItWasTold }: SeriesContextEntry,
  today: string,
): string {
  return [
    `<post published="${postAge(publishedAt, today)}">`,
    `What it said: ${keepInside(whatItSaid)}`,
    ...(howItWasTold ? [`How it was told: ${keepInside(howItWasTold)}`] : []),
    '</post>',
  ].join('\n');
}

/**
 * Text the user wrote cannot open or close the section's own tags. Only those
 * two tags are touched, so "<10 ms" and "<b>" read as they were typed.
 */
const keepInside = (text: string): string =>
  text.replace(/<(?=(?:\s*\/\s*)?(?:series_memory|post)\b)/gi, '&lt;');

const DAY_MS = 86_400_000;

/** How long before the run's date a post was published, by UTC calendar day. */
export function postAge(publishedAt: Date, today: string): string {
  const published = publishedAt.toISOString().slice(0, 10);
  const days = (Date.parse(today) - Date.parse(published)) / DAY_MS;

  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  if (days < 14) return 'last week';
  if (days < 60) return `${Math.floor(days / 7)} weeks ago`;
  if (days < 365) return `${Math.min(Math.floor(days / 30), 11)} months ago`;
  if (days < 730) return 'a year ago';
  return `${Math.floor(days / 365)} years ago`;
}
