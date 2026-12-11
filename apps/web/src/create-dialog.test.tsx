// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CreateDialog } from './create-dialog'
import { copy } from './i18n'

afterEach(() => {
  cleanup()
})

describe('CreateDialog validation timing', () => {
  it('does not show field errors on open before touch or submit', () => {
    render(
      <CreateDialog
        open
        title="New"
        description={copy.createDialogIntro}
        fields={[{ id: 'name', label: 'Name', value: '', testId: 'new-name', autoFocus: true }]}
        validate={() => ({ name: copy.nameRequired })}
        onField={() => undefined}
        onClose={() => undefined}
        onSubmit={async () => undefined}
      />,
    )
    expect(screen.queryByTestId('new-name-error')).toBeNull()
    expect(screen.queryByTestId('validation-error')).toBeNull()
  })

  it('shows inline errors after submit with empty required fields', () => {
    const onSubmit = vi.fn(async () => undefined)
    render(
      <CreateDialog
        open
        title="New"
        description={copy.createDialogIntro}
        fields={[{ id: 'name', label: 'Name', value: '', testId: 'new-name', autoFocus: true }]}
        validate={() => ({ name: copy.nameRequired })}
        onField={() => undefined}
        onClose={() => undefined}
        onSubmit={onSubmit}
      />,
    )
    fireEvent.click(screen.getByTestId('create-object'))
    expect(screen.getByTestId('new-name-error').textContent).toBe(copy.nameRequired)
    expect(onSubmit).not.toHaveBeenCalled()
  })
})