import { describe, expect, it } from 'vitest'
import {
  nativeWorkspaceViews,
  sharedViewOwnerLabel,
  viewCanEdit,
  viewShareUrl,
  viewsForLayout,
} from './view-share'

const native = { id: 'a', workspace_id: 'ws-1', title: 'Products' }
const foreign = {
  id: 'b',
  workspace_id: 'ws-2',
  title: 'Cheese',
  shared: true,
  owner_id: 'owner',
  owner_name: 'Owner',
  can_edit: false,
}

describe('shared view helpers', () => {
  it('keeps foreign shared views out of native workspace lists', () => {
    expect(nativeWorkspaceViews([native, foreign], 'ws-1').map((view) => view.id)).toEqual(['a'])
  })

  it('keeps an open foreign shared view in the layout set', () => {
    expect(viewsForLayout([native, foreign], 'ws-1', ['b']).map((view) => view.id)).toEqual(['a', 'b'])
    expect(viewsForLayout([native, foreign], 'ws-1', []).map((view) => view.id)).toEqual(['a'])
  })

  it('labels a recipient view with the owner name', () => {
    expect(sharedViewOwnerLabel(foreign, 'recipient')).toBe('Owner')
    expect(sharedViewOwnerLabel(foreign, 'owner')).toBe('')
    expect(viewCanEdit(foreign)).toBe(false)
    expect(viewCanEdit({ can_edit: true })).toBe(true)
  })

  it('builds the view share path', () => {
    expect(viewShareUrl('tok', 'https://demo.braian.io')).toBe('https://demo.braian.io/share/view/tok')
  })
})
