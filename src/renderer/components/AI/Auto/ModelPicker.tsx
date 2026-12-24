/**
 * Service, model and reasoning effort for an automatic AI analysis.
 *
 * - Only connected services are offered (Conexões de IA); OpenCode Go is
 *   marked experimental.
 * - The models come from the service (`listModels`); when the list cannot
 *   be read, the model's name can be typed.
 * - The reasoning effort starts at extra high, which the analyses need.
 * - Services in which an AI app does the steps are offered only for a whole
 *   analysis (`analysis`). Claude Code and Antigravity let the model be
 *   chosen; an app the researcher works in uses the model chosen there.
 * - With Ollama, the picker warns that small or local models often get
 *   tool use wrong in long analyses.
 */
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ModelInfo } from '../../../labiia/ai/ai-bridge'
import { EXPERIMENTAL_SERVICES, SERVICE_NAMES, isHosted, useAiConnections } from '../../../labiia/ai/ai-connections-store'
import type { ModelConfig, ServiceId } from '../../../labiia/ai/types'

const CONNECTED_APP = 'connected-app'

export const DEFAULT_EFFORT: ModelConfig['effort'] = 'xhigh'

const EFFORTS: { value: ModelConfig['effort']; key: string }[] = [
  { value: 'max', key: 'labiia.ai.model.effortMax' },
  { value: 'xhigh', key: 'labiia.ai.model.effortXhigh' },
  { value: 'high', key: 'labiia.ai.model.effortHigh' },
  { value: 'medium', key: 'labiia.ai.model.effortMedium' },
  { value: 'low', key: 'labiia.ai.model.effortLow' }
]

interface Props {
  value: ModelConfig | null
  onChange: (value: ModelConfig | null) => void
  /** Names the picker's fields for screen readers when a screen has two. */
  label?: string
  /** The effort a new choice starts at, when the analysis has its own. */
  defaultEffort?: ModelConfig['effort']
  /** The model does a whole analysis, which an AI app can also do. */
  analysis?: boolean
}

export function ModelPicker({ value, onChange, label, defaultEffort = DEFAULT_EFFORT, analysis = false }: Props) {
  const { t } = useTranslation()
  const { services } = useAiConnections()
  const connected = services.filter((s) => s.connected && (analysis || !isHosted(s.id))).map((s) => s.id)
  const connectedKey = connected.join(',')
  const [models, setModels] = useState<ModelInfo[] | null>(null)
  const [listFailed, setListFailed] = useState(false)
  // The latest value and callback, for answers that arrive later.
  const latest = useRef({ value, onChange })
  latest.current = { value, onChange }

  // A service is always chosen while one is connected.
  useEffect(() => {
    const { value: current, onChange: change } = latest.current
    if (connected.length === 0) {
      if (current) change(null)
      return
    }
    if (!current || !connected.includes(current.service)) {
      change({ service: connected[0], model: '', effort: current?.effort ?? defaultEffort })
    }
    // `connectedKey` stands for the list of connected services.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connectedKey])

  const service = value?.service ?? null
  useEffect(() => {
    if (!service) return
    let alive = true
    setModels(null)
    setListFailed(false)
    const keepOrPickFirst = (list: ModelInfo[]): void => {
      const { value: current, onChange: change } = latest.current
      if (!current || current.service !== service) return
      const known = list.find((m) => m.id === current.model)
      if (known) {
        if (known.contextTokens !== current.contextTokens) change(withContext(current, known))
      } else if (list.length > 0) change(withContext({ ...current, model: list[0].id }, list[0]))
    }
    // The app the researcher works in has one entry: the model is chosen there.
    const list = service === CONNECTED_APP ? Promise.resolve([{ id: CONNECTED_APP, label: '' }]) : window.api.ai.listModels(service)
    list.then(
      (list) => {
        if (!alive) return
        setModels(list)
        setListFailed(list.length === 0)
        keepOrPickFirst(list)
      },
      () => {
        if (!alive) return
        setModels([])
        setListFailed(true)
      }
    )
    return () => {
      alive = false
    }
  }, [service])

  if (connected.length === 0) return <p className="labiia-ai-error">{t('labiia.ai.model.none')}</p>

  const serviceName = (id: ServiceId): string =>
    EXPERIMENTAL_SERVICES.includes(id) ? `${SERVICE_NAMES[id]} (${t('labiia.ai.model.experimental')})` : SERVICE_NAMES[id]
  const prefix = label ? `${label}: ` : ''

  return (
    <div className="labiia-ai-model-picker">
      <div className="lex-grid">
        <label className="lex-field">
          <span className="lex-label">{t('labiia.ai.model.service')}</span>
          <select
            aria-label={prefix + t('labiia.ai.model.service')}
            value={service ?? ''}
            onChange={(e) => onChange({ service: e.target.value as ServiceId, model: '', effort: value?.effort ?? defaultEffort })}
          >
            {connected.map((id) => (
              <option key={id} value={id}>{serviceName(id)}</option>
            ))}
          </select>
        </label>
        {service !== CONNECTED_APP && <label className="lex-field">
          <span className="lex-label">{t('labiia.ai.model.model')}</span>
          {models === null ? (
            <span className="labiia-ai-muted">{t('labiia.ai.model.loading')}</span>
          ) : listFailed ? (
            <input
              type="text"
              aria-label={prefix + t('labiia.ai.model.model')}
              placeholder={t('labiia.ai.model.modelPlaceholder')}
              value={value?.model ?? ''}
              onChange={(e) => value && onChange({ service: value.service, effort: value.effort, model: e.target.value })}
            />
          ) : (
            <select
              aria-label={prefix + t('labiia.ai.model.model')}
              value={value?.model ?? ''}
              onChange={(e) => {
                const info = models.find((m) => m.id === e.target.value)
                if (value && info) onChange(withContext({ ...value, model: info.id }, info))
              }}
            >
              {models.map((m) => (
                <option key={m.id} value={m.id}>{m.label || m.id}</option>
              ))}
            </select>
          )}
        </label>}
        {service !== CONNECTED_APP && <label className="lex-field">
          <span className="lex-label">{t('labiia.ai.model.effort')}</span>
          <select
            aria-label={prefix + t('labiia.ai.model.effort')}
            value={value?.effort ?? defaultEffort}
            onChange={(e) => value && onChange({ ...value, effort: e.target.value as ModelConfig['effort'] })}
          >
            {EFFORTS.map((o) => (
              <option key={o.value} value={o.value}>{t(o.key)}</option>
            ))}
          </select>
        </label>}
      </div>
      {listFailed && models !== null && <p className="labiia-ai-muted">{t('labiia.ai.model.listFailed')}</p>}
      {service && isHosted(service) && <p className="labiia-ai-muted" data-testid="app-note">{t(`labiia.ai.apps.note.${service}`)}</p>}
      {service === 'ollama' && <p className="labiia-ai-warning">{t('labiia.ai.model.ollamaWarning')}</p>}
    </div>
  )
}

function withContext(cfg: ModelConfig, info: ModelInfo): ModelConfig {
  const { contextTokens: _old, ...rest } = cfg
  return info.contextTokens ? { ...rest, contextTokens: info.contextTokens } : rest
}
