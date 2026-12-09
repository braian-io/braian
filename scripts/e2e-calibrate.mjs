// Aggregate per-spec Playwright durations and rewrite scripts/e2e-weights.json.
// `node scripts/e2e-calibrate.mjs --from <dir>` reads reports on disk.
// `--github` downloads `e2e-timings-*` from the last N successful push runs
// on main. Nothing here pushes a branch.

import { execFileSync, spawnSync } from 'node:child_process'
import { appendFileSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  ciShardCount,
  fallbackSeconds,
  loadWeights,
  nextWeights,
  observeRun,
  parseTimingReport,
  parseRunLog,
  registeredSpecs,
  reseedSeconds,
  selectRuns,
  serializeWeights,
  shardForecast,
  weightsPath,
} from './e2e-plan.mjs'

const repo = process.env.BRAIAN_E2E_CALIBRATE_REPO || 'braian-io/braian'
const defaultSecondsPerTest = 4

function parseArgs(argv) {
  const from = []
  let write = false
  let github = false
  let out = null
  let report = null
  let runs = Number(process.env.BRAIAN_E2E_CALIBRATE_RUNS || '10')
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--from') from.push(required(argv, ++i, arg))
    else if (arg === '--write') write = true
    else if (arg === '--github') github = true
    else if (arg === '--out') out = required(argv, ++i, arg)
    else if (arg === '--report') report = required(argv, ++i, arg)
    else if (arg === '--runs') runs = Number(required(argv, ++i, arg))
    else throw new Error(`unknown argument ${arg}`)
  }
  if (!Number.isInteger(runs) || runs < 1) throw new Error(`--runs must be a positive integer, got ${runs}`)
  if (github && from.length > 0) throw new Error('use either --github or --from')
  if (!github && from.length === 0) throw new Error('pass --from <dir> or --github')
  return { from, write, github, out, report, runs }
}

function required(argv, index, flag) {
  const value = argv[index]
  if (!value || value.startsWith('--')) throw new Error(`${flag} needs a value`)
  return value
}

function walkJson(dir, into) {
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name)
    const stat = statSync(path)
    if (stat.isDirectory()) walkJson(path, into)
    else if (name.endsWith('.json')) into.push(path)
  }
}

export function readTimingDir(dir) {
  const files = []
  walkJson(dir, files)
  const records = []
  for (const path of files) {
    let json
    try {
      json = JSON.parse(readFileSync(path, 'utf8'))
    } catch (error) {
      console.error(`skipping unreadable timing ${path}: ${error.message}`)
      continue
    }
    records.push(...parseTimingReport(json, path))
  }
  return observeRun(records)
}

function gh(args) {
  return execFileSync('gh', args, { encoding: 'utf8' })
}

function listRuns(limit) {
  const raw = gh([
    'run',
    'list',
    '--repo',
    repo,
    '--workflow',
    'ci.yml',
    '--branch',
    'main',
    '--event',
    'push',
    '--status',
    'success',
    '--limit',
    String(limit),
    '--json',
    'databaseId,headSha,url,headBranch,event,conclusion,status,createdAt',
  ])
  return selectRuns(JSON.parse(raw), limit)
}

function mergeObserved(artifact, logMap) {
  const merged = new Map(artifact)
  for (const [spec, seconds] of logMap) {
    const prev = merged.get(spec)
    merged.set(spec, prev == null ? seconds : Math.max(prev, seconds))
  }
  return merged
}

function fetchRunLogTimings(runId) {
  const result = spawnSync('gh', ['run', 'view', String(runId), '--repo', repo, '--log'], {
    encoding: 'utf8',
    maxBuffer: 120 * 1024 * 1024,
  })
  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || '').trim().split('\n')[0]
    console.error(`run ${runId} log unavailable${detail ? `: ${detail}` : ''}`)
    return new Map()
  }
  return parseRunLog(result.stdout)
}

function downloadRun(run, destRoot) {
  const dest = join(destRoot, String(run.databaseId))
  let artifact = new Map()
  const result = spawnSync(
    'gh',
    ['run', 'download', String(run.databaseId), '--repo', repo, '--pattern', 'e2e-timings-*', '--dir', dest],
    { encoding: 'utf8' },
  )
  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || '').trim().split('\n')[0]
    console.error(`run ${run.databaseId} has no e2e-timings artifacts${detail ? `: ${detail}` : ''}`)
  } else {
    artifact = readTimingDir(dest)
    if (artifact.size === 0) console.error(`run ${run.databaseId} artifacts contained no spec durations`)
  }
  const observed = mergeObserved(artifact, fetchRunLogTimings(run.databaseId))
  if (observed.size === 0) {
    console.error(`run ${run.databaseId} produced no spec timings from artifacts or logs`)
    return null
  }
  return observed
}

function renderReport({ runs, used, specs, previous, next, changed }) {
  const before = shardForecast(specs, previous)
  const after = shardForecast(specs, next)
  const lines = []
  lines.push('## E2e shard weights')
  lines.push('')
  lines.push(
    'Weights are the upper median of `ceil(Playwright stats.duration / 1000)` from successful `push` runs on `main`. ' +
      'Two samples use the slower one. A spec seen twice in one run keeps the slower sample. ' +
      `The packer adds ${reseedSeconds}s per file for the database reset.`,
  )
  lines.push('')
  lines.push(
    `A spec with no sample keeps its stored weight. A spec with no stored weight stays out of the file and uses ${defaultSecondsPerTest}s per \`test(\` call plus ${reseedSeconds}s reseed.`,
  )
  lines.push('')
  lines.push(
    `Forecast for ${ciShardCount} shards, including reseed: before ${before.min}–${before.max}s, after ${after.min}–${after.max}s.`,
  )
  lines.push('')
  lines.push('| Shard | Before (s) | After (s) |')
  lines.push('| --- | ---: | ---: |')
  for (let i = 0; i < before.totals.length; i += 1) {
    lines.push(`| ${i} | ${before.totals[i]} | ${after.totals[i]} |`)
  }
  lines.push('')
  lines.push('### Runs')
  lines.push('')
  if (runs.length === 0) lines.push('No successful main runs were selected.')
  for (const run of runs) {
    const samples = used.get(run.databaseId)
    const label = samples ? `${samples} specs` : 'no timing artifacts'
    lines.push(`- [${run.databaseId}](${run.url}) \`${run.headSha}\` ${label}`)
  }
  lines.push('')
  const changes = []
  for (const spec of specs) {
    const oldValue = previous[spec]
    const newValue = next[spec]
    if (oldValue === newValue) continue
    if (newValue == null) continue
    changes.push(`- \`${spec}\`: ${oldValue ?? 'default'} → ${newValue}s`)
  }
  lines.push('### Changes')
  lines.push('')
  lines.push(changes.length ? changes.join('\n') : 'No stored weight changed.')
  lines.push('')
  const defaults = specs.filter((spec) => next[spec] == null)
  lines.push('### Default weight')
  lines.push('')
  if (defaults.length === 0) {
    lines.push('Every registered spec has a stored weight.')
  } else {
    lines.push('These registered specs are not in the weights file. The packer uses 4s per `test(` call plus reseed:')
    lines.push('')
    for (const spec of defaults) {
      const measured = fallbackSeconds(spec)
      lines.push(`- \`${spec}\`: ${measured}s + ${reseedSeconds}s reseed = ${measured + reseedSeconds}s`)
    }
  }
  lines.push('')
  lines.push(changed ? 'The weights file would change.' : 'The weights file would not change.')
  lines.push('')
  lines.push('This workflow never pushes `main`.')
  lines.push('')
  return lines.join('\n')
}

function setOutput(name, value) {
  if (!process.env.GITHUB_OUTPUT) return
  appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`)
}

function main() {
  const args = parseArgs(process.argv.slice(2))
  const specs = registeredSpecs()
  const previous = loadWeights()
  const runMaps = []
  const used = new Map()
  let runs = []
  if (args.github) {
    const dest = join(process.env.RUNNER_TEMP || '/tmp', 'e2e-timings')
    runs = listRuns(args.runs)
    for (const run of runs) {
      const observed = downloadRun(run, dest)
      if (!observed) continue
      used.set(run.databaseId, observed.size)
      runMaps.push(observed)
    }
  } else {
    args.from.forEach((dir, index) => {
      const observed = readTimingDir(dir)
      const id = index + 1
      runs.push({
        databaseId: id,
        headSha: dir,
        url: dir,
        conclusion: 'success',
        status: 'completed',
        event: 'push',
        headBranch: 'main',
      })
      if (observed.size === 0) return
      used.set(id, observed.size)
      runMaps.push(observed)
    })
  }
  const usable = runMaps.length
  const next = usable === 0 ? previous : nextWeights(specs, previous, runMaps)
  const nextText = serializeWeights(specs, next)
  const previousText = readFileSync(weightsPath, 'utf8')
  const changed = usable > 0 && nextText !== previousText
  const report = renderReport({ runs, used, specs, previous, next, changed })
  if (args.report) writeFileSync(args.report, report)
  console.log(report)
  if (usable === 0) {
    console.error('no timing artifacts; weights unchanged')
    setOutput('changed', 'false')
    return
  }
  if (args.out) writeFileSync(args.out, nextText)
  if (args.write && changed) writeFileSync(weightsPath, nextText)
  setOutput('changed', changed ? 'true' : 'false')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main()
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  }
}
