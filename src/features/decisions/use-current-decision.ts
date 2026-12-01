import { useLiveQuery } from 'dexie-react-hooks'
import { repository, useSettings } from '@/store'
import type { LoadedDecision } from '@/store/repo'

/** The open decision (live), null when none is open, undefined while it loads. */
export function useCurrentDecision(): LoadedDecision | null | undefined {
  const id = useSettings((s) => s.current_decision)
  return useLiveQuery(async () => (id ? repository.loadDecision(id) : null), [id])
}
