/**
 * Canonical JSON per RFC 8785 (docs/04, Canonical JSON): keys sorted by UTF-16 code units, no
 * whitespace, strings and numbers as `JSON.stringify` writes them, -0 as 0. Object members whose
 * value is `undefined` are skipped, as in JSON; anything else JSON can't represent throws.
 */
export function canonical(value: unknown): string {
  switch (typeof value) {
    case 'boolean':
    case 'string':
      return JSON.stringify(value)
    case 'number':
      if (!Number.isFinite(value)) throw new Error(`canonical: non-finite number ${value}`)
      return Object.is(value, -0) ? '0' : JSON.stringify(value)
    case 'object': {
      if (value === null) return 'null'
      if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
      const record = value as Record<string, unknown>
      const members = Object.keys(record)
        .sort()
        .filter((key) => record[key] !== undefined)
        .map((key) => `${JSON.stringify(key)}:${canonical(record[key])}`)
      return `{${members.join(',')}}`
    }
    default:
      throw new Error(`canonical: cannot represent ${typeof value}`)
  }
}
