/**
 * True when `url` is `route` or the same data route under `/v1/catalogs/{key}`.
 *
 * The API client prefixes catalog data paths (`/v1/search` becomes
 * `/v1/catalogs/product/search`). That scoped path does not contain the
 * substring `/v1/search`, so a stub has to match the tail as well.
 */
export function matchesRoute(url: string, route: string): boolean {
  if (url.includes(route)) return true
  if (!route.startsWith('/v1/')) return false
  const tail = route.slice('/v1'.length)
  return url.includes('/v1/catalogs/') && url.includes(tail)
}
