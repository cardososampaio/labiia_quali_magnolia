#!/usr/bin/env node
/**
 * Builds the published manual, in Portuguese, Spanish and English, from the
 * pages in manuais/.
 *
 *   node scripts/manual-site/build.mjs [output folder]     default: out/manual
 *
 * - manuais/*.html is the Portuguese manual, readable on its own;
 *   manuais/es and manuais/en hold only the body of the same pages, each
 *   beginning with `<!-- pagina: name in the menu -->`.
 * - <output>/manual is what goes to the site's `manual/` folder, with
 *   Spanish in `manual/es` and English in `manual/en`.
 * - <output>/endereco-antigo is what the old address serves: every page
 *   sends the reader to the same page in the new one, because the programs
 *   already installed open the old address.
 *
 * It fails, and writes what is wrong, when a page is missing in a language,
 * a link or a picture leads nowhere, or an id repeats.
 */
import fs from 'node:fs'
import path from 'node:path'

const RAIZ = path.resolve(import.meta.dirname, '../..')
const FONTE = path.join(RAIZ, 'manuais')
const AQUI = import.meta.dirname
const SAIDA = path.resolve(process.argv[2] ?? path.join(RAIZ, 'out', 'manual'))
const ENDERECO = 'https://cardososampaio.github.io/labiia_quali/manual/'
const CODIGO = 'https://github.com/cardososampaio/labiia_quali_magnolia'
const VIDEO = 'QVVkoND5OUU'
const VERSAO = JSON.parse(fs.readFileSync(path.join(RAIZ, 'package.json'), 'utf8')).version
/** The version of the PDF manuals, which are made by hand and live in the
 *  site's repository: this script links to them and never writes them. */
const PDF = '0.5.3'

const PAGINAS = ['index', 'instalacao', 'interface', 'exemplo', 'projetos', 'fontes', 'codificacao', 'casos', 'fichas', 'livro-de-codigos', 'analises', 'analises-lexicas', 'analises-ia', 'equipe', 'protecao', 'problemas', 'glossario', 'sobre']

const TEXTOS = {
  pt: {
    lang: 'pt-BR', nome: 'Português', pasta: '', raiz: '../',
    manual: 'Manual do labiia_quali', titulo: 'Manual do <mark>labiia_quali</mark>',
    descricao: 'Manual do labiia_quali, programa livre de análise qualitativa em português, espanhol e inglês.',
    pular: 'Pular para o conteúdo', principal: 'Navegação principal', baixar: 'Baixar', item: 'Manual', codigo: 'Código-fonte',
    sumario: 'Sumário do manual', buscar: 'Buscar no manual', exemplo: 'Ex.: codificar, Zotero, CHD', nada: 'Nada encontrado com esse termo.',
    rotulo: 'manual', paginas: 'Páginas do manual', nesta: 'nesta página', secoes: 'Seções desta página', idioma: 'Idioma do manual',
    entre: 'Navegação entre páginas', anterior: 'Anterior', proxima: 'Próxima',
    rodape: `Manual da versão ${VERSAO}.`, inicial: 'Página inicial', baixarPrograma: 'Baixar o programa', sobre: 'Sobre e créditos',
    pdf: { sufixo: '', lateral: 'Baixar manual em PDF', inicio: `Baixar manual em PDF (v${PDF})` },
    projeto: 'Projeto de Rafael Cardoso Sampaio no <a href="https://labiialab.com.br">Labiia Lab</a>. É um fork do Magnolia, criado por Cale Davis.',
    video: { titulo: 'Veja o programa em uso', id: 'veja-o-programa-em-uso', texto: 'Antes de ler, você pode assistir ao tutorial em vídeo, que mostra o programa em uso. O vídeo toca nesta página e só carrega depois do clique.', aria: 'Assistir ao vídeo tutorial do labiia_quali nesta página', botao: 'Assistir ao tutorial', legenda: 'Tutorial em vídeo do labiia_quali.', abrir: 'Abrir no YouTube' }
  },
  es: {
    lang: 'es', nome: 'Español', pasta: 'es/', raiz: '../../es/',
    manual: 'Manual de labiia_quali', titulo: 'Manual de <mark>labiia_quali</mark>',
    descricao: 'Manual de labiia_quali, programa libre de análisis cualitativo en español, portugués e inglés.',
    pular: 'Ir al contenido', principal: 'Navegación principal', baixar: 'Descargar', item: 'Manual', codigo: 'Código fuente',
    sumario: 'Índice del manual', buscar: 'Buscar en el manual', exemplo: 'Ej.: codificar, Zotero, CHD', nada: 'No hay resultados para esa búsqueda.',
    rotulo: 'manual', paginas: 'Páginas del manual', nesta: 'en esta página', secoes: 'Secciones de esta página', idioma: 'Idioma del manual',
    entre: 'Navegación entre páginas', anterior: 'Anterior', proxima: 'Siguiente',
    rodape: `Manual de la versión ${VERSAO}.`, inicial: 'Página de inicio', baixarPrograma: 'Descargar el programa', sobre: 'Acerca del programa y créditos',
    pdf: { sufixo: '-es', lateral: 'Descargar manual en PDF', inicio: `Descargar manual en PDF (v${PDF})` },
    projeto: 'Proyecto de Rafael Cardoso Sampaio en el <a href="https://labiialab.com.br">Labiia Lab</a>. Es un fork de Magnolia, creado por Cale Davis.',
    video: { titulo: 'El programa en uso', id: 'el-programa-en-uso', texto: 'Hay un tutorial en video, en portugués, que muestra el programa en uso. Se reproduce en esta página y solo se carga al hacer clic.', aria: 'Ver en esta página el video tutorial de labiia_quali, en portugués', botao: 'Ver el tutorial (en portugués)', legenda: 'Tutorial en video de labiia_quali, en portugués.', abrir: 'Abrir en YouTube' }
  },
  en: {
    lang: 'en', nome: 'English', pasta: 'en/', raiz: '../../en/',
    manual: 'labiia_quali manual', titulo: '<mark>labiia_quali</mark> manual',
    descricao: 'Manual for labiia_quali, free qualitative data analysis software in English, Spanish and Portuguese.',
    pular: 'Skip to content', principal: 'Main navigation', baixar: 'Download', item: 'Manual', codigo: 'Source code',
    sumario: 'Manual contents', buscar: 'Search the manual', exemplo: 'E.g., coding, Zotero, CHD', nada: 'No results for that search.',
    rotulo: 'manual', paginas: 'Pages of the manual', nesta: 'on this page', secoes: 'Sections of this page', idioma: 'Manual language',
    entre: 'Page navigation', anterior: 'Previous', proxima: 'Next',
    rodape: `Manual for version ${VERSAO}.`, inicial: 'Home page', baixarPrograma: 'Download the program', sobre: 'About and credits',
    pdf: { sufixo: '-en', lateral: 'Download manual as PDF', inicio: `Download manual as PDF (v${PDF})` },
    projeto: 'A project by Rafael Cardoso Sampaio at <a href="https://labiialab.com.br">Labiia Lab</a>. It is a fork of Magnolia, created by Cale Davis.',
    video: { titulo: 'See the program in use', id: 'see-the-program-in-use', texto: 'There is a video tutorial, in Portuguese, that shows the program in use. It plays on this page and only loads when you click it.', aria: 'Watch the labiia_quali video tutorial, in Portuguese, on this page', botao: 'Watch the tutorial (in Portuguese)', legenda: 'labiia_quali video tutorial, in Portuguese.', abrir: 'Open on YouTube' }
  }
}
const LINGUAS = Object.keys(TEXTOS)
const ICONE = `<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='10' fill='%23fbfaf7'/%3E%3Crect x='10' y='14' width='38' height='9' fill='%23ffe873'/%3E%3Crect x='10' y='28' width='30' height='9' fill='%23bfe3c0'/%3E%3Crect x='10' y='42' width='34' height='9' fill='%23c3dcf7'/%3E%3C/svg%3E">`

const problemas = []
const semTags = (s) => s.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
const texto = (s) => semTags(s).replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&amp;/g, '&')
const slug = (s) => texto(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const ler = (f) => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n')

/** The page's name in the menu and its body, from either form of source. */
function lerPagina(lingua, pagina) {
  const f = path.join(FONTE, TEXTOS[lingua].pasta, `${pagina}.html`)
  if (!fs.existsSync(f)) return void problemas.push(`${lingua}: falta a página ${pagina}.html`)
  const t = ler(f)
  if (lingua === 'pt') {
    const nome = new RegExp(`<a href="${pagina}\\.html"[^>]*>([\\s\\S]*?)</a>`).exec(t.slice(t.indexOf('<nav')))
    const a = t.indexOf('<div class="artigo">')
    const b = t.indexOf('<nav class="navegacao-rodape"')
    if (!nome || a < 0 || b < 0) return void problemas.push(`pt: ${pagina}.html não tem a estrutura esperada`)
    return { nome: semTags(nome[1]), corpo: t.slice(a + '<div class="artigo">'.length, b).trim() }
  }
  const nome = /^<!--\s*pagina:\s*(.+?)\s*-->\n/.exec(t)
  if (!nome) return void problemas.push(`${lingua}: ${pagina}.html não começa com o nome da página`)
  return { nome: nome[1], corpo: t.slice(nome[0].length).trim() }
}

function blocoDoVideo(l) {
  const v = TEXTOS[l].video
  const capa = `${l === 'pt' ? '' : '../'}capa-do-video.webp`
  return `<h2 id="${v.id}">${v.titulo}</h2>
      <p>${v.texto}</p>
      <figure class="video-tutorial">
        <button type="button" class="video-fachada" data-video-tutorial="${VIDEO}" aria-label="${v.aria}">
          <img src="${capa}" alt="" width="1100" height="619">
          <span class="video-play" aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false"><path d="M8 5v14l11-7z"/></svg></span>
          <span class="video-rotulo" aria-hidden="true">${v.botao}</span>
        </button>
        <figcaption>${v.legenda} <a href="https://www.youtube.com/watch?v=${VIDEO}">${v.abrir}</a>.</figcaption>
      </figure>
`
}

/** Gives an id to every section, so the menu and the search can point to it. */
function comIds(corpo, onde) {
  const usados = new Set([...corpo.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]))
  const secoes = []
  const novo = corpo.replace(/<h([23])([^>]*)>([\s\S]*?)<\/h\1>/g, (todo, n, atributos, dentro) => {
    let id = /\sid="([^"]+)"/.exec(atributos)?.[1]
    if (!id) {
      const base = slug(dentro) || 'secao'
      id = base
      for (let i = 2; usados.has(id); i++) id = `${base}-${i}`
      usados.add(id)
      atributos += ` id="${id}"`
    }
    secoes.push({ nivel: Number(n), id, titulo: semTags(dentro) })
    return `<h${n}${atributos}>${dentro}</h${n}>`
  })
  const ids = [...novo.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])
  for (const id of new Set(ids.filter((x, i) => ids.indexOf(x) !== i))) problemas.push(`${onde}: o id "${id}" se repete`)
  return { corpo: novo, secoes, ids: new Set(ids) }
}

const site = {}
for (const l of LINGUAS) {
  site[l] = {}
  for (const p of PAGINAS) {
    const lida = lerPagina(l, p)
    if (!lida) continue
    let { corpo } = lida
    if (p === 'index') {
      corpo = corpo.replace(/<h1>[\s\S]*?<\/h1>/, `<h1>${TEXTOS[l].titulo}</h1>`)
      corpo = corpo.replace(/(<p class="lead">[\s\S]*?<\/p>)/, (lead) => `${lead}\n      <p class="baixar-manual-acao">${botaoPdf(l, 'botao-pdf', TEXTOS[l].pdf.inicio)}</p>`)
      if (!corpo.includes('baixar-manual-acao')) problemas.push(`${l}: o início do manual não tem onde pôr o botão do PDF`)
      const i = corpo.indexOf('<h2')
      corpo = `${corpo.slice(0, i)}${blocoDoVideo(l)}\n      ${corpo.slice(i)}`
    }
    site[l][p] = { nome: lida.nome, ...comIds(corpo, `${l}/${p}`) }
  }
}

/** The link to the PDF of the manual, in the side column and on the first page. */
function botaoPdf(l, classe, rotulo) {
  const { sufixo } = TEXTOS[l].pdf
  return `<a class="${classe}" href="manual-labiia-quali-${PDF}${sufixo}.pdf" download="Manual_labiia_quali_v${PDF}${sufixo.replace('-', '_').toUpperCase()}.pdf"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 3v12m0 0-4-4m4 4 4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg><span>${rotulo}</span></a>`
}

function pagina(l, p) {
  const t = TEXTOS[l]
  const x = site[l][p]
  const i = PAGINAS.indexOf(p)
  const vizinha = (k, classe, rel, rotulo) => {
    const q = PAGINAS[k]
    return q && site[l][q] ? `<a class="${classe}" href="${q}.html" rel="${rel}"><small>${rotulo}</small><span>${site[l][q].nome}</span></a>` : '<span class="vazio" aria-hidden="true"></span>'
  }
  const outra = (m) => `${l === 'pt' ? '' : '../'}${TEXTOS[m].pasta}${p}.html`
  const estilo = l === 'pt' ? '' : '../'
  return `<!DOCTYPE html>
<html lang="${t.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${x.nome} — ${t.manual}</title>
<meta name="description" content="${t.descricao} ${texto(x.nome)}.">
<meta name="theme-color" content="#fbfaf7">
<link rel="canonical" href="${ENDERECO}${t.pasta}${p}.html">
${LINGUAS.map((m) => `<link rel="alternate" hreflang="${TEXTOS[m].lang}" href="${ENDERECO}${TEXTOS[m].pasta}${p}.html">`).join('\n')}
<link rel="alternate" hreflang="x-default" href="${ENDERECO}en/${p}.html">
${ICONE}
<link rel="stylesheet" href="${estilo}manual.css">
</head>
<body>
<a class="pular" href="#conteudo">${t.pular}</a>
<header class="topo">
  <div class="wrap topo-linha">
    <a class="nome" href="${t.raiz}" translate="no">labiia<span class="sublinhado">_</span>quali</a>
    <div class="topo-menus">
      <nav class="principal" aria-label="${t.principal}">
        <a href="${t.raiz}#baixar">${t.baixar}</a>
        <a href="index.html" class="atual" aria-current="true">${t.item}</a>
        <a href="${CODIGO}">${t.codigo}</a>
      </nav>
      <nav class="idiomas" aria-label="${t.idioma}">
        ${['pt', 'en', 'es'].filter((m) => m !== l).map((m) => `<a href="${outra(m)}" lang="${TEXTOS[m].lang}" hreflang="${TEXTOS[m].lang}">${TEXTOS[m].nome}</a>`).join('\n        ')}
      </nav>
    </div>
  </div>
</header>
<div class="grade">
  <aside class="sumario">
    <details open>
      <summary>${t.sumario}</summary>
      <div class="busca">
        <label for="busca-manual">${t.buscar}</label>
        <input id="busca-manual" type="search" placeholder="${t.exemplo}" autocomplete="off" data-nada="${t.nada}">
        <ul id="resultados-busca" aria-live="polite"></ul>
      </div>
      ${botaoPdf(l, 'botao-pdf-lateral', t.pdf.lateral)}
      <p class="rotulo">${t.rotulo}</p>
      <nav aria-label="${t.paginas}">
        <ul>
${PAGINAS.filter((q) => site[l][q]).map((q) => `          <li><a href="${q}.html"${q === p ? ' class="atual" aria-current="page"' : ''}>${site[l][q].nome}</a></li>`).join('\n')}
        </ul>
      </nav>
      <p class="rotulo" style="color:var(--codigo-azul)">${t.nesta}</p>
      <nav class="nesta-pagina" aria-label="${t.secoes}">
        <ul>
${x.secoes.filter((s) => s.nivel === 2).map((s) => `          <li><a href="#${s.id}">${s.titulo}</a></li>`).join('\n')}
        </ul>
      </nav>
    </details>
  </aside>
  <main class="artigo" id="conteudo">
      ${x.corpo}
    <nav class="anterior-proxima" aria-label="${t.entre}">
      ${vizinha(i - 1, 'anterior', 'prev', t.anterior)}
      ${vizinha(i + 1, 'proxima', 'next', t.proxima)}
    </nav>
  </main>
</div>
<footer>
  <div class="wrap">
    <p class="nome-rodape" translate="no">labiia_quali</p>
    <p>${t.rodape} <a href="${t.raiz}">${t.inicial}</a> · <a href="${t.raiz}#baixar">${t.baixarPrograma}</a> · <a href="sobre.html">${t.sobre}</a></p>
    <p>${t.projeto}</p>
  </div>
</footer>
<script src="indice.js"></script>
<script src="${estilo}busca.js"></script>
</body>
</html>
`
}

// Links and pictures.
for (const l of LINGUAS) {
  for (const p of Object.keys(site[l])) {
    const { corpo, ids } = site[l][p]
    for (const [, href] of corpo.matchAll(/\shref="([^"]+)"/g)) {
      if (/^(https?:|mailto:)|^manual-labiia-quali-.*\.pdf$/.test(href)) continue
      const [alvo, ancora] = href.split('#')
      const q = alvo ? alvo.replace(/\.html$/, '') : p
      const destino = q === p ? { ids } : site[l][q]
      if (!destino) problemas.push(`${l}/${p}: o link ${href} não leva a nenhuma página`)
      else if (ancora && !destino.ids.has(ancora)) problemas.push(`${l}/${p}: o link ${href} não leva a nenhuma seção`)
    }
    for (const [, src] of corpo.matchAll(/<img[^>]*\ssrc="([^"]+)"/g)) {
      if (src.includes('capa-do-video')) continue
      if (!fs.existsSync(path.join(FONTE, TEXTOS[l].pasta, src))) problemas.push(`${l}/${p}: falta a imagem ${src}`)
    }
  }
}
if (problemas.length) {
  console.error(problemas.join('\n'))
  process.exit(1)
}

fs.rmSync(path.join(SAIDA, 'manual'), { recursive: true, force: true })
fs.rmSync(path.join(SAIDA, 'endereco-antigo'), { recursive: true, force: true })
const gravar = (f, conteudo) => {
  fs.mkdirSync(path.dirname(path.join(SAIDA, f)), { recursive: true })
  fs.writeFileSync(path.join(SAIDA, f), conteudo)
}
for (const l of LINGUAS) {
  const pasta = `manual/${TEXTOS[l].pasta}`
  for (const p of PAGINAS) gravar(`${pasta}${p}.html`, pagina(l, p))
  const indice = PAGINAS.flatMap((p) => [
    { titulo: texto(site[l][p].nome), capitulo: TEXTOS[l].item, href: `${p}.html` },
    ...site[l][p].secoes.map((s) => ({ titulo: texto(s.titulo), capitulo: texto(site[l][p].nome), href: `${p}.html#${s.id}` }))
  ])
  gravar(`${pasta}indice.js`, `var INDICE_MANUAL = ${JSON.stringify(indice)}\n`)
  const imagens = path.join(FONTE, TEXTOS[l].pasta, 'imagens')
  if (fs.existsSync(imagens)) fs.cpSync(imagens, path.join(SAIDA, pasta, 'imagens'), { recursive: true })
}
for (const f of ['manual.css', 'busca.js', 'capa-do-video.webp']) gravar(`manual/${f}`, fs.readFileSync(path.join(AQUI, f)))
for (const p of PAGINAS) {
  const novo = `${ENDERECO}${p}.html`
  gravar(`endereco-antigo/${p}.html`, `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<title>O manual do labiia_quali mudou de endereço</title>
<link rel="canonical" href="${novo}">
<meta http-equiv="refresh" content="0; url=${novo}">
<script>location.replace(${JSON.stringify(novo)} + location.hash)</script>
</head>
<body><p>O manual do labiia_quali mudou de endereço: <a href="${novo}">${novo}</a>.</p></body>
</html>
`)
}
console.log(`Manual em ${LINGUAS.length} idiomas, ${PAGINAS.length} páginas cada: ${path.join(SAIDA, 'manual')}`)
