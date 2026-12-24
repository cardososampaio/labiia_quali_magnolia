/** The menu item on a closed question of a survey. */
import { useTranslation } from 'react-i18next'
import { canEditProject } from './attributes'
import { surveyOfQuestion, turnQuestionIntoAttribute } from './closed-question'

export function TurnIntoAttributeItem({ questionId, onDone }: { questionId: string; onDone: () => void }) {
  const { t } = useTranslation()
  const found = surveyOfQuestion(questionId)
  const question = found?.survey.questions.find((q) => q.id === questionId)
  if (!found || !question || question.type === 'open-ended') return null
  const turn = (): void => {
    onDone()
    // Says why itself when the project is open for reading only.
    if (!canEditProject()) return
    const made = turnQuestionIntoAttribute(found.source.guid, questionId)
    void window.api.showMessage(made
      ? t('labiia.tabular.turned', { name: made.attributeName, count: made.respondents })
      : t('labiia.tabular.turnNothing'), 'info')
  }
  return (
    <div
      className="context-menu-item"
      role="menuitem"
      tabIndex={0}
      onClick={(e) => { e.stopPropagation(); turn() }}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); turn() } }}
    >
      {t('labiia.tabular.turnIntoAttribute')}
    </div>
  )
}
