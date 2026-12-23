# Analytic quality in RTA

## Contents

1. Three layers of quality
2. Codes
3. Themes
4. Rigor and auditability
5. Recurring errors
6. Gates by phase
7. Final audit

## 1. Three layers of quality

Assess cumulatively:

1. **Fidelity to RTA:** an active researcher, recursiveness, epistemological coherence, and constructed themes.
2. **Analytic quality:** interpretive richness, organizing concept, coherence, distinctiveness, complexity, and narrative.
3. **Quality of AI use:** traceability, contestability, and preservation of experience.

The third layer does not make up for failures in the first two. A superficial analysis with good documentation is still superficial.

The first two layers are assessed with the graded rubric in `referencias/rubrica-e-ancoras.md`, by an assessor in a clean context. The third is, in large part, checked by `scripts/auditar_analise.py`.

## 2. Codes

A useful code:

- names something specific;
- makes clear which aspect of the extract matters;
- remains linked to the source;
- can be revised;
- distinguishes description from interpretation when necessary;
- avoids unsupported moral judgment.

### Diagnosing vagueness

Ask:

- could the code be applied to almost any statement?
- does it only repeat the topic of the question?
- can you explain why this extract received the code?
- is there a clear analytic difference between two neighboring codes?
- does the code depend on context that was not recorded?

Do not require:

- a minimum number of occurrences;
- stability between rounds;
- rigid inclusion and exclusion criteria;
- a single correct application;
- even distribution across sources.

A code that occurs only once can preserve a decisive contradiction. A frequent code can be banal.

## 3. Themes

A strong theme:

- answers the question;
- has a central organizing concept;
- makes a claim, not just a title;
- brings extracts together by shared meaning;
- is coherent without erasing variation;
- is distinct from the others;
- has a manageable scope;
- contributes to an integrating narrative.

### Test of the organizing concept

Complete:

> This theme argues that...

If the sentence only lists topics, participants, or questions, the theme is probably summarizing a domain.

### Internal coherence

The data do not have to say the same thing. They have to take part in an interpretive relationship that can be explained. Contradiction can be part of the theme when the argument shows its function.

### External distinctiveness

Ask what would be lost if two themes were merged. If nothing substantive is lost, merge them.

### Number of themes

There is no right number and no minimum. Two rich themes can provide a better answer than six thin ones. Many themes usually indicate that codes or topics were promoted to themes; this is why the auditor raises an alert above eight. Reducing the number by joining themes without a shared organizing concept trades one problem for another.

### Divergent cases

Do not use them as a positivist falsification test. Examine how they constrain, complicate, or redirect the reading.

## 4. Rigor and auditability

Adapt the trustworthiness tradition without importing incompatible assumptions:

### Credibility

Demonstrate engagement with the corpus, rich interpretations, tensions that were addressed, and human dialogue when it took place.

### Dependability

Make it possible to reconstruct decisions, changes, and the conditions of the process. Do not promise that another analyst would produce the same themes.

The computed manifest proves the identity, size, and integrity of the files; it does not prove reading. Covered intervals, batches, and memos support the claim of coverage as a process trail, but they remain open to rechecking and should not be presented as external observation of the agent's activity.

### Confirmability

Show how claims are linked to the data and how positions influenced choices. Do not promise objectivity.

### Transferability

Offer enough context for readers to judge relevance in other settings. Do not claim statistical external validity.

### Reflexivity

For humans, record positionality, relationships, experience, and choices. For AI, record only operational reflexivity:

- instructions received;
- assumptions mobilized;
- influence of the question and of any theories provided;
- uncertainties and alternatives;
- limitations of access, context, and capability.

## 5. Recurring errors

| Error | Correction |
|---|---|
| themes identical to the questions | rebuild by shared meaning |
| many generic codes | return to the extracts and make the action/idea more precise |
| frequency as importance | justify relevance to the question |
| mandatory category | remove when it adds no interpretation |
| consensus among agents | replace with a well-argued rival reading |
| polished quotation | use the literal text or mark as a paraphrase |
| suggested theory dominates the corpus | produce a substantive rival; independent only if isolation is demonstrated |
| sophisticated prose without grounding | demonstrate genealogy and extracts |
| rare cases walled off from the main analysis | test whether they challenge the central themes |
| uncertainty erased | record the zone and its consequence |

### Power, memory, and the interview situation

| Situation | How to handle it |
|---|---|
| institutional authority | treat office, mandate, interest, and access as a position, not as epistemic superiority |
| claim to leadership or credit | compare declared authorship, timing, collective work, and conditions of possibility |
| euphemism or refusal | separate what was said, unsaid, inferred, and documented; do not turn silence into confirmation |
| retrospective explanation | analyze causal attribution as a position; distinguish sequence, mechanism, evidence, and counterfactual |
| leading question | record coproduction, asymmetry, and later corrections |
| confidential content | separate analyzable material from publishable extracts and keep provenance through a secure ID |

Avoid deference and moralizing. An institutional version can be relevant without being automatically true; a challenge can be strong without accusing participants of lying or of hidden intentions.

## 6. Gates by phase

Each phase has a computed gate and an interpretive gate, recorded separately.

- **Computed:** `PASS`, `FAIL`, or `N/A`, with the auditor or verifier file that proves it.
- **Interpretive:** `strong`, `adequate`, `weak`, or `insufficient` for each criterion of the rubric, with a passage as evidence, the weakest theme, and the most serious problem. `insufficient` counts as a substantive `FAIL`.

A `FAIL` allows the workflow to continue and a diagnosis to be produced, but it blocks “complete analysis” and “ready for manuscript.”

| Phase | Computed gate | Interpretive gate | Failure that prevents approval |
|---|---|---|---|
| F0 | manifest generated; aptitude graded | explicit decisions, status of the sources, contamination, and limits | inventing authorization, a model, a parameter, or a position |
| F1 | reading reconciled with the manifest | memos by source; hypotheses without a list of themes | reading a sample and claiming the full corpus |
| F2 | extracts `verified_exact`; record without errors | specific codes that go beyond the data collection instrument | code without a verified extract; coding from memory |
| F3 | candidate themes in the record | classification of each theme: pattern of meaning, mixed, or topic summary | topic, question, or domain summary kept as a theme |
| F4 | difference between candidates and finals calculated | substantive rival; defeat conditions from the challenger; counter-evidence, exclusion, and merger recorded | rival that is absent, a caricature, or falsely independent |
| F5 | no orphan code; literal anchors; hypotheses with an outcome | passport; adequacy of each extract–claim pair | theme without genealogy; anchor that does not support the claim |
| F6 | no quotation outside the record; no template markers | report rubric and reporting checklist | overclaiming kept without a response; verbatim accuracy not demonstrated |

A gate assessed by whoever produced the phase is a self-assessment and must be labeled as such. Gates that always pass, with no problem pointed out, indicate an assessment that was not done.

Block the claim, not the file:

- keep the partial output for audit;
- exclude unverified quotations from the published text;
- delimit the subset that was actually analyzed;
- do not turn a warning into a `PASS`;
- do not require human validation to complete an autonomous route.

## 7. Final audit

- [ ] The question, epistemology, and claims are consistent.
- [ ] The coverage of the corpus is declared.
- [ ] Substantive codes have extracts and locations.
- [ ] Themes do not reproduce topics from the interview guide.
- [ ] Organizing concepts are clear.
- [ ] Variation and contradiction were interpreted.
- [ ] Published extracts are `verified_exact`.
- [ ] Rivals and residues were addressed.
- [ ] The status of the rival is unambiguously independent, informed, or absent.
- [ ] The effect of the challenge (structural or with no structural effect) is declared.
- [ ] Computed and interpretive gates are kept separate, with the assessor identified.
- [ ] No mediator's record, summary, or paraphrase appears as speech.
- [ ] Every `FAIL` appears in the final status.
- [ ] The text presents an argument, not an inventory.
- [ ] Limitations were not turned into promises.
