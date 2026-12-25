import type { Json } from './api'

export type ShareableView = {
  id: string
  title?: string
  type?: string
  workspace_id?: string
  owner_id?: string
  owner_name?: string
  visibility?: string
  shared?: boolean
  can_edit?: boolean
  share_token?: string | null
  state?: Json
}

const OPEN_SHARED_VIEW_KEY = 'braian.openSharedView'

export function viewCanEdit(view: { can_edit?: boolean } | null | undefined): boolean {
  return view?.can_edit !== false
}

export function viewIsShared(view: ShareableView | null | undefined): boolean {
  return view?.shared === true || view?.visibility === 'shared'
}

export function isForeignWorkspaceView(view: ShareableView, workspaceId: string): boolean {
  return Boolean(view.workspace_id && view.workspace_id !== workspaceId)
}

/** Views that belong to this workspace. Shared views from other workspaces stay out of heal. */
export function nativeWorkspaceViews<T extends ShareableView>(views: readonly T[], workspaceId: string): T[] {
  return views.filter((view) => !isForeignWorkspaceView(view, workspaceId))
}

/** Native views plus foreign shared views that are already open in the layout. */
export function viewsForLayout<T extends ShareableView>(
  views: readonly T[],
  workspaceId: string,
  openIds: readonly string[],
): T[] {
  const open = new Set(openIds)
  return views.filter((view) => !isForeignWorkspaceView(view, workspaceId) || open.has(view.id))
}

export function sharedViewOwnerLabel(
  view: ShareableView,
  viewerId: string | undefined,
): string {
  if (!viewIsShared(view)) return ''
  if (viewerId && view.owner_id === viewerId) return ''
  return String(view.owner_name ?? '').trim()
}

export function viewShareUrl(token: string, origin = ''): string {
  const base = origin || (typeof window !== 'undefined' ? window.location.origin : '')
  return `${base}/share/view/${token}`
}

export function rememberOpenSharedView(viewId: string) {
  try {
    sessionStorage.setItem(OPEN_SHARED_VIEW_KEY, viewId)
  } catch {
    // Private mode can block sessionStorage. The share page still lands on the app.
  }
}

export function takeOpenSharedView(): string {
  try {
    const id = sessionStorage.getItem(OPEN_SHARED_VIEW_KEY) ?? ''
    if (id) sessionStorage.removeItem(OPEN_SHARED_VIEW_KEY)
    return id
  } catch {
    return ''
  }
}

export function viewShareTarget(view: ShareableView | undefined, viewerId?: string) {
  if (!view) return {}
  return {
    viewId: view.id,
    viewType: view.type,
    viewShared: viewIsShared(view),
    viewCanEdit: viewCanEdit(view),
    viewShareToken: view.share_token ?? '',
    viewOwnerId: view.owner_id ?? '',
    viewOwnerName: view.owner_name ?? '',
    viewOwned: Boolean(viewerId && view.owner_id === viewerId),
  }
}
