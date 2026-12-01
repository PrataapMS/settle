import { useSyncExternalStore } from 'react'

const everySecond = (onTick: () => void) => {
  const timer = setInterval(onTick, 1000)
  return () => clearInterval(timer)
}
const never = () => () => {}

/** Whole seconds until `untilMs` (0 once passed, or when null), re-rendering each second. */
export function useCountdown(untilMs: number | null): number {
  return useSyncExternalStore(untilMs === null ? never : everySecond, () =>
    untilMs === null ? 0 : Math.max(0, Math.ceil((untilMs - Date.now()) / 1000)),
  )
}
