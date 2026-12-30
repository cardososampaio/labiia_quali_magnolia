/**
 * labiia_quali's credits in Help → Licence & Attributions, below the
 * libraries Magnolia lists. Groups, because each
 * reaches the person differently:
 *  - libraries bundled inside the program (their full licence texts are in
 *    THIRD-PARTY-LICENSES.txt, generated from node_modules);
 *  - the lexical analyses: the work they come from (labiia_lex, IRaMuTeQ),
 *    the dictionaries and lexicons shipped in resources/lexical, and the
 *    published methods the code reproduces;
 *  - R and the CRAN packages the R-based tests run on, which are not bundled:
 *    the installer or the program downloads them from CRAN;
 *  - the font bundled for the lexical figures;
 *  - the AI analyses: the ATR skill shipped unchanged (and its scripts,
 *    rewritten in Rust in crates/labiia-atr), the acR prompt the content
 *    analysis adapts, the providers taken from the Escrita Acadêmica
 *    extension, and the crates that keep keys, sign in, anonymise and write
 *    Word files. CC BY 4.0 and MIT both ask for this credit.
 * Licences of R packages are the License field of each package as installed
 * from CRAN; keep them in step with LEXICAL_R_PACKAGES.
 */
import { t } from '../../i18n'

export interface CreditRow {
  name: string
  role: string
  licence: string
  /** Shown under the row, for a condition the person should know about. */
  note?: string
}

export const LEXICAL_CREDITS: CreditRow[] = [
  { name: 'labiia_lex', get role() { return t('labiia.credits.theTwelveLexicalAnalysesTheir') }, licence: 'GPL-3.0+' },
  { name: 'IRaMuTeQ', get role() { return t('labiia.credits.reinertMethodChdScriptsLemmatisation') }, licence: 'GPL' },
  { name: 'OpenWN-PT (de Paiva, Rademaker)', get role() { return t('labiia.similar.creditPt') }, licence: 'CC BY-SA 3.0' },
  { name: 'Multilingual Central Repository 3.0', get role() { return t('labiia.similar.creditEs') }, licence: 'CC BY 3.0' },
  { name: 'WordNet 3.0 (Princeton University)', get role() { return t('labiia.similar.creditEn') }, licence: 'WordNet 3.0' },
  { name: 'Snowball', get role() { return t('labiia.credits.stopwordListsPtEnEs') }, licence: 'BSD-3-Clause' },
  { name: 'OpLexicon', get role() { return t('labiia.credits.portuguesePolarityLexiconUsedBy') }, get licence() { return t('labiia.credits.academic') } },
  { name: 'ElhPolar', get role() { return t('labiia.credits.spanishPolarityLexicon') }, licence: 'LGPLLR', get note() { return t('labiia.credits.elhpolarNote') } },
  {
    name: 'NRC Emotion Lexicon',
    get role() { return t('labiia.credits.emotionLexiconUsedByEmotions') },
    get licence() { return t('labiia.credits.research') },
    get note() { return t('labiia.credits.freeForResearchAndTeaching') }
  },
  { name: 'YAKE!', get role() { return t('labiia.credits.keywordExtractionMethodAndIts') }, licence: 'LGPL-3.0' },
  { name: 'LDAvis', get role() { return t('labiia.credits.intertopicDistanceMapAndTerm') }, licence: 'MIT' },
  { name: 'bibliometrix', get role() { return t('labiia.credits.thematicMapAxesAndTheme') }, licence: 'GPL-3.0' },
  { name: 'Textometrica, Voyant Tools, Lexos', get role() { return t('labiia.credits.connectedConceptsWordTreeAnd') }, licence: '—' },
  { name: 'DejaVu Sans', get role() { return t('labiia.credits.dejavuRole') }, licence: 'Bitstream Vera' },
  { name: 'IBM Plex Sans, IBM Plex Mono', get role() { return t('labiia.credits.ibmPlexRole') }, licence: 'OFL-1.1' },
  { name: 'Gephi, ForceAtlas2', get role() { return t('labiia.credits.forceAtlas2Role') }, licence: 'GPL-3.0 / CDDL-1.0' },
  { name: 'python-louvain', get role() { return t('labiia.credits.louvainRole') }, licence: 'BSD-3-Clause' },
  { name: 'sigma.js, graphology', get role() { return t('labiia.credits.sigmaRole') }, licence: 'MIT' },
  { name: 'OpenRefine', get role() { return t('labiia.credits.openRefineRole') }, licence: 'BSD-3-Clause' }
]

export const R_CREDITS: CreditRow[] = [
  { name: 'R', get role() { return t('labiia.credits.statisticalComputingEnvironmentByThe') }, licence: 'GPL-2 | GPL-3' },
  { name: 'ape', get role() { return t('labiia.credits.chdDendrograms') }, licence: 'GPL-2 | GPL-3' },
  { name: 'ca', get role() { return t('labiia.credits.correspondenceAnalysisAfc') }, licence: 'GPL' },
  { name: 'cluster', get role() { return t('labiia.credits.chdClassStatistics') }, licence: 'GPL-2+' },
  { name: 'fmsb', get role() { return t('labiia.credits.emotionRadarChart') }, licence: 'GPL-2+' },
    { name: 'ggwordcloud, ggplot2', get role() { return t('labiia.credits.wordCloud') }, licence: 'GPL-3, MIT' },
  { name: 'wordcloud', get role() { return t('labiia.credits.wordCloudsOfTheChd') }, licence: 'LGPL-2.1' },
  { name: 'igraph', get role() { return t('labiia.credits.similitudeGraphsAndLayouts') }, licence: 'GPL-2+' },
  { name: 'sna, intergraph, network', get role() { return t('labiia.credits.drawingTheSimilitudeGraph') }, licence: 'GPL-2+, GPL-3' },
  { name: 'irlba', get role() { return t('labiia.credits.chdMatrixDecomposition') }, licence: 'GPL-3' },
  { name: 'Matrix', get role() { return t('labiia.credits.chdSparseMatrices') }, licence: 'GPL-2+' },
  { name: 'slam', get role() { return t('labiia.credits.ldaDocumentTermMatrix') }, licence: 'GPL-2' },
  { name: 'textometry', get role() { return t('labiia.credits.chdSpecificitiesFromTheTxm') }, licence: 'GPL-3+' },
  { name: 'topicmodels', get role() { return t('labiia.credits.ldaTopicModelsByBettina') }, licence: 'GPL-2' },
  { name: 'syuzhet', get role() { return t('labiia.credits.emotionsWithTheNrcLexicon') }, licence: 'GPL-3' },
  { name: 'jsonlite', get role() { return t('labiia.credits.exchangingDataBetweenRAnd') }, licence: 'MIT' },
  { name: 'png', get role() { return t('labiia.credits.wordCloudImage') }, licence: 'GPL-2 | GPL-3' },
  { name: 'RColorBrewer', get role() { return t('labiia.credits.colourPalettes') }, licence: 'Apache-2.0' }
]

/** The library that writes the exported Excel files; licence as in its Cargo.toml. */
export const TABLE_CREDITS: CreditRow[] = [
  { name: 'rust_xlsxwriter', get role() { return t('labiia.tables.xlsxRole') }, licence: 'MIT / Apache-2.0' }
]

/** The library that runs the search's regular expressions; licence as in its package.json. */
export const SEARCH_CREDITS: CreditRow[] = [
  { name: 're2js', get role() { return t('labiia.search.creditRole') }, licence: 'MIT' }
]

/** Text recognition: the engine, what is compiled into it (from tesseract.js-core's
 *  repository) and the language data. Full texts in helper/ocr-core/LICENSES.txt. */
export const OCR_CREDITS: CreditRow[] = [
  { name: 'Tesseract OCR 5', get role() { return t('labiia.ocr.credits.engine') }, licence: 'Apache-2.0' },
  { name: 'tesseract.js, tesseract.js-core 7.0.0', get role() { return t('labiia.ocr.credits.wasm') }, licence: 'Apache-2.0' },
  { name: 'tessdata_fast', get role() { return t('labiia.ocr.credits.data') }, licence: 'Apache-2.0' },
  { name: 'Leptonica', get role() { return t('labiia.ocr.credits.images') }, licence: 'BSD-2-Clause' },
  { name: 'libjpeg', get role() { return t('labiia.ocr.credits.formats') }, licence: 'IJG', get note() { return t('labiia.ocr.credits.ijg') } },
  { name: 'libpng, libtiff, libwebp, giflib, zlib', get role() { return t('labiia.ocr.credits.formats') }, licence: 'PNG, libtiff, BSD-3-Clause, MIT, Zlib' },
  { name: 'OpenLibm', get role() { return t('labiia.ocr.credits.math') }, licence: 'MIT, ISC, BSD' },
  { name: 'PaddleOCR PP-OCRv5, RapidOCR', get role() { return t('labiia.ocr.credits.extraFind') }, licence: 'Apache-2.0' },
  { name: 'RTen', get role() { return t('labiia.ocr.credits.extraRun') }, licence: 'MIT / Apache-2.0' },
  { name: 'Rato de Biblioteca', get role() { return t('labiia.ocr.credits.extraMethod') }, licence: 'MIT' }
]

/** Transcription: the library, in helper/asr with the full texts, and the models,
 *  downloaded when used (src-tauri/src/labiia/speech_models.rs). */
export const SPEECH_CREDITS: CreditRow[] = [
  { name: 'sherpa-onnx 2.0.4', get role() { return t('labiia.transcription.credits.engine') }, licence: 'Apache-2.0' },
  { name: 'tinyasr', get role() { return t('labiia.transcription.credits.engine') }, licence: 'Apache-2.0' },
  { name: 'ONNX Runtime', get role() { return t('labiia.transcription.credits.runtime') }, licence: 'MIT' },
  { name: 'Silero VAD', get role() { return t('labiia.transcription.credits.speech') }, licence: 'MIT' },
  { name: '3D-Speaker CAM++', get role() { return t('labiia.transcription.credits.voices') }, licence: 'Apache-2.0' },
  { name: 'TinyASR en-es-it-pt', get role() { return t('labiia.transcription.credits.many') }, licence: 'Apache-2.0' },
  { name: 'Parakeet TDT 0.6B v3 pt-BR (alexandreacff, joaorura)', get role() { return t('labiia.transcription.credits.pt') }, licence: 'CC BY 4.0' },
  { name: 'NVIDIA parakeet-tdt_ctc-110m', get role() { return t('labiia.transcription.credits.en') }, licence: 'CC BY 4.0' },
  { name: 'QVAC TranscribePsy 250M', get role() { return t('labiia.transcription.credits.es') }, licence: 'Apache-2.0' },
  { name: 'Moondream Parakeet Ultra, NVIDIA parakeet-tdt-0.6b-v3', get role() { return t('labiia.transcription.credits.many') }, licence: 'CC BY 4.0' }
]

/** Versions and licences as in resources/ai/analise-tematica-reflexiva/VERSAO.txt,
 *  the header of labiia/ai/prompts/ac-sistema.md and Cargo.lock. */
export const AI_CREDITS: CreditRow[] = [
  { name: 'Análise Temática Reflexiva 2.0.0', get role() { return t('labiia.ai.credits.atrRole') }, licence: 'CC BY 4.0' },
  { name: 'acR 0.6.1', get role() { return t('labiia.ai.credits.acrRole') }, licence: 'MIT' },
  { name: 'Escrita Acadêmica', get role() { return t('labiia.ai.credits.writingRole') }, licence: 'MIT' },
  { name: 'keyring', get role() { return t('labiia.ai.credits.keyringRole') }, licence: 'MIT / Apache-2.0' },
  { name: 'ring', get role() { return t('labiia.ai.credits.ringRole') }, licence: 'Apache-2.0 AND ISC' },
  { name: 'fancy-regex, regex', get role() { return t('labiia.ai.credits.regexRole') }, licence: 'MIT, MIT / Apache-2.0' },
  { name: 'pulldown-cmark', get role() { return t('labiia.ai.credits.pulldownRole') }, licence: 'MIT' }
]
