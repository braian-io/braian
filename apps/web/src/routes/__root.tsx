import { HeadContent, Outlet, Scripts, createRootRoute } from '@tanstack/react-router'
import { useUiLocale } from '../i18n'
import appCss from '../styles.css?url'

function Document() {
  const locale = useUiLocale()
  return (
    <html lang={locale}>
      <head>
        <HeadContent />
      </head>
      <body>
        <Outlet />
        <Scripts />
      </body>
    </html>
  )
}

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'Braian' },
    ],
    links: [
        { rel: 'stylesheet', href: appCss },
        { rel: 'icon', href: '/brand/braian-icon-32.png', type: 'image/png' },
      ],
  }),
  component: Document,
})
