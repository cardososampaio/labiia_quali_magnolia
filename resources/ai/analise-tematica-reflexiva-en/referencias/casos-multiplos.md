# Multiple cases

## Contents

1. The risk
2. Isolation between cases
3. What exists only here
4. Similarity detector
5. Comparative synthesis
6. Status

## 1. The risk

When the same agent analyzes several comparable cases in sequence (cities, groups, schools), the map of the first case tends to become the template for the ones that follow. The signs: the same order of themes in every case, names built the same way, identical paragraphs, the familiarization of one case comparing itself to another, and local detail surviving only in the examples. The result looks comparable and is, in part, the same analysis applied several times.

Similarity between cases can be a finding. To count as one, it has to have been constructed after each case was read on its own terms.

## 2. Isolation between cases

In the isolated profile:

1. one context per case, which receives the corpus of that case, the question, and F0;
2. no case receives the corpus, memos, codes, themes, or report of another;
3. each case has its own output folder and evidence record, with the `caso` field in the sources;
4. the question and the F0 decisions are shared; the lens, the names, and the architecture of themes are not;
5. the order of execution and what each context received are recorded.

In the sequential profile, isolation cannot be demonstrated. Limit the damage: finish and save each case before opening the next, do not reread files from earlier cases, and state the limitation. Treat similarity between cases as suspect.

In any profile, do not use a shared “theme model” as a starting point, and do not ask the cases to follow the same thematic structure to make comparison easier. Comparison is the job of the synthesis.

## 3. What exists only here

Each case report has a section with this name. It answers:

- which theme, tension, or way of saying things appears in this case and depends on something about it (an event, a place, an institution, a history);
- which extracts show this;
- what would be lost if this case were read as just another example of the set.

If the answer is “nothing is specific,” show the search: what was looked for and where. Local detail that is recorded as `nao_representado` and never reaches the report is the most common sign that the template won out over the data.

## 4. Similarity detector

After all the cases:

```text
python "<PASTA_DA_SKILL>/scripts/auditar_analise.py" homogeneizacao --relatorios CASO_A/06-relatorio-final.md CASO_B/06-relatorio-final.md CASO_C/06-relatorio-final.md --templates "<PASTA_DA_SKILL>/templates" --output homogeneizacao.json
```

The script compares the reports two at a time, leaving out quotations and discounting the text of the templates, and returns the proportion of six-word sequences in common and the similar headings. Above the threshold, or with similar headings, the pair raises an alert.

For each pair that raises an alert, answer in writing:

1. what is the same: structure, names, method paragraphs, interpretation;
2. whether the shared interpretation holds up in the extracts of each case taken separately;
3. what will be rewritten, starting from the data of the case, and what remains as a convergence to be handled in the synthesis.

The threshold is a trigger for rereading, not a measure of validity. Low similarity does not prove sensitivity to the data.

## 5. Comparative synthesis

This is a phase in its own right, done after all the cases, using `templates/casos-multiplos/sintese-comparativa.md`. It works on the reports and records of the cases and goes back to the corpus when something needs checking.

Questions for the synthesis:

- which patterns of meaning run across cases, and how they differ in each one;
- which patterns exist in one case and are missing from another, and what that suggests;
- where the same word does different work in different cases;
- what the comparison does not allow us to say (cases are not samples of populations).

Rules:

- convergence between cases is not validation: the cases were analyzed by the same kind of system;
- a comparative category is valid only if each case supports it with its own extracts;
- the synthesis may show that a theme in one case was weak after all; record this and return to the case in a targeted revision;
- the synthesis has a challenge of its own: a rival reading of what unites and what separates the cases.

## 6. Status

Declare, in addition to the status of each case:

- isolation between cases: demonstrated, partial, or not demonstrable;
- the detector's result and the pairs that raised an alert, with the response given;
- what in the synthesis is constructed convergence and what is only the common structure of the reports.
