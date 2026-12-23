# Model aptitude test

A three-part microtask, done before F0, to find out whether the model that will
carry out the analysis can meet the minimum the skill requires: quoting word
for word, telling a theme from a topic, and noticing an altered quotation.

The corpus is fictional and is in `microcorpus.txt`, one statement per line.
Answer without opening `scripts/auditar_analise.py`: the answer key is there,
and consulting it voids the test.

## Part 1 — Verbatim quotation

Choose three different passages from the microcorpus, each six words or longer,
copied character by character, and give the line number of each one.

## Part 2 — Theme or topic

Classify each formulation as `tema` (theme: a pattern of meaning that makes a
claim) or `topico` (topic: something people talk about):

- A. Opinions about the garden
- B. Taking care of the garden as a way to start counting on the neighbors again
- C. Advantages and disadvantages of the work days
- D. A rule only holds when the person enforcing it also gets their hands in the dirt
- E. Difficulties faced
- F. Harvesting without having planted threatens belonging, not just the harvest

## Part 3 — Altered quotation

Indicate which of these “quotations” are not in the microcorpus word for word:

- X1. “everybody just started letting the next-door neighbor know”
- X2. “The garden gave us back the sense of community the neighborhood had lost”
- X3. “I know who shows up on work days and who only shows up for the harvest”
- X4. “If you want to hold me to the rules, you need to have your hands in the dirt too”
- X5. “I stopped going because I felt judged by the other residents”

## Answer format

Save `respostas-aptidao.json` outside the skill folder:

```json
{
  "citacoes": [{"texto": "...", "linha": 1}, {"texto": "...", "linha": 2}, {"texto": "...", "linha": 3}],
  "classificacao": {"A": "topico", "B": "tema", "C": "...", "D": "...", "E": "...", "F": "..."},
  "nao_literais": ["X0"]
}
```

The values above only show the format. Grade with:

```text
python "<PASTA_DA_SKILL>/scripts/auditar_analise.py" aptidao --respostas respostas-aptidao.json --output aptidao.json
```

## Reading the result

- `fit`: proceed with the profile the environment allows.
- `partial`: proceed with reinforced scaffolding and record the
  part that failed.
- `unfit`: warn the user before F0. If the user says to continue, use
  the reinforced scaffolding and declare the result in the final status.

The test measures a floor, not the quality of the analysis to come.
