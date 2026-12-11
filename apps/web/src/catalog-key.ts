/** Same rule as `braian_model::valid_catalog_key` and REST `POST /v1/catalogs`. */
export function isValidCatalogKey(key: string): boolean {
  const trimmed = key.trim()
  if (!trimmed || trimmed.length > 64) return false
  if (!/^[a-z0-9]/.test(trimmed)) return false
  return /^[a-z0-9_-]+$/.test(trimmed)
}