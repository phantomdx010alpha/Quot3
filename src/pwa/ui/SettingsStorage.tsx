import { useCallback, useEffect, useState, type ReactElement } from 'react'
import { computeBackupStatus, exportBackup, importBackup, type BackupStatus } from '../data/backup'
import { countRecords, type PhoneDb } from '../data/db'
import { getMeta } from '../data/metaRepo'
import { resetPhoneData } from '../data/resetData'
import { useSeatRights } from './useSeatRights'
import { getSetting } from '../data/settingsRepo'
import { isNativeApp } from '../native/platform'
import { blobToBase64, loadNativePorts } from '../native/ports'
import { formatBytes, readStorageHealthFor, requestPersistence, type StorageEnv, type StorageHealth } from '../platform/storage'
import { browserMarkerStore } from '../platform/clearedData'
import { browserInstallEnv } from '../platform/installPrompt'
import { APP_KEPT_LABEL, APP_KEPT_VALUE, APP_SIZE_LABEL, APP_STORAGE_WORDS, installedWord, markersWord, unsyncedLine, type ProtectionState } from '../platform/protectionState'
import { readProtection } from './protectionRead'
import { plainText } from './kit/plainWords'
import { PriceStorageNote } from './PriceSyncLines'
import { lastExportText, nextResetStep, type ResetStep } from './settingsModel'

export function browserDownload(blob: Blob, name: string): void {
  if (isNativeApp()) { // Phase 308: the app saves into the Documents folder through the native ports
    void blobToBase64(blob).then(async (base64) => (await loadNativePorts()).saveFile({ name, mime: blob.type, base64 }))
    return
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = name
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

const yn = (v: boolean | null): string => (v === null ? 'unknown' : v ? 'yes' : 'no')
const msg = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/** Settings > Storage and backup (Phase 185): persistence, usage, Export / Import, and "Reset phone data" behind TWO confirms. */
export function SettingsStorage(props: {
  /** Phase 195: true in the new layouts ("Last backup" instead of "Last export"). Absent = classic wording. */
  plain?: boolean
  db: PhoneDb; version: string; now?: () => Date
  storageEnv?: StorageEnv; download?: (blob: Blob, name: string) => void
  onChanged?: () => void
  /** Phase 292: only for "Last successful sync"; absent = shown as unknown. */
  engine?: { status(): Promise<{ push: { lastSuccessAt: string | null }; pull: { lastSuccessAt: string | null } }> } | null
}): ReactElement {
  const { db } = props
  const rights = useSeatRights()
  const canExport = rights.can('exportData')
  const [health, setHealth] = useState<StorageHealth | null>(null)
  // Phase 292: the same protection state the Dashboard banner uses.
  const [prot, setProt] = useState<{ state: ProtectionState; linked: boolean } | null>(null)
  const [status, setStatus] = useState<BackupStatus | null>(null)
  const [lastExport, setLastExport] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pendingImport, setPendingImport] = useState<File | null>(null)
  const [reset, setReset] = useState<ResetStep>('idle')
  const [busy, setBusy] = useState(false)
  const [noteTick, setNoteTick] = useState(0)
  const native = isNativeApp() // Phase 307: the app shows its own words and the database size, not the browser's
  const env = props.storageEnv ?? (typeof navigator !== 'undefined' ? (navigator as StorageEnv) : {})
  const nowDate = (): Date => (props.now ? props.now() : new Date())

  const refresh = useCallback(async (): Promise<void> => {
    try {
      setHealth(await readStorageHealthFor(env, db, native))
      if (props.plain) try { // [A] new layouts only: classic's Storage page DOM is pinned (classicParity)
        const inst = browserInstallEnv()
        const r = await readProtection(db, { env, installed: inst ? inst.isStandalone() : null, engine: props.engine ?? null, local: browserMarkerStore() })
        setProt({ state: r.state, linked: r.linked })
      } catch { setProt(null) }
      const meta = await getMeta(db)
      const days = await getSetting(db, 'backup.reminderDays')
      setLastExport(meta.last_export_at)
      setStatus(computeBackupStatus({ lastExportAt: meta.last_export_at, hasData: (await countRecords(db, 'bills')) > 0, now: nowDate(), reminderDays: days }))
    } catch (e) { setError(msg(e)) }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db])
  useEffect(() => { void refresh() }, [refresh])

  const doExport = async (): Promise<void> => {
    if (busy) return
    setBusy(true); setError(null); setNote(null)
    try {
      const f = await exportBackup(db, { appVersion: props.version, now: props.now })
      ;(props.download ?? browserDownload)(f.blob, f.fileName)
      setNote(`Backup saved to your downloads (${f.counts.bills ?? 0} bills, ${f.counts.parties ?? 0} customers${props.plain ? `, ${f.counts.price_rows ?? 0} Price List rows` : ''}).`)
      await refresh()
    } catch (e) { setError(msg(e)) } finally { setBusy(false) }
  }

  const doImport = async (): Promise<void> => {
    const file = pendingImport
    if (!file || busy) return
    setBusy(true); setError(null); setNote(null)
    try {
      const r = await importBackup(db, file, props.now)
      setNote(`Backup restored (${r.counts.bills ?? 0} bills, ${r.counts.parties ?? 0} customers${props.plain ? `, ${r.counts.price_rows ?? 0} Price List rows` : ''}).`)
      props.onChanged?.()
      setNoteTick((n) => n + 1)
      await refresh()
    } catch (e) { setError(msg(e)) } finally { setPendingImport(null); setBusy(false) }
  }

  const resetAction = async (action: 'start' | 'confirm' | 'cancel'): Promise<void> => {
    const { step, erase } = nextResetStep(reset, action)
    setReset(step)
    if (!erase) return
    setBusy(true); setError(null); setNote(null)
    try {
      await resetPhoneData(db)
      setNote('Phone data erased. Settings and the branch link were kept.')
      props.onChanged?.()
      await refresh()
    } catch (e) { setError(msg(e)) } finally { setBusy(false) }
  }

  const canWrite = db.canWrite()
  return (
    <section className="q3-set" aria-label="Storage and backup">
      <h2 className="q3-h2">Storage and backup</h2>
      {native ? (
        <>
          <div className="q3-row"><span>{APP_KEPT_LABEL}</span><span>{APP_KEPT_VALUE}</span></div>
          <div className="q3-row"><span>{APP_SIZE_LABEL}</span><span>{formatBytes(health?.usageBytes ?? null)}</span></div>
          <p className="q3-muted" data-testid="app-storage-words">{APP_STORAGE_WORDS}</p>
        </>
      ) : (
        <>
          <div className="q3-row"><span>Kept by the browser</span><span>{yn(health?.persisted ?? null)}</span></div>
          <div className="q3-row"><span>Used</span><span>{formatBytes(health?.usageBytes ?? null)} of {formatBytes(health?.quotaBytes ?? null)}</span></div>
        </>
      )}
      {prot ? (
        <>
          <div className="q3-row" data-testid="protect-installed"><span>Installed as an app</span><span>{installedWord(prot.state)}</span></div>
          <div className="q3-row" data-testid="protect-markers"><span>Loss checks</span><span>{markersWord(prot.state.markers)}</span></div>
          {prot.linked ? <div className="q3-row" data-testid="protect-lastsync"><span>Last successful sync</span><span>{prot.state.lastSyncAt ? lastExportText(prot.state.lastSyncAt, nowDate()) : 'unknown'}</span></div> : null}
          {unsyncedLine(prot.state, prot.linked) ? <p className="q3-note q3-note-warn" role="status" data-testid="protect-unsynced">{unsyncedLine(prot.state, prot.linked)}</p> : null}
        </>
      ) : null}
      <div className="q3-row"><span>{props.plain ? plainText('Last export') : 'Last export'}</span><span>{lastExportText(lastExport, nowDate())}</span></div>
      {props.plain ? <PriceStorageNote db={db} refreshKey={noteTick} /> : null}
      {!native && health?.persisted === false && health.persistApiAvailable ? (
        <button type="button" className="q3-btn" disabled={!canWrite} onClick={() => void requestPersistence(env).then(refresh)}>Ask the browser to keep my data</button>
      ) : null}
      {canExport && status && status.state !== 'ok' ? <p className="q3-note q3-note-warn" role="status">{status.state === 'never' ? 'This phone has bills but no backup file yet. Export one.' : `Your last backup is ${status.daysSince} days old. Export a new one.`}</p> : null}
      {canExport ? (
        <>
      <div className="q3-actions">
        <button type="button" className="q3-btn q3-btn-primary" disabled={busy} onClick={() => void doExport()}>Export backup</button>
        <label className="q3-btn">
          Import backup
          <input type="file" aria-label="Import backup file" accept="application/json,.json" hidden disabled={!canWrite || busy} onChange={(e) => { setPendingImport(e.target.files?.[0] ?? null); e.target.value = '' }} />
        </label>
      </div>
      {pendingImport ? (
        <div className="q3-confirm" role="alertdialog" aria-label="Replace phone data">
          <p>Replace everything on this phone with “{pendingImport.name}”? Bills and customers made since that backup are lost.</p>
          <div className="q3-actions">
            <button type="button" className="q3-btn q3-btn-primary" onClick={() => void doImport()}>Replace</button>
            <button type="button" className="q3-btn" onClick={() => setPendingImport(null)}>Cancel</button>
          </div>
        </div>
      ) : null}

      <h2 className="q3-h2">Reset phone data</h2>
      <p className="q3-muted">Erases the bills and customers on this phone only. Export a backup first.</p>
      {reset === 'idle' ? <button type="button" className="q3-btn" disabled={!canWrite || busy} onClick={() => void resetAction('start')}>Reset phone data</button> : null}
      {reset === 'first' ? (
        <div className="q3-confirm" role="alertdialog" aria-label="Reset phone data, first check">
          <p>Erase all bills and customers on this phone? Changes not yet sent to your other computers are lost.</p>
          <div className="q3-actions">
            <button type="button" className="q3-btn" onClick={() => void resetAction('confirm')}>Continue</button>
            <button type="button" className="q3-btn q3-btn-primary" onClick={() => void resetAction('cancel')}>Keep my data</button>
          </div>
        </div>
      ) : null}
      {reset === 'second' ? (
        <div className="q3-confirm" role="alertdialog" aria-label="Reset phone data, last check">
          <p>Last check: this cannot be undone.</p>
          <div className="q3-actions">
            <button type="button" className="q3-btn" onClick={() => void resetAction('confirm')}>Yes, erase now</button>
            <button type="button" className="q3-btn q3-btn-primary" onClick={() => void resetAction('cancel')}>Keep my data</button>
          </div>
        </div>
      ) : null}
        </>
      ) : <p className="q3-muted" role="note">Export, import and reset are switched off for this phone by your admin.</p>}
      {note ? <p className="q3-note" role="status">{note}</p> : null}
      {error ? <p className="q3-note q3-note-warn" role="alert">{error}</p> : null}
    </section>
  )
}
