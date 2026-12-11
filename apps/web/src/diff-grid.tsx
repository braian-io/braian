import type { HTMLAttributes, ReactNode } from 'react'
import { importErrorMessage } from './import-error-message'
import { cellClass, importCellText } from './import/model'

export type DiffCell = {
  value?: unknown
  before?: unknown
  state?: string
  error?: { code?: string; message?: string; row?: number }
  warning?: { message?: string }
}

/** Old value struck through, then the new value. One renderer for table drafts and import diffs. */
export function StruckValue({
  before,
  after,
  arrow = ' → ',
}: {
  before: string
  after: string
  arrow?: string
}): ReactNode {
  return (
    <>
      <span className="diff-old">{before || '—'}</span>
      <span className="diff-arrow">{arrow}</span>
      <span className="diff-new">{after || '—'}</span>
    </>
  )
}

/**
 * Import preview cell. Changed values show the previous text in the cell,
 * not only in a tooltip. New, error and unchanged states are marked on the cell.
 */
export function DiffGridCell({
  cell,
  testId,
  children,
  ...rest
}: HTMLAttributes<HTMLSpanElement> & {
  cell?: DiffCell
  testId?: string
  /** Editor, when the host is mid-edit. The diff stays read-only otherwise. */
  children?: ReactNode
}): ReactNode {
  const state = cell?.state ?? 'same'
  const text = importCellText(cell?.value)
  const before = importCellText(cell?.before)
  const errorNote = cell?.error ? importErrorMessage(cell.error) : ''
  const note = [errorNote, cell?.warning?.message].filter(Boolean).join(' · ') || undefined
  const showBefore = state === 'changed' && before !== '' && !children
  return (
    <span
      {...rest}
      className={cellClass(state)}
      data-cell-state={state}
      data-testid={testId}
      title={rest.title ?? note}
    >
      {children ?? (showBefore ? <StruckValue before={before} after={text} arrow={' -> '} /> : text)}
    </span>
  )
}

