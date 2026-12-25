import { useEffect, useState } from 'react'
import { formatTimestamp } from './format'

/** Format after mount so SSR (often UTC) cannot stick as the visible agent time. */
export function LocalTimestamp({ value, testId }: { value: string; testId?: string }) {
  const [text, setText] = useState('')
  useEffect(() => {
    setText(formatTimestamp(value))
  }, [value])
  return (
    <time dateTime={value} data-testid={testId} suppressHydrationWarning>
      {text}
    </time>
  )
}
