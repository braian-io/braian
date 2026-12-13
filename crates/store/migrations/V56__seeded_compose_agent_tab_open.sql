-- PR #501 seeded canonical type-workspace compose runs with tab_open = false so
-- login would not async-create Agent views. That left demo.braian.io with zero
-- Agent tabs when personal layouts omit the seeded view. Re-open those three
-- compose tabs once; user tab closes set tab_open false afterward and stay closed.

UPDATE agent_runs
SET tab_open = true,
    updated_at = now()
WHERE id IN (
    '018f2000-0000-7000-8000-00000000030c',
    '018f2000-0000-7000-8000-00000000050c',
    '018f2000-0000-7000-8000-00000000070c'
)
  AND tab_open = false
  AND hidden = false
  AND mode = 'foreground'
  AND session_kind = 'own'
  AND title = 'Agent';