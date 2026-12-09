import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readTimingDir } from './e2e-calibrate.mjs'
import {
  ciShardCount,
  fileWeight,
  loadWeights,
  nextWeights,
  parseTimingReport,
  registeredSpecs,
  selectRuns,
  serializeWeights,
  shardForecast,
  timingReportEnv,
  parsePassedDuration,
  parseRunLog,
  upperMedian,
  weightsPath,
} from './e2e-plan.mjs'

test('CI log lines map Playwright summaries back to the current spec file', () => {
  assert.equal(parsePassedDuration('23.7s'), 24)
  assert.equal(parsePassedDuration('1.4m'), 84)
  const log = [
    'e2e db=braian_e2e files=e2e/smoke.spec.ts',
    '  1 passed (23.7s)',
    'e2e db=braian_e2e files=e2e/drag.spec.ts',
    '  5 passed (1.4m)',
  ].join('\n')
  const observed = parseRunLog(log)
  assert.equal(observed.get('e2e/smoke.spec.ts'), 24)
  assert.equal(observed.get('e2e/drag.spec.ts'), 84)
})

test('upper median picks the middle or the slower central sample', () => {
  assert.equal(upperMedian([12]), 12)
  assert.equal(upperMedian([10, 14]), 14)
  assert.equal(upperMedian([10, 11, 100]), 11)
  assert.equal(upperMedian([4, 1, 3, 2]), 3)
})

test('a failed or multi-file report does not use the whole-run duration', () => {
  const failed = parseTimingReport(
    {
      stats: { duration: 60000, unexpected: 1, flaky: 0 },
      suites: [{ file: '/work/apps/web/e2e/smoke.spec.ts', specs: [] }],
    },
    'e2e__smoke.spec.ts.json',
  )
  assert.equal(failed.length, 1)
  assert.equal(failed[0].ok, false)
  assert.equal(failed[0].spec, 'e2e/smoke.spec.ts')
  assert.equal(failed[0].seconds, 60)

  const multi = parseTimingReport(
    {
      stats: { duration: 99999, unexpected: 0, flaky: 0 },
      suites: [
        {
          file: 'e2e/smoke.spec.ts',
          specs: [{ tests: [{ results: [{ duration: 1500, status: 'passed' }] }] }],
          suites: [],
        },
        {
          file: 'e2e/drag.spec.ts',
          specs: [{ tests: [{ results: [{ duration: 2500, status: 'passed' }] }] }],
          suites: [],
        },
      ],
    },
    'blob.json',
  )
  assert.deepEqual(
    multi.map((row) => [row.spec, row.seconds, row.ok]),
    [
      ['e2e/smoke.spec.ts', 2, true],
      ['e2e/drag.spec.ts', 3, true],
    ],
  )
})

test('filename fallback and a duplicate in one run keep the slower sample', () => {
  const nested = mkdtempSync(join(tmpdir(), 'e2e-timings-'))
  const shard = join(nested, 'e2e-timings-3')
  execFileSync('mkdir', ['-p', shard])
  writeFileSync(join(shard, 'e2e__smoke.spec.ts.json'), JSON.stringify({
    stats: { duration: 10500, unexpected: 0, flaky: 0 },
    suites: [],
  }))
  execFileSync('mkdir', ['-p', join(nested, 'e2e-timings-4')])
  writeFileSync(join(nested, 'e2e-timings-4', 'nope.json'), '{')
  writeFileSync(join(nested, 'e2e-timings-4', 'e2e__smoke.spec.ts.json'), JSON.stringify({
    stats: { duration: 20000, unexpected: 0, flaky: 0 },
    suites: [{ file: 'e2e/smoke.spec.ts' }],
  }))
  const observed = readTimingDir(nested)
  assert.equal(observed.get('e2e/smoke.spec.ts'), 20)
  assert.equal(observed.size, 1)
})

test('new weights keep an unmeasured spec and ignore specs that are not registered', () => {
  const specs = ['e2e/smoke.spec.ts', 'e2e/drag.spec.ts', 'e2e/layout.spec.ts']
  const previous = { 'e2e/smoke.spec.ts': 11, 'e2e/layout.spec.ts': 78, 'e2e/gone.spec.ts': 9 }
  const next = nextWeights(specs, previous, [
    new Map([
      ['e2e/smoke.spec.ts', 10],
      ['e2e/gone.spec.ts', 50],
    ]),
    new Map([
      ['e2e/smoke.spec.ts', 14],
      ['e2e/drag.spec.ts', 30],
    ]),
  ])
  assert.equal(next['e2e/smoke.spec.ts'], 14)
  assert.equal(next['e2e/drag.spec.ts'], 30)
  assert.equal(next['e2e/layout.spec.ts'], 78)
  assert.equal(next['e2e/gone.spec.ts'], undefined)
  assert.equal(
    serializeWeights(specs, next),
    `${JSON.stringify(
      {
        'e2e/smoke.spec.ts': 14,
        'e2e/drag.spec.ts': 30,
        'e2e/layout.spec.ts': 78,
      },
      null,
      2,
    )}\n`,
  )
})

test('selectRuns keeps the newest successful main pushes', () => {
  const runs = selectRuns(
    [
      { databaseId: 1, conclusion: 'success', status: 'completed', event: 'pull_request', headBranch: 'main', createdAt: '2026-12-03T00:00:00Z' },
      { databaseId: 2, conclusion: 'success', status: 'completed', event: 'push', headBranch: 'main', createdAt: '2026-12-01T00:00:00Z' },
      { databaseId: 3, conclusion: 'failure', status: 'completed', event: 'push', headBranch: 'main', createdAt: '2026-12-04T00:00:00Z' },
      { databaseId: 4, conclusion: 'success', status: 'completed', event: 'push', headBranch: 'topic', createdAt: '2026-12-05T00:00:00Z' },
      { databaseId: 5, conclusion: 'success', status: 'completed', event: 'push', headBranch: 'main', createdAt: '2026-12-02T00:00:00Z' },
    ],
    1,
  )
  assert.deepEqual(runs.map((run) => run.databaseId), [5])
})

test('timing reports are per spec file only', () => {
  assert.equal(timingReportEnv(['e2e/smoke.spec.ts', 'e2e/drag.spec.ts'], {}), null)
  assert.equal(timingReportEnv(['e2e/smoke.spec.ts'], { BRAIAN_E2E_TIMING: '0' }), null)
  const local = timingReportEnv(['e2e/smoke.spec.ts'], {})
  assert.equal(local.reporter, 'list,json')
  assert.match(local.file, /e2e__smoke\.spec\.ts\.json$/)
  const ci = timingReportEnv(['e2e/smoke.spec.ts'], { CI: 'true' })
  assert.equal(ci.reporter, 'dot,json')
  assert.equal(timingReportEnv(['../secrets.spec.ts'], {}), null)
})

test('checked-in weights match the registry and the packer still schedules every spec once', () => {
  const specs = registeredSpecs()
  const weights = loadWeights()
  assert.equal(readFileSync(weightsPath, 'utf8'), serializeWeights(specs, weights))
  for (const key of Object.keys(weights)) assert.ok(specs.includes(key), key)
  assert.equal(weights['e2e/restore-dialog.spec.ts'], undefined)
  assert.equal(weights['e2e/smoke.spec.ts'], 27)
  assert.equal(fileWeight('e2e/smoke.spec.ts', weights), 32)
  assert.ok(fileWeight('e2e/history-restore-inline.spec.ts', weights) > 4)
  const forecast = shardForecast(specs, weights, ciShardCount)
  assert.equal(forecast.totals.length, ciShardCount)
  const out = execFileSync('node', ['scripts/e2e.mjs'], {
    encoding: 'utf8',
    env: {
      ...process.env,
      DATABASE_URL: 'postgres://braian:braian@localhost:9/braian',
      BRAIAN_BIN: '/bin/true',
      BRAIAN_E2E_PLAN: '1',
      BRAIAN_E2E_SHARDS: '8',
    },
  })
  const lines = out.trim().split('\n').filter((line) => line.startsWith('e2e plan shard'))
  assert.equal(lines.length, 8)
  const files = lines.flatMap((line) => line.split('files=')[1].split(' '))
  assert.equal(new Set(files).size, files.length)
  assert.deepEqual([...files].sort(), [...specs].sort())
  const workflow = readFileSync('.github/workflows/ci.yml', 'utf8')
  assert.match(workflow, /shard: \[0, 1, 2, 3, 4, 5, 6, 7\]/)
  assert.match(workflow, /name: e2e-timings-\$\{\{ matrix\.shard \}\}/)
  assert.match(workflow, /apps\/web\/e2e-timings\//)
  const calibrate = readFileSync('.github/workflows/e2e-weights.yml', 'utf8')
  assert.match(calibrate, /workflow_dispatch:/)
  assert.match(calibrate, /cron: "17 6 \* \* 1"/)
  const publisher = readFileSync('scripts/e2e-weights-pr.sh', 'utf8')
  assert.match(publisher, /git push origin "HEAD:\$\{branch\}"/)
  assert.match(publisher, /refusing to publish weights on/)
  assert.match(publisher, /refusing to force-push/)
  assert.match(publisher, /createPullRequest/)
  assert.doesNotMatch(publisher, /git push[^#\n]*\bmain\b/)
})

test('calibrate from fixture directories updates an output file and leaves the repo weights', () => {
  const dir = mkdtempSync(join(tmpdir(), 'e2e-cal-'))
  const slow = join(dir, 'slow')
  const fast = join(dir, 'fast')
  execFileSync('mkdir', ['-p', slow, fast])
  const report = (seconds) =>
    JSON.stringify({
      stats: { duration: seconds * 1000 - 10, unexpected: 0, flaky: 0 },
      suites: [{ file: 'e2e/smoke.spec.ts', specs: [], suites: [] }],
    })
  writeFileSync(join(slow, 'e2e__smoke.spec.ts.json'), report(40))
  writeFileSync(join(fast, 'e2e__smoke.spec.ts.json'), report(10))
  const out = join(dir, 'weights.json')
  const body = join(dir, 'report.md')
  const before = readFileSync(weightsPath, 'utf8')
  const dragBefore = JSON.parse(before)['e2e/drag.spec.ts']
  const result = spawnSync(
    'node',
    ['scripts/e2e-calibrate.mjs', '--from', fast, '--from', slow, '--out', out, '--report', body],
    { encoding: 'utf8' },
  )
  assert.equal(result.status, 0, result.stderr)
  assert.equal(readFileSync(weightsPath, 'utf8'), before)
  const written = JSON.parse(readFileSync(out, 'utf8'))
  assert.equal(written['e2e/smoke.spec.ts'], 40)
  assert.equal(written['e2e/drag.spec.ts'], dragBefore)
  assert.match(readFileSync(body, 'utf8'), /before \d+–\d+s, after \d+–\d+s/)

  const empty = join(dir, 'empty')
  execFileSync('mkdir', ['-p', empty])
  const output = join(dir, 'output.txt')
  const unchanged = spawnSync(
    'node',
    ['scripts/e2e-calibrate.mjs', '--from', empty, '--out', join(dir, 'unused.json'), '--report', join(dir, 'empty.md')],
    { encoding: 'utf8', env: { ...process.env, GITHUB_OUTPUT: output } },
  )
  assert.equal(unchanged.status, 0, unchanged.stderr)
  assert.match(unchanged.stderr, /no timing artifacts/)
  assert.match(readFileSync(output, 'utf8'), /changed=false/)
  assert.equal(readFileSync(weightsPath, 'utf8'), before)

  const missing = spawnSync('node', ['scripts/e2e-calibrate.mjs'], { encoding: 'utf8' })
  assert.notEqual(missing.status, 0)
  const refused = spawnSync('bash', ['scripts/e2e-weights-pr.sh'], { encoding: 'utf8' })
  assert.notEqual(refused.status, 0)
  assert.match(refused.stderr, /missing weights report/)
})

test('calibrate report lists registered specs still on default weights', () => {
  const dir = mkdtempSync(join(tmpdir(), 'e2e-cal-default-'))
  const sample = join(dir, 'sample')
  execFileSync('mkdir', ['-p', sample])
  writeFileSync(
    join(sample, 'e2e__smoke.spec.ts.json'),
    JSON.stringify({
      stats: { duration: 11_000, unexpected: 0, flaky: 0 },
      suites: [{ file: 'e2e/smoke.spec.ts', specs: [], suites: [] }],
    }),
  )
  const saved = readFileSync(weightsPath, 'utf8')
  const partial = `${JSON.stringify({ 'e2e/smoke.spec.ts': 11 }, null, 2)}\n`
  writeFileSync(weightsPath, partial)
  try {
    const result = spawnSync(
      'node',
      ['scripts/e2e-calibrate.mjs', '--from', sample, '--report', join(dir, 'report.md')],
      { encoding: 'utf8' },
    )
    assert.equal(result.status, 0, result.stderr)
    assert.match(result.stdout, /### Default weight/)
    assert.match(result.stdout, /e2e\/drag\.spec\.ts/)
    assert.match(result.stdout, /4s per `test\(` call plus 5s reseed/)
  } finally {
    writeFileSync(weightsPath, saved)
  }
})
