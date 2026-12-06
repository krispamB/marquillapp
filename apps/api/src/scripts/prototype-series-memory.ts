/**
 * PROTOTYPE, THROWAWAY (issue #299). Never merge to main.
 *
 * Question: does Series memory make six weekly feature posts read as one run,
 * and does it make openings and shapes vary more or less?
 *
 *   bunx ts-node -r tsconfig-paths/register src/scripts/prototype-series-memory.ts \
 *     --out <dir> [--reps 3] [--weeks 6]
 *
 * Real `AgentRunnerService.generate`, real spend, no database. The memory goes
 * in through a wrapper around LLMService, so no production prompt is edited.
 * Writes <dir>/result.json.
 */
import 'dotenv/config';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { mkdirSync, writeFileSync } from 'node:fs';
import { z, type ZodType } from 'zod';
import { AgentRunnerService } from '../agent/agent-runner.service';
import { ArtifactType } from '../database/schemas';
import { LLMProvider, MessageRole, type LLMMessage } from '../llm/interfaces';
import { LlmModule } from '../llm/llm.module';
import { LLMService } from '../llm/llm.service';
import { ResponseParserService } from '../llm/parsers/responseParser.service';

const arg = (name: string, fallback: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? fallback : process.argv[i + 1];
};
const OUT = arg('out', './prototype-series-memory-out');
const REPS = Number(arg('reps', '3'));
const JUDGE_MODEL = 'claude-sonnet-5-5';

const SERIES_NAME = 'Shipping Marquill';
const SERIES_BRIEF =
  'One post for each feature I ship in Marquill, an app where an AI called Mark drafts, designs and schedules LinkedIn content. I build it in public. Readers are founders and solo marketers who want to post regularly but run out of time. First person and plain.';

// What the owner would type each week. Facts come from packages/product.
const WEEKS = [
  { date: '2026-10-06', prompt: 'Shipped this week: scheduling in plain words. You type "next Tuesday 9am" and the post is scheduled. You can reschedule or unschedule it, and it shows on the calendar. Every plan can schedule any number of posts.' },
  { date: '2026-10-13', prompt: 'Shipped this week: live progress. While Mark works you see each step as it happens: research, writing, rendering. When it finishes, the steps fold into one row that says how long it took.' },
  { date: '2026-10-20', prompt: 'Shipped this week: documents. Mark can now make a one-pager or a multi-slide carousel, rendered to PDF and published as a LinkedIn document post.' },
  { date: '2026-10-27', prompt: 'Shipped this week: refining a document. When you ask for a change, Mark edits the document he already made instead of starting over, so the pages you liked stay put.' },
  { date: '2026-11-03', prompt: 'Shipped this week: Design Systems for documents. Six designed looks (Afterglow, Broadside, Colophon, Margin, Overprint, Schematic), and you pick one per document.' },
  { date: '2026-11-10', prompt: 'Shipped this week: a swatch menu for picking a Design System. Each one shows its background, text and accent colours, and hovering previews sample pages before you pick.' },
].slice(0, Number(arg('weeks', '6')));

const CONDITIONS = ['none', 'said', 'said+told', 'full'] as const;
type Condition = (typeof CONDITIONS)[number];
// `list`: today's prompt. `open`: the forced list removed, as the owner wants.
// Round 1 ran both; round 2 runs `open` only.
const PROMPTS: readonly ('list' | 'open')[] = ['open'];
type PromptKind = (typeof PROMPTS)[number];

const MEMORY_RULES = `Most readers will see this post on its own, not the posts before it, so write it
to make complete sense without them. Use the series memory for two things. First,
keep facts consistent with what earlier posts announced, and move the story forward
instead of explaining the same thing again. Second, when it gives this reader
something they need, make at most one reference to an earlier post, naming what
that post announced. Many posts need no reference at all.
Someone who follows the whole series should find this post fresh: open it and shape
it in the way that suits this week's news and holds a scrolling reader, which is
rarely the way the recent posts did it.`;

interface Post {
  week: number;
  date: string;
  text: string;
  said: string;
  told: string;
  promptTokens: number;
  memoryChars: number;
}

// Round 1 gave exact dates, and Mark quoted them ("shipped on October 20").
const ago = (n: number) => (n === 1 ? 'last week' : `${n} weeks ago`);

function memoryBlock(condition: Condition, prior: Post[]): string {
  const head = `SERIES: ${SERIES_NAME}\n${SERIES_BRIEF}`;
  if (condition === 'none' || prior.length === 0) return head;
  const items = prior.map((p, i) => {
    const body =
      condition === 'full'
        ? p.text
        : condition === 'said'
          ? `What it said: ${p.said}`
          : `What it said: ${p.said}\nHow it was told: ${p.told}`;
    return `<post published="${ago(prior.length - i)}">\n${body}\n</post>`;
  });
  return `${head}\n\n<series_memory>\n${items.join('\n')}\n</series_memory>\n\n${MEMORY_RULES}`;
}

function swap(text: string, pattern: RegExp, replacement: string): string {
  if (!pattern.test(text)) throw new Error(`Prompt changed: ${pattern}`);
  return text.replace(pattern, replacement);
}

function openStructure(system: string): string {
  const s = swap(
    system,
    /- Carry the useful part in a list:[\s\S]*?not emojis\.\n/,
    `- Choose the structure yourself: whatever makes this particular post easiest to
  read and most likely to hold someone who is scrolling.\n`,
  );
  return swap(
    s,
    /- Make it worth saving\.[\s\S]*?with its source\.\n/,
    `- Make it worth the reader's time. Leave them with something concrete they did
  not have before.\n`,
  );
}

@Module({ imports: [ConfigModule.forRoot({ isGlobal: true }), LlmModule] })
class PrototypeModule {}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const app = await NestFactory.createApplicationContext(PrototypeModule, {
    logger: ['error', 'warn'],
  });
  const llm = app.get(LLMService);
  const parser = app.get(ResponseParserService);
  const config = app.get(ConfigService);
  const writerModel = config.getOrThrow<string>('GENERATION_MODEL');
  const spend = { posts: 0, entries: 0, judge: 0 };

  async function ask<T>(
    kind: 'entries' | 'judge',
    model: string,
    system: string,
    user: string,
    name: string,
    schema: ZodType<T>,
  ): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try {
        const r = await llm.complete(
          LLMProvider.ANTHROPIC,
          [
            { role: MessageRole.System, content: system },
            { role: MessageRole.User, content: user },
          ],
          { model, max_tokens: 8192, responseSchema: { name, schema } },
        );
        spend[kind] += r.usage.cost;
        return parser.parseWithSchema(r.text, schema) as T;
      } catch (error) {
        if (attempt === 2) throw error;
      }
    }
  }

  async function runSeries(kind: PromptKind, condition: Condition, rep: number) {
    const posts: Post[] = [];
    for (const [week, { date, prompt }] of WEEKS.entries()) {
      const block = memoryBlock(condition, posts);
      const wrapped = {
        complete: (
          provider: LLMProvider,
          messages: LLMMessage[],
          options: Parameters<LLMService['complete']>[2],
        ) =>
          llm.complete(
            provider,
            messages.map((m, i) => {
              if (i === 0 && m.role === MessageRole.System && kind === 'open')
                return { ...m, content: openStructure(m.content) };
              if (i === 1 && m.role === MessageRole.User)
                return { ...m, content: swap(m.content, /\n\nBRIEF:\n/, `\n\n${block.replace(/\$/g, '$$$$')}\n\nBRIEF:\n`) };
              return m;
            }),
            options,
          ),
      } as unknown as LLMService;
      let promptTokens = 0;
      const result = await new AgentRunnerService(wrapped, parser, config).generate(
        { type: ArtifactType.POST, prompt, today: date },
        {
          onUsage: (u) => {
            spend.posts += u.cost ?? 0;
            promptTokens += u.promptTokens ?? 0;
          },
        },
      );
      const text = (result.content as { commentary: string }).commentary;
      // Written for every condition, so the samples show what Mark would keep.
      const entry = await ask(
        'entries',
        writerModel,
        'You keep short notes on published LinkedIn posts so a writer can continue the series later. Return JSON {"said": "...", "told": "..."}. "said": what the post announced, claimed or promised, in one to three sentences. "told": how it was told (how it opened, how it was shaped, how it ended), in one or two sentences. Paraphrase; never quote the post. Add nothing the post does not contain.',
        text,
        'memory_entry',
        z.object({ said: z.string(), told: z.string() }),
      );
      posts.push({ week: week + 1, date, text, ...entry, promptTokens, memoryChars: block.length });
    }
    console.log(`done ${kind} ${condition} #${rep}`);
    return { kind, condition, rep, posts };
  }

  const series = await Promise.all(
    Array.from({ length: REPS }, (_, rep) =>
      PROMPTS.flatMap((k) => CONDITIONS.map((c) => runSeries(k, c, rep))),
    ).flat(),
  );
  const save = (extra: object) =>
    writeFileSync(
      `${OUT}/result.json`,
      JSON.stringify({ writerModel, judgeModel: JUDGE_MODEL, seriesBrief: SERIES_BRIEF, weeks: WEEKS, memoryRules: MEMORY_RULES, spend, series, ...extra }, null, 2),
    );
  save({});

  const show = (posts: Post[]) =>
    posts.map((p) => `<post n="${p.week}">\n${p.text}\n</post>`).join('\n');
  const facts = WEEKS.map((w, i) => `${i + 1}. ${w.prompt}`).join('\n');

  // Labels: one blind call per run; the judge never learns the condition.
  const labels = await Promise.all(
    series.map(async (s) => ({
      kind: s.kind, condition: s.condition, rep: s.rep,
      ...(await ask(
        'judge',
        JUDGE_MODEL,
        `You label a run of weekly LinkedIn posts. Return JSON only.
For each post: "opening": its opening move in 2-5 words; "shape": its overall structure in 2-5 words; "ending": its closing move in 2-5 words; "callbacks": how many distinct references it makes to an earlier post or to a feature an earlier post announced as earlier news (naming a feature only as part of this week's news is not a callback); "callbackWelcome": true if every callback helps a reader who never saw the earlier post, null if there are none; "wrong": claims about the author's past, users, results or the product that the supplied facts and earlier posts do not support, each as a short string.
For the run: "distinctOpenings", "distinctShapes", "distinctEndings": how many genuinely different ones there are, grouping near-identical moves.`,
        `FACTS THE AUTHOR SUPPLIED, BY WEEK:\n${facts}\n\nAUTHOR'S SERIES BRIEF:\n${SERIES_BRIEF}\n\n${show(s.posts)}`,
        'run_labels',
        z.object({
          posts: z.array(z.object({
            opening: z.string(), shape: z.string(), ending: z.string(),
            callbacks: z.number(), callbackWelcome: z.boolean().nullable(),
            wrong: z.array(z.string()),
          })),
          distinctOpenings: z.number(), distinctShapes: z.number(), distinctEndings: z.number(),
        }),
      )),
    })),
  );
  save({ labels });

  // Rankings: the four conditions side by side, order rotated so position cancels.
  const rankings = await Promise.all(
    PROMPTS.flatMap((kind) =>
      Array.from({ length: REPS }, (_, rep) => rep).flatMap((rep) =>
        [0, 1, 2, 3].map(async (shift) => {
          const order = CONDITIONS.map((_, i) => CONDITIONS[(i + shift) % 4]);
          const r = await ask(
            'judge',
            JUDGE_MODEL,
            'Four versions (A-D) of the same six-week LinkedIn series follow. Return JSON with two orderings of the letters, best first, and one sentence of reasoning: "connected": which reads most like one continuing story by one author; "follow": which a founder would rather keep reading week after week, judging each post on its own merits and the run for freshness.',
            order.map((c, i) => `<version id="${'ABCD'[i]}">\n${show(series.find((s) => s.kind === kind && s.condition === c && s.rep === rep)!.posts)}\n</version>`).join('\n\n'),
            'ranking',
            z.object({ connected: z.array(z.enum(['A', 'B', 'C', 'D'])), follow: z.array(z.enum(['A', 'B', 'C', 'D'])), why: z.string() }),
          );
          const name = (l: string) => order['ABCD'.indexOf(l)];
          return { kind, rep, shift, order, connected: r.connected.map(name), follow: r.follow.map(name), why: r.why };
        }),
      ),
    ),
  );
  save({ labels, rankings });
  console.log('spend USD', spend);
  await app.close();
}

main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
