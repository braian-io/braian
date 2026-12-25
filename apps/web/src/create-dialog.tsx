import { useEffect, useRef, useState } from 'react'
import { Button } from './components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './components/ui/select'
import { AttributeFieldLabel } from './attribute-field-label'
import { copy } from './i18n'
import { writeErrorMessage } from './write-error'

export type CreateDialogField = {
  id: string
  label: string
  value: string
  testId: string
  autoFocus?: boolean
  options?: Array<{ value: string; label: string }>
  multiline?: boolean
  fieldDescription?: string
}

/**
 * Modal create form. Uses the shared Dialog primitive (Radix), which traps
 * focus and returns it to the control that was focused when the dialog opened.
 * Option fields use the themed Select, not a native <select>, so the list stays
 * readable in dark mode.
 */
export function CreateDialog({
  open,
  title,
  description,
  fields,
  moreFields = [],
  dialogTestId = 'create-dialog',
  submitTestId = 'create-object',
  onField,
  onClose,
  validate,
  onSubmit,
}: {
  open: boolean
  title: string
  description: string
  fields: CreateDialogField[]
  /** Hidden fields behind the "Show more fields" toggle. */
  moreFields?: CreateDialogField[]
  dialogTestId?: string
  submitTestId?: string
  onField: (id: string, value: string) => void
  onClose: () => void
  /** When set, runs on submit before onSubmit. Return a field error map to block save. */
  validate?: () => Record<string, string> | null
  /** Resolves when the row is saved. Throw to keep the dialog open and show the message. */
  onSubmit: () => Promise<void>
}) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [showMore, setShowMore] = useState(false)
  const generation = useRef(0)
  const wasOpen = useRef(false)
  const submitAttempted = useRef(false)

  useEffect(() => {
    if (open && !wasOpen.current) {
      setError('')
      setFieldErrors({})
      setSaving(false)
      setShowMore(false)
      submitAttempted.current = false
    }
    wasOpen.current = open
  }, [open])

  const close = () => {
    generation.current += 1
    setSaving(false)
    setError('')
    onClose()
  }

  const changeField = (id: string, value: string) => {
    onField(id, value)
    if (value.trim()) {
      setFieldErrors((current) => {
        if (!current[id]) return current
        const next = { ...current }
        delete next[id]
        return next
      })
      if (error) setError('')
    }
  }

  const submit = () => {
    if (saving) return
    submitAttempted.current = true
    const clientErrors = validate?.() ?? null
    if (clientErrors && Object.keys(clientErrors).length > 0) {
      setFieldErrors(clientErrors)
      setError(copy.validation)
      return
    }
    setFieldErrors({})
    const token = generation.current
    setSaving(true)
    setError('')
    void onSubmit()
      .then(() => {
        if (generation.current !== token) return
        setSaving(false)
        onClose()
      })
      .catch((reason: unknown) => {
        if (generation.current !== token) return
        setSaving(false)
        setError(writeErrorMessage(reason) || copy.validation)
      })
  }

  const renderField = (field: CreateDialogField, index: number, list: CreateDialogField[]) => {
    const inputId = `${dialogTestId}-${field.id}`
    const focus = field.autoFocus || (index === 0 && !list.some((item) => item.autoFocus))
    const fieldError = fieldErrors[field.id]
    return (
      <div className="create-field" key={field.id}>
        <AttributeFieldLabel
          htmlFor={inputId}
          description={field.fieldDescription}
          descTestId={field.fieldDescription?.trim() ? `create-field-desc-${field.id}` : undefined}
        >
          {field.label}
        </AttributeFieldLabel>
        {field.options ? (
          <Select value={field.value || undefined} onValueChange={(value) => changeField(field.id, value)}>
            <SelectTrigger
              id={inputId}
              data-testid={field.testId}
              autoFocus={focus}
              aria-label={field.label}
            >
              <SelectValue placeholder={copy.noValue} />
            </SelectTrigger>
            <SelectContent data-testid={`${field.testId}-list`}>
              {field.options.map((option) => (
                <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : field.multiline ? (
          <textarea
            id={inputId}
            data-testid={field.testId}
            autoFocus={focus}
            value={field.value}
            onChange={(event) => changeField(field.id, event.target.value)}
          />
        ) : (
          <input
            id={inputId}
            data-testid={field.testId}
            autoFocus={focus}
            value={field.value}
            aria-invalid={fieldError ? true : undefined}
            aria-describedby={fieldError ? `${inputId}-error` : undefined}
            onChange={(event) => changeField(field.id, event.target.value)}
            onBlur={(event) => {
              if (!submitAttempted.current) return
              const text = event.currentTarget.value.trim()
              if (text) {
                setFieldErrors((current) => {
                  if (!current[field.id]) return current
                  const next = { ...current }
                  delete next[field.id]
                  return next
                })
                if (error && validate) {
                  const clientErrors = validate()
                  if (!clientErrors || Object.keys(clientErrors).length === 0) setError('')
                }
                return
              }
              const clientErrors = validate?.() ?? null
              if (clientErrors?.[field.id]) {
                setFieldErrors((current) => ({ ...current, [field.id]: clientErrors[field.id]! }))
              }
            }}
          />
        )}
        {fieldError ? (
          <p id={`${inputId}-error`} className="error" role="alert" data-testid={`${field.testId}-error`}>{fieldError}</p>
        ) : null}
      </div>
    )
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) close() }}>
      {open ? (
      <DialogContent
        className="create-dialog"
        data-testid={dialogTestId}
        onEscapeKeyDown={(event) => event.stopPropagation()}
      >
        <form
          className="dialog-form create-form"
          onSubmit={(event) => {
            event.preventDefault()
            submit()
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.defaultPrevented || saving) return
            const target = event.target
            if (!(target instanceof HTMLElement)) return
            if (target.tagName === 'TEXTAREA' && !event.ctrlKey && !event.metaKey) return
            if (target.getAttribute('role') === 'combobox' && target.getAttribute('aria-expanded') === 'true') return
            event.preventDefault()
            submit()
          }}
        >
          <div className="create-head">
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription className="sr-only">{description || title}</DialogDescription>
          </div>
          <div className="create-fields">
            {fields.map((field, index) => renderField(field, index, fields))}
            {moreFields.length > 0 ? (
              <Button
                type="button"
                variant="ghost"
                className="create-more"
                data-testid="show-more-fields"
                aria-expanded={showMore}
                onClick={() => setShowMore((shown) => !shown)}
              >
                {showMore ? copy.showFewerFields : copy.showMoreFields}
              </Button>
            ) : null}
            {showMore ? moreFields.map((field, index) => renderField(field, index, moreFields)) : null}
          </div>
          {error ? (
            <p className="error" role="alert" data-testid="validation-error">{error}</p>
          ) : null}
          <div className="dialog-actions">
            <Button type="button" variant="default" data-testid="create-cancel" onClick={close}>{copy.cancel}</Button>
            <Button type="submit" variant="primary" data-testid={submitTestId} disabled={saving}>{copy.save}</Button>
          </div>
        </form>
      </DialogContent>
      ) : null}
    </Dialog>
  )
}

export function requireText(value: string | undefined) {
  const text = value?.trim() ?? ''
  if (!text) throw new Error(copy.nameRequired)
  return text
}

export function requiredFieldErrors(
  fields: Array<{ id: string; value: string }>,
  message = copy.nameRequired,
): Record<string, string> | null {
  const errors: Record<string, string> = {}
  for (const field of fields) {
    if (!field.value.trim()) errors[field.id] = message
  }
  return Object.keys(errors).length > 0 ? errors : null
}
