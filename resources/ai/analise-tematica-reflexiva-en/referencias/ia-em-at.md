# AI in Reflexive Thematic Analysis

## Contents

1. Status of the integration
2. Central risks
3. Operational controls
4. Reporting
5. Evidence and limits

## 1. Status of the integration

AI can carry out F0–F6, even with no human participation during the workflow. This is a deliberate methodological and technical route, not proof of equivalence with a human researcher.

Keep separate:

- the ability to produce all the artifacts;
- actual coverage of the corpus;
- integrity of the evidence;
- interpretive quality;
- challenge;
- subsequent human validation.

The comparative literature used to build this skill is predominantly hybrid and usually keeps final authority in human hands. Standalone studies are fewer and show weak results for open-ended RTA. This picture justifies strong controls, but it does not oblige this skill to give up autonomous experimentation.

## 2. Central risks

### Sycophancy

The tendency to accommodate the analysis to a hypothesis, theory, or preference that has already been presented. Control it with a main reading done before the challenge, a substantive rival, and a record of changes.

### Fabricated or polished quotations

Plausible text can be invented, merged, or improved. Use exact search, a locator, and `scripts/verificar_citacoes.py`. Never treat semantic similarity as verbatim accuracy.

### Illusion of meanings

Coherent prose can simulate depth without an organizing concept, a genealogy, or evidence. Require the sentence “this theme argues that...,” located sources, and a rival capable of altering the map.

### Erasure of experience

Abstractions can suppress hesitation, ambivalence, cultural markers, material metaphors, and rare experiences. The risk can be silent and harder to detect than an explicit hallucination.

### Human Experiential Content — HEC

Use HEC as a lens of attention to lived, culturally situated, or bodily content that text modeling tends to make generic. Do not attribute to AI the experience that it only describes.

### Reflexive Uncertainty Framework — RUF

Treat zones of ambiguity or instability as epistemic signals to investigate, not as mere noise. Record the uncertainty and its effect in the theme passport.

### Surface triangulation

Convergence between models or passes may reflect training, the prompt, or shared vocabulary. Do not call this human triangulation or validation.

### Self-approval

The system that wrote the phase tends to approve it. Rivals that do not threaten the map, defeat conditions that are never met, and gates that always pass are the symptom. Control it with clean contexts for the rival, challenger, and assessor, defeat conditions written by the challenger, and forced ranking in the assessment. When there is no way to separate, label: rival `informed`, gates self-assessed.

### Anchoring on the first reading

Themes sketched during familiarization pass through coding untested. Record hypotheses in F1 and give each one an outcome in F5.

### Homogenization between cases

In studies with several cases, the map of the first becomes the template for the ones that follow. Isolate the cases, require what is specific to each one, and measure the similarity between reports.

### Mediated voice treated as speech

Moderator's notes, summaries, and reading notes enter the corpus with the voice of whoever wrote them, including another AI. Record the status of each source and do not quote a mediated record as participant speech.

### Confusion between levels

Models can mix up extract, code, category, and theme. Preserve the hierarchy and require an organizing concept for themes.

## 3. Operational controls

### Explicit delegation

Record the level (0–3) by phase, role, model, sources, and verification. “AI helped” is not a sufficient description.

### Operational sweet spot

Rely on AI for what it does well: searching for counterexamples, tracking, reorganizing, and critiquing. Submit thematic abstractions to challenge and to the preservation of experience before integrating them.

### Algorithmic accountability

Record the technical conditions that affected the analysis: model, version, exposed parameters, context window, batches, repetition, postprocessing, and failures.

### Co-reflexivity

Document how human instructions, prior material, and algorithmic processing influenced decisions. In the route without humans, record explicitly “there was no human intervention” and preserve the AI's operational reflexivity.

### Security and consent

Minimize data, record local/remote processing when known, and do not invent authorization. Ethical uncertainty limits claims; it does not automatically invalidate the interpretation.

## 4. Reporting

A report inspired by TROUT-AI, COREQ, and SRQR should include, when applicable:

- model, version, date, and environment;
- exposed parameters;
- route and delegation by phase;
- prompts or sanitized versions;
- the corpus actually processed;
- verification methods;
- human interventions;
- changes after the challenge;
- technical, cultural, and epistemological limitations;
- files produced.

Do not record internal reasoning or sensitive data just to look more transparent.

## 5. Evidence and limits

Findings used as anchors:

- Naeem et al. (2025): step-by-step decomposition improves structure, but does not eliminate the dependence on interpretation.
- Nguyen-Trung (2025): detailed prompts help and still leave conceptual confusion.
- Jowsey et al. (2025), Wachinger et al. (2025), and Vikan et al. (2026): fabricated quotations and uneven depth call for word-for-word checking.
- Sakaguchi et al. (2025): culturally situated themes were harder than descriptive ones.
- Pretorius and Pretorius (2025): dialogue can reconfigure the reading, without becoming a requirement for every route.
- Kempny et al. (2026): reporting of models and parameters is often incomplete.
- Costa and Bem-Haja (2025): uncertainty can be preserved as an epistemic signal.

The comparative literature also reports evidence concentrated at the beginning of transcripts, extracts that are short and lack context, and circular assessment when a model judges its own output. These findings inform the distribution matrix, the mandatory context window, and the separation between those who produce and those who assess; the specific references must be checked at the source before any citation.

HEC, sycophancy, illusion of meanings, sweet spot, TROUT-AI, algorithmic accountability, and co-reflexivity work here as sensitizing concepts and controls. Before citing them in an academic manuscript, verify the corresponding primary reference. The skill does not turn these concepts into validated scales.
