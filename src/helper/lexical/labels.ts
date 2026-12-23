/**
 * What the figures and tables of the lexical analyses say, in the language
 * of the corpus (as Emotions has always done): a figure of Spanish texts goes
 * into a paper written in Spanish. The Portuguese texts are labiia_lex's.
 *
 * Words the program itself reads (file names, the headers of tables shown
 * with their own titles, class numbers) are not here.
 */
import type { CorpusLanguage } from './corpus/lexicon'

const PT = {
  sentiment: {
    Positivo: 'Positivo',
    Negativa: 'Negativa',
    Neutro: 'Neutro',
    title: 'Análise de Sentimentos (Polaridade Lexical)',
    frequency: 'Frequência',
    timelineTitle: 'Sentimentos ao Longo do Tempo',
    timelineY: 'Porcentagem por data',
    distributionColumns: ['sentimento', 'quantidade', 'porcentagem'],
    wordColumns: ['palavra', 'sentimento', 'frequencia'],
    timelineColumns: ['data', 'sentimento', 'quantidade', 'porcentagem']
  },
  yake: { title: 'Ranking de Palavras-Chave (YAKE)', x: 'YAKE Relevância' },
  ngrams: { 2: 'Rede de Coocorrência por Bigramas', 3: 'Rede de Coocorrência por Trigramas' },
  wordTree: { title: 'Árvore de Palavras' },
  associations: {
    title: 'Associações de palavras-chave',
    footnote: 'n× = segmentos em que termo focal e colocado aparecem juntos',
    none: (focal: string) => `Sem colocados para «${focal}»\ncom os limites atuais`,
    segments: (n: number) => `${n} segmentos`,
    x: 'força da associação (log-likelihood)',
    radialTitle: 'Colocados por termo focal',
    radialFootnote: 'Mais perto e linha mais grossa = associação mais forte; rótulo maior = mais segmentos em comum',
    columns: ['termo_focal', 'posicao', 'colocado', 'log_likelihood', 'segmentos_juntos', 'segmentos_foco', 'segmentos_colocado', 'pct_dos_segmentos_do_foco'],
    exampleColumns: ['termo_focal', 'colocado', 'trecho']
  },
  lda: {
    topics: 'Tópicos',
    distributionTitle: 'Distribuição de Tópicos',
    distributionX: 'Probabilidade Média P(Tópico | Documento)',
    topTermsTitle: 'Top Termos por Tópico',
    terms: 'Termos',
    noTerms: 'Sem termos',
    heatmapTitle: 'Heatmap Doc-Tópico',
    top40: ' (Top 40 Documentos)',
    heatmapBar: 'P(Tópico | Doc)',
    mapTitle: 'Mapa de distância entre tópicos',
    mapFootnote: 'Distância de Jensen-Shannon entre tópicos projetada em 2D (PCoA). Área do círculo = proporção dos tokens.',
    timelineTitle: 'Evolução Média dos Tópicos no Tempo',
    timelineX: 'Data',
    timelineY: 'Probabilidade Média P(T|D)',
    timelineColumns: ['data', 'documentos']
  },
  thematic: {
    title: 'Mapa Estratégico de Temas',
    x: 'Grau de relevância (posição na centralidade)',
    y: 'Grau de desenvolvimento (posição na densidade)',
    motor: 'Temas motores',
    specialised: 'Temas especializados',
    basic: 'Temas básicos',
    peripheral: 'Temas periféricos',
    networkTitle: 'Rede de Expressões Compostas'
  },
  chd: {
    title: 'Classificação Hierárquica Descendente (CHD)',
    classOf: (n: number) => `classe ${n}`,
    noClass: 'sem classe',
    colouredCorpus: 'Corpus colorido',
    setting: (classes: number, minFreq: number) => `${classes} classes, freq. mín. ${minFreq}`
  }
}

type Labels = typeof PT

const ES: Labels = {
  sentiment: {
    Positivo: 'Positivo',
    Negativa: 'Negativo',
    Neutro: 'Neutro',
    title: 'Análisis de sentimiento (polaridad léxica)',
    frequency: 'Frecuencia',
    timelineTitle: 'Sentimiento a lo largo del tiempo',
    timelineY: 'Porcentaje por fecha',
    distributionColumns: ['sentimiento', 'cantidad', 'porcentaje'],
    wordColumns: ['palabra', 'sentimiento', 'frecuencia'],
    timelineColumns: ['fecha', 'sentimiento', 'cantidad', 'porcentaje']
  },
  yake: { title: 'Ranking de palabras clave (YAKE)', x: 'Relevancia YAKE' },
  ngrams: { 2: 'Red de coocurrencia de bigramas', 3: 'Red de coocurrencia de trigramas' },
  wordTree: { title: 'Árbol de palabras' },
  associations: {
    title: 'Asociaciones de palabras clave',
    footnote: 'n× = segmentos en los que el término focal y el colocado aparecen juntos',
    none: (focal) => `Sin colocados para «${focal}»\ncon los límites actuales`,
    segments: (n) => `${n} segmentos`,
    x: 'fuerza de la asociación (log-likelihood)',
    radialTitle: 'Colocados por término focal',
    radialFootnote: 'Más cerca y con línea más gruesa = asociación más fuerte; etiqueta más grande = más segmentos en común',
    columns: ['termino_focal', 'posicion', 'colocado', 'log_likelihood', 'segmentos_juntos', 'segmentos_foco', 'segmentos_colocado', 'pct_de_los_segmentos_del_foco'],
    exampleColumns: ['termino_focal', 'colocado', 'fragmento']
  },
  lda: {
    topics: 'Tópicos',
    distributionTitle: 'Distribución de tópicos',
    distributionX: 'Probabilidad media P(Tópico | Documento)',
    topTermsTitle: 'Términos principales por tópico',
    terms: 'Términos',
    noTerms: 'Sin términos',
    heatmapTitle: 'Mapa de calor documento-tópico',
    top40: ' (primeros 40 documentos)',
    heatmapBar: 'P(Tópico | Doc)',
    mapTitle: 'Mapa de distancia entre tópicos',
    mapFootnote: 'Distancia de Jensen-Shannon entre tópicos proyectada en 2D (PCoA). Área del círculo = proporción de los tokens.',
    timelineTitle: 'Evolución media de los tópicos en el tiempo',
    timelineX: 'Fecha',
    timelineY: 'Probabilidad media P(T|D)',
    timelineColumns: ['fecha', 'documentos']
  },
  thematic: {
    title: 'Mapa estratégico de temas',
    x: 'Grado de relevancia (posición en la centralidad)',
    y: 'Grado de desarrollo (posición en la densidad)',
    motor: 'Temas motores',
    specialised: 'Temas especializados',
    basic: 'Temas básicos',
    peripheral: 'Temas periféricos',
    networkTitle: 'Red de expresiones compuestas'
  },
  chd: {
    title: 'Clasificación jerárquica descendente (CHD)',
    classOf: (n) => `clase ${n}`,
    noClass: 'sin clase',
    colouredCorpus: 'Corpus coloreado',
    setting: (classes, minFreq) => `${classes} clases, frec. mín. ${minFreq}`
  }
}

const EN: Labels = {
  sentiment: {
    Positivo: 'Positive',
    Negativa: 'Negative',
    Neutro: 'Neutral',
    title: 'Sentiment analysis (lexical polarity)',
    frequency: 'Frequency',
    timelineTitle: 'Sentiment over time',
    timelineY: 'Percentage by date',
    distributionColumns: ['sentiment', 'count', 'percentage'],
    wordColumns: ['word', 'sentiment', 'frequency'],
    timelineColumns: ['date', 'sentiment', 'count', 'percentage']
  },
  yake: { title: 'Keyword ranking (YAKE)', x: 'YAKE relevance' },
  ngrams: { 2: 'Bigram co-occurrence network', 3: 'Trigram co-occurrence network' },
  wordTree: { title: 'Word tree' },
  associations: {
    title: 'Keyword associations',
    footnote: 'n× = segments where the focal term and the collocate appear together',
    none: (focal) => `No collocates for “${focal}”\nwith the current limits`,
    segments: (n) => `${n} segments`,
    x: 'strength of association (log-likelihood)',
    radialTitle: 'Collocates by focal term',
    radialFootnote: 'Closer and thicker line = stronger association; larger label = more segments in common',
    columns: ['focal_term', 'rank', 'collocate', 'log_likelihood', 'joint_segments', 'focal_segments', 'collocate_segments', 'pct_of_focal_segments'],
    exampleColumns: ['focal_term', 'collocate', 'passage']
  },
  lda: {
    topics: 'Topics',
    distributionTitle: 'Topic distribution',
    distributionX: 'Mean probability P(Topic | Document)',
    topTermsTitle: 'Top terms per topic',
    terms: 'Terms',
    noTerms: 'No terms',
    heatmapTitle: 'Document-topic heatmap',
    top40: ' (first 40 documents)',
    heatmapBar: 'P(Topic | Doc)',
    mapTitle: 'Intertopic distance map',
    mapFootnote: 'Jensen-Shannon distance between topics projected in 2D (PCoA). Circle area = share of the tokens.',
    timelineTitle: 'Mean topic share over time',
    timelineX: 'Date',
    timelineY: 'Mean probability P(T|D)',
    timelineColumns: ['date', 'documents']
  },
  thematic: {
    title: 'Strategic map of themes',
    x: 'Degree of relevance (rank by centrality)',
    y: 'Degree of development (rank by density)',
    motor: 'Motor themes',
    specialised: 'Specialized themes',
    basic: 'Basic themes',
    peripheral: 'Peripheral themes',
    networkTitle: 'Network of compound expressions'
  },
  chd: {
    title: 'Descending hierarchical classification (Reinert)',
    classOf: (n) => `class ${n}`,
    noClass: 'no class',
    colouredCorpus: 'Colored corpus',
    setting: (classes, minFreq) => `${classes} classes, min. freq. ${minFreq}`
  }
}

const LABELS: Record<CorpusLanguage, Labels> = { pt: PT, es: ES, en: EN }

export function labelsFor(language: CorpusLanguage): Labels {
  return LABELS[language]
}
