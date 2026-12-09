import { saveWords } from '@shared/fintray/settingsModel'
import { fintrayApi, useFintrayStore } from './fintrayStore'

/** Phase 322: the calls the Settings, wizard, Insights and Import screens make. Every one answers in plain words; none throws; none returns a secret. */
export interface Done { ok: boolean; message: string }
const NO_BRIDGE: Done = { ok: false, message: 'FinTray is not available in this window.' }

export async function saveSettings(patch: Record<string, unknown>): Promise<Done> {
  const a = fintrayApi()
  if (!a) return NO_BRIDGE
  try {
    const r = await a.settingsSet(patch)
    if (!r.ok) return { ok: false, message: r.error.message }
    useFintrayStore.setState({ settings: r.data.settings })
    void useFintrayStore.getState().loadStatus()
    return { ok: r.data.errors.length === 0, message: saveWords(r.data.errors) + (r.data.errors.length > 1 ? ' ' + r.data.errors.join(' ') : '') }
  } catch { return { ok: false, message: 'Could not save. Try again.' } }
}

export async function storePassword(password: string): Promise<Done> {
  const a = fintrayApi()
  if (!a) return NO_BRIDGE
  const pw = password.replace(/\s+/g, '')
  if (pw.length < 8) return { ok: false, message: 'An App Password is 16 letters. Check what you typed.' }
  try {
    const r = await a.secretSet({ password: pw })
    return r.ok ? { ok: true, message: 'Password stored on this computer.' } : { ok: false, message: r.error.message }
  } catch { return { ok: false, message: 'Could not store the password.' } }
}

export async function hasPassword(): Promise<boolean> {
  const a = fintrayApi()
  if (!a) return false
  try { const r = await a.secretHas(undefined); return r.ok && r.data.has } catch { return false }
}

export async function clearPassword(): Promise<Done> {
  const a = fintrayApi()
  if (!a) return NO_BRIDGE
  try { const r = await a.secretClear(undefined); return r.ok ? { ok: true, message: 'Password removed. Mail reading has stopped.' } : { ok: false, message: r.error.message } } catch { return { ok: false, message: 'Could not remove the password.' } }
}

export async function testLogin(): Promise<{ ok: boolean; step?: 'connect' | 'login' | 'folder'; message: string }> {
  const a = fintrayApi()
  if (!a) return NO_BRIDGE
  try {
    const r = await a.mailTest(undefined)
    return r.ok ? r.data : { ok: false, message: r.error.message }
  } catch { return { ok: false, message: 'The test could not run.' } }
}

export async function runScan(kind: 'backfill' | 'rescan', since: string): Promise<Done> {
  const a = fintrayApi()
  if (!a) return NO_BRIDGE
  try {
    const r = await (kind === 'backfill' ? a.backfillRun({ since }) : a.backfillRescan({ since }))
    if (!r.ok) return { ok: false, message: r.error.message }
    useFintrayStore.setState((s) => ({ rev: s.rev + 1 }))
    void useFintrayStore.getState().loadFacets()
    return { ok: true, message: `Read ${r.data.processed} of ${r.data.total} mails.` }
  } catch { return { ok: false, message: 'The scan could not finish. Try again.' } }
}

export async function runBackup(): Promise<Done> {
  const a = fintrayApi()
  if (!a) return NO_BRIDGE
  try { const r = await a.backupRun(undefined); return r.ok ? { ok: true, message: 'Backup made.' } : { ok: false, message: r.error.message } } catch { return { ok: false, message: 'The backup could not be made.' } }
}

/** Phase 323: what `fintray:sync:get` says, or null. */
export async function readSharing(): Promise<unknown> {
  const a = fintrayApi()
  if (!a) return null
  try { const r = await a.syncGet(undefined); return r.ok ? r.data : null } catch { return null }
}

export async function setSharing(share: boolean): Promise<Done> {
  const a = fintrayApi()
  if (!a) return NO_BRIDGE
  try {
    const r = await a.syncSet({ share })
    void useFintrayStore.getState().loadSettings()
    return r.ok ? { ok: true, message: share ? 'Sharing is on.' : 'Sharing is off.' } : { ok: false, message: r.error.message }
  } catch { return { ok: false, message: 'Could not change sharing. Try again.' } }
}
