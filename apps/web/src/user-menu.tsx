import { ChevronRight, Languages, LogOut, Moon, Sun, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from './components/ui/dropdown-menu'
import { Button } from './components/ui/button'
import { copy, type UiLocale } from './i18n'
import { focusAfterMenuTab } from './menu-keyboard'

export type Connection = 'online' | 'offline'

export function userInitial(user: { name?: string; email?: string; handle?: string }): string {
  const source = user.email || user.handle || user.name || ''
  const letter = source.trim().charAt(0)
  return letter ? letter.toUpperCase() : '?'
}

export function UserMenu({
  name,
  email,
  handle,
  role,
  connection,
  theme,
  locale = 'en',
  onToggleTheme,
  onSetLocale,
  onOpenTrash,
  onSignOut,
}: {
  name?: string
  email?: string
  handle?: string
  role: string
  connection: Connection
  theme: 'dark' | 'light'
  locale?: UiLocale
  onToggleTheme: () => void
  onSetLocale?: (locale: UiLocale) => void
  onOpenTrash: () => void
  onSignOut: () => void
}) {
  const identity = email || handle || name || ''
  const triggerRef = useRef<HTMLButtonElement>(null)
  const tabDismiss = useRef(false)
  const tabBackward = useRef(false)
  const [open, setOpen] = useState(false)
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button ref={triggerRef} type="button" variant="icon" className="avatar-btn" data-testid="user-menu" aria-label={copy.account}>
          {userInitial({ name, email, handle })}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="user-menu-content"
        collisionPadding={8}
        data-testid="user-menu-content"
        onKeyDown={(event) => {
          if (event.key !== 'Tab') return
          event.preventDefault()
          event.stopPropagation()
          tabDismiss.current = true
          tabBackward.current = event.shiftKey
          setOpen(false)
        }}
        onCloseAutoFocus={(event) => {
          if (!tabDismiss.current) return
          tabDismiss.current = false
          event.preventDefault()
          const trigger = triggerRef.current
          if (trigger) focusAfterMenuTab(trigger, tabBackward.current)
        }}
      >
        <DropdownMenuLabel className="user-menu-head">
          <strong data-testid="user-menu-email">{identity}</strong>
          <span data-testid="user-menu-role">{role}</span>
          <span className="user-menu-status" data-testid="user-menu-status" data-online={connection === 'online'}>
            {connection === 'online' ? copy.connectedStatus : copy.offlineStatus}
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem data-testid="user-menu-theme" onSelect={onToggleTheme}>
          {theme === 'dark'
            ? <Sun className="menu-icon" aria-hidden="true" size={14} />
            : <Moon className="menu-icon" aria-hidden="true" size={14} />}
          {theme === 'dark' ? copy.lightMode : copy.darkMode}
        </DropdownMenuItem>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger data-testid="user-menu-language">
            <Languages className="menu-icon" aria-hidden="true" size={14} />
            {copy.language}
            <ChevronRight className="menu-icon" aria-hidden="true" size={14} />
          </DropdownMenuSubTrigger>
          <DropdownMenuPortal>
            <DropdownMenuSubContent data-testid="user-menu-language-menu">
              <DropdownMenuItem
                data-testid="user-menu-language-en"
                data-active={locale === 'en' ? '' : undefined}
                onSelect={() => onSetLocale?.('en')}
              >
                {copy.languageEnglish}
              </DropdownMenuItem>
              <DropdownMenuItem
                data-testid="user-menu-language-sv"
                data-active={locale === 'sv' ? '' : undefined}
                onSelect={() => onSetLocale?.('sv')}
              >
                {copy.languageSwedish}
              </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuPortal>
        </DropdownMenuSub>
        <DropdownMenuItem data-testid="user-menu-trash" onSelect={onOpenTrash}>
          <Trash2 className="menu-icon" aria-hidden="true" size={14} />
          {copy.trash}
        </DropdownMenuItem>
        <DropdownMenuItem data-testid="user-menu-sign-out" onSelect={onSignOut}>
          <LogOut className="menu-icon" aria-hidden="true" size={14} />
          {copy.signOut}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
