import { useEffect } from 'react'
import { registerCommandRunner } from './command-registry'
import { requestOpenActivityView } from './activity-runs'

export function ActivityHost() {
  useEffect(() => {
    return registerCommandRunner('activity:open', () => requestOpenActivityView())
  }, [])
  return null
}
