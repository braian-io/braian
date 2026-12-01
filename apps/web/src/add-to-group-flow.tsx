import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { type Json } from './api'
import { BulkWriteConfirm } from './bulk-write'
import { Button } from './components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './components/ui/dialog'
import { structureCaption } from './graph-scene'
import { copy } from './i18n'
import { applyObjectWrite } from './object-write'
import {
  commitTreeDrop,
  type GroupPatchValue,
  loadTreeDropTargets,
  treeDropDecision,
  treeDropFailureMessage,
  treeDropVerb,
} from './tree-drop'
import { versionsFromRows } from './set-field'
import { writeErrorMessage } from './write-error'

export function groupPickerChoices(defs: Json | undefined) {
  const structures = (defs?.structures as Json[] | undefined) ?? []
  return structures.flatMap((structure) => {
    const structureKey = String(structure.key)
    const structureId = String(structure.id ?? structureKey)
    const structureLabel = structureCaption(structureKey, defs, structureKey) || structureKey
    return ((structure.groups as Json[]) ?? []).map((group) => {
      const groupKey = String(group.key)
      const groupLabel = structureCaption(groupKey, defs, structureKey) || groupKey
      return {
        structureKey,
        structureId,
        groupKey,
        groupLabel,
        structureLabel,
        value: `${structureKey}:${groupKey}`,
        label: `${structureLabel} / ${groupLabel}`,
      }
    })
  })
}

export function AddToGroupFlow({
  open,
  ids,
  typeKeys,
  defs,
  knownVersions,
  onClose,
}: {
  open: boolean
  ids: string[]
  typeKeys: string[]
  defs?: Json
  knownVersions: Array<{ id: string; version: string }>
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const choices = groupPickerChoices(defs)
  const [choice, setChoice] = useState(choices[0]?.value ?? '')
  const [phase, setPhase] = useState<'pick' | 'confirm'>('pick')
  const [pending, setPending] = useState<{ groups: Record<string, GroupPatchValue>; impact: string } | null>(null)
  const [error, setError] = useState('')
  const [writing, setWriting] = useState(false)
  const writingRef = useRef(false)
  const opened = useRef(false)

  useEffect(() => {
    if (!open) {
      opened.current = false
      return
    }
    if (opened.current) return
    opened.current = true
    setPhase('pick')
    setPending(null)
    setError('')
    setWriting(false)
    setChoice(choices[0]?.value ?? '')
  }, [open, choices])

  useEffect(() => {
    if (!open || choice) return
    const first = choices[0]
    if (first) setChoice(first.value)
  }, [open, choices, choice])

  const selected = choices.find((item) => item.value === choice) ?? choices[0]

  const decide = () => {
    if (!selected || ids.length === 0) return null
    return treeDropDecision({
      loading: false,
      defs,
      structureId: selected.structureId,
      structureKey: selected.structureKey,
      structureLabel: selected.structureLabel,
      groupKey: selected.groupKey,
      groupLabel: selected.groupLabel,
      draggedTypes: typeKeys.filter(Boolean).length > 0 ? typeKeys : ids.map(() => ''),
      mode: 'add',
    })
  }

  const write = async (groups: Record<string, GroupPatchValue>) => {
    if (writingRef.current) return
    writingRef.current = true
    setWriting(true)
    setError('')
    try {
      const versionMap = versionsFromRows(knownVersions)
      const loaded = await loadTreeDropTargets(ids, versionMap)
      const written = await commitTreeDrop({
        targets: loaded.targets,
        groups,
        onSaved: async (saved) => {
          await applyObjectWrite(queryClient, saved)
        },
      })
      void queryClient.invalidateQueries({ queryKey: ['group-counts'] })
      void queryClient.invalidateQueries({ queryKey: ['unplaced'] })
      const failed = [...loaded.failed, ...written.failed]
      if (failed.length > 0) {
        setError(treeDropFailureMessage(failed, written.applied.length))
        setPhase('pick')
        return
      }
      onClose()
    } catch (reason) {
      setError(writeErrorMessage(reason) ?? copy.saveFailed)
      setPhase('pick')
    } finally {
      writingRef.current = false
      setWriting(false)
    }
  }

  const apply = () => {
    if (!selected || writingRef.current) return
    const decision = decide()
    if (!decision) return
    if (!decision.accept) {
      setError(decision.hint)
      return
    }
    setError('')
    if (decision.confirm) {
      setPending({ groups: decision.groups, impact: decision.confirm })
      setPhase('confirm')
      return
    }
    void write(decision.groups)
  }

  return (
    <>
      <Dialog open={open && phase === 'pick'} onOpenChange={(next) => { if (!next && !writingRef.current) onClose() }}>
        <DialogContent data-testid="add-to-group-dialog" aria-label={copy.addToGroup}>
          <DialogTitle>{copy.addToGroup}</DialogTitle>
          <DialogDescription>{copy.pickClass}</DialogDescription>
          <form
            className="dialog-form"
            onSubmit={(event) => {
              event.preventDefault()
              apply()
            }}
          >
            {choices.length === 0 ? <p className="hint">{copy.pickClass}</p> : (
              <label>
                {copy.addToGroup}
                <select
                  data-testid="add-to-group-choice"
                  autoFocus
                  value={choice}
                  onChange={(event) => {
                    setChoice(event.target.value)
                    setError('')
                  }}
                >
                  {choices.map((item) => (
                    <option key={item.value} value={item.value}>{item.label}</option>
                  ))}
                </select>
              </label>
            )}
            {error ? <p className="error" role="alert" data-testid="add-to-group-error">{error}</p> : null}
            <div className="dialog-actions">
              <Button type="button" variant="ghost" onClick={onClose} disabled={writing}>{copy.cancel}</Button>
              <Button
                type="submit"
                variant="primary"
                data-testid="add-to-group-apply"
                disabled={writing || choices.length === 0 || ids.length === 0}
              >
                {copy.save}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
      <BulkWriteConfirm
        open={open && phase === 'confirm'}
        field=""
        count={ids.length}
        title={treeDropVerb('add')}
        impact={pending?.impact ?? ''}
        onCancel={() => {
          if (writingRef.current) return
          setPhase('pick')
        }}
        onConfirm={() => {
          if (!pending || writingRef.current) return
          void write(pending.groups)
        }}
      />
    </>
  )
}