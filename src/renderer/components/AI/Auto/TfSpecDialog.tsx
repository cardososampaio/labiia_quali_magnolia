/**
 * The settings of a grounded theory: the common screen (`GuidedSpecDialog`)
 * with the strand, the depth and the concepts under watch.
 *
 * The screen says what the result can be: the corpus is already collected,
 * so there is no new data to look for and the most the analysis reaches is a
 * tentative substantive theory.
 */
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { TfSpec } from '../../../labiia/ai/atr-corpus'
import { estimateTf } from '../../../labiia/ai/method-run'
import { VERTENTES } from '../../../labiia/ai/types'
import { GuidedSpecDialog, type GuidedSpecProps } from './GuidedSpecDialog'
import { ChoiceField, OptionalText } from './spec-common'

export function TfSpecDialog(props: GuidedSpecProps<TfSpec>) {
  const { t } = useTranslation()
  const [vertente, setVertente] = useState<TfSpec['vertente']>(props.initial?.vertente ?? 'construtivista')
  const [depth, setDepth] = useState<TfSpec['depth']>(props.initial?.depth ?? 'essencial')
  const [vigilancia, setVigilancia] = useState(props.initial?.vigilancia ?? '')
  return (
    <GuidedSpecDialog<TfSpec>
      {...props}
      method={{
        kind: 'tf',
        title: t('labiia.ai.spec.tf.title'),
        intro: t('labiia.ai.spec.tf.intro'),
        question: { placeholder: t('labiia.ai.spec.tf.questionPlaceholder'), help: t('labiia.ai.spec.tf.questionHelp') },
        own: { vertente, depth, ...(vigilancia.trim() ? { vigilancia } : {}) },
        sizedBy: `${vertente} ${depth}`,
        estimate: (spec, corpus) => estimateTf({ vertente, depth, ...spec }, corpus),
        evaluatorsHelp: t('labiia.ai.spec.tf.secondaryHelp'),
        ownTexts: (sent) => (sent.vigilancia ? [{ title: t('labiia.ai.spec.tf.watch'), text: sent.vigilancia }] : []),
        choices: (
          <>
            <ChoiceField
              label={t('labiia.ai.spec.tf.strand')}
              value={vertente}
              onChange={setVertente}
              options={VERTENTES.map((v) => ({ value: v, label: t(`labiia.ai.spec.tf.strands.${v}`), help: t(`labiia.ai.spec.tf.strandHelp.${v}`) }))}
            />
            <ChoiceField
              label={t('labiia.ai.spec.depth')}
              value={depth}
              onChange={setDepth}
              options={[
                { value: 'essencial', label: t('labiia.ai.spec.depthEssential'), help: t('labiia.ai.spec.tf.depthEssentialHelp') },
                { value: 'aprofundada', label: t('labiia.ai.spec.depthDeep'), help: t('labiia.ai.spec.tf.depthDeepHelp') }
              ]}
            />
            <OptionalText
              label={t('labiia.ai.spec.tf.watch')}
              placeholder={t('labiia.ai.spec.tf.watchPlaceholder')}
              help={t('labiia.ai.spec.tf.watchHelp')}
              value={vigilancia}
              onChange={setVigilancia}
            />
            <p className="labiia-ai-note">{t('labiia.ai.spec.tf.reach')}</p>
          </>
        )
      }}
    />
  )
}
