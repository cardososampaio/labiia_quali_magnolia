/**
 * The settings of a thematic analysis: the common screen
 * (`GuidedSpecDialog`) and the depth. Essential and In depth follow the ATR
 * skill, F0 to F6, in the Autonomous route; Quick has one analyst and its own
 * method, so it shows and sends nothing about independent evaluators.
 */
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AtrSpec } from '../../../labiia/ai/atr-corpus'
import { ATR_READINGS, estimateAtr } from '../../../labiia/ai/atr-run'
import { GuidedSpecDialog, type GuidedSpecProps } from './GuidedSpecDialog'
import { ChoiceField } from './spec-common'

export function AtrSpecDialog(props: GuidedSpecProps<AtrSpec>) {
  const { t } = useTranslation()
  const [depth, setDepth] = useState<AtrSpec['depth']>(props.initial?.depth ?? 'essencial')
  const quick = depth === 'rapida'
  return (
    <GuidedSpecDialog<AtrSpec>
      {...props}
      method={{
        kind: 'atr',
        title: t('labiia.ai.spec.atrTitle'),
        intro: t(quick ? 'labiia.ai.spec.atrQuickIntro' : 'labiia.ai.spec.atrIntro'),
        own: { depth },
        sizedBy: depth,
        estimate: (spec, corpus) => ({ ...estimateAtr({ depth, ...spec }, corpus), reads: ATR_READINGS[depth] }),
        ...(quick ? {} : { evaluatorsHelp: t('labiia.ai.spec.secondaryHelp') }),
        choices: (
          <ChoiceField
            label={t('labiia.ai.spec.depth')}
            value={depth}
            onChange={setDepth}
            options={[
              { value: 'rapida', label: t('labiia.ai.spec.depthQuick'), help: t('labiia.ai.spec.depthQuickHelp') },
              { value: 'essencial', label: t('labiia.ai.spec.depthEssential') },
              { value: 'aprofundada', label: t('labiia.ai.spec.depthDeep') }
            ]}
          />
        )
      }}
    />
  )
}
