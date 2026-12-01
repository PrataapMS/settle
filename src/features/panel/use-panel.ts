import { useEffect, useMemo, useRef } from 'react'
import { useView } from '@/app/view-store'
import { versionViews, type VersionView } from '@/core/view'
import type { LoadedDecision } from '@/store/repo'
import { useSettings } from '@/store'

export interface PanelData {
  views: VersionView[]
  /** The version on show (selected, or the latest). */
  view: VersionView
  latest: VersionView
  isLatest: boolean
}

/** Every version's view for the open decision, and the one the panel shows. */
export function usePanel(decision: LoadedDecision): PanelData {
  const { log, state } = decision
  // The latest version shows the current state: grades and dismissals update it in place.
  const views = useMemo(() => {
    const all = versionViews(log)
    const last = all.at(-1)!
    return [...all.slice(0, -1), { ...last, state }]
  }, [log, state])
  const selectedV = useView((s) => s.selectedV)
  const selectVersion = useView((s) => s.selectVersion)
  const followLatest = useSettings((s) => s.follow_latest)
  const latest = views.at(-1)!
  const lastSeen = useRef(latest.v)

  // A new version arrived: follow it, or stay on the version that was showing.
  useEffect(() => {
    if (latest.v === lastSeen.current) return
    if (!followLatest && selectedV === null) selectVersion(lastSeen.current)
    if (followLatest) selectVersion(null)
    lastSeen.current = latest.v
  }, [latest.v, followLatest, selectedV, selectVersion])

  const view = (selectedV !== null && views[selectedV - 1]) || latest
  return { views, view, latest, isLatest: view.v === latest.v }
}
