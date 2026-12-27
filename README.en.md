[Português](README.md) · [Español](README.es.md) · **English**

# labiia_quali

Free software for qualitative data analysis (QDA) in English, Spanish, and
Portuguese, built on [Magnolia](https://github.com/caledavis/Magnolia), by Cale
Davis. Magnolia's original README, with the full description of the features
labiia_quali inherits, is in [README.magnolia.md](README.magnolia.md).

[Website](https://cardososampaio.github.io/labiia_quali/en/) ·
[Manual](https://cardososampaio.github.io/labiia_quali/manual/en/) ·
[What's new](CHANGELOG.labiia.md) (in Portuguese)

## Download

The installers are on the [latest release page](https://github.com/cardososampaio/labiia_quali_magnolia/releases/latest).

| System | File |
|---|---|
| Windows 10 or 11, 64-bit | `labiia_quali_<version>_x64-setup.exe` |
| Mac with an Apple chip, macOS 13.5 or later | `labiia_quali_<version>_aarch64.dmg` |
| Mac with an Intel processor, macOS 13.5 or later | `labiia_quali_<version>_x64.dmg` |
| Ubuntu 22.04, Linux Mint, Debian 12, or later | `labiia_quali_<version>_amd64.deb` |
| Fedora | `labiia_quali_<version>_x86_64.rpm` |
| Other Linux systems, no installation | `labiia_quali_<version>_x86_64.AppImage` |

The program does not carry Microsoft's or Apple's paid signature, so your system
may show a warning the first time you open it. The manual explains what to do in
[Installation](https://cardososampaio.github.io/labiia_quali/manual/en/instalacao.html).

## See the program in use

A video tutorial, in Portuguese, shows labiia_quali in use, from opening a
project to coding the material. Click the thumbnail to watch it on YouTube.

[![labiia_quali video tutorial, in Portuguese](https://img.youtube.com/vi/QVVkoND5OUU/maxresdefault.jpg)](https://www.youtube.com/watch?v=QVVkoND5OUU)

Inside the program, the **Help** tab has a **guided tour** with animated scenes,
and the start screen opens an **example project**: a whole study of floods, with
real public material, already coded and analyzed. The example was coded by
artificial intelligence, without human review, and it is in Portuguese.

## What is different from Magnolia

- **Interface in English, Spanish, and Brazilian Portuguese.** The program opens
  in your computer's language (in English, if it is none of the three), and you
  can switch in Preferences → General → Language. The terms Characteristics and
  Attributes replace Tags and Categories.
- **AI analyses** in all three languages: thematic (full or quick), content
  analysis, **grounded theory**, and **discourse analysis**. Each one delivers a
  report with the passages that support it, and two can run at the same time.
  Connections to Claude Desktop, Claude Code, ChatGPT, Codex, and Antigravity are
  on a single screen.
- **Automatic transcription of audio and video**, in English, Spanish, and
  Portuguese, done on your own computer: no recording is sent to anyone. It tells
  voices apart, marks the time of each line, and shows the speech as captions,
  which can be exported as SRT and WebVTT. There is a small, a medium, and a large
  model for each language, downloaded the first time. The text must be checked
  against the recording.
- **Cases and speakers, records, and an attribute grid**, to organize who said
  what and compare people and groups.
- **Sensitive codes and masking** of what leaves the program.
- **Word counts in Portuguese**: these come from Magnolia 2.1, which reads
  accented words whole and includes a list of Portuguese stop words you can edit
  in the word frequency tool. Numbers and dates follow your computer's regional
  format.
- **Coding without dragging**. Select a passage and click the arrow next to the
  selection to apply a code or create another. To create a code without linking
  it to a passage, clear the selection before clicking **+** in the **Codes**
  panel. That way, the previous passage does not receive the new code by mistake.
- **Manual selection instead of dragging**: the "Select manually…" button lets
  you pick items from a list in Query, in the document selector, when grouping,
  in the summary matrix, in Reports, and in the Relationship Map.
- **Windows look**: a ribbon with colors for each family of actions, a Start
  button, a status bar, and a light or dark Windows theme.
- **Closing asks first**: if there are changes, the program asks whether to save
  them. If you choose No, the project goes back to the last time you saved it.
- **Undo the last coding** of each code, from the right-click menu.
- **Automatic updates are off**: the inherited updater would install versions of
  Magnolia over labiia_quali. It will be turned back on when labiia_quali has a
  release channel of its own.

## Lexical analyses

The **Lexical analyses** tab of the ribbon brings together thirteen tests from
[labiia_lex](https://github.com/cardososampaio/labiia_lex): Word Cloud, CHD
(Descending Hierarchical Classification, Reinert method),
Similarity Analysis, Emotions, Keyword Associations, LDA Topics, Thematic Map,
Text network, YAKE, Sentiment, Word Tree, Bigrams, and Trigrams. The same tab has
**Dictionary analysis**, which counts the words and expressions of categories you
write, shows each passage for review, and codes the ones you accept. Each test
opens in a tab with the document selector, the corpus language (Portuguese,
English, or Spanish), and labiia_lex's parameters, with the same defaults. The
results (images, tables, and summary) can be exported as PNG, SVG, and CSV and
are kept inside the project file.

**How it works**

- **Corpus preparation** (TypeScript, in a background process): each document is
  a text, cut into segments of about 40 words, and the words are lemmatized with
  IRaMuTeQ's dictionaries. Every test uses the same segments and the same words as
  labiia_lex, so that the same corpus gives the same results: only the words
  labiia_lex keeps count toward the 40 (those outside the Snowball list; words
  with internal punctuation, such as "1.1" or "o.com", count as one); documents
  are read in alphabetical order by name (CHD, LDA, and the Thematic Map change
  with the order, and this way the result does not depend on the order of
  import); and a line that begins with `****` or `-*` is treated as an IRaMuTeQ
  header: it is left out, and the cutting starts again after it. The stop words
  labiia_lex deletes stay in the text of the segments shown, so that they remain
  readable, but the tests do not read them. The prepared corpus goes to a cache on
  disk: the second run with the same documents starts right away.
- **R engines**: Word Cloud, Similarity Analysis, Emotions, LDA, and CHD use the
  same R scripts as labiia_lex and IRaMuTeQ. R (4.0 or newer) must be installed;
  missing packages are installed, with your confirmation, in a folder of
  labiia_quali's own (on Windows, `%LOCALAPPDATA%\labiia_quali\R\library`).
- **All other calculations and charts** are done in TypeScript, reproducing
  labiia_lex's algorithms and drawing style (matplotlib).

Checked against labiia_lex's "Grupos focais - politica" corpus: Word Cloud (image
identical pixel by pixel), Bigrams, Trigrams, Word Tree, Associations, CHD, and
Thematic Map give the same numbers as labiia_lex.

**Differences from labiia_lex**, chosen to fix errors:

- Line breaks written as "\n" in the text do not become false words ("neu",
  "nolha").
- Documents appear under their names, not as "Doc_0", "Doc_1".
- YAKE counts the actual occurrences of each expression and reads each segment as
  a sentence (labiia_lex hands it the corpus as a single sentence, and the scores
  tie).
- Similarity Analysis picks words by the frequency of the lemma (labiia_lex used
  the frequency of the written form identical to the lemma and missed frequent
  verbs, such as "achar").
- Sentiment and Emotions also read the words labiia_lex deletes before the tests
  ("mesmo", "são").
- A `****` line inside a document does not split it into two documents in LDA or
  in the Thematic Map.
- The CHD dendrogram with words uses the tree that the CHD built.
- The CHD's typical segments are found through the lemmas.
- The CHD's double classification follows IRaMuTeQ's method.
- Similarity Analysis, CHD, and the correspondence analyses use a fixed seed: the
  same corpus always gives the same figure.

**Measured performance** with a corpus of about 1 million words: preparation in
1.5 to 3 seconds, cache reading in under 0.1 seconds, and most tests in under 2
seconds (YAKE in 5 to 12 seconds, depending on the computer's load; the R tests
depend on R). Peak memory of about 350 MB.

**Document variables**: each characteristic of a document becomes a variable in
IRaMuTeQ's format (`*atributo_valor`, or `*caracteristica_nome` for
characteristics without an attribute), and so does the folder (`*pasta_nome`). CHD
shows the variables most associated with each class (the "Variables per class"
table and the correspondence analysis of the variables). A characteristic in a
**date** attribute gives the document's date (dd/mm/yyyy, mm/yyyy, yyyy, or
yyyy-mm-dd); with dates, Sentiment and LDA gain a timeline. Documents without a
date are left out of the timelines.

**"Codes" as the source**: instead of whole documents, the tests can run on the
coded passages. Choose the codes (with or without subcodes) and each coded passage
in the selected documents becomes a text, which inherits its document's variables
and date and gains the variable `*codigo_nome`. A passage coded with several codes
goes in only once, with all the code variables. In CHD, passages remain grouped by
their source document. Passages without text (areas of an image or a PDF) are left
out, with a notice.

Credits for the dictionaries, lexicons, and scripts included are in
[resources/lexical/README.md](resources/lexical/README.md), in Portuguese.

## Importing a codebook

Codebook → **Import codebook** accepts REFI-QDA files (`.qdc`) and codebooks
written in Word (`.docx` and `.doc`), OpenDocument (`.odt`), RTF (`.rtf`), and
Markdown (`.md`). Categories are the parent codes; codes are the children,
grandchildren, and so on. In a document, the program recognizes three ways of
writing, one per document:

- **Word headings**: Heading 1 is a category, Heading 2 a code, Heading 3 a
  subcode (in Markdown, `#`, `##`, `###`);
- **Bold and number**: a whole line in bold that begins with a number ("1. Level
  of reflection") is a category; the numbered lines not in bold ("0. none", "1.
  opinion") are its codes;
- **Numbering**: "1." is a category, "1.1" a code, "1.1.1" a subcode, or the level
  in a numbered list.

The text right below an item becomes its description; whatever comes before the
first category is treated as an introduction and left out, and a single heading at
the top is the name of the codebook. The program picks the way that best explains
the document, and nothing enters the project before the preview: there you can
change the way it is read, clear lines, move an item up or down a level, and keep
or remove the numbers in the names. A `.doc` file is first converted by Word or,
without it, by LibreOffice; with neither, the program asks you to save it as
`.docx`. Tables inside the document are not read.

## Technical base

Since version 0.2.0, labiia_quali has run on the Magnolia 2 base: Tauri, with a
core written in Rust, and an interface in React. The lexical analysis engine is
still in TypeScript, with no change in logic, and runs in a helper Node program
included in the installer, which calls R. The same helper transcribes recordings,
in a separate process, with [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx)
and ONNX Runtime. Projects from version 0.1 open in 0.2.0
with everything, including saved lexical results, and the other way around too.

## Running it in development

Requirements: Windows 10 or 11, macOS, or Linux; Node.js 24 or newer; Rust
(rustup; on Windows, with MSVC); and, for the five analyses that use R, R. On
Linux, the system libraries are listed in
[linux.yml](.github/workflows/linux.yml).

```bash
npm ci
npm run prepare:helper   # the helper's Node (fixed version, verified) and bundling
npm run dev
```

Tests: `npm run typecheck`, `npx vitest run`, and `cargo test --workspace`.
Details for developers are in [AGENTS.md](AGENTS.md), in Portuguese.

## Building the installers

```bash
npm run build
```

On Windows, this creates
`target/release/bundle/nsis/labiia_quali_<version>_x64-setup.exe`, the setup
wizard in English, Spanish, and Portuguese. After copying the files, it looks for
R and asks whether to install what is missing: the packages, if it finds R 4.5 or
newer, or R 4.6.1 from CRAN (verified with SHA-256, for your user only, without an
administrator password) and the packages, if it does not. The program works
without R; the analyses that need it say so.

To install without screens: `labiia_quali_<version>_x64-setup.exe /S /R=packages`
(or `/R=install-r`, `/R=skip`).

The files for Mac and Linux are built and tested on GitHub, by
[mac.yml](.github/workflows/mac.yml) and [linux.yml](.github/workflows/linux.yml).

## Translations

The interface uses Magnolia's translation system: each text has a key
(`t('labiia.lexical.run')`), and the translations are in
`src/renderer/locales/pt-BR.json`, `es.json`, and `en.json`. labiia_quali's terms
(Characteristics and Attributes instead of Tags and Categories, and the name of
the program) are in a layer of their own, in `src/renderer/locales/labiia/`, so
that new versions of Magnolia can be merged without conflict.

## License

labiia_quali is distributed under the [EUPL-1.2](LICENSE), the license of
Magnolia, from which it derives. Anyone who redistributes it, modified or not,
must use the EUPL-1.2 or one of the compatible licenses listed in its appendix,
offer the source code, and keep the authorship and license notices. The lexical
analyses come from labiia_lex (GPL-3.0 or later) and include works with licenses
of their own (IRaMuTeQ scripts and dictionaries under the GPL, YAKE under the
LGPL-3.0, ElhPolar under the LGPLLR, OpLexicon), listed in
[resources/lexical/README.md](resources/lexical/README.md). The NRC emotion
lexicon, used by the R package syuzhet in the Emotions test, is free for research
and teaching; commercial use requires a license from the National Research Council
Canada. R and the CRAN packages are not included in the program, and each has its
own license (the list is in Help → Licence).

The transcription models are not included in the program either: they are
downloaded from huggingface.co and github.com when someone chooses one, and each
has its own license. The small Portuguese model is CC BY-NC 4.0, for
non-commercial use only, and the window says so; the others are CC BY 4.0 or
Apache-2.0.
