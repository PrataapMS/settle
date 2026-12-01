import { canonical } from './canonical'
import type { LogEntry } from './schema'

/**
 * SHA-256 of the UTF-8 text, as lowercase hex. Uses Web Crypto, which the browser, the Worker
 * and Node (tests, tools) all provide; hashing is deterministic, so `src/core` stays pure.
 */
export async function sha256Hex(text: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** A log entry's hash: sha256 of the canonical entry without `hash` (docs/04, Hash chain). */
export function entryHash(entry: Omit<LogEntry, 'hash'>): Promise<string> {
  return sha256Hex(canonical(entry))
}
