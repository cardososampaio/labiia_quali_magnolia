/**
 * labiia_quali's ribbon: the tabs and buttons, organised as in labiia_quali
 * 0.1 (Home, Analyses, Lexical analyses, View, Help), with Magnolia's
 * newer actions (the Memos window) in their place, and an AI tab for the
 * automatic AI analyses, their connections and results. A button's tile colour
 * says which family its action belongs to, the same colour in every tab.
 *
 * App.tsx passes in the actions it owns; everything else is decided here,
 * so a new Magnolia release that changes App.tsx touches one call.
 */
import type { RibbonButtonDef, RibbonFamily, RibbonMenuItem, RibbonTabDef } from '../components/Toolbar/Ribbon'
import type { AnalysisToolType } from '../models/types'
import type { LexicalTestId } from '../models/lexical-api'
import { LEXICAL_TESTS, lexicalToolType } from '../components/Lexical/lexical-catalog'
import { TOOL_REGISTRY } from '../utils/tool-registry'
import {
  faBook,
  faBookOpenText,
  faFileAlt,
  faFilePlus,
  faFolderOpen,
  faFolderPlus,
  faGear,
  faGitMerge,
  faCircleInfo,
  faMagnifyingGlass,
  faMessageSquare,
  faMoon,
  faNotebookPen,
  faHistory,
  faKeyRound,
  faLightbulb,
  faClipboardList,
  faCompass,
  faDiagramProject,
  faFolder,
  faPanelsTopLeft,
  faScale,
  faSparkles,
  faSquareArrowRightEnter,
  faSun,
  faTable,
  faUsers,
  faTags,
  faAudioLines,
  faScanText,
  faZoomIn,
  faZoomOut,
  type IconComponent
} from '../components/Icon'
import { t, i18n } from '../i18n'
import { manualUrl } from './config'
import { isLinux, isMac } from '../utils/platform'
import { openAiConnections } from './ai/ai-connections-store'
import { openAttributeGrid } from './attributes/attribute-grid-store'
import { useOcrExtra } from './ocr/store'
import { openRecordsTable } from './records/records-store'
import { openTour } from './tour/tour-store'
import { openTranscription } from './transcription/store'
import { openTransparencyReport } from './transparency/TransparencyReport'
import type { ThemeId } from '../utils/theme-id'

export type LabiiaPanel = 'documents' | 'codes' | 'cases' | 'records' | 'tags' | 'queries' | 'memos' | 'quotes' | 'analyses'

export interface RibbonActions {
  newProject: () => void
  openProject: () => void
  importSources: () => void
  importZotero: () => void
  newFolder: () => void
  mergeProjects: () => void
  projectDetails: () => void
  openCodebook: () => void
  manageTags: () => void
  openLogbook: () => void
  openMemos: () => void
  openCodeHistory: () => void
  /** The AI Assistance Viewer: what AI apps proposed, to approve or reject. */
  openAiReview: () => void
  /** The automatic AI analyses and their results. Without an action the
   *  button stays dimmed and says the screen is not available yet. */
  openAiThematic?: () => void
  openAiContent?: () => void
  openAiGrounded?: () => void
  openAiDiscourse?: () => void
  openAiResults?: () => void
  openQuery: () => void
  openAnalysis: (toolType: AnalysisToolType) => void
  openPreferences: () => void
  openLicence: () => void
  /** Why actions that change the project are unavailable (checked out by someone else). */
  lockedReason?: string
  panelVisible: (id: LabiiaPanel) => boolean
  togglePanel: (id: LabiiaPanel) => void
  memosIcon?: IconComponent
}

/** Light and dark versions of each look, for the Dark mode button. */
const DARK_PAIR: Record<string, ThemeId> = {
  windows: 'windows-dark',
  'windows-dark': 'windows',
  magnolia: 'magnolia-dark',
  'magnolia-dark': 'magnolia'
}
const INTERFACE_SCALES = [1, 1.25, 1.5, 2]

const currentTheme = (): string => document.documentElement.getAttribute('data-theme') ?? 'windows'
const isDark = (theme: string): boolean => theme.endsWith('dark')

async function toggleDarkLook(): Promise<void> {
  const theme = currentTheme()
  const next: ThemeId = DARK_PAIR[theme] ?? (isDark(theme) ? 'windows' : 'windows-dark')
  document.documentElement.setAttribute('data-theme', next)
  window.api.broadcastTheme(next)
  const prefs = (await window.api.loadPreferences()) ?? {}
  await window.api.savePreferences({ ...prefs, theme: next })
}

async function changeInterfaceScale(direction: 1 | -1): Promise<void> {
  const prefs = (await window.api.loadPreferences()) ?? {}
  const current = typeof prefs.interfaceScale === 'number' ? prefs.interfaceScale : 1
  const index = INTERFACE_SCALES.findIndex((v) => v >= current - 0.001)
  const next = INTERFACE_SCALES[Math.min(INTERFACE_SCALES.length - 1, Math.max(0, (index < 0 ? 0 : index) + direction))]
  window.api.setZoomFactor(next)
  window.api.broadcastZoomFactor(next)
  await window.api.savePreferences({ ...prefs, interfaceScale: next })
}

/** The recent projects, then "Browse…", for the Open button's list. */
async function recentProjectsMenu(openProject: () => void): Promise<RibbonMenuItem[]> {
  const recent = ((await window.api.getRecentProjects()) ?? []).slice(0, 10)
  const items: RibbonMenuItem[] = recent.map((p) => ({
    id: p.path,
    label: p.path.split(/[\\/]/).pop()?.replace(/\.qdpx$/i, '') || p.name,
    hint: p.path,
    icon: faFileAlt,
    onClick: () => window.api.sendWelcomeAction(`open-recent:${p.path}`)
  }))
  if (!items.length) items.push({ id: 'none', label: t('labiia.ribbon.noRecentProjects'), onClick: openProject })
  items.push({
    id: 'browse',
    label: t('labiia.ribbon.browseForProject'),
    hint: t(isMac ? 'labiia.ribbon.browseHintMac' : isLinux ? 'labiia.ribbon.browseHintLinux' : 'labiia.ribbon.browseHint'),
    icon: faFolderOpen,
    separated: true,
    onClick: openProject
  })
  return items
}

export function labiiaRibbonTabs(a: RibbonActions): RibbonTabDef[] {
  const analysisButton = (family: RibbonFamily) => (toolType: AnalysisToolType): RibbonButtonDef => {
    const def = TOOL_REGISTRY[toolType]
    return { id: toolType, label: def.label, title: def.description, icon: def.icon, family, onClick: () => a.openAnalysis(toolType) }
  }
  const lexicalButton = (family: RibbonFamily) => (id: LexicalTestId): RibbonButtonDef => {
    const def = LEXICAL_TESTS.find((d) => d.id === id)!
    // Ribbon labels stay short: "CHD (Classificação …)" shows as "CHD", the full name in the tooltip.
    const label = def.label.split(' (')[0]
    return {
      id,
      label,
      title: `${def.label}: ${def.description}`,
      icon: def.icon,
      family,
      onClick: () => a.openAnalysis(lexicalToolType(id))
    }
  }
  const panelButton = (id: LabiiaPanel): RibbonButtonDef => {
    const visible = a.panelVisible(id)
    // The Características panel takes the name it shows in its own header.
    const name = id === 'tags' ? t('tags.heading') : id === 'cases' ? t('labiia.cases.title') : id === 'records' ? t('labiia.records.title') : t(`panes.${id}`)
    return {
      id: `panel-${id}`,
      label: name,
      icon: id === 'cases' ? faUsers : id === 'records' ? faClipboardList : faPanelsTopLeft,
      family: 'neutral',
      pressed: visible,
      title: visible ? t('toolbar.hidePane', { pane: name }) : t('toolbar.showPane', { pane: name }),
      onClick: () => a.togglePanel(id)
    }
  }
  const aiButton = (id: string, label: string, title: string, icon: IconComponent, family: RibbonFamily, onClick?: () => void): RibbonButtonDef => ({
    id,
    label: t(label),
    title: t(title),
    icon,
    family,
    disabledReason: onClick ? undefined : t('labiia.ai.ribbon.notYet'),
    onClick: onClick ?? (() => {})
  })
  const dark = isDark(currentTheme())

  return [
    {
      id: 'home',
      label: t('toolbar.tabHome'),
      groups: [
        {
          label: t('labiia.ribbon.groupProject'),
          buttons: [
            { id: 'new-project', label: t('labiia.ribbon.new'), title: t('labiia.ribbon.newProject'), icon: faFilePlus, family: 'sources', onClick: a.newProject },
            {
              // Split button: the icon opens the file picker, "Open ▾" lists recent projects.
              id: 'open-project',
              label: t('labiia.ribbon.open'),
              title: t('labiia.ribbon.openProject'),
              icon: faFolderOpen,
              family: 'sources',
              onClick: a.openProject,
              menu: () => recentProjectsMenu(a.openProject)
            },
            { id: 'project-details', label: t('toolbar.projectDetails'), icon: faCircleInfo, family: 'sources', onClick: a.projectDetails },
            { id: 'merge', label: t('toolbar.merge'), title: t('toolbar.mergeTitle'), icon: faGitMerge, iconStyle: { transform: 'scale(-1, -1)' }, family: 'sources', onClick: a.mergeProjects }
          ]
        },
        {
          label: t('labiia.ribbon.groupSources'),
          buttons: [
            { id: 'import', label: t('toolbar.import'), title: t('toolbar.importTitle'), icon: faSquareArrowRightEnter, family: 'sources', disabledReason: a.lockedReason, onClick: a.importSources },
            { id: 'zotero', label: t('toolbar.zotero'), title: t('toolbar.zoteroTitle'), icon: faBookOpenText, family: 'sources', disabledReason: a.lockedReason, onClick: a.importZotero },
            { id: 'folder', label: t('labiia.ribbon.newFolder'), icon: faFolderPlus, family: 'sources', disabledReason: a.lockedReason, onClick: a.newFolder }
          ]
        },
        {
          label: t('labiia.ribbon.groupCoding'),
          buttons: [
            { id: 'codebook', label: t('toolbar.codebook'), icon: faBook, family: 'coding', onClick: a.openCodebook },
            { id: 'tags', label: t('toolbar.tags'), title: t('toolbar.tagsTitle'), icon: faTags, family: 'coding', onClick: a.manageTags },
            { id: 'attribute-grid', label: t('labiia.attributes.title'), title: t('labiia.attributes.ribbonHint'), icon: faTable, family: 'coding', onClick: openAttributeGrid },
            { id: 'records', label: t('labiia.records.title'), title: t('labiia.records.ribbonHint'), icon: faClipboardList, family: 'coding', onClick: () => openRecordsTable() },
            { id: 'logbook', label: t('toolbar.logbook'), icon: faNotebookPen, family: 'coding', onClick: a.openLogbook },
            { id: 'memos', label: t('toolbar.memos'), title: t('toolbar.memosTitle'), icon: a.memosIcon ?? faNotebookPen, family: 'coding', onClick: a.openMemos }
          ]
        },
        {
          label: t('toolbar.groupQuery'),
          buttons: [
            { id: 'query', label: t('toolbar.query'), title: TOOL_REGISTRY.queryBuilder.description, icon: faMagnifyingGlass, family: 'query', onClick: a.openQuery }
          ]
        }
      ]
    },
    {
      id: 'analyses',
      label: t('labiia.ribbon.tabAnalyses'),
      groups: [
        { label: t('toolbar.groupCodes'), buttons: (['codes-in-documents', 'framework-matrix', 'code-cooccurrences', 'code-orders', 'code-frequencies', 'coding-clusters', 'new-codes'] as AnalysisToolType[]).map(analysisButton('codes')) },
        { label: t('labiia.ribbon.groupResultsWords'), buttons: (['results-in-documents', 'word-frequencies', 'word-combinations', 'relationship-map'] as AnalysisToolType[]).map(analysisButton('results')) },
        { label: t('toolbar.groupTeam'), buttons: (['intercoder-agreement'] as AnalysisToolType[]).map(analysisButton('codes')) },
        {
          label: t('labiia.ribbon.groupReports'),
          buttons: [
            ...(['reports'] as AnalysisToolType[]).map(analysisButton('reports')),
            { id: 'transparency', label: t('labiia.transparency.ribbon'), title: t('labiia.transparency.ribbonTitle'), icon: faFileAlt, family: 'reports', onClick: openTransparencyReport },
            { id: 'code-history', label: t('labiia.codeHistory.ribbon'), title: t('labiia.codeHistory.ribbonTitle'), icon: faHistory, family: 'reports', onClick: a.openCodeHistory }
          ]
        },
      ]
    },
    {
      id: 'ai',
      label: t('labiia.ai.tab'),
      groups: [
        {
          label: t('labiia.ai.ribbon.groupRecordings'),
          buttons: [{ id: 'ai-transcribe', label: t('labiia.transcription.ribbon'), title: t('labiia.transcription.ribbonHint'), icon: faAudioLines, family: 'sources', disabledReason: a.lockedReason, onClick: () => openTranscription() }]
        },
        {
          label: t('labiia.ai.ribbon.groupAnalyses'),
          buttons: [
            aiButton('ai-thematic', 'labiia.ai.ribbon.thematic', 'labiia.ai.ribbon.thematicTitle', faLightbulb, 'analysis', a.openAiThematic),
            aiButton('ai-content', 'labiia.ai.ribbon.content', 'labiia.ai.ribbon.contentTitle', faClipboardList, 'analysis', a.openAiContent),
            aiButton('ai-grounded', 'labiia.ai.ribbon.grounded', 'labiia.ai.ribbon.groundedTitle', faDiagramProject, 'analysis', a.openAiGrounded),
            aiButton('ai-discourse', 'labiia.ai.ribbon.discourse', 'labiia.ai.ribbon.discourseTitle', faMessageSquare, 'analysis', a.openAiDiscourse)
          ]
        },
        {
          label: t('labiia.ai.ribbon.groupConnections'),
          buttons: [aiButton('ai-connections', 'labiia.ai.ribbon.connections', 'labiia.ai.ribbon.connectionsTitle', faKeyRound, 'neutral', openAiConnections)]
        },
        {
          label: t('labiia.ai.ribbon.groupResults'),
          buttons: [
            aiButton('ai-results', 'labiia.ai.ribbon.results', 'labiia.ai.ribbon.resultsTitle', faFolder, 'reports', a.openAiResults),
            { id: 'ai-review', label: t('ai.review.title'), title: t('toolbar.aiReviewTitle'), icon: faSparkles, family: 'reports', onClick: a.openAiReview }
          ]
        }
      ]
    },
    {
      id: 'lexical',
      label: t('labiia.ribbon.tabLexical'),
      groups: [
        { label: t('labiia.ribbon.groupExploration'), buttons: (['wordcloud', 'word-tree', 'bigrams', 'trigrams'] as LexicalTestId[]).map(lexicalButton('explore')) },
        { label: t('labiia.ribbon.groupStructure'), buttons: (['chd', 'similitude', 'network-text', 'thematic-map', 'lda'] as LexicalTestId[]).map(lexicalButton('structure')) },
        { label: t('labiia.ribbon.groupKeywords'), buttons: [...(['yake', 'keyword-associations', 'sentiment', 'emotions'] as LexicalTestId[]).map(lexicalButton('keywords')), { ...analysisButton('keywords')('dictionary'), label: t('labiia.dictionary.short') }] }
      ]
    },
    {
      id: 'view',
      label: t('toolbar.tabView'),
      groups: [
        {
          label: t('toolbar.groupPanes'),
          buttons: (['documents', 'codes', 'cases', 'records', 'tags', 'queries', 'memos', 'quotes', 'analyses'] as LabiiaPanel[]).map(panelButton)
        },
        {
          label: t('labiia.ribbon.groupAppearance'),
          buttons: [
            { id: 'dark', label: dark ? t('labiia.ribbon.lightMode') : t('labiia.ribbon.darkMode'), icon: dark ? faSun : faMoon, family: 'neutral', onClick: () => void toggleDarkLook() },
            { id: 'zoom-in', label: t('labiia.ribbon.larger'), title: t('labiia.ribbon.largerTitle'), icon: faZoomIn, family: 'neutral', onClick: () => void changeInterfaceScale(1) },
            { id: 'zoom-out', label: t('labiia.ribbon.smaller'), title: t('labiia.ribbon.smallerTitle'), icon: faZoomOut, family: 'neutral', onClick: () => void changeInterfaceScale(-1) }
          ]
        }
      ]
    },
    {
      id: 'help',
      label: t('toolbar.tabHelp'),
      groups: [
        {
          label: 'labiia_quali',
          buttons: [
            { id: 'tutorial', label: t('labiia.tour.title'), title: t('labiia.tour.ribbonHint'), icon: faCompass, family: 'neutral', onClick: openTour },
            { id: 'manual', label: t('toolbar.manual'), title: t('labiia.ribbon.manualTitle'), icon: faFileAlt, family: 'neutral', onClick: () => window.open(manualUrl(i18n.language), '_blank') },
            { id: 'ocr-extra', label: t('labiia.ocr.extra.ribbon'), title: t('labiia.ocr.extra.ribbonHint'), icon: faScanText, family: 'neutral', onClick: () => useOcrExtra.setState({ open: true }) },
            { id: 'preferences', label: t('toolbar.preferences'), icon: faGear, family: 'neutral', onClick: a.openPreferences },
            { id: 'licence', label: t('toolbar.licence'), title: t('toolbar.licenceAttributions'), icon: faScale, family: 'neutral', onClick: a.openLicence }
          ]
        }
      ]
    }
  ]
}
