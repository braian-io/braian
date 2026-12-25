import {
  useEffect,
  useLayoutEffect,
  useRef,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react'
import { isPaletteListTransitionKey, scrollPaletteActiveItem } from '../palette-list-scroll'
import { ChevronRight } from 'lucide-react'
import { Command, CommandInput, CommandList } from '../components/ui/command'
import { Checkbox } from '../components/ui/checkbox'
import { Kbd } from '../components/ui/kbd'
import { copy } from '../i18n'

export type PickerRow = {
  id: string
  title: string
  subtitle?: string
  /** Muted group path when the field comes from a structure group. */
  path?: string
  /** Opens a deeper level (qualifier, language, unit). */
  drill?: boolean
  checked?: boolean
  /** Unit options are single-choice (radio); other levels use checkboxes. */
  input?: 'checkbox' | 'radio'
  run: () => void
}

export type FieldPickerProps = {
  /** `columns` toggles several fields on and off; `single` picks exactly one. */
  mode: 'columns' | 'single'
  crumbs: string[]
  query: string
  onQuery: (value: string) => void
  placeholder?: string
  rows: PickerRow[]
  active: number
  onActive: (index: number) => void
  onKeyDown: (event: ReactKeyboardEvent) => void
  /** Click on the dimmed backdrop outside the panel. */
  onBackdrop?: (event: ReactMouseEvent) => void
  footer?: ReactNode
  /** Prefix for the test ids; the Ctrl+K Fields mode keeps `fields`. */
  testPrefix?: string
  /** Stable key for a level, so rows remount when the level changes. */
  levelKey?: string
}

/**
 * The one field picker: search box, breadcrumb, keyboard list. Ctrl+K Fields and the
 * import mapping both render it, so the two never drift apart.
 */
export function FieldPicker({
  mode,
  crumbs,
  query,
  onQuery,
  placeholder = copy.filterFields,
  rows,
  active,
  onActive,
  onKeyDown,
  onBackdrop,
  footer,
  testPrefix = 'fields',
  levelKey = '',
}: FieldPickerProps) {
  const selected = Math.min(active, Math.max(0, rows.length - 1))
  const root = `${testPrefix}-mode`
  /**
   * Hover may only move the highlight after the pointer actually moves. A cursor
   * left over a row by a just-closed context menu must not override the keyboard.
   */
  const hoverArmed = useRef(false)
  const keyboardScroll = useRef(false)
  const levelScroll = useRef(false)
  const activeFromPointer = useRef(false)
  const listRef = useRef<HTMLDivElement>(null)
  const onPointerMove = (index: number) => {
    if (hoverArmed.current) return
    hoverArmed.current = true
    activeFromPointer.current = true
    onActive(index)
  }

  useEffect(() => {
    levelScroll.current = true
  }, [levelKey])

  useLayoutEffect(() => {
    if (activeFromPointer.current) {
      activeFromPointer.current = false
      keyboardScroll.current = false
      levelScroll.current = false
      return
    }
    const shouldScroll = keyboardScroll.current || levelScroll.current
    keyboardScroll.current = false
    levelScroll.current = false
    if (!shouldScroll) return
    scrollPaletteActiveItem(listRef.current)
  }, [selected, levelKey, rows.length])

  return (
    <div className="palette" data-testid={root} data-picker-mode={mode} onMouseDown={onBackdrop}>
      <style>{`
        [data-picker-mode] .hit.on,
        [data-picker-mode] .fields-hit-active {
          background: color-mix(in srgb, var(--accent) 24%, transparent);
        }
        [data-picker-mode] .hit:hover:not(.on) {
          background: color-mix(in srgb, var(--accent) 12%, transparent);
        }
        [data-picker-mode] .fields-check {
          margin-left: auto;
          flex: none;
          pointer-events: none;
        }
        [data-picker-mode] .fields-radio.check {
          border-radius: 999px;
        }
        [data-picker-mode] .fields-radio[data-state='checked'] {
          background: var(--surface);
          box-shadow: var(--inset);
          color: var(--accent);
        }
        [data-picker-mode] .fields-radio-dot {
          width: 8px;
          height: 8px;
          border-radius: 999px;
          background: currentColor;
        }
        [data-picker-mode] .crumb {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          margin-right: 8px;
          white-space: nowrap;
        }
        [data-picker-mode] .fields-drill {
          flex: none;
          color: var(--muted);
        }
      `}</style>
      <Command
        shouldFilter={false}
        loop={false}
        disablePointerSelection
        onMouseDown={(event) => event.stopPropagation()}
        onKeyDownCapture={(event) => {
          hoverArmed.current = false
          if (isPaletteListTransitionKey(event.key)) keyboardScroll.current = true
          onKeyDown(event)
        }}
      >
        <div className="palette-query">
          {crumbs.length > 0 ? (
            <span className="crumb" data-testid={`${testPrefix}-crumb`}>
              {crumbs.map((crumb) => (
                <span key={crumb}>{crumb}</span>
              ))}
            </span>
          ) : null}
          <CommandInput
            data-testid={`${root}-input`}
            autoFocus
            value={query}
            placeholder={placeholder}
            onValueChange={(value) => {
              if (value.trim()) keyboardScroll.current = true
              onQuery(value)
              onActive(0)
            }}
          />
        </div>
        <CommandList ref={listRef} id={`${root}-list`} data-testid={`${root}-list`}>
          <div className="palette-group" role="listbox">
            {rows.map((row, index) => (
              <div
                key={`${levelKey}-${row.id}`}
                role="option"
                aria-selected={index === selected}
                className={index === selected ? 'hit on fields-hit-active' : 'hit'}
                data-testid={`${testPrefix}-row-${row.id}`}
                data-active={index === selected ? 'true' : undefined}
                onMouseEnter={() => {
                  if (hoverArmed.current) {
                    activeFromPointer.current = true
                    onActive(index)
                  }
                }}
                onMouseMove={() => onPointerMove(index)}
                onClick={(event) => {
                  event.preventDefault()
                  event.stopPropagation()
                  activeFromPointer.current = true
                  onActive(index)
                  row.run()
                }}
              >
                <span className="hit-copy">
                  <span className="hit-title">{row.title}</span>
                  {row.subtitle ? <small className="hit-type">{row.subtitle}</small> : null}
                  {row.path ? <small className="hit-path">{row.path}</small> : null}
                </span>
                {row.input === 'radio' ? (
                  <span
                    className="fields-check fields-radio check"
                    data-choice="radio"
                    data-state={row.checked ? 'checked' : 'unchecked'}
                    data-testid={`${testPrefix}-check-${row.id}`}
                    role="radio"
                    aria-checked={Boolean(row.checked)}
                    aria-label={row.checked ? copy.shown : copy.hidden}
                  >
                    {row.checked ? <span className="fields-radio-dot" aria-hidden="true" /> : null}
                  </span>
                ) : (
                  <Checkbox
                    className="fields-check"
                    checked={Boolean(row.checked)}
                    tabIndex={-1}
                    data-testid={`${testPrefix}-check-${row.id}`}
                    aria-label={row.checked ? (mode === 'single' ? copy.current : copy.shown) : mode === 'single' ? copy.notSelected : copy.hidden}
                    onCheckedChange={() => {}}
                  />
                )}
                {row.drill ? <ChevronRight className="fields-drill" size={14} aria-hidden="true" /> : null}
              </div>
            ))}
          </div>
        </CommandList>
        <div className="palette-foot" data-testid={`${root}-foot`}>
          {footer ?? (
            <>
              <span>
                <Kbd>Enter</Kbd> {mode === 'single' ? copy.pick : copy.toggleOpen}
              </span>
              <span>
                <Kbd>→</Kbd> {copy.drill}
              </span>
              <span>
                <Kbd>←</Kbd> {copy.back}
              </span>
              <span>
                <Kbd>Esc</Kbd> {copy.close}
              </span>
            </>
          )}
        </div>
      </Command>
    </div>
  )
}
