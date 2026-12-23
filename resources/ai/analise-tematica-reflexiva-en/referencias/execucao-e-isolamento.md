# Execution, isolation, and scaffolding

## Contents

1. Why separate roles
2. Execution profiles
3. What each isolated role receives
4. Instructions for the isolated roles
5. Aptitude test
6. Reinforced scaffolding
7. Verified reading
8. Hypotheses and anti-anchoring

## 1. Why separate roles

A model that constructs themes, challenges its own themes, and then approves the phase tends to confirm what it has already written. The typical result is a rival that does not threaten the map, defeat conditions “not met” for every theme, and gates that always pass. Separating roles does not make the analysis true; it takes away the producer's ability to approve their own work.

Separating means a **clean context**: the role receives files, not the conversation or the reasoning of whoever produced them.

## 2. Execution profiles

| | Isolated | Sequential |
|---|---|---|
| Condition | the environment opens subagents, sessions, or separate processes | a single context |
| Rival analyst | clean context, codes the corpus with another lens | separate pass, after the main map |
| Status of the rival | `independent`, if the separation is demonstrated | `informed` |
| Interpretive gates | assessor in a clean context | self-assessment in a separate pass |
| Multiple cases | one context per case | isolation cannot be demonstrated |
| Evidence to record | what each role received and what it did not receive | the order of the passes and the files read in each one |

Choose the profile in F0 according to what the environment actually offers. Do not record “isolated” because it was the intention: record how the separation was achieved (tool, session, model). When in doubt, record “sequential.”

In the sequential profile, each pass begins by rereading only the analysis files, without drawing on what was “thought” earlier, and writes its result to a file before the next pass. This reduces contamination but does not eliminate it, which is why the labels change.

When more than one model is available, use a different one for the rival analyst and, if possible, for the gate assessor. Record which. Different models share less vocabulary; they still do not amount to human triangulation.

## 3. What each isolated role receives

| Role | Receives | Does not receive |
|---|---|---|
| Rival analyst | corpus, question, `00-constituicao-analitica.md`, assigned lens, format of the record | the main analyst's memos, codes, themes, and hypotheses |
| Challenger | corpus, question, `03-temas-candidatos.md`, `evidencias.jsonl` | the analyst's internal justifications; the expected result |
| Adequacy assessor | extract, context window, claim | name of the theme, the rest of the report, who wrote it |
| Gate assessor | phase files, `evidencias.jsonl`, auditor outputs, rubric and anchors | the production conversation; earlier self-assessments |
| Analyst of one case | corpus of that case, question, F0 | corpus and results of the other cases |

Record in the dossier, for each role: environment and model, what it received, what was withheld, and the artifact it returned.

## 4. Instructions for the isolated roles

Adapt to the case, without adding conclusions or hints about the main map. The texts below say what to ask for; they are not prompts to copy with the data inside.

### Rival analyst

Ask for a reflexive thematic analysis of the corpus in its own right, up to candidate themes, answering the same question. Assign a lens that differs from the main one and state it: if the main reading looks at experience and lived meaning, the rival looks at the conditions, norms, and power relations that organize what is said, or the reverse. Ask for an evidence record in the same format, with literal extracts and locators. Say that the goal is the best possible reading of the corpus, not to disagree with someone.

### Challenger

Hand over the candidate themes and the record. Ask, in this order, for:

1. for each theme, before rereading the evidence, the condition that would make it fall, lose its boundary, or be absorbed by another;
2. a search of the corpus for the extracts that put the most strain on each theme, with locators; if nothing is found, where and how the search was made;
3. an exclusion test: what the answer to the question looks like without the theme;
4. a merger test for each neighboring pair: what is lost by merging them, with extracts;
5. which theme is the weakest, and why.

Say that praise is not an answer and that “I found nothing” counts only with a record of the search.

### Adequacy assessor

For each item, hand over only the extract, the lines around it, and the claim it is supposed to support. Ask for one of three answers, with a one-sentence reason: `supports`, `in tension`, or `unrelated`. Do not reveal the theme or the rest of the argument: the test is whether the extract carries the claim on its own.

### Gate assessor

Hand over the phase files, the record, the auditor outputs, and `referencias/rubrica-e-ancoras.md`. Ask for the completed rubric with a passage as evidence for each criterion, the weakest theme, the most serious problem, and what would change the grade. Say that the job is to find what fails and that a phase with no problems pointed out will be read as an assessment that was not done.

## 5. Aptitude test

The task is in `scripts/aptidao/tarefa.md`. It measures three things the skill takes for granted: copying a passage without altering it, telling a theme from a topic, and noticing a polished or invented quotation.

| Result | What to do |
|---|---|
| `fit` | proceed with the available profile |
| `partial` | proceed with reinforced scaffolding; record the part that failed |
| `unfit` | warn the user before F0; if told to continue, use reinforced scaffolding and put the result in the final status |

The test is a floor. Passing does not guarantee interpretive depth; failing indicates a high risk of altered quotations and of themes that are really topics.

## 6. Reinforced scaffolding

Use when aptitude is `partial` or `unfit`, when the corpus does not fit comfortably in the context, or when the model loses the thread between phases.

- **Small batches.** One source at a time, or passages of up to about 1,500 words, always with the source identifier and the lines.
- **One memo per source.** Write and save the memo before opening the next source.
- **Extract before code.** Save the extract, run the verification for the batch, and only then code.
- **One code at a time against the pairs.** Before accepting a code, compare it with the contrasting pair in `referencias/rubrica-e-ancoras.md`.
- **Files as memory.** Reread `00`, the record, and the previous phase's memo at the start of each phase; do not trust what remained in the context.
- **Test sentence for each theme.** Complete “this theme argues that…” before naming the theme.
- **No shortcuts in format.** Do not summarize the corpus to make it “fit”; make the batch smaller.

Reinforced scaffolding makes the work slower and easier to check. It does not change what is required.

## 7. Verified reading

`leitura.jsonl` records what was covered:

```json
{"fonte": "P01.txt", "inicio": 1, "fim": 240, "memo": "M01"}
```

- `fonte` is the relative path that appears in the manifest;
- `inicio` and `fim` are lines, inclusive;
- `memo` points to the familiarization memo that covers the interval.

The auditor adds up the intervals, compares them with the lines in the manifest, and returns `complete` or `partial`, with the list of incomplete sources. Declared partial coverage is legitimate and delimits what the analysis can claim. Partial coverage presented as full is the failure.

## 8. Hypotheses and anti-anchoring

The first reading produces expectations, and expectations that go unrecorded become themes without being tested. In F1, save each one:

```json
{"tipo": "hipotese", "id": "H1", "texto": "the main difference will be between income brackets", "destino": "pendente"}
```

In F5, update `destino` to `kept`, `revised`, or `overturned` and fill in `evidencia`. The auditor raises an alert when there are no hypotheses, when any of them is still pending, and when none was revised or overturned. This last alert does not prove an error: it asks for an account of why the initial reading withstood the whole corpus and the challenge.

Do not write a list of themes in F1, or a provisional map that already looks final. If the familiarization notes already contain the themes that will appear in F5, coding only served to confirm them.
