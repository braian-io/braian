// Shard packing for scripts/e2e.mjs. No database, binary, or network.
// Weights are whole seconds of one spec's Playwright process. The database
// reset and API start are `reseedSeconds` on top, added here, not stored.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const root = fileURLToPath(new URL('..', import.meta.url))
export const weightsPath = join(root, 'scripts/e2e-weights.json')
export const reseedSeconds = 4
export const defaultSecondsPerTest = 4
export const ciShardCount = 8

const specPattern = /^e2e\/[A-Za-z0-9._-]+\.spec\.ts$/

let cachedWeights

export function loadWeights(text = readFileSync(weightsPath, 'utf8')) {
  const data = JSON.parse(text)
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error(`${weightsPath} must be a JSON object`)
  }
  const weights = {}
  for (const [key, value] of Object.entries(data)) {
    if (!specPattern.test(key)) throw new Error(`bad spec key ${key}`)
    if (!Number.isInteger(value) || value < 1) throw new Error(`bad weight for ${key}`)
    weights[key] = value
  }
  return weights
}

export function measuredSeconds() {
  if (!cachedWeights) cachedWeights = loadWeights()
  return cachedWeights
}

export function countTests(source) {
  const matches = source.match(/^\s*test(?:\.[A-Za-z]+)?\(/gm)
  return matches ? matches.length : 1
}

export function defaultMeasuredSeconds(source) {
  return countTests(source) * defaultSecondsPerTest
}

export function fallbackSeconds(spec) {
  const text = readFileSync(join(root, 'apps/web', spec), 'utf8')
  return defaultMeasuredSeconds(text)
}

export function fileWeight(file, weights = measuredSeconds()) {
  const measured = weights[file]
  if (measured) return measured + reseedSeconds
  return fallbackSeconds(file) + reseedSeconds
}

// Longest-first assignment. Each file still runs on one database, in its
// original relative order. Empty bins stay in place so shard N is stable.
export function assign(list, workers, weights = measuredSeconds()) {
  const bins = Array.from({ length: workers }, () => ({ files: [], weight: 0 }))
  const ranked = [...list].sort(
    (a, b) => fileWeight(b, weights) - fileWeight(a, weights) || list.indexOf(a) - list.indexOf(b),
  )
  for (const file of ranked) {
    let lightest = bins[0]
    for (const bin of bins) {
      if (bin.weight < lightest.weight) lightest = bin
    }
    lightest.files.push(file)
    lightest.weight += fileWeight(file, weights)
  }
  const order = new Map(list.map((file, index) => [file, index]))
  return bins.map((bin) => bin.files.sort((a, b) => order.get(a) - order.get(b)))
}

export function registeredSpecs(source = readFileSync(join(root, 'scripts/e2e.mjs'), 'utf8')) {
  const start = source.indexOf('const specs = [')
  if (start < 0) throw new Error('specs array not found in scripts/e2e.mjs')
  const end = source.indexOf('\n]', start)
  if (end < 0) throw new Error('specs array does not end')
  const specs = [...source.slice(start, end).matchAll(/'(e2e\/[^']+\.spec\.ts)'/g)].map((match) => match[1])
  if (specs.length < 10) throw new Error(`parsed ${specs.length} specs`)
  const unique = new Set(specs)
  if (unique.size !== specs.length) throw new Error('duplicate spec in scripts/e2e.mjs')
  return specs
}

export function timingReportEnv(files, env = process.env) {
  if (env.BRAIAN_E2E_TIMING === '0') return null
  if (!Array.isArray(files) || files.length !== 1) return null
  const spec = files[0]
  if (typeof spec !== 'string' || !specPattern.test(spec)) return null
  // Outside Playwright's outputDir so isolate mode keeps every per-spec JSON.
  const dir = join(root, 'apps/web/e2e-timings')
  return {
    dir,
    file: join(dir, `${spec.replaceAll('/', '__')}.json`),
    reporter: env.CI ? 'dot,json' : 'list,json',
  }
}

export function normalizeSpec(file) {
  const norm = String(file).replaceAll('\\', '/')
  const marker = '/e2e/'
  const at = norm.lastIndexOf(marker)
  const spec = at >= 0 ? norm.slice(at + 1) : norm
  return specPattern.test(spec) ? spec : null
}

export function specFromTimingName(name) {
  const base = name.replaceAll('\\', '/').split('/').pop()
  if (!base || !base.endsWith('.json')) return null
  return normalizeSpec(base.slice(0, -'.json'.length).replaceAll('__', '/'))
}

// Upper median: the middle value, or the higher of the two middle values.
// For two samples this is the slower one.
export function upperMedian(values) {
  if (!values.length) throw new Error('upperMedian requires a sample')
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}

function suiteFiles(node, into) {
  if (!node || typeof node !== 'object') return
  if (typeof node.file === 'string') {
    const spec = normalizeSpec(node.file)
    if (spec) into.add(spec)
  }
  for (const child of node.suites || []) suiteFiles(child, into)
}

function failedReport(report) {
  const stats = report?.stats || {}
  return (stats.unexpected || 0) > 0 || (stats.flaky || 0) > 0
}

// One Playwright JSON report. A single-file report uses stats.duration, which
// includes fixtures inside that process. Failed and flaky reports are returned
// with `ok: false` so they do not become weights.
export function parseTimingReport(report, fallbackName) {
  if (!report || typeof report !== 'object' || typeof report.stats?.duration !== 'number') return []
  const files = new Set()
  for (const suite of report.suites || []) suiteFiles(suite, files)
  const ok = !failedReport(report)
  const seconds = Math.max(1, Math.ceil(report.stats.duration / 1000))
  if (files.size === 1) return [{ spec: [...files][0], seconds, ok }]
  if (files.size === 0) {
    const spec = specFromTimingName(fallbackName || '')
    return spec ? [{ spec, seconds, ok }] : []
  }
  const sums = new Map()
  const bad = new Set()
  function walk(node, file) {
    const spec = typeof node.file === 'string' ? normalizeSpec(node.file) : null
    const current = spec || file
    for (const child of node.suites || []) walk(child, current)
    for (const specEntry of node.specs || []) {
      for (const test of specEntry.tests || []) {
        for (const result of test.results || []) {
          if (!current || typeof result.duration !== 'number') continue
          sums.set(current, (sums.get(current) || 0) + result.duration)
          if (result.status && result.status !== 'passed' && result.status !== 'skipped') bad.add(current)
        }
      }
    }
  }
  for (const suite of report.suites || []) walk(suite, null)
  return [...sums].map(([spec, duration]) => ({
    spec,
    seconds: Math.max(1, Math.ceil(duration / 1000)),
    ok: ok && !bad.has(spec),
  }))
}

// Playwright list/dot summary: "5 passed (48.9s)" or "(1.4m)" from CI job logs.
export function parsePassedDuration(text) {
  const trimmed = String(text).trim()
  const sec = /^([\d.]+)s$/.exec(trimmed)
  if (sec) return Math.max(1, Math.ceil(Number(sec[1])))
  const min = /^([\d.]+)m$/.exec(trimmed)
  if (min) return Math.max(1, Math.ceil(Number(min[1]) * 60))
  throw new Error(`unparseable Playwright duration ${text}`)
}

export function parseRunLog(text) {
  const records = []
  let currentSpec = null
  for (const line of String(text).split('\n')) {
    const filesMatch = /files=(e2e\/[A-Za-z0-9._-]+\.spec\.ts)/.exec(line)
    if (filesMatch) currentSpec = filesMatch[1]
    const passedMatch = /(\d+) passed \(([^)]+)\)/.exec(line)
    if (!passedMatch || !currentSpec) continue
    try {
      records.push({ spec: currentSpec, seconds: parsePassedDuration(passedMatch[2]), ok: true })
    } catch {
      // ignore unparsable summaries
    }
    currentSpec = null
  }
  return observeRun(records)
}

// One sample per spec. A duplicate inside one run keeps the slower duration.
export function observeRun(records) {
  const best = new Map()
  for (const record of records) {
    if (!record.ok || !specPattern.test(record.spec)) continue
    if (!Number.isInteger(record.seconds) || record.seconds < 1) continue
    const prev = best.get(record.spec)
    if (prev == null || record.seconds > prev) best.set(record.spec, record.seconds)
  }
  return best
}

export function selectRuns(runs, limit) {
  if (!Number.isInteger(limit) || limit < 1) throw new Error('limit must be a positive integer')
  return [...runs]
    .filter(
      (run) =>
        run &&
        run.conclusion === 'success' &&
        run.status === 'completed' &&
        run.event === 'push' &&
        run.headBranch === 'main' &&
        Number.isInteger(run.databaseId),
    )
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)) || b.databaseId - a.databaseId)
    .slice(0, limit)
}

export function nextWeights(specs, previous, runMaps) {
  const samples = new Map()
  for (const map of runMaps) {
    for (const [spec, seconds] of map) {
      if (!specs.includes(spec)) continue
      if (!samples.has(spec)) samples.set(spec, [])
      samples.get(spec).push(seconds)
    }
  }
  const next = {}
  for (const spec of specs) {
    const list = samples.get(spec)
    if (list && list.length) next[spec] = upperMedian(list)
    else if (Number.isInteger(previous[spec]) && previous[spec] >= 1) next[spec] = previous[spec]
  }
  return next
}

export function serializeWeights(specs, weights) {
  const ordered = {}
  for (const spec of specs) {
    if (Number.isInteger(weights[spec]) && weights[spec] >= 1) ordered[spec] = weights[spec]
  }
  return `${JSON.stringify(ordered, null, 2)}\n`
}

export function shardForecast(specs, weights, shards = ciShardCount) {
  const bins = assign(specs, shards, weights)
  const totals = bins.map((files) => files.reduce((sum, file) => sum + fileWeight(file, weights), 0))
  return {
    totals,
    min: Math.min(...totals),
    max: Math.max(...totals),
  }
}
