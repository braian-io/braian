import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Pencil } from 'lucide-react'
import { api, textValue, type Json } from './api'
import { LINK_FEEDBACK_EVENT, pendingLinkFeedback, type LinkFeedbackDetail } from './link-feedback'
import { Button } from './components/ui/button'
import { Dialog, DialogContent, DialogDescription } from './components/ui/dialog'
import { formatCount } from './format'
import { copy, uiLanguage } from './i18n'
import { openSharedContextMenu, prefersNativeContextMenu } from './shared-context-menu'
import { registerCommandRunner } from './command-registry'
import { reportWriteError, writeErrorMessage } from './write-error'
import { LinkAddFlow, type LinkAddRequest } from './link-add'
import { LinkEditDialog } from './link-edit-dialog'
import { LinkInlineCell } from './link-inline-cell'
import { linkEndKeys, linkTypeFields } from './link-choices'
import { sentenceCaseLabel } from './graph-scene'
import { dispatchLinkDrop, endLinkDrag, linkDragActive, linkDragMime, linkDragPayload, linkDropDecision, linkDropFromSection, readLinkDrag, setLinkDragHint } from './link-drag'

type LinkItem = {
  id: string
  peer_id: string
  peer_key: string
  peer_name?: string
  peer_type: string
  has_values: boolean
  sort_order?: string | number | null
  version?: number
  values?: Json
}

type LinkSide = {
  link_type: string
  label: string
  direction: 'out' | 'in'
  /** Type keys the peer must have for this side. */
  targetTypes?: string[]
  links: LinkItem[]
}

type Menu = { id: string; peer: string; hasValues: boolean; x: number; y: number }

type Removal = {
  id: string
  peer: string
  peerId: string
  hasValues: boolean
  linkType: string
  fromId: string
  toId: string
  sortOrder?: string | number | null
  values?: Json
}

let focused: { id: string; peer: string; hasValues: boolean } | null = null

export function LinkSections({
  objectId,
  typeKey,
  objectName,
  objectKey,
  defs,
  defsLoading = false,
  links,
  bodyLoading = false,
  onOpen,
}: {
  objectId: string
  typeKey: string
  objectName?: string
  objectKey?: string
  defs?: Json
  defsLoading?: boolean
  links: LinkSide[]
  bodyLoading?: boolean
  onOpen: (id: string) => void
}) {
  const queryClient = useQueryClient()
  const [request, setRequest] = useState<LinkAddRequest | null>(null)
  const [dropKey, setDropKey] = useState<string | null>(null)
  const [denyKey, setDenyKey] = useState<string | null>(null)
  const [sectionHints, setSectionHints] = useState<Record<string, string>>({})
  const [justLinkedPeers, setJustLinkedPeers] = useState<Set<string>>(() => new Set())
  const feedbackTimers = useRef<number[]>([])
  const sections = useMemo(() => sectionsFor(defs, typeKey, links), [defs, typeKey, links])
  const applyLinkFeedback = (detail: LinkFeedbackDetail) => {
    if (detail.sectionObjectId !== objectId) return
    if (detail.hint) {
      const sectionKey = detail.linkType && detail.direction ? `${detail.linkType}:${detail.direction}` : 'default'
      setSectionHints((current) => ({ ...current, [sectionKey]: detail.hint!, default: detail.hint! }))
      const timer = window.setTimeout(() => {
        setSectionHints((current) => {
          const next = { ...current }
          if (next[sectionKey] === detail.hint) delete next[sectionKey]
          return next
        })
      }, 30_000)
      feedbackTimers.current.push(timer)
    }
    if (detail.peerKeys.length > 0) {
      setJustLinkedPeers((current) => new Set([...current, ...detail.peerKeys]))
      const timer = window.setTimeout(() => {
        setJustLinkedPeers((current) => {
          const next = new Set(current)
          for (const key of detail.peerKeys) next.delete(key)
          return next
        })
      }, 30_000)
      feedbackTimers.current.push(timer)
    }
  }
  useEffect(() => {
    const clear = () => {
      setDropKey(null)
      setDenyKey(null)
    }
    window.addEventListener('braian-link-dragend', clear)
    return () => window.removeEventListener('braian-link-dragend', clear)
  }, [])
  useEffect(() => {
    const onFeedback = (event: Event) => {
      const detail = (event as CustomEvent<LinkFeedbackDetail>).detail
      if (!detail) return
      applyLinkFeedback(detail)
    }
    window.addEventListener(LINK_FEEDBACK_EVENT, onFeedback)
    return () => {
      window.removeEventListener(LINK_FEEDBACK_EVENT, onFeedback)
      for (const timer of feedbackTimers.current) clearTimeout(timer)
      feedbackTimers.current = []
    }
  }, [objectId])
  useEffect(() => {
    const detail = pendingLinkFeedback(objectId)
    if (detail) applyLinkFeedback(detail)
  }, [objectId, links, bodyLoading])
  const opener = useRef<HTMLElement | null>(null)
  const host = useRef<HTMLDivElement>(null)
  const [confirm, setConfirm] = useState<Removal | null>(null)
  const [confirmError, setConfirmError] = useState('')
  const [editing, setEditing] = useState<{ link: LinkItem; section: LinkSide } | null>(null)
  const editingId = editing?.link.id
  useEffect(() => {
    if (!editingId) return
    const found = locate(sections, editingId)
    if (!found) return
    setEditing((current) => {
      if (!current || current.link.id !== editingId) return current
      const prev = current.link
      const next = found.link
      if (
        next.version === prev.version
        && next.sort_order === prev.sort_order
        && next.values === prev.values
      ) return current
      return found
    })
  }, [sections, editingId])
  const onOpenRef = useRef(onOpen)
  onOpenRef.current = onOpen
  const sectionsRef = useRef(sections)
  sectionsRef.current = sections
  const removeRef = useRef<(link: LinkItem, section: LinkSide) => void>(() => undefined)
  // Every list that can show either endpoint or the link itself follows the write.
  const refresh = (peerId?: string) => {
    void queryClient.invalidateQueries({ queryKey: ['object', objectId] })
    if (peerId) void queryClient.invalidateQueries({ queryKey: ['object', peerId] })
    void queryClient.invalidateQueries({ queryKey: ['objects'] })
    void queryClient.invalidateQueries({ queryKey: ['peer-links'] })
    void queryClient.invalidateQueries({ queryKey: ['link-search'] })
    void queryClient.invalidateQueries({ queryKey: ['history', objectId] })
    if (peerId) void queryClient.invalidateQueries({ queryKey: ['history', peerId] })
    void queryClient.invalidateQueries({ queryKey: ['graph', objectId] })
    if (peerId) void queryClient.invalidateQueries({ queryKey: ['graph', peerId] })
    void queryClient.invalidateQueries({ queryKey: ['trash'] })
  }
  const openEdit = (link: LinkItem, section: LinkSide) => {
    setEditing({ link, section })
  }
  const remove = (link: LinkItem, section: LinkSide) => {
    const removal = removalFor(link, section, objectId)
    if (removal.hasValues) {
      setConfirm(removal)
      setConfirmError('')
      return
    }
    void api.delete('/v1/links/{id}', { params: { path: { id: removal.id } } }).then(() => {
      refresh(removal.peerId)
    }).catch((reason: unknown) => {
      reportWriteError(reason)
    })
  }
  const confirmRemove = () => {
    if (!confirm) return
    const removal = confirm
    void api.delete('/v1/links/{id}', { params: { path: { id: removal.id } } }).then(() => {
      setConfirm(null)
      setConfirmError('')
      refresh(removal.peerId)
    }).catch((reason: unknown) => {
      const message = writeErrorMessage(reason)
      if (message) setConfirmError(message)
    })
  }
  removeRef.current = remove
  const openLinkMenu = (link: LinkItem, x: number, y: number) => {
    focused = { id: link.id, peer: link.peer_key, hasValues: link.has_values }
    openSharedContextMenu({
      context: 'link',
      x,
      y,
      target: {
        linkId: link.id,
        peerId: link.peer_id,
        objectId: link.peer_id,
        hasValues: link.has_values,
      },
    })
  }
  useEffect(() => {
    const stops = [
      registerCommandRunner('link:edit', (target) => {
        if (!target.linkId) return
        const found = locate(sectionsRef.current, String(target.linkId))
        if (found) openEdit(found.link, found.section)
      }),
      registerCommandRunner('link:remove', (target) => {
        if (!target.linkId) return
        const found = locate(sectionsRef.current, String(target.linkId))
        if (found) removeRef.current(found.link, found.section)
      }),
    ]
    return () => stops.forEach((stop) => stop())
  }, [])
  useEffect(() => {
    const add = (event: Event) => {
      const pane = host.current?.closest('.pane')
      if (pane && !pane.classList.contains('focused')) return
      const detail = (event as CustomEvent<{ linkType?: string; direction?: 'out' | 'in' }>).detail ?? {}
      const sameType = sections.filter((item) => !detail.linkType || item.link_type === detail.linkType)
      const section =
        sameType.find((item) => !detail.direction || item.direction === detail.direction) ??
        sameType[0] ??
        sections[0]
      if (section) {
        opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
        setRequest({ linkType: section.link_type, direction: section.direction })
      }
    }
    const drop = () => {
      if (!focused) return
      const found = locate(sections, focused.id)
      if (found) remove(found.link, found.section)
    }
    window.addEventListener('braian-add-link', add)
    window.addEventListener('braian-remove-link', drop)
    return () => {
      window.removeEventListener('braian-add-link', add)
      window.removeEventListener('braian-remove-link', drop)
    }
  }, [sections])
  return (
    <div ref={host} style={{ display: 'contents' }}>
      {sections.map((section) => {
        const key = `${section.link_type}:${section.direction}`
        const markDrop = (event: DragEvent<HTMLElement>) => {
          if (!linkDragActive(event.dataTransfer.types)) return
          const dragged = linkDragPayload()
          const decision = linkDropDecision({
            loading: defsLoading,
            defs,
            anchorType: typeKey,
            draggedTypes: dragged.map((item) => item.typeKey),
          })
          event.preventDefault()
          if (!decision.accept) {
            event.dataTransfer.dropEffect = 'none'
            setDropKey(null)
            setDenyKey(decision.reason === 'denied' ? key : null)
            setLinkDragHint(decision.hint)
            return
          }
          setDenyKey(null)
          setLinkDragHint(null)
          event.dataTransfer.dropEffect = 'copy'
          setDropKey(key)
        }
        const tone = dropKey === key ? ' link-drop' : denyKey === key ? ' link-drop-deny' : ''
        const hint = sectionHints[key] ?? sectionHints.default
        const heading = sentenceCaseLabel(section.label)
        const empty = section.links.length === 0
        return (
        <section
          key={key}
          className={`field-card${empty ? ' link-section-empty' : ''}${tone}`}
          data-testid="link-section"
          data-empty={empty ? 'true' : undefined}
          data-link-drop={dropKey === key ? 'true' : undefined}
          data-link-deny={denyKey === key ? 'true' : undefined}
          aria-label={heading}
          onDragEnter={markDrop}
          onDragOver={markDrop}
          onDragLeave={(event) => {
            if (pointerStillInside(event)) return
            setDropKey((current) => (current === key ? null : current))
            setDenyKey((current) => (current === key ? null : current))
          }}
          onDrop={(event) => {
            if (!linkDragActive(event.dataTransfer.types)) return
            event.preventDefault()
            setDropKey(null)
            setDenyKey(null)
            const dragged = linkDragPayload()
            const decision = linkDropDecision({
              loading: defsLoading,
              defs,
              anchorType: typeKey,
              draggedTypes: dragged.map((item) => item.typeKey),
            })
            if (!decision.accept) {
              endLinkDrag()
              return
            }
            const detail = linkDropFromSection({
              object: { id: objectId, typeKey, name: objectName, key: objectKey },
              dragged: readLinkDrag(event.dataTransfer.getData(linkDragMime)),
              linkType: section.link_type,
              direction: section.direction,
            })
            endLinkDrag()
            if (detail) dispatchLinkDrop(detail)
          }}
        >
          <h3>{heading} ({formatCount(section.links.length)})</h3>
          {hint ? (
            <p className="inline-hint" role="status" data-testid="link-section-feedback">
              {hint}
            </p>
          ) : null}
          {bodyLoading && section.links.length === 0 ? (
            <span className="detail-link-skeleton" data-testid="detail-link-skeleton" aria-busy="true" />
          ) : null}
          {section.links.map((link) => {
            const fields = linkTypeFields(defs, section.link_type)
            const version = Number(link.version)
            return (
            <div
              key={link.id}
              className="row link-row-line"
              role="row"
              tabIndex={0}
              data-testid="link-row"
              data-peer={link.peer_key}
              data-just-linked={
                justLinkedPeers.has(link.peer_key) || (link.peer_name ? justLinkedPeers.has(link.peer_name) : false)
                  ? 'true'
                  : undefined
              }
              onFocus={() => {
                focused = { id: link.id, peer: link.peer_key, hasValues: link.has_values }
              }}
              onContextMenu={(event) => {
                if (prefersNativeContextMenu(event.target)) return
                event.preventDefault()
                openLinkMenu(link, event.clientX, event.clientY)
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                  event.preventDefault()
                  const rect = event.currentTarget.getBoundingClientRect()
                  openLinkMenu(link, rect.left, rect.bottom)
                }
                if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey) {
                  event.preventDefault()
                  onOpen(link.peer_id)
                }
              }}
            >
              <button
                type="button"
                className="link-row-peer"
                data-testid="link-open-peer"
                onClick={() => onOpen(link.peer_id)}
              >
                {linkPeerLabel(link)}
              </button>
              {fields.map((field) => {
                const current = linkDraftValue(link, field.key)
                if (field.kind !== 'number' && field.kind !== 'range') return null
                if (!Number.isFinite(version) || version <= 0) return null
                return (
                  <LinkInlineCell
                    key={field.key}
                    linkId={link.id}
                    version={version}
                    field={field}
                    value={current}
                    linkType={section.link_type}
                    onSaved={() => refresh(link.peer_id)}
                  />
                )
              })}
              <Button
                type="button"
                variant="ghost"
                className="link-edit-action"
                data-testid="link-edit-attributes"
                aria-label={copy.editLink}
                onClick={(event) => {
                  event.stopPropagation()
                  openEdit(link, section)
                }}
              >
                <Pencil aria-hidden="true" size={14} />
                <span>{copy.editLink}</span>
              </Button>
            </div>
            )
          })}
          <Button
            type="button"
            variant="default"
            data-testid="add-link"
            disabled={bodyLoading}
            onClick={(event) => {
              opener.current = event.currentTarget
              setRequest({ linkType: section.link_type, direction: section.direction })
            }}
          >
            {copy.addLink}
          </Button>
        </section>
        )
      })}
      {request ? (
        <LinkAddFlow
          objectId={objectId}
          typeKey={typeKey}
          defs={defs}
          request={request}
          source={{ key: objectKey, name: objectName }}
          links={links}
          onClose={() => {
            setRequest(null)
            restoreFocus(opener.current)
          }}
          onChanged={(peerId) => refresh(peerId)}
        />
      ) : null}
      {confirm ? (
        <Dialog open onOpenChange={(next) => { if (!next) setConfirm(null) }}>
          <DialogContent
            data-testid="link-confirm"
            aria-label={copy.removeLink}
            onEscapeKeyDown={(event) => event.stopPropagation()}
          >
            <DialogDescription asChild>
              <p>{copy.confirmRemoveLink.replace('{peer}', confirm.peer)}</p>
            </DialogDescription>
            {confirmError ? <p className="error" data-testid="link-confirm-error">{confirmError}</p> : null}
            <div className="toolbar">
              <Button type="button" variant="ghost" onClick={() => setConfirm(null)}>{copy.cancel}</Button>
              <Button type="button" variant="danger" data-testid="link-confirm-remove" onClick={confirmRemove}>{copy.removeLink}</Button>
            </div>
          </DialogContent>
        </Dialog>
      ) : null}
      {editing ? (
        <LinkEditDialog
          link={editing.link}
          linkType={editing.section.link_type}
          defs={defs}
          onClose={() => setEditing(null)}
          onSaved={() => refresh(editing.link.peer_id)}
        />
      ) : null}
    </div>
  )
}

function linkDraftValue(link: LinkItem, key: string) {
  const fromValues = (link.values as Record<string, unknown> | undefined)?.[key]
  const picked = fromValues ?? (key === 'sort_order' ? link.sort_order : undefined)
  if (picked == null) return ''
  if (typeof picked === 'object' && picked !== null && 'value' in picked) {
    return String((picked as { value?: unknown }).value ?? '')
  }
  return String(picked)
}

function pointerStillInside(event: DragEvent<HTMLElement>) {
  if (event.clientX === 0 && event.clientY === 0) return true
  const next = event.relatedTarget
  if (next instanceof Node && (event.currentTarget.contains(next) || next === event.currentTarget)) return true
  const box = event.currentTarget.getBoundingClientRect()
  return event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom
}

function restoreFocus(node: HTMLElement | null) {
  window.setTimeout(() => {
    if (node?.isConnected) node.focus()
  }, 0)
}

export function linkChoices(defs: Json | undefined, typeKey: string) {
  return sectionsFor(defs, typeKey, []).map((section) => ({
    key: section.link_type,
    label: section.label,
    direction: section.direction,
    targetTypes: section.targetTypes ?? [],
  }))
}

function sectionsFor(defs: Json | undefined, typeKey: string, links: LinkSide[]): LinkSide[] {
  const types = ((defs?.types as Json[]) ?? []).filter((item) => item.kind === 'link')
  const mine = types.filter((item) => {
    const spec = item.link as Json | undefined
    return linkEndKeys(defs, spec, 'from').includes(typeKey) || linkEndKeys(defs, spec, 'to').includes(typeKey)
  })
  const rows: LinkSide[] = []
  for (const item of mine) {
    const key = String(item.key ?? '')
    const spec = item.link as Json | undefined
    if (linkEndKeys(defs, spec, 'from').includes(typeKey)) {
      rows.push(existing(links, key, 'out', labelOf(spec?.to_label, key), linkEndKeys(defs, spec, 'to')))
    }
    if (linkEndKeys(defs, spec, 'to').includes(typeKey)) {
      rows.push(existing(links, key, 'in', labelOf(spec?.from_label, key), linkEndKeys(defs, spec, 'from')))
    }
  }
  return rows
}

function existing(
  links: LinkSide[],
  linkType: string,
  direction: 'out' | 'in',
  label: string,
  targetTypes: string[],
): LinkSide {
  const found = links.find((item) => item.link_type === linkType && item.direction === direction)
  return found ? { ...found, label, targetTypes } : { link_type: linkType, label, direction, targetTypes, links: [] }
}

export function linkPeerLabel(link: { peer_key: string; peer_name?: string }) {
  const name = link.peer_name?.trim() ?? ''
  if (name && name !== link.peer_key) return `${name} · ${link.peer_key}`
  return name || link.peer_key
}

function labelOf(label: unknown, fallback: string) {
  const map = (label as Json | undefined)?.labels
  return textValue(map as Json, uiLanguage) || textValue(map as Json, 'en') || fallback
}

function locate(sections: LinkSide[], id: string): { link: LinkItem; section: LinkSide } | null {
  for (const section of sections) {
    const link = section.links.find((item) => item.id === id)
    if (link) return { link, section }
  }
  return null
}

function removalFor(link: LinkItem, section: LinkSide, objectId: string): Removal {
  const outgoing = section.direction === 'out'
  return {
    id: link.id,
    peer: link.peer_name || link.peer_key,
    peerId: link.peer_id,
    hasValues: link.has_values,
    linkType: section.link_type,
    fromId: outgoing ? objectId : link.peer_id,
    toId: outgoing ? link.peer_id : objectId,
    sortOrder: link.sort_order,
    values: link.values,
  }
}
