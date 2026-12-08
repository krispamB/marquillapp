# LinkedIn dwell time, saves, and AI-content detection

What LinkedIn penalizes in AI-generated content, what it rewards, and how both changed the artifact generation prompts in `src/agent/prompts/artifact-generation.prompts.ts`.

Researched on 2026-10-31. Each finding has a label:

- **Official**: a LinkedIn statement, from LinkedIn's site or a LinkedIn executive quoted in the press.
- **Third-party**: data or observation from an analytics vendor or publication.
- **Speculative**: commentary with no data, or an inference.

LinkedIn does not publish its ranking weights. Anything more precise than "LinkedIn reduces generic content and engagement bait" is third-party or speculative, and the prompts treat it as a reasonable proxy rather than a rule.

## Findings

### 1. LinkedIn reduces generic, AI-sounding content

- **Official.** On 12 Mar 2026 LinkedIn rebuilt the feed on LLM-based generative recommenders. It said it would reduce "repetitive, low-substance posts and engagement bait", recycled and click-driven posts, engagement pods and comment automation, and favor "genuine insight, actionable ideas, and thoughtful perspectives". ([LinkedIn News](https://news.linkedin.com/2026/ImprovingTheFeed))
- **Official, via press.** In May 2026 Laura Lorenzetti (VP, Executive Editor) said: "It's ok to use AI to help you write, but your posts and comments need to represent your voice and your perspectives." Generic AI content that lacks a distinct human perspective gets less reach, often staying inside first-degree connections. Posts aren't deleted. The classifier is trained on human-labeled "generic vs original" posts. ([Entrepreneur](https://www.entrepreneur.com/business-news/linkedin-is-fighting-back-against-ai-slop-and-ai-comments))
- **Official, via press.** On 30 Jul 2026 LinkedIn added a "Seems like AI slop" menu option that works like "not interested". LinkedIn reported more than 1M clicks in two weeks and a 40% drop in views of content it classifies as slop. It also replaced the "enhance your post" AI rewrite with a proofreader. Authors see a Post Analytics notice when a post is flagged. ([Superpower Daily](https://superpowerdaily.com/posts/linkedin-details-ai-slop-crackdown-after-a-million-users-flag-posts), [Depost](https://depost.ai/blog/linkedin-ai-slop))
- **Third-party.** Originality.ai estimated that 54% of long LinkedIn posts were likely AI-written, and that likely-AI posts got about 45% less engagement. It is a vendor study using the vendor's own detector. ([Originality.ai](https://originality.ai/blog/ai-content-published-linkedin))
- **Speculative.** LinkedIn names no stylistic tells. Its stated target is the lack of a point of view and of lived experience. The usual lists of tells (em dashes, "It's not X, it's Y", forced triads, tidy closing morals, emoji-bullet walls, hashtag stuffing) come from commentators. They are still good proxies for "generic", and readers who click the slop button react to them.

### 2. Engagement bait

- **Official.** "Comment to agree" prompts, engagement pods, comment automation and fake-conversation tools are reduced (March 2026 announcement above).
- **Third-party / speculative.** "Comment X to get the PDF" gates and first-comment links are widely said to cost reach. No official figure exists. "Agree?", "Thoughts?" and "Like if..." fall under "comment to agree", and they are also the generic-ending tell.

### 3. Polls

- **Third-party.** AuthoredUp (March 2025 to February 2026): polls have the highest reach multiplier (1.78x the profile median) and the lowest engagement. Specific, niche questions outperformed generic and yes/no ones. Four options, context text above the poll and a 3-day duration worked best. ([AuthoredUp](https://authoredup.com/blog/linkedin-polls))
- **Official, older / speculative.** LinkedIn said in 2023 that it would show fewer polls used as engagement bait. A poll that only farms votes ("Which is better?") fits the 2026 engagement-bait category.

### 4. Carousels (document posts)

- **Third-party.** Document reach fell about 43% between mid-2024 and mid-2025, but carousels still reach 1.39x the baseline, compared with 1.07x for text. ([AuthoredUp](https://authoredup.com/blog/linkedin-360brew))
- **Third-party, weak.** Completion rate and save rate are what practitioners track. Recommended slide counts range from 5 to 15, with no rigorous study behind them. ([Socialinsider](https://www.socialinsider.io/blog/linkedin-carousel/))
- **Speculative.** Likely low-effort signals: generic template text, one idea stretched across many slides, no concrete data or example, and a "comment for the PDF" gate.

### 5. Dwell time and saves

- **Official.** Ranking uses each member's long interaction history and professional signals. LinkedIn has described skip and dwell-time models since 2020 and now shows saves in post analytics. It publishes no weights. ([VentureBeat](https://venturebeat.com/orchestration/how-linkedin-replaced-five-feed-retrieval-systems-with-one-llm-model-at-1-3))
- **Third-party.** A save is said to drive about 5x the reach of a like and 2x a comment. Long, substantive comments outrank quick reactions. Hashtags matter little. (AuthoredUp, above)
- **Speculative.** That the first two lines above "see more" decide dwell, and specific dwell-time thresholds such as 61 seconds, have no primary source. The "see more" fold is real, though, and a reader who doesn't expand the post adds no dwell time.

### 6. Expertise

- **Official.** LinkedIn uses LLMs to understand post topics and matches them against profile details and engagement history. It favors "knowledge and advice" content.

## How the prompts changed

The three prompts share a `FEED RULES` block, and each prompt has its own format rules for dwell time and saves. The block is the same for all three except its first rule: POLL and DOCUMENT ask for something to save, and POST has its own wording since [#306](https://github.com/krispamB/marquillapp/issues/306) (see [Why POST no longer asks for a list](#why-post-no-longer-asks-for-a-list)).

### `FEED RULES`

| Rule | Why |
| --- | --- |
| POLL and DOCUMENT only: give the reader something to save: a checklist, numbered steps, a named framework, a specific tool and what it's for, or a sourced number | Saves are reported as the strongest signal (finding 5). Matches LinkedIn's stated preference for "actionable ideas" (finding 1). |
| POST only: make it worth the reader's time, and leave them with something concrete they did not have before | Keeps the aim of useful, "actionable" content (finding 1) without naming formats, so Mark chooses the structure. |
| Be specific with the details Mark was given, or in the reasoning when there are none; one idea per post; take a defensible position | LinkedIn's classifier targets generic content with no point of view (finding 1). |
| Lead with the author's experience when the brief gives it | "Represent your voice and your perspectives" (finding 1). The `FACTS` block forbids inventing any. |
| No engagement bait: "Agree?", "Thoughts?", "Like if...", comment-for-link gates, tagging | Officially reduced (finding 2). |
| Avoid the listed AI tells, including em dashes, "It's not X, it's Y", reflexive triads, rhetorical openers, emoji bullets, tidy morals and more than 3 hashtags | Proxies for "generic" that readers react to with the slop button (finding 1, speculative). The old post prompt banned only em dashes and "not just X, but Y"; polls and documents now get the same list. |

### `FACTS`

All three prompts, for first drafts and refinements, end with a `FACTS` block ([#318](https://github.com/krispamB/marquillapp/issues/318)). "Never invent experience, results, clients or numbers" was already a rule, but Mark still presented invented teams, results and product details as fact. The likely cause, not confirmed, is that other rules asked for a number, a situation or a concrete example whatever the brief contained, and nothing said what to do without one.

- **What the owner allows when the brief has no example:** general reasoning, or an example any reader can see is hypothetical. Never an invented event, client, result or product detail, and no bracketed gap for the user to fill in.
- **It overrides everything else in the prompt,** including a style preset such as `storytelling` that asks for a personal narrative.
- **The rules that asked for specifics now depend on what Mark was given:** the shared "be specific" rule, the POST opening, the POLL context line, and the DOCUMENT page and cover rules.

The effect has not been measured. The owner chose to ship the wording without a paid before-and-after run and judge it in use. If Mark still invents, the next step to consider is a check of the draft against the brief, not more wording.

### Post

- **Hook above the fold.** The first two lines must state a specific claim, or a number, result or situation Mark was given. No throat-clearing and no rhetorical question. (Finding 5.)
- **Scannable layout.** Paragraphs of one to three sentences with blank lines between them. A single-sentence line can land a key point, but not every line: post-wide one-line-per-sentence "broetry" is itself a known tell. This is how the prompt reconciles scannability with finding 1.
- **Mark chooses the structure.** Whatever makes this particular post easiest to read and most likely to hold someone who is scrolling. A list is still allowed, and if Mark uses one its items get plain "-" or "1." markers, not emojis. This replaced a rule that put the useful part of every post in a list; the next section says why.
- **Length 150-300 words.** Long enough to hold attention, with no padding. Speculative target.
- **Closing.** One takeaway, or a specific question the author would really want answered. The old "close with a takeaway" rule invited the tidy moral, so the question is now optional and the generic one is banned.
- **No links** unless the brief asks for one (finding 2, speculative).

#### Why POST no longer asks for a list

The first version of these rules told Mark to carry the useful part of every post in a list of numbered steps, a checklist or a 3-7 item framework, and the shared save rule named the same formats. The reasoning was that a list makes a post worth saving. That was an inference from the third-party save figures in finding 5, not something LinkedIn has said.

The Series prototype ([#299](https://github.com/krispamB/marquillapp/issues/299)) showed what the two rules did in practice. In its first round, all 72 posts written with them contained a list, and none of the 72 written with the wording above did. The rules fixed the structure of every post, whatever it was about. The owner wants Mark to choose the structure for readability and for holding a scrolling reader, so #306 replaced both rules for POST with the wording the prototype tested. It then added the line about list markers, because a sample post written without it had a list with no markers.

What the prototype does not show:

- **It was small and narrow.** It used one model (Haiku 5.5) and one set of six weekly product-feature briefs, with three runs per condition.
- **It did not measure reach, saves or dwell time.** Nothing was published, so it is not evidence that posts without lists perform better on LinkedIn.
- **It did not show that structures become varied.** Removing the rules removed the lists, but structures barely changed between the memory conditions it compared.
- **It did not show that Mark still uses a list when one fits.** None of the 72 posts had one, and no brief was written to call for one.

POLL and DOCUMENT keep the save rule, word for word, because the prototype did not test them.

### Poll

- **Commentary is always written.** Previously it was optional. It now gives context and stakes, the author's take or the options explained, and what happens with the results, so the post has value for someone who doesn't vote. This is where dwell time for a poll comes from.
- **Niche, specific question.** No generic yes/no and no "Which is better?" (finding 3).
- **Four options preferred**, with "Something else" as the last option when the set can't be exhaustive. This replaces the old "collectively exhaustive" rule, which pushed toward bland options.
- **Default duration of 3 days**, previously 7 in the example (finding 3).

### Document (carousel)

- **Built to be saved.** A framework, checklist, template, before-and-after or tool list, with one idea per page, concrete enough to act on (findings 4 and 5).
- **Specific cover.** The cover states what the reader will be able to do, or a result Mark was given, not a topic label.
- **Numbered steps and no filler pages**, so each page earns the swipe. This aims at completion rate (finding 4). The page count is still set by the Design System.
- **Recap page at the end**, for screenshots and saves. No "comment for the PDF" page and no "follow for more" page (finding 2).
- **Short commentary.** Two to four short paragraphs with a specific opener and no bait.

## Not changed

- Output contracts, schema limits and the HTML/CSS rules are unchanged.
- The VOICE and RESEARCH grounding rules are unchanged. VOICE still has top priority for tone, so a style preset can override the default rhythm.
- The token figures in [artifact-prompt-token-budget.md](artifact-prompt-token-budget.md) are now stale: each prompt grew by the `FEED RULES` block and its own new rules. Re-run `src/scripts/prompt-token-report.ts` to refresh them.

## Checking the effect

Use the [text eval runbook](text-eval-runbook.md) and the [document eval runbook](document-eval-runbook.md) to compare drafts before and after. Production signals to watch, from LinkedIn post analytics: saves, "see more" expansions where available, and any "flagged by community feedback" notices.
