import { useEffect, useRef, useState, type MutableRefObject } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type Json } from './api'
import { inCatalog } from './catalog-scope'
import { channelFeed, channelStatus, evaluateChannel, saveChannel } from './channels-api'
import {
  attributeOptions,
  channelIsPersisted,
  channelKeyFromName,
  channelStatusIsEmpty,
  draftEquals,
  draftFromChannel,
  emptyDraft,
  exceptionStatus,
  formatMissing,
  languageOptions,
  linkTypeOptions,
  type ChannelDraft,
  type ChannelRecord,
} from './channels-model'
import { Button } from './components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './components/ui/select'
import { copy } from './i18n'
import { writeErrorMessage } from './write-error'
import { StateNote } from './states'

const SAVE_MS = 400

export function ChannelEditor({
  catalogKey,
  channel,
  creating,
  assortments,
  onSaved,
  deletedIds,
}: {
  catalogKey: string
  channel: ChannelRecord | null
  creating: boolean
  assortments: Array<{ id: string; name: string }>
  onSaved: (channel: ChannelRecord) => void
  deletedIds: MutableRefObject<Set<string>>
}) {
  const queryClient = useQueryClient()
  const defs = useQuery({
    queryKey: ['definitions', catalogKey],
    queryFn: () => inCatalog(catalogKey, () => api.get('/v1/definitions')),
    enabled: catalogKey.length > 0,
  })
  const [draft, setDraft] = useState<ChannelDraft>(() => (channel ? draftFromChannel(channel) : emptyDraft()))
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [evaluating, setEvaluating] = useState(false)
  const savedRef = useRef(draft)
  const timer = useRef<number | null>(null)
  const draftRef = useRef(draft)
  draftRef.current = draft

  useEffect(() => {
    const next = channel ? draftFromChannel(channel) : emptyDraft()
    setDraft(next)
    savedRef.current = next
    setError('')
  }, [channel, creating])

  const languages = languageOptions(defs.data as Json | undefined)
  const attributes = attributeOptions(defs.data as Json | undefined)
  const linkTypes = linkTypeOptions(defs.data as Json | undefined)

  const persist = async (next: ChannelDraft) => {
    if (!next.id && !next.name.trim() && !next.assortmentId) return
    if (!next.name.trim()) {
      setError(copy.channelNameRequired)
      return
    }
    if (!next.assortmentId) {
      setError(copy.channelAssortmentRequired)
      return
    }
    const key = next.key.trim() || channelKeyFromName(next.name)
    if (!key) {
      setError(copy.channelKeyRequired)
      return
    }
    if (draftEquals({ ...next, key }, savedRef.current) && next.id) return
    if (next.id && deletedIds.current.has(next.id)) return
    setSaving(true)
    setError('')
    try {
      const saved = await saveChannel(catalogKey, { ...next, key, name: next.name.trim() })
      const stored = draftFromChannel(saved)
      savedRef.current = stored
      setDraft(stored)
      await queryClient.invalidateQueries({ queryKey: ['channels', catalogKey] })
      await queryClient.invalidateQueries({ queryKey: ['channel-status', catalogKey, saved.id] })
      onSaved(saved)
    } catch (reason: unknown) {
      setError(writeErrorMessage(reason) || copy.saveFailed)
    } finally {
      setSaving(false)
    }
  }

  const scheduleSave = (next: ChannelDraft) => {
    setDraft(next)
    if (timer.current) window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      timer.current = null
      void persist(draftRef.current)
    }, SAVE_MS)
  }

  const persistRef = useRef(persist)
  persistRef.current = persist

  const flushSave = () => {
    if (timer.current) {
      window.clearTimeout(timer.current)
      timer.current = null
    }
    void persistRef.current(draftRef.current)
  }

  useEffect(() => () => {
    if (timer.current) {
      window.clearTimeout(timer.current)
      timer.current = null
      void persistRef.current(draftRef.current)
    }
  }, [channel?.id, creating])

  const persisted = channelIsPersisted(draft.id)
  const status = useQuery({
    queryKey: ['channel-status', catalogKey, draft.id],
    queryFn: ({ signal }) => channelStatus(catalogKey, draft.id, undefined, signal),
    enabled: persisted && !deletedIds.current.has(draft.id),
  })
  const feed = useQuery({
    queryKey: ['channel-feed', catalogKey, draft.key],
    queryFn: ({ signal }) => channelFeed(catalogKey, draft.key, signal),
    enabled: persisted && Boolean(draft.key) && !deletedIds.current.has(draft.id),
  })

  const toggleValue = (list: string[], value: string) =>
    list.includes(value) ? list.filter((item) => item !== value) : [...list, value]

  if (!creating && !channel) {
    return (
      <aside className="channel-editor" data-testid="channel-editor">
        <StateNote tone="empty" title={copy.channelPick} />
      </aside>
    )
  }

  return (
    <aside
      className="channel-editor"
      data-testid="channel-editor"
      onBlur={(event) => {
        const next = event.relatedTarget
        if (next instanceof Node && event.currentTarget.contains(next)) return
        flushSave()
      }}
    >
      <form
        className="channel-editor-form"
        onSubmit={(event) => {
          event.preventDefault()
          flushSave()
        }}
      >
        <label className="model-field">
          <span>{copy.channelName}</span>
          <input
            data-testid="channel-name"
            value={draft.name}
            onChange={(event) => {
              const name = event.target.value
              scheduleSave({
                ...draft,
                name,
                key: draft.id ? draft.key : channelKeyFromName(name),
              })
            }}
          />
        </label>
        {draft.key ? (
          <p className="channel-key">
            <span>{copy.channelKey}</span>
            <code data-testid="channel-key">{draft.key}</code>
          </p>
        ) : null}
        <label className="model-field">
          <span>{copy.channelAssortment}</span>
          <Select
            value={draft.assortmentId}
            onValueChange={(assortmentId) => {
              const next = { ...draft, assortmentId }
              setDraft(next)
              void persist(next)
            }}
          >
            <SelectTrigger data-testid="channel-assortment" aria-label={copy.channelAssortment}>
              <SelectValue placeholder={copy.channelAssortment} />
            </SelectTrigger>
            <SelectContent>
              {assortments.map((item) => (
                <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
        <fieldset className="channel-fieldset">
          <legend>{copy.channelFields}</legend>
          <div className="channel-check-list" data-testid="channel-fields">
            {attributes.map((item) => (
              <label key={item.key}>
                <input
                  type="checkbox"
                  checked={draft.fields.includes(item.key)}
                  onChange={() => {
                    const next = { ...draft, fields: toggleValue(draft.fields, item.key) }
                    setDraft(next)
                    void persist(next)
                  }}
                />
                {item.label}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="channel-fieldset">
          <legend>{copy.languages}</legend>
          <div className="channel-check-list" data-testid="channel-languages">
            {languages.map((language) => (
              <label key={language}>
                <input
                  type="checkbox"
                  checked={draft.languages.includes(language)}
                  onChange={() => {
                    const nextLanguages = toggleValue(draft.languages, language)
                    const next = { ...draft, languages: nextLanguages.length > 0 ? nextLanguages : draft.languages }
                    setDraft(next)
                    void persist(next)
                  }}
                />
                {language}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="channel-fieldset">
          <legend>{copy.channelRequiredAttributes}</legend>
          <div className="channel-check-list" data-testid="channel-required">
            {attributes.map((item) => (
              <label key={item.key}>
                <input
                  type="checkbox"
                  checked={draft.requiredAttributes.includes(item.key)}
                  onChange={() => {
                    const next = { ...draft, requiredAttributes: toggleValue(draft.requiredAttributes, item.key) }
                    setDraft(next)
                    void persist(next)
                  }}
                />
                {item.label}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="channel-fieldset">
          <legend>{copy.channelMinLinks}</legend>
          <div className="channel-link-rules" data-testid="channel-min-links">
            {draft.minLinks.map((rule, index) => (
              <div key={`${rule.linkType}-${index}`} className="channel-link-rule">
                <Select
                  value={rule.linkType || undefined}
                  onValueChange={(linkType) => {
                    const minLinks = draft.minLinks.map((item, itemIndex) => itemIndex === index ? { ...item, linkType } : item)
                    const next = { ...draft, minLinks }
                    setDraft(next)
                    void persist(next)
                  }}
                >
                  <SelectTrigger aria-label={copy.channelLinkType}>
                    <SelectValue placeholder={copy.channelLinkType} />
                  </SelectTrigger>
                  <SelectContent>
                    {linkTypes.map((item) => (
                      <SelectItem key={item.key} value={item.key}>{item.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <input
                  type="number"
                  min={1}
                  aria-label={copy.channelMinLinks}
                  value={rule.min}
                  onChange={(event) => {
                    const min = Math.max(1, Number(event.target.value) || 1)
                    const minLinks = draft.minLinks.map((item, itemIndex) => itemIndex === index ? { ...item, min } : item)
                    scheduleSave({ ...draft, minLinks })
                  }}
                />
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    const next = { ...draft, minLinks: draft.minLinks.filter((_, itemIndex) => itemIndex !== index) }
                    setDraft(next)
                    void persist(next)
                  }}
                >
                  {copy.channelRemoveLinkRule}
                </Button>
              </div>
            ))}
            <Button
              type="button"
              variant="ghost"
              data-testid="channel-add-link-rule"
              onClick={() => {
                const linkType = linkTypes[0]?.key ?? ''
                setDraft({ ...draft, minLinks: [...draft.minLinks, { linkType, min: 1 }] })
              }}
            >
              {copy.channelAddLinkRule}
            </Button>
          </div>
        </fieldset>
        <label className="model-field">
          <span>{copy.channelMode}</span>
          <Select
            value={draft.mode}
            onValueChange={(mode) => {
              const next = { ...draft, mode: mode === 'manual' ? 'manual' as const : 'auto' as const }
              setDraft(next)
              void persist(next)
            }}
          >
            <SelectTrigger data-testid="channel-mode" aria-label={copy.channelMode}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="auto">{copy.channelModeAuto}</SelectItem>
              <SelectItem value="manual">{copy.channelModeManual}</SelectItem>
            </SelectContent>
          </Select>
        </label>
        {saving ? <p className="inline-hint" data-testid="channel-saving">{copy.saving}</p> : null}
        {error ? <p className="error" role="alert" data-testid="channel-error">{error}</p> : null}
        {persisted ? (
          <Button
            type="button"
            variant="primary"
            data-testid="evaluate-channel"
            disabled={evaluating}
            onClick={() => {
              setEvaluating(true)
              setError('')
              void evaluateChannel(catalogKey, draft.id)
                .then(async () => {
                  await queryClient.invalidateQueries({ queryKey: ['channel-status', catalogKey, draft.id] })
                  await queryClient.invalidateQueries({ queryKey: ['channel-feed', catalogKey, draft.key] })
                })
                .catch((reason: unknown) => setError(writeErrorMessage(reason) || copy.channelEvaluateFailed))
                .finally(() => setEvaluating(false))
            }}
          >
            {copy.evaluateChannel}
          </Button>
        ) : null}
      </form>
      {persisted ? (
        <section className="channel-status" data-testid="channel-status">
          <h3>{copy.channelStatus}</h3>
          {status.isPending ? <StateNote tone="loading" title={copy.loading} /> : null}
          {status.isError ? <StateNote tone="error" title={copy.channelStatusFailed} /> : null}
          {channelStatusIsEmpty(status.data) ? (
            <p className="muted" data-testid="channel-status-empty">{copy.channelStatusEmpty}</p>
          ) : null}
          {status.data && status.data.objects.length > 0 ? (
            <ul>
              {status.data.objects.map((row) => {
                const exception = exceptionStatus(row.status, row.stale)
                const label = exception === 'stale'
                  ? copy.channelStale
                  : exception === 'removed'
                    ? copy.channelRemoved
                    : exception === 'incomplete'
                      ? copy.channelIncomplete
                      : copy.channelPublished
                return (
                  <li key={row.objectId} data-testid="channel-status-row" data-status={row.status} data-stale={row.stale ? 'true' : 'false'}>
                    <span className="channel-status-key">{row.key || row.objectId}</span>
                    {exception ? (
                      <span className="channel-exception" data-testid={`channel-${exception}`}>{label}</span>
                    ) : (
                      <span>{label}</span>
                    )}
                    {row.missing.length > 0 ? (
                      <span data-testid="channel-missing">{row.missing.map(formatMissing).filter(Boolean).join(', ')}</span>
                    ) : null}
                  </li>
                )
              })}
            </ul>
          ) : null}
        </section>
      ) : null}
      {persisted && draft.key ? (
        <section className="channel-feed" data-testid="channel-feed">
          <h3>{copy.channelFeed}</h3>
          {feed.data?.items.length ? (
            <ul>
              {feed.data.items.map((item) => (
                <li key={item.objectId} data-testid="channel-feed-item">
                  <span>{item.key || item.objectId}</span>
                  {item.stale ? <span className="channel-exception">{copy.channelStale}</span> : null}
                  <pre>{JSON.stringify(item.payload)}</pre>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">{copy.channelFeedEmpty}</p>
          )}
        </section>
      ) : null}
    </aside>
  )
}
