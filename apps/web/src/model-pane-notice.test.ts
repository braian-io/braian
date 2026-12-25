// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { stashModelPaneNotice, takeModelPaneNotice } from './model-pane-notice'

afterEach(() => {
  sessionStorage.clear()
})

describe('model pane notice', () => {
  it('stores a notice and returns it once', () => {
    stashModelPaneNotice('Draft discarded.')
    expect(takeModelPaneNotice()).toBe('Draft discarded.')
    expect(takeModelPaneNotice()).toBeNull()
  })

  it('ignores an empty notice', () => {
    stashModelPaneNotice('')
    expect(takeModelPaneNotice()).toBeNull()
  })
})
