// Shared words and helpers of the legacy stubs (M28-F3). Pure: no Electron, no Node-only import, never throws at import.
export const NOT_IN_EDITION = 'Not available in this edition'

/** A promise-returning call of a dropped feature: rejects with the plain words (callers already treat a failing AI / FinTray as "off"). */
export const rejectOff = <T = never>(): Promise<T> => Promise.reject(new Error(NOT_IN_EDITION))

/** The answer of a dropped IPC channel: the app's normal failure envelope (`{ ok: false, error: { code, message } }`) so the renderer bridge never hangs or breaks. */
export const notInEdition = (): { ok: false; error: { code: 'NOT_FOUND'; message: string } } => ({ ok: false, error: { code: 'NOT_FOUND', message: NOT_IN_EDITION } })

/** `{ channel: handler }` where every handler answers `notInEdition()` for any (even malformed) payload. */
export function offHandlers(channels: readonly string[]): Record<string, (raw: unknown) => Promise<unknown>> {
  const out: Record<string, (raw: unknown) => Promise<unknown>> = {}
  for (const ch of channels) out[ch] = async () => notInEdition()
  return out
}
