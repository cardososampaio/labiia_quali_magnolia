# Collaboration, delegation, and audit

## Contents

1. Routes
2. Delegation to AI
3. Record of interactions
4. Human participation
5. Ethics and privacy
6. Statuses

## 1. Routes

### Autonomous

Carry out F0–F6 with no mandatory human checkpoint. The analysis can be complete when coverage, evidence, and gates pass. Declare the absence of human validation without treating it as an automatic failure.

### With checkpoints

Pause after F0, F2, F4, and F5. At each pause, show a synthesis, decisions, limitations, real options, and the likely effect of each option.

### Human start

Accept memos, codes, categories, themes, and analytic text. Record origin, phase, and effect. Check them against the corpus and indicate what was kept, reworked, or rejected. Human material is not ground truth.

### Blind parallel

1. Share the question, the corpus, and F0.
2. Keep the human reading hidden until F5 is closed.
3. Open the readings.
4. Compare convergences, divergences, blind spots, and losses.
5. Do not turn agreement into validity.

## 2. Delegation to AI

Fill in during F0:

| Phase | Delegated function | Level | Environment/model | Planned verification | Human role |
|---|---|---|---|---|---|
| F0–F6 |  | 0–3 |  |  | none/description |

Levels:

- **0 — no AI:** work done outside the AI.
- **1 — support:** organization, search, formatting, or critique, with no main thematic decision.
- **2 — coproduction:** AI produces codes, themes, or text that will be integrated by another role.
- **3 — autonomy:** AI carries out and integrates the phase; the output remains subject to the gates.

The level describes delegation, not quality. An autonomous route can use level 3 in every phase and still acknowledge epistemological limits.

Record:

- environment, model, and version, when exposed;
- date;
- exposed parameters;
- context limits;
- local or remote processing, when known;
- known retention and policies;
- alignment between the epistemological position and the type of inference requested;
- verification techniques.

Use “not reported by the environment” instead of guessing.

## 3. Record of interactions

Use in every phase:

| ID | Phase/role | Environment/model | Objective and sanitized prompt | Sources by ID | Artifact | Verification | Human intervention/effect |
|---|---|---|---|---|---|---|---|

Record the reproducible instruction or a sanitized version that is sufficient to reconstruct the task. If the prompt incorporates sensitive data, record the template, purpose, source IDs, and hash of the secure file, not the full content.

Do not record:

- hidden internal reasoning;
- credentials or tokens;
- unnecessary personal identifiers;
- full conversations when an auditable summary is enough.

## 4. Human participation

Use:

| Phase | Participant/role | Intervention | Analytic effect | Pending |
|---|---|---|---|---|
| F0–F6 | none/description |  |  |  |

Distinguish between supplying context, methodological decisions, interpretive review, validation of extracts, dialogue with participants, and editorial review. Do not sum it all up as “validated.”

## 5. Ethics and privacy

Record:

- the declared authorization to use the corpus;
- whether the consent mentions AI;
- sensitivity and identifiers;
- the processing environment;
- minimization and de-identification;
- uncertainties and limits on claims.

Never invent ethics approval or consent. Uncertainty may allow analysis at the user's request, but it blocks any claim of confirmed ethical adequacy. When the user says to continue, anonymize the working copy and the output by default, preserve provenance through secure IDs, and record the loss of traceability. Ask again only if identity is indispensable to the question.

### Checking identifiers before delivery

Run `auditar_analise.py privacidade` on the output folder, passing the list of real names to `--nomes` when the user has provided it. The script returns candidates: e-mail addresses, phone numbers, CPF numbers (the Brazilian taxpayer ID), social media handles, names supplied by the user, names with an abbreviated surname, and possible proper names. Many candidates will be places, institutions, or authors.

The decision belongs to the user. Show the list grouped by class, with the occurrences, and ask what to do with each class: already a pseudonym, anonymize, or keep because there is authorization. Neither redact nor keep anything silently. Pay special attention to people who did **not** participate: those who refused consent, third parties mentioned in what was said, family members.

If the user has asked for the analysis to run without questions, apply the default (anonymize), list every replacement in the dossier, and record `privacidade: padrão aplicado e pendente de confirmação` (default applied and pending confirmation).

## 6. Statuses

Declare the dimensions independently:

| Dimension | Values |
|---|---|
| workflow | F0–F6 completed; interrupted |
| coverage | complete; partial; undetermined |
| evidence | verifiable; limited; invalid |
| profile | isolated; sequential |
| aptitude | `fit`; `partial`; `unfit`; N/A |
| challenge | independent; informed; absent — and with structural effect; with no structural effect |
| gate assessment | independent; self-assessment |
| privacy | decided by the user; default applied and pending confirmation; not applicable |
| human participation | map by phase |
| human validation | carried out; partial; absent |
| readiness | manuscript; exploration; audit |

“Complete” requires coverage of the declared and accessible corpus and a `PASS` in the substantive gates. It does not require human participation. “Ready for manuscript” also requires verified quotations and consistent statuses.

Strongest wording allowed:

> Complete autonomous RTA within the declared, auditable scope; text ready to be incorporated into a manuscript; no human validation.

Do not promise publication, truth, human equivalence, or ethics approval.
