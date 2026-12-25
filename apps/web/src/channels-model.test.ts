import { describe, expect, it } from 'vitest'
import {
  channelIsPersisted,
  channelKeyFromName,
  channelStatusIsEmpty,
  draftFromChannel,
  emptyDraft,
  exceptionStatus,
  formatMissing,
  isStalePublication,
  objectChannelApplies,
  parseChannel,
  parseChannelList,
  parseFeedPage,
  parseMissing,
  parseObjectChannels,
  parseRules,
  parseStatusPage,
  rulesFromDraft,
} from './channels-model'

describe('channelKeyFromName', () => {
  it('turns a channel name into a machine key', () => {
    expect(channelKeyFromName('Webshop feed')).toBe('webshop_feed')
  })
})

describe('channelIsPersisted', () => {
  it('treats a draft key as unpublished until the server assigns an id', () => {
    expect(channelIsPersisted('')).toBe(false)
    expect(channelIsPersisted('   ')).toBe(false)
    expect(channelIsPersisted(emptyDraft().id)).toBe(false)
    expect(channelIsPersisted('c1')).toBe(true)
  })
})

describe('channelStatusIsEmpty', () => {
  it('is true only after a loaded status page with no objects', () => {
    expect(channelStatusIsEmpty(undefined)).toBe(false)
    expect(channelStatusIsEmpty(parseStatusPage({ published: 0, incomplete: 0, removed: 0, total: 0, objects: [] }))).toBe(true)
    expect(channelStatusIsEmpty(parseStatusPage({
      published: 1,
      incomplete: 0,
      removed: 0,
      total: 1,
      objects: [{ object_id: 'o1', key: 'SKU-1', status: 'published', stale: false, missing: [], published_seq: 1 }],
    }))).toBe(false)
  })
})

describe('parseChannel', () => {
  it('reads the list payload from GET /v1/channels', () => {
    const listed = parseChannelList({
      channels: [{
        id: 'c1',
        key: 'webshop',
        name: 'Webshop',
        assortment_id: 'a1',
        languages: ['en'],
        fields: ['sku', 'name'],
        rules: [{ attribute: 'name' }],
        mode: 'auto',
      }],
    })
    expect(listed).toHaveLength(1)
    expect(listed[0]?.key).toBe('webshop')
    expect(listed[0]?.fields).toEqual(['sku', 'name'])
    expect(listed[0]?.mode).toBe('auto')
  })

  it('rejects a channel without an assortment', () => {
    expect(parseChannel({ id: 'c1', key: 'webshop', name: 'Webshop' })).toBeNull()
  })
})

describe('parseRules', () => {
  it('reads required attributes and minimum link counts', () => {
    expect(parseRules(['sku', { attribute: 'name' }, { link_type: 'contains', min: 2 }])).toEqual([
      { kind: 'attribute', attribute: 'sku' },
      { kind: 'attribute', attribute: 'name' },
      { kind: 'links', linkType: 'contains', min: 2 },
    ])
  })
})

describe('rulesFromDraft', () => {
  it('writes the same rule shapes the API stores', () => {
    const draft = emptyDraft()
    draft.requiredAttributes = ['name']
    draft.minLinks = [{ linkType: 'contains', min: 1 }]
    expect(rulesFromDraft(draft)).toEqual([
      { attribute: 'name' },
      { link_type: 'contains', min: 1 },
    ])
  })
})

describe('parseStatusPage', () => {
  it('keeps real published, incomplete, and removed counts', () => {
    const page = parseStatusPage({
      published: 2,
      incomplete: 1,
      removed: 3,
      total: 6,
      objects: [{
        object_id: 'o1',
        key: 'SKU-1',
        status: 'incomplete',
        stale: true,
        missing: [{ attribute: 'name', language: 'en' }],
        published_seq: 9,
      }],
    })
    expect(page.published).toBe(2)
    expect(page.incomplete).toBe(1)
    expect(page.removed).toBe(3)
    expect(page.objects[0]?.missing[0]).toEqual({ attribute: 'name', language: 'en' })
    expect(page.objects[0]?.stale).toBe(true)
  })

  it('does not flag a never-published incomplete object as stale', () => {
    const page = parseStatusPage({
      published: 0,
      incomplete: 1,
      removed: 0,
      total: 1,
      objects: [{
        object_id: 'o1',
        key: 'SKU-1',
        status: 'incomplete',
        stale: true,
        missing: [{ attribute: 'name', language: 'en' }],
        published_seq: null,
      }],
    })
    expect(page.objects[0]?.stale).toBe(false)
  })
})

describe('object channels', () => {
  it('hides a catalog channel that has never applied to the object', () => {
    const rows = parseObjectChannels({
      channels: [{
        channel_id: 'c1',
        key: 'webshop',
        name: 'Webshop',
        status: 'incomplete',
        stale: true,
        missing: [],
        published_seq: null,
      }],
    })
    expect(objectChannelApplies(rows[0]!)).toBe(false)
  })

  it('keeps an incomplete object that lists missing fields', () => {
    const rows = parseObjectChannels({
      channels: [{
        channel_id: 'c1',
        key: 'webshop',
        name: 'Webshop',
        status: 'incomplete',
        stale: true,
        missing: [{ attribute: 'name', language: 'sv' }],
        published_seq: null,
      }],
    })
    expect(objectChannelApplies(rows[0]!)).toBe(true)
    expect(rows[0]?.stale).toBe(false)
  })
})

describe('status labels', () => {
  it('marks only incomplete, stale, and removed as exceptions', () => {
    expect(exceptionStatus('published', false)).toBeNull()
    expect(exceptionStatus('incomplete', false)).toBe('incomplete')
    expect(exceptionStatus('incomplete', true)).toBe('stale')
    expect(exceptionStatus('removed', false)).toBe('removed')
  })

  it('formats missing attributes per language and link counts', () => {
    expect(formatMissing({ attribute: 'name', language: 'en' })).toBe('name en')
    expect(formatMissing({ linkType: 'contains', have: 0, min: 2 })).toBe('contains 0/2')
  })
})

describe('parseFeedPage', () => {
  it('reads feed items and keeps payload JSON', () => {
    const feed = parseFeedPage({
      channel: 'webshop',
      items: [{
        object_id: 'o1',
        key: 'SKU-1',
        status: 'published',
        stale: false,
        missing: [],
        published_seq: 4,
        payload: { sku: 'SKU-1' },
      }],
    })
    expect(feed.channel).toBe('webshop')
    expect(feed.items[0]?.payload).toEqual({ sku: 'SKU-1' })
  })
})

describe('draftFromChannel', () => {
  it('splits stored rules into required attributes and min links', () => {
    const channel = parseChannel({
      id: 'c1',
      key: 'webshop',
      name: 'Webshop',
      assortment_id: 'a1',
      languages: ['en', 'sv'],
      fields: ['name'],
      rules: [{ attribute: 'name' }, { link_type: 'contains', min: 1 }],
      mode: 'manual',
    })
    expect(draftFromChannel(channel!)).toMatchObject({
      requiredAttributes: ['name'],
      minLinks: [{ linkType: 'contains', min: 1 }],
      mode: 'manual',
    })
  })
})

describe('parseMissing', () => {
  it('ignores empty missing rows', () => {
    expect(parseMissing([{}, { attribute: 'sku' }])).toEqual([{ attribute: 'sku' }])
  })
})

describe('isStalePublication', () => {
  it('requires a previous publication sequence', () => {
    expect(isStalePublication('incomplete', 4, true)).toBe(true)
    expect(isStalePublication('incomplete', null, true)).toBe(false)
    expect(isStalePublication('published', 4, true)).toBe(false)
  })
})
