/**
 * Rounds half away from zero to `places` decimals (docs/04, Numbers). Never returns -0, so
 * results compare and serialise like the reference engine's.
 */
export function round(x: number, places: number): number
export function round(x: number | null, places: number): number | null
export function round(x: number | null, places: number): number | null {
  if (x === null) return null
  const f = 10 ** places
  const r = (Math.sign(x) * Math.floor(Math.abs(x) * f + 0.5)) / f
  return r === 0 ? 0 : r
}
