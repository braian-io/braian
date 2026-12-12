// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useState } from 'react'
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
    expect(screen.getByTestId('validation-error').textContent).toBe(copy.validation)
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('clears field and banner errors as soon as the user types', async () => {
    const onSubmit = vi.fn(async () => undefined)
    function Harness() {
      const [name, setName] = useState('')
      return (
        <CreateDialog
          open
          title="New"
          description={copy.createDialogIntro}
          fields={[{ id: 'name', label: 'Name', value: name, testId: 'new-name', autoFocus: true }]}
          validate={() => (name.trim() ? null : { name: copy.nameRequired })}
          onField={(id, value) => { if (id === 'name') setName(value) }}
          onClose={() => undefined}
          onSubmit={onSubmit}
        />
      )
    }
    render(<Harness />)
    fireEvent.click(screen.getByTestId('create-object'))
    expect(screen.getByTestId('new-name-error')).toBeTruthy()
    expect(screen.getByTestId('validation-error')).toBeTruthy()
    fireEvent.change(screen.getByTestId('new-name'), { target: { value: 'Type A' } })
    await waitFor(() => expect(screen.queryByTestId('new-name-error')).toBeNull())
    await waitFor(() => expect(screen.queryByTestId('validation-error')).toBeNull())
  })
})