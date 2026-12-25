---
name: deslop-ui
description: >
  Audit and fix Braian UI slop before shipping a web change. Use when editing
  apps/web styles, shell, chrome, dialogs, menus, tables, or any user-visible
  copy. Braian project rules in AGENTS.md take precedence over this checklist.
---

# Deslop UI

Braian project rules take precedence:

1. Everything works by keyboard.
2. Everything is reachable via menus/right-click and via `Ctrl+K`.
3. Via the registry the agent can do everything a human can.
4. Manual edits autosave when the editor, cell, or dialog closes (undoable via History). No Save/Discard bar. Only agent changes and imports go through preview and approve.
5. No success toasts. Plain confirm dialogs only. Correct cursors everywhere.

English is the source for UI copy (`apps/web/src/messages/en.ts`). Swedish lives only in `apps/web/src/messages/sv.ts`.

Audit every file you touch. Fix every real violation. Delete dead CSS and code. Skip anything already clean.

## Checklist

1. No colored left borders. No thick or colored vertical `border-left` accent on cards, rows, or rounded elements. Plain dividers are fine.
2. Delete extra text. No sublabels, explanatory paragraphs, or redundant text users do not need to act. Inputs get one label. A sublabel is only for errors. Secondary help goes in tooltips. Show each fact once.
3. Never nest modals. Consolidate layered modals into a single dialog with inline pickers, search, or chips.
4. Write plain literal copy. No slogans, cute or marketing headings, or "X, not Y".
5. Critique it, then delete more. Strip welcome subtitles, decorative gray stat-card boxes, and repetitive metadata.
6. Badges are for exceptions only. Do not badge normal or default statuses or plain metadata.
7. No layout shift. Reserve space for loading, hover, selected states, and images. Never change font-weight on selection.
8. Make full rows clickable with a subtle pre-hover chevron or cue. Preserve text selection where needed.
9. Proximity and placement. Put each control or summary next to what it changes. Keep related items close and use bigger gaps between groups.
10. One skeleton. Use a consistent skeleton that matches the final layout. Never chain skeletons or flash an empty state while loading.
11. No glows or gradients. Remove purple/pink gradients, neon glows, and heavy glowing outer shadows. Use flat intentional surfaces. Keep accent color for meaning.
12. Emoji are not icons. Replace emoji UI icons with crisp monochrome line-art icons. Never use sparkle icons such as `IconSparkles` or `Sparkles`.
13. No fake live dots. Never put pulsing or green dots on toggles, static labels, or inactive/scheduled items. Use them only for truly active or live states.
14. No eyebrow labels. Delete pill or small-caps eyebrow labels above headings, zero-padded numbering like "01"/"02", and gratuitous ALL CAPS labels.
15. Fix your scrollbar. Use slim, subtle, theme-matched scrollbars. Stay scrollable and accessible.
16. Buttons name the exact action. No generic "Submit", "OK", or "Confirm".
17. Use fewer font sizes. Keep a tight type scale in CSS variables. Use monospace only for literal machine text such as code, commands, IDs, and keys. Menus and dropdowns use the body font.
18. Avoid unusual characters. No decorative `§`, `¶`, or separator characters like `word · word` or `a | b` joining words. Use real spacing and layout.
19. Don't invent numbers. No fake, placeholder, or marketing stats.
20. Reuse components. Keep controls consistent across sibling dialogs and menus. Clean up obsolete CSS and code.

Also: use the fewest borders possible and never nest borders. One dominant element and one filled primary button per view. Hide non-applicable sections. Put padding on the parent, not every child. Check 14-inch laptop width and narrow pane widths. Keep tabs and filters URL-backed.

## Tokens and chrome

- Change color, radius, type, space, and shadow through CSS variables in `apps/web/src/styles.css`.
- Shared chrome lives in `shell.tsx`, `dock.tsx`, `palette.tsx`, `user-menu.tsx`, `status-bar.tsx`, and the shared dialogs.
- Scrollbars stay thin, theme-matched, and usable in Firefox, Chromium, and Safari.
