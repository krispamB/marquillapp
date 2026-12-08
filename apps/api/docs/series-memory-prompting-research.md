# Series memory: prompting for continuity without repetition

Research for [#296](https://github.com/krispamB/marquillapp/issues/296), part of the Series map [#293](https://github.com/krispamB/marquillapp/issues/293). It covers what primary sources say about giving Mark a history of its own earlier posts: whether that makes new posts more alike, how to phrase callback limits, how to make Mark vary hooks, structures and calls to action, and whether compact entries or full prior text work better. The prototype ticket [#299](https://github.com/krispamB/marquillapp/issues/299) should test the open points listed at the end.

Researched on 2026-12-05. Each finding has an evidence label:

- **Strong**: peer-reviewed or replicated, and close to our setup.
- **Moderate**: a provider's own guidance, or a single study whose setup differs from ours (older or smaller models, a different task).
- **Thin**: a preprint, an indirect result, or our own inference. Treat it as a hypothesis for #299.

Our setup is a frontier hosted model (Claude Haiku/Sonnet 5.5) writing a 150-300 word LinkedIn post. Its prompt holds the Series brief plus every prior memory entry (about 80 tokens each, so about 4k tokens for a year). No study tests that exact setup, so every magnitude below is borrowed from a nearby one.

## Short answer

1. **Yes, by default.** Prior outputs in context pull new outputs toward them. Models reinforce whatever already appears in their context, and the memory block was the prompt part that cut diversity most in an agent study. Aligned models are already homogeneous before any memory is added. The effect reverses when the prompt explicitly asks for something different from the prior outputs, but that can cost quality.
2. **Callbacks.** Say what to do rather than what to avoid, give the reason, and set a concrete budget (for example, at most one reference, and only when it tells the reader something they need). Put the rule after the memory block. No study measures callback frequency, so the budget must be tuned in #299.
3. **Variety.** The strongest lever is to ask explicitly for an output that differs from the listed prior ones. A safer form of the same lever is to have code pick the next hook and structure type from a taxonomy, excluding recent ones, and state it as a positive instruction. Sampling settings are not available: the Anthropic API version the app uses rejects `temperature`, `top_p` and `top_k`. Even where they exist, temperature only weakly raises novelty.
4. **Entries, not full text.** No head-to-head study exists for this task. The indirect evidence (fewer verbatim tokens to copy, deduplicated cues beating all prior outputs, and both major providers storing memory as compact notes) favours short structured entries.

## 1. Do prior outputs in context make new outputs more alike?

**Mechanism: models reinforce what is already in context.** *Strong.*

- Language models tend to repeat earlier sentences, and the effect is self-reinforcing: the more often a sentence appears in the context, the more likely the model is to generate it again. Sentences that were likely to begin with reinforce more strongly. ([Xu et al., *Learning to Break the Loop*, NeurIPS 2022](https://arxiv.org/abs/2206.02369))
- Transformers have attention circuits ("induction heads") that copy a sequence forward when an earlier pattern repeats. The authors propose these as the main mechanism of in-context learning, with causal evidence in small models and correlational evidence in large ones. ([Olsson et al., *In-context Learning and Induction Heads*, Anthropic, 2022](https://arxiv.org/abs/2209.11895))

Inference (*Thin*): a prior post's hook or CTA in the prompt is a pattern the model can copy forward. The more verbatim text from prior posts the prompt holds, the more there is to copy.

**Memory in the prompt reduces diversity.** *Moderate* (one preprint, LLaMA 3, multi-agent dialogue rather than posts).

- In LLM-agent conversations, diversity falls over time with the full prompt. Of the prompt blocks, memory constrained diversity most: removing it lowered mean pairwise similarity from 0.791 to 0.736 and raised distinct-3 from 0.535 to 0.636. Removing only the previous-dialogue block barely changed diversity (0.802 / 0.538). Block order mattered: reversing it sharply lowered both diversity and quality. ([Chu et al., *Exploring and Controlling Diversity in LLM-Agent Conversation*, arXiv 2412.21102, 2025](https://arxiv.org/html/2412.21102v2))

**Aligned models start out homogeneous.** *Strong.*

- Writing with InstructGPT, but not base GPT-3, significantly reduced lexical and content diversity, and the drop came from the model's text, not the users'. ([Padmakumar & He, *Does Writing with Language Models Reduce Content Diversity?*, ICLR 2024](https://arxiv.org/abs/2309.05196))
- Stories written with AI ideas were rated more creative individually but were more similar to each other than human-only stories. ([Doshi & Hauser, *Science Advances* 10, eadn5290, 2024](https://pmc.ncbi.nlm.nih.gov/articles/PMC11244532))
- Across 26K open-ended queries, single models repeatedly produce similar answers ("intra-model repetition"), and different models produce strikingly similar answers to each other. ([Jiang et al., *Artificial Hivemind*, NeurIPS 2025 Datasets & Benchmarks, oral](https://arxiv.org/abs/2510.22954))
- Larger models within a family are often less diverse than smaller ones (Llama 3 1B: 6.74 distinct generations out of 10; 405B: 3.20), and each alignment stage reduces diversity further, DPO most of all. ([Zhang et al., *NoveltyBench*, arXiv 2504.05228](https://arxiv.org/html/2504.05228))
- One cause is typicality bias in preference data: annotators favour familiar text, so post-training sharpens the model toward the typical answer. ([Zhang et al., *Verbalized Sampling*, arXiv 2510.01171](https://arxiv.org/abs/2510.01171))
- Anthropic's own prompting guide tells Claude, for frontend work: "You tend to converge toward generic, 'on distribution' outputs", and notes that Claude "still tend[s] to converge on common choices ... across generations" even with the guidance in place. ([Anthropic, Prompting best practices, "Frontend design"](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices))

The practical point: without memory, Mark's posts in a Series already drift toward the same hook and shape. Memory can make that worse (copying) or better (if it is used as an explicit contrast set).

**Instructed contrast reverses the effect, at a cost.** *Moderate.*

- NoveltyBench's most effective method was "in-context regeneration": "After each generation, we explicitly ask the model to provide a different answer while keeping all previous answers in the conversation context." With it, all three tested models roughly matched the diversity of human writers. Paraphrasing the prompt and system-prompt instructions were "only marginally effective". ([Zhang et al., NoveltyBench](https://arxiv.org/html/2504.05228))
- On Llama3-8B-Instruct, a history-conditioned "diverse prompt" baseline reached the highest distinct count (6.58 vs 4.02 baseline) but its quality score fell from 7.97 to 4.73. Temperature 1.3 gave 4.63 distinct at 7.69 quality. ([Ruan et al., *G2: Guided Generation*, arXiv 2511.00432](https://arxiv.org/html/2511.00432)) Small 7-8B models; whether frontier models lose that much quality is untested (*Thin*).

**Magnitude for Series.** *Thin.* No source measures our case: 80-token digests rather than full posts, a frontier model, and a week between posts. The direction is well supported, but the size is not. #299 has to measure it.

## 2. Phrasing callbacks so they happen, but rarely

No study measures how often a model makes back-references, or how to cap them. The guidance below is provider prompting advice applied to this problem.

- **Say what to do, not what to avoid.** Anthropic: "Tell Claude what to do instead of what not to do", for example "Your response should be composed of smoothly flowing prose paragraphs" instead of "Do not use markdown". ([Anthropic, Prompting best practices, "Control the format of responses"](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices)) *Moderate.*
- **Negations are unreliable, though older evidence overstates this.** On 2022-era models, performance on negated instructions got worse as models scaled. ([Jang et al., arXiv 2209.12711, 2022](https://arxiv.org/abs/2209.12711)) Telling a model to avoid one subject and discuss another (the "Pink Elephant Problem") was treated as something that needed fine-tuning, and the fine-tuned 13B model beat a prompted baseline. ([Castricato et al., arXiv 2402.07896, 2024](https://arxiv.org/abs/2402.07896)) Both studies predate current models. *Thin* for Claude 5.5, but it argues against a prompt that lists banned phrases such as "as I mentioned last week" verbatim, since the list itself puts the phrase in context.
- **Give the reason.** Anthropic: explaining why a rule matters lets Claude "generalize from the explanation" (their example: no ellipses because a text-to-speech engine will read the output). ([Anthropic, "Add context to improve performance"](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices)) *Moderate.* For Series, the reason is that most readers see one post, not the run, so each post must stand alone.
- **Be literal and concrete.** Current models follow instructions closely and literally. OpenAI says GPT-4.1 is "trained to follow instructions more closely and more literally than its predecessors" ([OpenAI, GPT-4.1 prompting guide](https://developers.openai.com/cookbook/examples/gpt4-1_prompting_guide)), and Anthropic's model guides list "literal instruction following" as a behaviour of Sonnet 5 and Opus 4.8 ([Anthropic](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices)). A vague "reference earlier posts naturally" invites a reference in every post; a numeric budget does not. *Moderate.*
- **Put the rule after the memory.** If instructions conflict, GPT-4.1 "tends to follow the one closer to the end of the prompt", and with long context OpenAI recommends instructions at both the beginning and end. ([OpenAI, GPT-4.1 prompting guide](https://developers.openai.com/cookbook/examples/gpt4-1_prompting_guide)) Anthropic recommends long material at the top with the query at the end, which improved quality "by up to 30 percent in tests" on 20k+ token inputs. ([Anthropic, "Long context prompting"](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices)) *Moderate*; our 4k-token block is below the size those tests target.

Draft wording for #299 to test (our synthesis, *Thin*):

```text
<series_memory> ... entries, oldest first ... </series_memory>

Most readers will see this post on its own, not the posts before it. Write it so it
makes complete sense without them. Use the series memory for two things: keep facts
consistent with what earlier posts announced, and, when it adds something the reader
needs, make at most one reference to an earlier post. Name what that post announced
(for example "the scheduling feature from two weeks ago"), not the act of posting.
Most posts in a series need no reference at all.
```

## 3. Making Mark vary hooks, structures and calls to action

**Ask for contrast explicitly, with the prior patterns in view.** *Moderate.* This is NoveltyBench's in-context regeneration applied to entries instead of full answers. The G2 result shows the risk: on small models, contrast-at-all-costs lowered quality. Ask for an opening that differs from the listed ones, and keep the quality constraints in the prompt.

**Use distinct, deduplicated cues rather than every prior output.** *Thin* (one preprint). G2 argues against conditioning on "all previous outputs, which may contain redundant or overlapping content", and selects a small representative subset so the prompts are "anchored in distinct and non-redundant semantic cues". Its method beat temperature scaling on diversity while keeping quality near baseline (Llama3-8B: 54.64 diversity / 7.79 quality vs 51.20 / 7.69). ([Ruan et al., G2](https://arxiv.org/html/2511.00432)) For Series, this means a summary such as "hook types used: specific number ×3, customer story ×1" is a better contrast set than twelve raw hooks.

**Let code choose the pattern, and state it positively.** *Thin* (our inference, built on the two sources above plus Anthropic's positive-framing guidance). Have code count the hook, structure and CTA types in the entries, pick a type not used in the last few posts, and tell Mark "Open with a short customer scenario" rather than "Don't open with a number". This turns an avoid-list into a positive instruction, keeps used hooks verbatim out of the instruction text, and makes variety testable, since the requested type can be checked against the output. It needs a fixed taxonomy of hook, structure and CTA types, which is also what the memory entry should record.

**Don't give sample phrases to copy.** *Moderate.* OpenAI: when a prompt includes sample phrases, "models can use those quotes verbatim and start to sound repetitive to users. Ensure you instruct the model to vary them as necessary." ([OpenAI, GPT-4.1 prompting guide](https://developers.openai.com/cookbook/examples/gpt4-1_prompting_guide)) Anthropic: make examples "diverse ... vary enough that Claude doesn't pick up unintended patterns". ([Anthropic, "Use examples effectively"](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices)) A memory entry's `hook` field quoting the published first line verbatim is a sample phrase.

**Remove structure rules that force sameness.** *Repo finding.* The current post prompt requires every post to "Carry the useful part in a list: numbered steps, a checklist, or a short bulleted framework of 3-7 items" (`apps/api/src/agent/prompts/artifact-generation.prompts.ts`). Inside a Series, that rule fixes the structure of every post regardless of memory. Structure variety needs that rule to become one option among several.

**Verbalized sampling.** *Moderate.* Asking the model to produce several candidates with probabilities, then choosing one, raised creative-writing diversity 1.6-2.1x over direct prompting, without hurting factual accuracy or safety; more capable models benefited more. ([Zhang et al., *Verbalized Sampling*, arXiv 2510.01171](https://arxiv.org/abs/2510.01171)) A cheap variant: ask Mark for three candidate hooks of different types, then pick the one least like the entries. It costs output tokens.

**Sampling settings are not a lever.**

- The app calls Anthropic on API version `2026-10-21`, which returns a 400 for `temperature`, `top_p` and `top_k` on every model, and Haiku, Sonnet and Opus 5.5 accept only the default anyway (`apps/api/docs/anthropic-provider-design.md`, `apps/api/src/llm/strategies/anthropic.strategy.ts`). *Repo finding.*
- Even where available, temperature is weakly correlated with novelty, moderately correlated with incoherence, and unrelated to typicality. ([Peeperkorn et al., *Is Temperature the Creativity Parameter of LLMs?*, ICCC 2024](https://arxiv.org/abs/2405.00492)) *Moderate.*
- Min-p sampling improves quality and diversity at high temperature in open models ([Nguyen et al., ICLR 2025](https://arxiv.org/abs/2407.01082)), but hosted Claude does not expose it.

## 4. Compact entries vs full prior text

There is no direct comparison for this task. *Thin* overall. The indirect evidence:

- **Copy material.** Self-reinforcement and induction-style copying work on tokens in context ([Xu et al.](https://arxiv.org/abs/2206.02369); [Olsson et al.](https://arxiv.org/abs/2209.11895)). Full posts put whole hooks, sentence rhythms and CTAs into the prompt; an 80-token entry exposes far less. *Thin* (inference from mechanism).
- **Memory size and diversity.** Memory was the prompt block that cut diversity most, and pruning prompt content by attention raised it (distinct-3 0.535 to 0.594 at λ = 0.85). ([Chu et al.](https://arxiv.org/html/2412.21102v2)) Less prior text, more variety. *Moderate.*
- **Deduplicated cues.** G2's case for representative, non-redundant cues over all prior outputs (above). *Thin.*
- **Continuity needs facts, not prose.** Callbacks need to know what was announced and when. That fits in an entry; nothing in the sources suggests full text improves factual consistency at this scale. *Thin.*
- **Provider precedent.** ChatGPT keeps "saved memories" (short notes the user can view and delete) plus insights drawn from chat history, and deleting a chat does not delete its memories. ([OpenAI, *Memory and new controls for ChatGPT*](https://openai.com/index/memory-and-new-controls-for-chatgpt/)) Claude gives each project its own memory, first as a single synthesized summary updated every 24 hours and now as individual topics users can view, edit and delete; full past chats are reached only through a RAG search tool. ([Anthropic, *Bringing memory to Claude*](https://claude.com/blog/memory); [Claude Help Center](https://support.claude.com/en/articles/11817273-use-claude-s-chat-search-and-memory-to-build-on-previous-context)) Both inject compact notes, not transcripts. This is design precedent, not evidence of output quality; neither provider publishes the injected format or an evaluation.
- **Length is not a concern.** At about 4k tokens, the block is well under the 20k+ token range where Anthropic's long-context advice applies, and the "lost in the middle" effect ([Liu et al., TACL 2023](https://arxiv.org/abs/2307.03172)) is a weak risk at this size. Wrap entries in XML tags (one per entry, with the date as metadata) and place them above the instructions: Anthropic recommends `<document>`-style tags, and OpenAI found XML worked well in long-context tests while "JSON performed particularly poorly". ([Anthropic](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices); [OpenAI](https://developers.openai.com/cookbook/examples/gpt4-1_prompting_guide)) *Moderate.*

Implication for the entry shape (*Thin*): record the hook, structure and CTA as **types from a fixed taxonomy** plus a short paraphrase, not the published first line verbatim. Types give code something to count for the pattern picker in section 3, and paraphrases keep sample phrases out of the prompt.

## What #299 should measure

Simulate several Series of 8-12 posts (for example, weekly feature releases for a fictional product), with several runs per condition, on Haiku 5.5 and Sonnet 5.5:

| Condition | Prompt gets |
| --- | --- |
| A. No memory | Brief only (homogenisation baseline) |
| B. Full text | Brief + every prior published post |
| C. Entries | Brief + structured entries (verbatim hook quoted) |
| D. Typed entries | Brief + entries with hook/structure/CTA as taxonomy types, paraphrased |
| E. Typed entries + picker | D, plus code picks the next hook/structure/CTA type and states it positively |

Measures:

1. **Repetition.** Hook-type, structure-type and CTA-type repeat rate across a run (an LLM labeler with a fixed taxonomy); n-gram overlap of the first two lines with all prior posts (self-BLEU or distinct-n); embedding similarity of each post to prior posts in its run. This is the main magnitude question from section 1.
2. **Copy leakage.** How often a phrase from the memory block appears verbatim in the new post. This checks the copy-mechanism concern in B vs C vs D.
3. **Avoid-list leakage.** For any condition that names patterns to avoid, how often the named pattern appears anyway, compared with the same condition without the list. This is the pink-elephant concern, untested on current models.
4. **Callback rate and form.** References per post (target: most posts zero, at most one); count of meta-references ("as I mentioned", "last week I shared", "in my previous post") by regex plus a labeler.
5. **Continuity accuracy.** Whether references to earlier posts are factually right (correct feature, correct order), and no contradictions with earlier announcements.
6. **Quality.** Pairwise preference against condition A (an LLM judge, spot-checked by a person), to catch the quality loss G2 saw with forced contrast.
7. **Picker compliance (E).** How often the output uses the requested type.
8. **Cost.** Input tokens per condition; output tokens if a candidates-then-pick variant (verbalized sampling) is tried.

Decide entry shape and prompt wording from 1, 4 and 6 together: a condition that wins on variety but loses on quality or continuity is not a win.

## Sources

Provider guidance and designs:

- Anthropic, [Prompting best practices](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices) (sections: Add context, Use examples effectively, Long context prompting, Control the format of responses, Frontend design)
- OpenAI, [GPT-4.1 prompting guide](https://developers.openai.com/cookbook/examples/gpt4-1_prompting_guide)
- OpenAI, [Memory and new controls for ChatGPT](https://openai.com/index/memory-and-new-controls-for-chatgpt/) (Feb 2024, updated Sep 2024, Apr 2025, Jun 2025)
- Anthropic, [Bringing memory to Claude](https://claude.com/blog/memory) (Sep 2025); [Use Claude's chat search and memory](https://support.claude.com/en/articles/11817273-use-claude-s-chat-search-and-memory-to-build-on-previous-context)

Research:

- Xu et al., [Learning to Break the Loop](https://arxiv.org/abs/2206.02369), NeurIPS 2022
- Olsson et al., [In-context Learning and Induction Heads](https://arxiv.org/abs/2209.11895), 2022
- Padmakumar & He, [Does Writing with Language Models Reduce Content Diversity?](https://arxiv.org/abs/2309.05196), ICLR 2024
- Doshi & Hauser, [Generative AI enhances individual creativity but reduces the collective diversity of novel content](https://pmc.ncbi.nlm.nih.gov/articles/PMC11244532), Science Advances 2024
- Jiang et al., [Artificial Hivemind](https://arxiv.org/abs/2510.22954), NeurIPS 2025 D&B
- Zhang et al., [NoveltyBench](https://arxiv.org/html/2504.05228), arXiv 2025
- Zhang et al., [Verbalized Sampling](https://arxiv.org/abs/2510.01171), arXiv 2025
- Ruan et al., [G2: Guided Generation for Enhanced Output Diversity in LLMs](https://arxiv.org/html/2511.00432), arXiv 2025
- Chu et al., [Exploring and Controlling Diversity in LLM-Agent Conversation](https://arxiv.org/html/2412.21102v2), arXiv 2025
- Jang et al., [Can Large Language Models Truly Understand Prompts? A Case Study with Negated Prompts](https://arxiv.org/abs/2209.12711), arXiv 2022
- Castricato et al., [Suppressing Pink Elephants with Direct Principle Feedback](https://arxiv.org/abs/2402.07896), arXiv 2024
- Peeperkorn et al., [Is Temperature the Creativity Parameter of Large Language Models?](https://arxiv.org/abs/2405.00492), ICCC 2024
- Nguyen et al., [Turning Up the Heat: Min-p Sampling](https://arxiv.org/abs/2407.01082), ICLR 2025
- Liu et al., [Lost in the Middle](https://arxiv.org/abs/2307.03172), TACL 2023

Repo:

- `apps/api/docs/anthropic-provider-design.md` (sampling parameters rejected on API version `2026-10-21`)
- `apps/api/src/agent/prompts/artifact-generation.prompts.ts` (current post constraints, including the mandatory list)
