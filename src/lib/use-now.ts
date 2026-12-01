import { useSyncExternalStore } from 'react'

const MINUTE = 60_000
const everyMinute = (onTick: () => void) => {
  const timer = setInterval(onTick, MINUTE)
  return () => clearInterval(timer)
}
// Rounded to the minute so the snapshot stays stable between ticks.
const nowToMinute = () => Math.floor(Date.now() / MINUTE) * MINUTE

/** The current time (epoch ms, to the minute), re-rendering each minute. */
export function useNow(): number {
  return useSyncExternalStore(everyMinute, nowToMinute)
}
