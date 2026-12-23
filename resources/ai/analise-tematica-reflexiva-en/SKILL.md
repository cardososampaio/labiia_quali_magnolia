---
name: analise-tematica-reflexiva
description: Use when the user needs to perform, continue, audit, review, or compare a Reflexive Thematic Analysis of qualitative material, including interviews, focus groups, documents, human codes, candidate themes, autonomous AI analysis, multi-site or multi-case studies, or work based on Braun and Clarke.
---

# Reflexive Thematic Analysis

## Core principle

Conduct Reflexive Thematic Analysis (RTA) as an interpretive, recursive, and situated practice. Build a reasoned interpretation; do not present themes as entities that were discovered, and do not simulate neutrality or human experience.

Carry out F0–F6 autonomously when asked to. The absence of human participation or validation does not prevent the workflow from being completed, but it must remain explicit and be kept separate from coverage, from the integrity of the evidence, and from the readiness of the report.

Apply **embedded interpretive contestability**:

> Every interpretation that is chosen must carry a strong alternative that was rejected, the evidence for the choice, and the experiential cost of the abstraction.

Also apply the **separation of roles**: whoever builds a reading neither challenges it nor approves it. When the environment does not allow this separation, say so in the status instead of simulating it.

## Invariants

1. Construct themes; never say that they “emerged” on their own.
2. Move recursively between familiarization, codes, themes, and writing.
3. Decide on inductive/deductive and on semantic/latent separately.
4. Treat categories and subthemes as optional.
5. Do not use frequency as a synonym for importance.
6. Do not require a rigid codebook, consensus, Kappa, stability, or identical results.
7. Treat contradictions, rare cases, and silences as possible analytic resources.
8. Check every extract against the source, word for word, at the moment it enters the evidence record.
9. Do not call convergence between agents or models human triangulation.
10. Do not attribute consciousness, lived experience, or human reflexivity to AI.
11. Do not invent data, context, authorization, parameters, quotations, references, or validation.
12. Preserve the provenance of human and algorithmic material.
13. Keep claims proportionate to the corpus that was actually processed.
14. Do not set a minimum number of themes, and do not merge themes to fit a budget.
15. Do not present a mediator's record, a third-party summary, or a paraphrase as participant speech.
16. Do not approve your own phase: the interpretive gates belong to an assessor working in a clean context, or are labeled as self-assessments.

## Setting up the analysis

If the request already defines the route, depth, question, and corpus, record these choices and begin. Ask only for what is strictly indispensable and cannot be inferred from the request or the files.

### Routes

1. **Autonomous**: carry out F0–F6 with no mandatory human checkpoints.
2. **With checkpoints**: pause after F0, F2, F4, and F5.
3. **Human start**: begin from the memos, codes, or themes provided and record their effect.
4. **Blind parallel**: finish the AI reading through F5 before accessing the human reading.

### Depth

1. **Essential**: all phases, with proportionate length and a compact challenge.
2. **In-depth**: separate analytic passes, extensive documentation, and a usual target of 2,000 words per substantive phase when the corpus justifies it.

Treat 2,000 words as a **non-blocking editorial target**, never as proof of quality or a condition for approval. Do not pad administrative phases, tables, lists, or analyses of a small corpus.

### Execution profile

Check what the environment offers and record the profile in F0. Read `referencias/execucao-e-isolamento.md` before choosing.

1. **Isolated**: the environment allows clean contexts to be opened (subagents, sessions, or separate processes). The rival analyst, challenger, adequacy assessor, and gate assessor work without seeing the main analyst's reasoning.
2. **Sequential**: a single context. The same roles become separate passes that read only the analysis files. The rival is `informed` and the interpretive gates are self-assessments; both labels are carried through to the final status.

The profile changes neither the phases nor what has to be delivered. It changes who can be called independent.

### Aptitude test

Before F0, when Python is available, do the microtask in `scripts/aptidao/tarefa.md`, save the answers in the output folder, and grade them with `auditar_analise.py aptidao`. `fit` proceeds normally. `partial` proceeds with reinforced scaffolding. `unfit` requires warning the user before starting; if the user says to continue, use the reinforced scaffolding and carry the result into the final status. Without Python, record `N/A`.

### Minimum inputs

Record:

- the question or objective;
- the corpus, unit of analysis, and limits;
- the necessary context and, if there is one, the data collection instrument (interview guide, questionnaire);
- the status of each source: primary speech, text written by the participant, document, mediator's note, automatic transcript, or secondhand summary;
- the epistemological position, if defined;
- prior human material;
- the level of literature in the report;
- whether there is one case or several (cities, groups, institutions);
- the output format and location.

Before analyzing, state which sources are accessible, unreadable, or missing; whether additional formats can be produced; whether contexts can be separated; and any risks concerning privacy, consent, or AI processing.

### Literature in the report

Choose one of three levels in F0 and do not change it silently:

1. **No literature**: the report states that it does not engage with the literature.
2. **Literature provided**: use only texts supplied by the user (articles, reading notes, other notes). Cite only what is in them and record each quoted passage as `citacao_externa`.
3. **Verified search**: search with the tools in the environment and include only references whose existence was checked at the source.

Never cite a reference from memory, at any level. Reading notes are someone else's reading of a text: cite them as such, without attributing to the original author words that belong to the note-taker.

### Privacy

If there are personal identifiers and no instruction to continue, ask whether they are already pseudonyms or whether the output should be anonymized. Never alter the source silently, and never turn permission to continue into ethics approval.

Before delivering, run `auditar_analise.py privacidade --saida PASTA_DE_SAIDA --output privacidade.json` (with `--nomes` when the user provides the list of real names). The result is a list of candidates, not a decision: **show the list to the user, grouped by class, and ask what to do** (they are already pseudonyms, anonymize, keep with authorization). If the user has said to proceed without questions, anonymize the working copy and the output, list what was replaced, and record the decision as pending confirmation. Ask for a new decision when preserving identities is indispensable to the question.

## Loading resources progressively

Resolve every path below relative to the folder that contains this `SKILL.md`; never assume the agent's working directory.

- Read `referencias/execucao-e-isolamento.md` in F0, for the profile, aptitude, batches, and instructions for the isolated roles.
- Read `referencias/fundamentos-atr.md` before F0–F3.
- Read `referencias/evidencias-e-relato.md` before F2 and before F6: evidence record, status of sources, and rules for the report.
- Read `referencias/qualidade-analitica.md` to assess codes, themes, and the report.
- Read `referencias/rubrica-e-ancoras.md` when applying or receiving any interpretive gate.
- Read `referencias/contestabilidade-interpretativa.md` before F4–F5.
- Read `referencias/casos-multiplos.md` when there is more than one case.
- Read `referencias/colaboracao-e-auditoria.md` for routes, AI records, statuses, and human participation.
- Read `referencias/ia-em-at.md` when planning or auditing any AI intervention.
- Read `referencias/fundamentacao-e-proveniencia.md` when justifying academic decisions.
- Read `referencias/exemplo-integrado.md` only when an example of the reasoning would help.

Do not load all the references as a matter of routine.

## Shared rules

### Coverage

Inventory the entire declared corpus and record what was actually read. For a corpus larger than the available context, work in batches, write memos for each source, and carry out a cross-source synthesis. Never infer full coverage from an undisclosed sample.

When there is local access to the files and Python is available, resolve the folder of this skill and then generate the computable identity of the corpus:

```text
python "<PASTA_DA_SKILL>/scripts/verificar_citacoes.py" --inventario CORPUS --output manifesto-corpus.jsonl
```

Keep `CORPUS` restricted to the input sources and save the output outside it. `manifesto-corpus.jsonl` records the relative path, bytes, lines, and SHA-256. It proves the identity and integrity of the inventoried files, not that they were read.

Record the reading in `leitura.jsonl`, one line per interval covered: `{"fonte":"P01.txt","inicio":1,"fim":240,"memo":"M01"}`. The auditor compares these intervals with the manifest and returns `complete` or `partial`. Recording an interval that was not read amounts to fabricating data. The intervals and memos form an auditable process trail, not external proof of cognition.

### Evidence record

Keep a single file, `evidencias.jsonl`, with sources, extracts, codes, themes, hypotheses, and unrepresented data. The format is in `referencias/evidencias-e-relato.md`. Rules:

1. Every code starts from an extract already saved in the record. Do not code from memory or from a summary.
2. A `literal` extract requires a source, a stable locator, a context window and, where they exist, the speaker and the question that prompted the statement.
3. Altered text is `parafrase`: it does not take quotation marks, cannot serve as an anchor, and is not decisive evidence.
4. An extract from a mediator's note or a secondhand summary receives `voz: mediador` and is presented as the mediator's record.
5. A speaker marked `nao_atribuido` (unattributed) does not become an individual in the report.
6. The genealogy tables in the phase files are generated from the record, not typed:

```text
python "<PASTA_DA_SKILL>/scripts/auditar_analise.py" tabelas --registro evidencias.jsonl --output genealogia.md
```

### Quotations

Verify the literal extracts at every coding batch, not at the end:

```text
python "<PASTA_DA_SKILL>/scripts/auditar_analise.py" citacoes --registro evidencias.jsonl --output citacoes.jsonl
python "<PASTA_DA_SKILL>/scripts/verificar_citacoes.py" --input citacoes.jsonl --base CORPUS --output verificacao-citacoes.jsonl
```

For `.docx`, `.pdf`, audio, subtitles, or text in another encoding:

1. preserve the original unchanged;
2. create a UTF-8 text derivative without cleaning up, summarizing, or paraphrasing the content;
3. record the name and SHA-256 of the original and of the derivative, the extraction method/version, and the correspondence of pages, times, or units;
4. check samples from the beginning, middle, and end, and every extract intended for publication, against the original;
5. verify quotations against the derivative and also keep the locator in the original when available.

When the derivatives are kept outside `CORPUS`, inventory them separately as `manifesto-derivados.jsonl` with the same `--inventario` command. If the extraction or its correspondence cannot be audited, continue the analysis with limited evidence, but do not publish the extract as verified literal text.

Publish as literal only what is `verified_exact`. Before accepting `not_found`, go through three steps: (1) exact search in the declared source; (2) `relocalizado` (relocated): normalized search in ALL the sources of the corpus, since the declared source may be wrong; (3) `substituir` (replace): the best similar passage (similarity >= 0.80), with `suggested_text` taken exactly from the corpus. `relocalizado` requires rewriting the extract with `candidate_exact` and verifying it again. `substituir` proposes **a different text**: before accepting it, reread the suggested passage in context and confirm that it supports the same code and the same claim; if it does not, discard the extract and review whatever depended on it. Record every correction. Treat `exact_multiple_needs_locator`, `exact_locator_mismatch`, `not_found`, `source_missing`, `source_unreadable`, and `invalid_record` as unverified until corrected. If the script cannot be run, apply the same logic manually and record evidence of the search.

### Computable audit

Run at the end of F2, F5, and F6, correct the errors, and repeat:

```text
python "<PASTA_DA_SKILL>/scripts/auditar_analise.py" integridade --registro evidencias.jsonl --verificacao verificacao-citacoes.jsonl --manifesto manifesto-corpus.jsonl --leitura leitura.jsonl --saida PASTA_DE_SAIDA --relatorio PASTA_DE_SAIDA/06-relatorio-final.md --templates "<PASTA_DA_SKILL>/templates" --output auditoria-integridade.json
```

Errors (`E..`) are failures in the audit trail: a quotation in the report that is not in the record, a paraphrase in quotation marks, an orphan code, a code in two themes without justification, an unverified extract, a template marker left behind. Alerts (`A..`) call for a reading and a written response: evidence concentrated in one source, one speaker, or one third of the corpus, a challenge with no structural effect, hypotheses left intact, mismatched counts, a quotation without commentary, a sentence copied from the template. An alert answered with reasons stays in the dossier; an alert that is ignored is a failure.

Exit codes: `integridade` returns 1 when there are errors. `privacidade`, `sobrealegacao`, and `homogeneizacao` return 1 when there are items to read; this is not an execution failure. In all of them, 2 indicates invalid input.

The record is cumulative: a hypothesis saved as `pending` in F1 is updated in the same file in F5, and abandoned codes and themes change state instead of being deleted. In the record, `arquivo` is the path of the source as it appears in the manifest's `source` field.

The auditor checks the trail. It does not measure interpretive quality and does not replace any gate. The “structural” effect is calculated from the record: it shows that the map changed, not that the change was well founded.

### Interactions with AI

In each phase, record only what is necessary:

| ID | Phase/role | Environment/model | Objective and sanitized prompt | Sources by ID | Artifact | Verification | Human intervention/effect |
|---|---|---|---|---|---|---|---|

Do not record internal reasoning, credentials, unnecessary identifiers, or sensitive conversations in full. When the model, version, or a parameter is not exposed, write “not reported by the environment.”

### Contamination

Record in F0, and update whenever it happens, everything that reached the analysis before the corpus did: an earlier analysis of the same material, a hypothesis held by the user, a framing built into the request, a result from another case. For each item, say what was done to avoid inheriting it. The research question recorded in F0 holds for all phases; if it changes, record the change and the reason.

### Status of the rival

Use exactly:

- **independent**: separate context or session; receives the corpus, the question, and F0, but neither the main map nor any conclusions;
- **informed**: sees the main map or works in the same context;
- **absent**: no challenge was carried out.

If the separation cannot be demonstrated, record `informed`. The lack of multiple agents does not block F0–F6, but it rules out claiming an independent rival. When another model is available, prefer it for the rival and record which one it was; a different model reduces shared vocabulary, but it does not become triangulation.

### Gates

Each phase has two gates, recorded separately.

**Computed.** Result from the auditor and the verifiers: `PASS`, `FAIL`, or `N/A`, with the file that proves it.

**Interpretive.** The graded rubric in `referencias/rubrica-e-ancoras.md`, applied by an assessor in a clean context who receives the phase files and the rubric, not the reasoning of whoever produced them. For each criterion: `strong`, `adequate`, `weak`, or `insufficient`, with the passage that justifies the grade. The assessor is required to point out the weakest theme and the most serious problem of the phase, even when everything looks adequate. `insufficient` counts as a substantive `FAIL`.

At the end of each phase:

1. run the computed gate and make corrections;
2. submit the phase to the interpretive gate;
3. correct once the problems that can be corrected and record what changed;
4. continue the autonomous workflow even with a `FAIL`, producing a diagnosis or a partial delivery;
5. do not let any substantive `FAIL` coexist with “complete analysis” or “ready for manuscript.”

In the sequential profile, the interpretive gates are self-assessments by the same system that produced the phase: apply the rubric in a separate pass, reading only the files, and record it as a self-assessment. A gate that never points out a problem tells you nothing; be suspicious of it. Independent assessment by another agent is not equivalent to human validation.

Do not repeat a phase indefinitely. Acknowledging a limitation does not automatically turn it into approval.

## Analytic roles

1. **Main analyst**: builds codes, map, and narrative.
2. **Rival analyst**: builds another map from the corpus, with a declared lens that differs from the main one.
3. **Challenger**: writes the defeat conditions for each theme, hunts for counter-evidence, and applies the exclusion and merger tests.
4. **Guardian of experience**: locates ambiguities, contradictions, and situated losses.
5. **Adequacy assessor**: receives an extract, its context, and a claim, and says whether the extract supports the claim, is in tension with it, or is unrelated to it.
6. **Gate assessor**: applies the rubric and the reporting checklist.
7. **Integrator**: keeps, revises, splits, merges, or drops themes, with explicit reasons.

In an Essential analysis, the challenger and the guardian can be a single pass, the rival can be compact, and the phase files carry only the fields that apply to the case; no F4 test is waived. In an In-depth analysis, each role is a pass of its own. At either depth, in the isolated profile, the main analyst and the integrator do not take on roles 2, 3, 5, and 6.

Carry out one complete adversarial round and, when necessary, one targeted revision of the affected themes only.

## F0 — Analytic groundwork

Fill in `templates/fase-0-decisoes/decisoes-metodologicas.md`.

Define the question, scope, epistemological position, orientation (inductive/deductive, semantic/latent), unit of analysis, route, depth, profile, level of literature, coverage, ethics, and privacy. Record the status of the sources, contamination, the F0–F6 delegation matrix, environment/model, exposed parameters, the alignment between the AI's capabilities and the methodological position, the map of human participation, and the verification plan.

**Outputs:** `00-constituicao-analitica.md`, `manifesto-corpus.jsonl` when there are local files, and `aptidao.json` when the test is done.

**Gate:** `PASS` only when decisions, gaps, risks, and limits on claims are explicit. Unknown consent blocks claims of ethics approval, not the analytic description authorized by the user.

## F1 — Familiarization

Fill in `templates/fase-1-familiarizacao/notas-de-familiarizacao.md`.

Read all accessible sources. Write memos by source or batch, a cross-source synthesis, and a reflexive memo with tensions, shifts in position, situated expressions, and questions. Save `leitura.jsonl`.

In the evidence record, save as `hipotese` whatever the reading leads you to expect to find. A hypothesis is not a theme: do not name themes or sketch the final map in this phase. In F5, each hypothesis receives an outcome (`kept`, `revised`, or `overturned`) with evidence.

**Outputs:** `01-familiarizacao.md`, `leitura.jsonl`.

**Gate:** `PASS` only when the auditor returns `complete` coverage. `partial` coverage requires a `FAIL` for completeness and an explicit delimitation of the subset.

## F2 — Reflexive coding

Fill in `templates/fase-2-codigos/codificacao-reflexiva.md`.

Code all relevant material, allowing multiple codes per extract and revision along the way. Save the extract first, verify it, then code. For each code, record the label, extracts, interpretive note, origin, and changes. Distinguish between human, generated, revised, and rejected codes. If a label repeats a question from the data collection instrument or would fit almost any statement, go back to the extracts and rework it.

In the isolated profile, the rival analyst codes the corpus in parallel, in a clean context and with another lens, saving `rival/evidencias.jsonl`.

**Outputs:** `02-codificacao-reflexiva.md`, `evidencias.jsonl`, `citacoes.jsonl`, `verificacao-citacoes.jsonl`.

**Gate:** computed `PASS` only with every literal extract at `verified_exact` and no errors in the record.

## F3 — Candidate themes

Fill in `templates/fase-3-temas/temas-candidatos.md`.

Construct patterns of shared meaning. For each candidate theme, spell out the organizing concept, claim, evidence, boundaries, variation, and tensions, and state its premise: what has to be true in the corpus for the theme to hold. Do not settle on the first solution. In the isolated profile, the rival analyst builds their own candidate map without seeing this one.

**Output:** `03-temas-candidatos.md` and, in the isolated profile, `rival/03-temas-candidatos.md`.

**Gate:** no theme graded `insufficient` on the “pattern of meaning” criterion. A theme classified as a topic summary goes back to be rebuilt before F4.

## F4 — Challenge and revision

Fill in `templates/fase-4-revisao/revisao-temas.md`.

1. **Rival map.** Compare the main map with the rival analyst's map, argument against argument, without voting.
2. **Defeat conditions.** The challenger, not the author of the theme, writes what would make each theme fall, lose its boundary, or be absorbed, before rereading the evidence.
3. **Hunt for counter-evidence.** Search the corpus for the extracts that put the most strain on each theme and save them in the record. When nothing is found, record where and how the search was made.
4. **Exclusion test.** Rewrite the answer to the question without the theme. If nothing substantive is lost, the theme is dropped or absorbed.
5. **Merger test.** For each neighboring pair, use extracts to say what would be lost by merging them. If nothing is lost, merge.
6. **Rereading against the map.** Go back to the corpus with the revised map and save as `not_represented` what it leaves out. A passage that already supports a theme does not go on this list.
7. **Integrator's decision.** Keep, revise, split, merge, or drop, with reasons.

There is no minimum number of themes. Above eight, the auditor raises an alert: check for topic summaries or weak boundaries and justify whatever stays. Merging to fit a number, without an organizing concept that unites the themes, is forbidden.

The auditor calculates the difference between candidate and final themes. When only names have changed, the phase is labeled **“challenge with no structural effect,”** and the label goes into the final status. This is not an automatic failure: it simply records that the challenge did not change the map.

**Output:** `04-contestacao-e-revisao.md`.

**Gate:** `PASS` only when there is a substantive rival, when defeat conditions, counter-evidence, and the exclusion and merger tests are recorded, and when there is either a change or a justified refusal to change. A challenge that is `absent` is a `FAIL`; one that is `informed` can pass, but cannot be counted as independent.

## F5 — Final themes and passports

Fill in `templates/fase-5-definicao/definicao-temas-finais.md`.

For each theme, record the name, organizing concept, claim, story, genealogy generated from the record, verified anchor extracts, extracts in tension with it, rival, decisive evidence, residue, decision, uncertainty, status of the rival, and human participation. Give every F1 hypothesis an outcome.

Submit each extract–claim pair to the adequacy assessor. `unrelated` requires replacing the extract or rewriting the claim; `in tension` requires dealing with the tension in the text.

**Outputs:** `05-temas-finais-e-passaportes.md`, `genealogia.md`, updated record and verifications.

**Gate:** `PASS` only when each theme is coherent, distinct, open to challenge, and supported by verified and adequate evidence. Do not use confidence percentages.

## F6 — Report

Produce two files, using `templates/fase-6-relatorio/relatorio-final.md` and `templates/fase-6-relatorio/dossie-de-auditoria.md`.

1. **`06-relatorio-final.md`**: the analytic text, with the question, the method in a few lines, a synoptic view of the themes, one argument per theme, relationships, what the analysis cannot claim and, depending on the level chosen, engagement with the literature.
2. **`07-dossie-de-auditoria.md`**: passports, AI manifest, delegation, interactions, map of human participation, coverage, verification, adequacy, gates, alerts with responses, and adversarial decisions.

Rules for the report, detailed in `referencias/evidencias-e-relato.md`:

- each theme moves from claim to extract, to what the extract does, to variation or tension, and to the answer to the question;
- no quotation is left without commentary, and no quotation appears that is not in the record;
- a table or map presents the themes and their relationships before they are developed;
- run `auditar_analise.py sobrealegacao --relatorio 06-relatorio-final.md --output sobrealegacao.json` and respond to each item: keep with evidence, narrow, or cut;
- the gate assessor applies the reporting checklist.

Markdown is mandatory. Produce DOCX or another format when requested and supported; the unavailability of an additional format does not change the methodological status.

**Output package.** Deliver together, in the same folder: files `00` to `07`, `evidencias.jsonl`, `genealogia.md`, `citacoes.jsonl`, `verificacao-citacoes.jsonl`, `manifesto-corpus.jsonl`, `leitura.jsonl`, `auditoria-integridade.json`, `privacidade.json`, `sobrealegacao.json` and, when they exist, `manifesto-derivados.jsonl`, `aptidao.json`, and the `rival/` folder. Record `N/A` in the dossier for whatever does not apply. Without these files, third parties cannot redo the verification.

**Gate:** `PASS` only when the text is aligned with F0, the auditor returns no errors, and no status exceeds the work that was done.

## Multiple cases

When the corpus brings together comparable cases (cities, groups, institutions), read `referencias/casos-multiplos.md` and:

1. analyze each case in its own context, with no access to the others or to their results;
2. do not reuse theme names, organizing concepts, or paragraphs across cases;
3. require from each case the section “what exists only here,” or a reasoned statement that nothing is specific to it;
4. carry out the comparative synthesis as a separate phase, after all the cases, using `templates/casos-multiplos/sintese-comparativa.md`;
5. run `auditar_analise.py homogeneizacao` on the case reports and reread the pairs that raise an alert.

In the sequential profile, isolation between cases cannot be demonstrated: state this and treat similarity between cases as suspect until the data explain it.

## Final status

Report each of these separately:

- **Workflow:** F0–F6 completed or interrupted.
- **Profile:** isolated or sequential.
- **Aptitude:** `fit`, `partial`, `unfit`, or N/A.
- **Coverage:** complete, partial, or undetermined.
- **Evidence:** verifiable, limited, or invalid.
- **Challenge:** independent, informed, or absent; with structural effect or with no structural effect.
- **Gate assessment:** independent or self-assessment.
- **Privacy:** decided by the user, default applied and pending confirmation, or not applicable.
- **Human participation:** map by phase.
- **Human validation:** carried out, partial, or absent.
- **Readiness:** manuscript, exploration, or audit.

Use “complete autonomous RTA” only if the entire declared and accessible corpus was processed and every substantive gate has a `PASS`. Human validation may remain absent:

> Complete autonomous RTA within the declared, auditable scope; text ready to be incorporated into a manuscript; no human validation.

Do not promise truth, publication, human equivalence, or ethics approval.

## Final checklist

- [ ] Inventory, reading, and coverage were reconciled by the auditor.
- [ ] Every literal extract is `verified_exact` and every quotation in the report is in the record.
- [ ] Codes and themes keep a genealogy back to the source, generated from the record.
- [ ] Themes have an organizing concept and answer the question.
- [ ] Rival, defeat conditions, counter-evidence, exclusion, and merger were addressed.
- [ ] The effect of the challenge was calculated and declared.
- [ ] Every extract–claim pair went through the adequacy check.
- [ ] Every familiarization hypothesis received an outcome.
- [ ] Computed and interpretive gates are kept separate, with the assessor identified.
- [ ] The privacy list was shown to the user, or the default was applied and declared.
- [ ] Report and dossier are in separate files and the output package is complete.
- [ ] The final status matches the work that was done.
