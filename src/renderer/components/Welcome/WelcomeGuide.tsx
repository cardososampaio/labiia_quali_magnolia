/**
 * What the program does, on the welcome screen: each subject opens its page of
 * the manual, in the person's language. The colours are the ones the subject
 * has in the program and in the word network above, which lights the
 * community of the subject under the pointer or the keyboard.
 */
import { useTranslation } from 'react-i18next'
import {
  BookOpen, Bot, CaseSensitive, FileInput, Globe, Highlighter, LifeBuoy, ListTree, Mic, Newspaper, Plug, ShieldCheck,
  SquarePlay, Users, WholeWord, type LucideIcon
} from 'lucide-react'
import { manualUrl, SITE_URL, VIDEO_URL } from '../../labiia/config'
import type { CommunityId, Family } from './welcome-network'

interface Topic {
  id: string
  /** Page of the manual, with the section. */
  page: string
  icon: LucideIcon
  family?: Family
  community?: CommunityId
}

export const TOPICS: Topic[] = [
  { id: 'import', page: 'fontes.html', icon: FileInput, family: 'sources', community: 'text' },
  { id: 'transcribe', page: 'fontes.html#transcricao', icon: Mic, family: 'sources', community: 'text' },
  { id: 'code', page: 'codificacao.html', icon: Highlighter, family: 'coding', community: 'code' },
  { id: 'aiConnect', page: 'analises-ia.html#conexoes', icon: Plug, family: 'query', community: 'theme' },
  { id: 'aiAnalyses', page: 'analises-ia.html', icon: ListTree, family: 'query', community: 'theme' },
  { id: 'aiApps', page: 'analises.html#assistencia-de-ia', icon: Bot, family: 'query', community: 'theme' },
  { id: 'lexical', page: 'analises-lexicas.html', icon: WholeWord, family: 'lexical', community: 'word' },
  { id: 'protect', page: 'protecao.html', icon: ShieldCheck },
  { id: 'team', page: 'equipe.html', icon: Users }
]

/** `page` opens in the manual, `url` anywhere else. */
export const LINKS: { id: string; icon: LucideIcon; page?: string; url?: string }[] = [
  { id: 'video', icon: SquarePlay, url: VIDEO_URL },
  { id: 'manual', icon: BookOpen, page: 'index.html' },
  { id: 'news', icon: Newspaper, page: 'index.html#novidades' },
  { id: 'problems', icon: LifeBuoy, page: 'problemas.html' },
  { id: 'glossary', icon: CaseSensitive, page: 'glossario.html' },
  { id: 'site', icon: Globe, url: SITE_URL }
]

export function WelcomeGuide({ onPoint }: { onPoint: (community: CommunityId | null) => void }) {
  const { t, i18n } = useTranslation()
  return (
    <div className="welcome-guide">
      <section className="welcome-topics" aria-labelledby="welcome-topics-title">
        <header>
          <h2 id="welcome-topics-title">{t('labiia.welcome.guide.title')}</h2>
          <p>{t('labiia.welcome.guide.where')}</p>
        </header>
        <ul>
          {TOPICS.map(({ id, page, icon: Icon, family, community }) => {
            const point = (): void => onPoint(community ?? null)
            const leave = (): void => onPoint(null)
            return (
              <li key={id}>
                <a
                  href={manualUrl(i18n.language, page)}
                  target="_blank"
                  rel="noreferrer"
                  data-family={family}
                  onPointerEnter={point}
                  onPointerLeave={leave}
                  onFocus={point}
                  onBlur={leave}
                >
                  <Icon aria-hidden="true" />
                  <strong>{t(`labiia.welcome.topic.${id}.title`)}</strong>
                  <span>{t(`labiia.welcome.topic.${id}.text`)}</span>
                </a>
              </li>
            )
          })}
        </ul>
      </section>
      <nav className="welcome-links" aria-labelledby="welcome-links-title">
        <h2 id="welcome-links-title">{t('labiia.welcome.guide.help')}</h2>
        <ul>
          {LINKS.map(({ id, icon: Icon, page, url }) => (
            <li key={id}>
              <a href={url ?? manualUrl(i18n.language, page)} target="_blank" rel="noreferrer">
                <Icon aria-hidden="true" />
                {t(`labiia.welcome.link.${id}`)}
              </a>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  )
}
