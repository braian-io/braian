import { afterEach, describe, expect, it } from 'vitest'
import {
  agentListPollMs,
  agentRunPollMs,
  agentRunRetry,
  agentRunRetryDelay,
  isTransientAgentStatus,
  setAgentLiveConnected,
} from './agent-poll'

afterEach(() => {
  setAgentLiveConnected(true)
})

describe('agent polling pause', () => {
  it('polls the run list only while a run is working and the page is visible', () => {
    expect(agentListPollMs(undefined, false)).toBe(1000)
    expect(agentListPollMs([{ status: 'working' }, { status: 'done' }], false)).toBe(1000)
    expect(agentListPollMs([{ status: 'done' }, { status: 'failed' }], false)).toBe(false)
    expect(agentListPollMs([{ status: 'waiting' }], false)).toBe(false)
    expect(agentListPollMs([{ status: 'waiting' }], false, false)).toBe(5000)
    expect(agentListPollMs([{ status: 'working' }], true)).toBe(false)
  })

  it('stops pane polling when the run is idle, finished, or the page is hidden', () => {
    expect(agentRunPollMs('working', false)).toBe(400)
    expect(agentRunPollMs('waiting', false)).toBe(false)
    expect(agentRunPollMs('waiting', false, true)).toBe(false)
    expect(agentRunPollMs('waiting', false, false)).toBe(5000)
    expect(agentRunPollMs('done', false)).toBe(false)
    expect(agentRunPollMs('failed', false)).toBe(false)
    expect(agentRunPollMs('working', true)).toBe(false)
    expect(agentRunPollMs('waiting', true, false)).toBe(false)
  })
})

describe('agent run retry', () => {
  it('retries transient gateway failures up to three times', () => {
    expect(isTransientAgentStatus(502)).toBe(true)
    expect(isTransientAgentStatus(404)).toBe(false)
    expect(agentRunRetry(0, { status: 502 })).toBe(true)
    expect(agentRunRetry(2, { status: 503 })).toBe(true)
    expect(agentRunRetry(3, { status: 504 })).toBe(false)
    expect(agentRunRetry(0, { status: 404 })).toBe(false)
    expect(agentRunRetryDelay(0)).toBe(1000)
    expect(agentRunRetryDelay(1)).toBe(2000)
    expect(agentRunRetryDelay(3)).toBe(4000)
  })
})
