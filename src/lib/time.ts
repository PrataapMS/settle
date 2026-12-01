const pad = (n: number) => String(Math.abs(n)).padStart(2, '0')

/** Local time as ISO 8601 with its offset, e.g. "2026-10-30T10:12:00+05:30" (docs/06, `at`). */
export function localIso(date = new Date()): string {
  const offset = -date.getTimezoneOffset()
  const sign = offset >= 0 ? '+' : '-'
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}` +
    `${sign}${pad(Math.trunc(offset / 60))}:${pad(offset % 60)}`
  )
}
