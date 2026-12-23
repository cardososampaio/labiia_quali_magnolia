# Evidence and reporting

## Contents

1. Single evidence record
2. Status of the sources
3. Extracts: literal, paraphrase, context, and speaker
4. Distribution of the evidence
5. Analytic report
6. Literature
7. Overclaiming
8. Reporting checklist
9. Audit dossier

## 1. Single evidence record

`evidencias.jsonl` is the only source of truth about what supports what. One line per entry, with the `tipo` field. Genealogies, counts, and matrices are generated from it; when the text of a phase disagrees with the record, the text is wrong.

```json
{"tipo": "fonte", "id": "F01", "arquivo": "P01.txt", "estatuto": "fala_primaria"}
{"tipo": "excerto", "id": "Q001", "fonte": "F01", "forma": "literal", "texto": "...", "localizador": "linha 42", "contexto": "linhas 38-46", "falante": "P01", "provocacao": "question 3 in the interview guide"}
{"tipo": "codigo", "id": "C01", "rotulo": "...", "excertos": ["Q001"], "estado": "ativo"}
{"tipo": "tema", "id": "TC1", "fase": "candidato", "nome": "...", "conceito": "...", "codigos": ["C01"]}
{"tipo": "tema", "id": "TF1", "fase": "final", "nome": "...", "conceito": "...", "codigos": ["C01"], "origem": ["TC1"], "ancoras": ["Q001"], "evidencia_decisiva": ["Q001"], "tensoes": ["Q014"]}
{"tipo": "hipotese", "id": "H1", "texto": "...", "destino": "pendente"}
{"tipo": "nao_representado", "id": "N1", "excerto": "Q030", "tratamento": "outside the map; recorded as a limit in TF2"}
{"tipo": "citacao_externa", "id": "L1", "texto": "...", "referencia": "..."}
```

| Type | Required fields | Useful fields |
|---|---|---|
| `fonte` (source) | `id`, `arquivo`, `estatuto` | `caso` |
| `excerto` (extract) | `id`, `fonte`, `texto`, `forma`; if literal, `localizador` and `contexto` | `falante`, `voz`, `provocacao` |
| `codigo` (code) | `id`, `rotulo`, `excertos` | `estado`, `destino`, `justificativa`, `compartilhado`, `nota`, `origem` |
| `tema` (theme) | `id`, `fase`, `nome`, `conceito`, `codigos` | `origem`, `ancoras`, `evidencia_decisiva`, `tensoes`, `busca_contraevidencia` |
| `hipotese` (hypothesis) | `id`, `texto`, `destino` | `evidencia` |
| `nao_representado` (unrepresented extract) | `id`, `excerto`, `tratamento` | |
| `citacao_externa` (external quotation) | `id`, `texto`, `referencia` | |

Rules the auditor checks:

- `arquivo` is the path of the source as it appears in the manifest's `source` field;
- an extract listed in `tensoes` may also appear in `nao_representado`; one that is in `ancoras`, in `evidencia_decisiva`, or in a code belonging to the theme may not;
- `estado` (state) of the code: `active` (the default), `merged` (with `destino`), `rejected` or `residue`, the last two with `justificativa`;
- by the end, every `active` code belongs to a final theme;
- a code in more than one final theme needs the `compartilhado` field, saying what it does in each one;
- `ancoras` and `evidencia_decisiva` accept only literal extracts;
- a final theme records `tensoes` or, if nothing was found, `busca_contraevidencia` with a description of the search (leaving both out raises an alert);
- the `origem` of a final theme lists the candidates it came from; this is what makes it possible to calculate mergers, splits, and dropped themes.

The record grows during the analysis. Do not delete rejected codes or abandoned candidate themes: change their state. The history of the analysis stays in the file.

## 2. Status of the sources

| Status | What it is | Consequence |
|---|---|---|
| `primary_speech` | checked transcript of speech | can be quoted as speech |
| `participant_text` | written answer, post, letter | quoted as text by the person who wrote it |
| `document` | regulation, institutional report, news story | cited as a document, with institutional authorship |
| `automatic_transcript` | speech transcribed by a machine, unchecked | quote with this caveat; do not treat as confirmed speech |
| `mediator_note` | moderator's report, field note, session summary | the mediator's voice; never in quotation marks as participant speech |
| `secondhand_summary` | reading notes, review, summary made by third parties or by AI | voice of whoever wrote the summary, saved as `voz: mediador`; the analysis is about the summarizer's reading |
| `other` | describe in F0 | define the consequence in F0 |

Two precautions that change what the analysis can claim:

**Mediator's note.** “Considers votes to be strategic” is the moderator's sentence about someone. It can be evidence of what the moderator recorded. It is not an extract of speech and does not, by itself, support a claim about how participants make meaning.

**Secondhand summary.** When the corpus is made up of reading notes, the recurring vocabulary may belong to the note-taker. A pattern “found” in twenty summaries written by the same hand may be a writing habit. State in F0 that the analysis deals with readings of texts, frame the question at that level, and do not attribute to the original authors words that exist only in the summary.

**Quotation within a summary.** When reading notes or a mediator's note reproduce a document or a statement in quotation marks, the extract still belongs to the summary: the person who chose and cut the passage was the one who wrote the summary. Save it with `voz: mediador` and write “the reading notes quote…” in the text. To claim something about the document or the person quoted, the original source has to be in the corpus.

**How to name the source in the report.** Identify the summary and the text it summarizes without transferring authorship of the words: “the reading notes on [author, year] describe…,” and not “[author] states….” The auditor raises an alert when more than half of the extracts in the themes come from a mediated, summarized, or machine-transcribed source; the response is to say, in the report, whose voice is being analyzed.

A corpus that mixes statuses is common. Record the status of each source and check in the distribution matrix whether the themes rest on speech or on mediated records.

## 3. Extracts: literal, paraphrase, context, and speaker

**Literal.** Copied character by character, with a stable locator (line, turn, page, or time) and `verified_exact`. Prefer the `linha N` (line N) format of the text derivative: it is what the verifier calculates and what the analysis of position in the corpus can read; the page or time in the original is added as a complement. Internal omissions are marked with `[...]`; each fragment has to exist in the same extract.

**Paraphrase.** Any text that was altered, summarized, “cleaned up,” or reconstructed. Record with `forma: parafrase`, without quotation marks in the report, with the source and the word “paraphrase.” It neither anchors a theme nor serves as decisive evidence. A quotation assembled from passages of two statements or two files is a paraphrase.

**Context.** `contexto` points to the window around the extract. A four-word sentence rarely carries an interpretation; the auditor raises an alert for short anchors. Read the window before interpreting, and record in `provocacao` the question or statement that prompted the extract when it changes the meaning: an answer to a leading question is coproduced by the interviewer.

**Speaker.** Use the anonymized identifier. When the transcript does not attribute the statement, save `nao_atribuido` and write “a participant in the group,” not an individual. Do not infer a profile (income, vote, religion) that is not in the corpus.

**Replacement.** When the verifier returns `substituir`, the suggested passage is a different text. Reread it in context, confirm that it supports the same code and the same claim, and only then make the replacement. If the meaning changed, discard the extract and review whatever depended on it.

## 4. Distribution of the evidence

The auditor returns the theme-by-source matrix and the position of the extracts in the corpus. Read them before closing F5:

| Sign | Question to answer |
|---|---|
| theme resting on a single source | is it a pattern or the account of one case? |
| one speaker anchors more than half of the themes | is the analysis telling the story of one articulate person? |
| extracts concentrated in one third of the corpus | was the rest read with the same attention? |
| source or type of source never quoted | what do these sources say that the themes do not reach? |
| many extracts from a mediated source | do the themes describe participants or the mediator's view of them? |

Do not correct the distribution by quota. A theme can legitimately rest on few sources; what is not acceptable is for this to remain invisible.

## 5. Analytic report

The report is where the analysis happens in writing. A report that lists quotations or summarizes topics has left the analysis undone.

### Structure

1. analytic title, status in a few lines, and abstract;
2. question, corpus, and how the analysis was done, in a few paragraphs;
3. **synoptic view**: a table or map with the themes, the organizing concept of each one, and how they relate to each other;
4. integrating narrative: the overall answer before the themes;
5. one argument per theme;
6. relationships between themes and, depending on the level chosen, engagement with the literature;
7. **what this analysis cannot claim**;
8. a conclusion proportionate to the corpus, and the references actually cited.

Passports, AI records, gates, and verification tables stay in the dossier. The reader of the report should not have to go through the audit to get to the argument.

### Movement of each theme

1. **Claim.** What the theme argues, in one or two sentences.
2. **Extract.** Literal, from the record, with source and locator.
3. **What the extract does.** Do not repeat the extract in other words. Say what in it supports the claim: a choice of word, a condition, a hesitation, what it presupposes.
4. **Variation or tension.** The case that complicates things, with its own extract. A theme without variation is usually a topic.
5. **Answer.** What the theme adds to the answer to the question.

Repeat steps 2 to 4 as many times as the argument calls for. The test for each extract: if it can be taken out without the paragraph losing its meaning, it was there as an illustration.

### Rules

- No quotation without interpretive commentary right after it. Two quotations in a row call for commentary between them or for choosing one.
- No theme resting on a single extract and, preferably, none resting on a single source.
- Every quotation is in the record as verified literal text. Quotations from the literature go in as `citacao_externa`.
- Counts (“most,” percentages) do not support themes. When they describe the corpus, they belong in the presentation of the corpus.
- First person and verbs of construction: “I constructed,” “I interpret,” “I propose.” Themes do not emerge.
- Theme names that claim something. “Opinions about X” and “Advantages and disadvantages of Y” are names of topics.

## 6. Literature

| Level | What goes in | How to record it |
|---|---|---|
| no literature | nothing | one sentence in the method and in the limits |
| literature provided | only texts supplied by the user | list of sources in F0; quoted passages as `citacao_externa` |
| verified search | references located and opened in the environment | full reference and where it was checked |

Use the literature to situate, question, or name what the analysis has built, not to borrow authority. Someone else's concept goes in only if the corpus supports it; say where.

When the literature provided comes as reading notes, cite the notes as the source consulted. Use quotation marks only for what is literally in the file, and without claiming that these are the original author's words, unless the notes give the quotation with its page number.

A reference that is remembered but not checked does not go in at any level. Without access to the source, write that the engagement with the literature remains to be done.

## 7. Overclaiming

`auditar_analise.py sobrealegacao` lists sentences with four families of terms, outside quotations:

| Family | Examples | Risk |
|---|---|---|
| generalization | everyone, always, most people, “the typical voter…” | making claims about a population from a qualitative corpus |
| causality | leads to, tends to, proves that, drives | claiming a mechanism that the design does not observe |
| quantification | percentages, “12 out of 40” | using counts as weight of evidence |
| incompatible vocabulary | emerged, saturation, bias, independent variable, reliability, triangulation | importing criteria from another tradition |

The script marks `negado_na_frase` (negated in the sentence) when there is a negation before the term in the same sentence; this is usually a legitimate use, but it still needs a response. For each item, give one of three responses, recorded in the dossier: **keep**, with the evidence that supports it; **narrow** to the corpus (“in this group,” “in the accounts analyzed”); or **cut**. A term mentioned in order to reject it (“I did not seek saturation”) is a legitimate use: respond “keep” and give this reason.

The list is not exhaustive. The gate assessor reads the report looking for the same problem without relying on the terms.

## 8. Reporting checklist

Applied to the report by the gate assessor. Adapted from Braun and Clarke (2006, fifteen-point checklist; 2021, evaluation questions); check the primary source before citing it in a manuscript.

**Consistency between what is said and what is done**

- [ ] The thematic analysis approach and its assumptions are declared.
- [ ] What the method section describes matches what the files show.
- [ ] The language is consistent with the declared position; the researcher appears as active.
- [ ] No criteria imported from another tradition are presented as quality.

**Themes**

- [ ] Themes are patterns of meaning with an organizing concept, not topics or questions from the instrument.
- [ ] They are internally coherent and distinct from one another.
- [ ] They were checked against each other and against the corpus.

**Evidence and interpretation**

- [ ] The data were interpreted, not paraphrased.
- [ ] Analysis and extracts match: the extract shows what the text claims.
- [ ] There is a balance between analytic narrative and extracts; no extract is left to speak for itself.
- [ ] Coding covered the corpus, without depending on a few vivid examples.

**Text**

- [ ] The report tells an organized story and answers the question.
- [ ] There is a synoptic view of the themes.
- [ ] The limits of what can be claimed are written down.

Each item receives “yes,” “in part,” or “no,” with the passage of the report that justifies it. The assessor points out the two weakest items.

## 9. Audit dossier

`07-dossie-de-auditoria.md` brings together what makes it possible to redo and challenge the analysis: complete status, AI manifest, delegation, isolated roles and what each one received, interactions, map of human participation, coverage, verification of quotations, adequacy, computed and interpretive gates, auditor alerts with responses, overclaiming items with responses, privacy decision, effect of the challenge, outcome of the hypotheses, passports, and the list of the output package.

The dossier can be long. The report should not become long because of it.
