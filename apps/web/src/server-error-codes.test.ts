import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { en } from './messages/en'
import { sv } from './messages/sv'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')

function rustFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    const stat = statSync(path)
    if (stat.isDirectory()) {
      if (name === 'target') continue
      rustFiles(path, out)
    } else if (name.endsWith('.rs')) {
      out.push(path)
    }
  }
  return out
}

function snake(name: string): string {
  return name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase()
}

function collectCodes(): Set<string> {
  const codes = new Set<string>()
  const files = ['api', 'rules', 'model', 'store', 'server'].flatMap((crate) =>
    rustFiles(join(root, 'crates', crate)),
  )
  for (const file of files) {
    const text = readFileSync(file, 'utf8')
    if (file.endsWith('crates/model/src/error.rs')) {
      const block = text.match(/pub enum ErrorCode \{([\s\S]*?)\n\}/)
      if (block) {
        for (const line of block[1].split('\n')) {
          const hit = line.match(/^\s+([A-Z][A-Za-z0-9]+),?\s*$/)
          if (hit) codes.add(snake(hit[1]))
        }
      }
    }
    for (const match of text.matchAll(/Problem::(?:new|occupied)\(\s*(?:StatusCode::[A-Z_]+,\s*)?"([a-z][a-z0-9_]*)"/g)) {
      codes.add(match[1])
    }
    for (const match of text.matchAll(/Problem::new\(\s*StatusCode::[A-Z_]+,\s*"([a-z][a-z0-9_]*)"/g)) {
      codes.add(match[1])
    }
    for (const match of text.matchAll(/"code"\s*:\s*"([a-z][a-z0-9_]*)"/g)) {
      codes.add(match[1])
    }
    for (const match of text.matchAll(/\berr\(\s*"([a-z][a-z0-9_]*)"/g)) {
      codes.add(match[1])
    }
    for (const match of text.matchAll(/failed_row(?:_with_params)?\([^;]*?"([a-z][a-z0-9_]*)"/g)) {
      codes.add(match[1])
    }
    for (const match of text.matchAll(/invalid_filter\(\s*"([a-z][a-z0-9_]*)"/g)) {
      codes.add(match[1])
    }
  }
  codes.add('unauthorized')
  const short = new Set([
    'agent', 'assortment', 'columns', 'commit', 'conflict', 'corrupt', 'deleted',
    'document', 'draft', 'duplicate', 'export', 'forbidden', 'frecency', 'import',
    'internal', 'locked', 'model', 'path', 'revision', 'saving', 'search', 'stale',
    'type', 'unauthorized', 'undo', 'version', 'view', 'workspace',
  ])
  return new Set([...codes].filter((code) => code.includes('_') || short.has(code)))
}

describe('server error translations', () => {
  it('has English and Swedish text for every known server error code', () => {
    const codes = [...collectCodes()].sort()
    expect(codes.length).toBeGreaterThan(40)
    const missingEn = codes.filter((code) => !(code in en.serverErrors))
    const missingSv = codes.filter((code) => !(code in sv.serverErrors))
    expect(missingEn, `missing English: ${missingEn.join(', ')}`).toEqual([])
    expect(missingSv, `missing Swedish: ${missingSv.join(', ')}`).toEqual([])
  })
})
