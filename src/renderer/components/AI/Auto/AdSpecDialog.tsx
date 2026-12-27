/**
 * The settings of a discourse analysis after Fairclough: the common screen
 * (`GuidedSpecDialog`) with the reading and the normative criterion.
 *
 * The screen names the approach, because "discourse analysis" also names
 * traditions with other concepts, such as the French materialist one.
 */
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AdSpec } from '../../../labiia/ai/atr-corpus'
import { AD_READINGS, estimateAd } from '../../../labiia/ai/method-run'
import { GuidedSpecDialog, type GuidedSpecProps } from './GuidedSpecDialog'
import { ChoiceField, OptionalText } from './spec-common'

export function AdSpecDialog(props: GuidedSpecProps<AdSpec>) {
  const { t } = useTranslation()
  const [leitura, setLeitura] = useState<AdSpec['leitura']>(props.initial?.leitura ?? 'panoramica')
  const [criterio, setCriterio] = useState(props.initial?.criterio ?? '')
  return (
    <GuidedSpecDialog<AdSpec>
      {...props}
      method={{
        kind: 'ad',
        title: t('labiia.ai.spec.ad.title'),
        intro: t('labiia.ai.spec.ad.intro'),
        question: { placeholder: t('labiia.ai.spec.ad.questionPlaceholder'), help: t('labiia.ai.spec.ad.questionHelp') },
        own: { leitura, ...(criterio.trim() ? { criterio } : {}) },
        sizedBy: leitura,
        estimate: (spec, corpus) => estimateAd({ leitura, ...spec }, corpus),
        evaluatorsHelp: t('labiia.ai.spec.ad.secondaryHelp'),
        ownTexts: (sent) => (sent.criterio ? [{ title: t('labiia.ai.spec.ad.criterion'), text: sent.criterio }] : []),
        choices: (
          <>
            <ChoiceField
              label={t('labiia.ai.spec.ad.reading')}
              value={leitura}
              onChange={setLeitura}
              options={(['panoramica', 'intensiva'] as const).map((v) => ({
                value: v,
                label: t(`labiia.ai.spec.ad.readings.${v}`),
                help: t(`labiia.ai.spec.ad.readingHelp.${v}`, { max: AD_READINGS[v].episodios })
              }))}
            />
            <OptionalText
              label={t('labiia.ai.spec.ad.criterion')}
              placeholder={t('labiia.ai.spec.ad.criterionPlaceholder')}
              help={t('labiia.ai.spec.ad.criterionHelp')}
              value={criterio}
              onChange={setCriterio}
            />
            <p className="labiia-ai-note">{t('labiia.ai.spec.ad.reach')}</p>
          </>
        )
      }}
    />
  )
}
