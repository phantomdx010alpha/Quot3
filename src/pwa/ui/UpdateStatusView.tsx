import { useState, useSyncExternalStore, type ReactElement } from 'react'
import { UPDATE_WORDS, getUpdateActions, getUpdateStatus, showsUpdateStatus, subscribeUpdateStatus, updateStatusLine } from '../platform/updateStatus'

/** Phase 311: the update status line, the "Check for updates" button and, when a newer APK is needed, the button that opens its address in the browser.
 *  Plain `q3-*` classes only. Renders NOTHING in a browser (the PWA): only the Android app's updater ever writes the status. Imports nothing native. */
export function UpdateStatusView(): ReactElement | null {
  const status = useSyncExternalStore(subscribeUpdateStatus, getUpdateStatus, getUpdateStatus)
  const actions = getUpdateActions()
  // Phase 316: the two download switches (the app only: `getApkPrefs` exists only when the downloader runs). Read once, then kept in step with what is saved.
  const [prefs, setPrefs] = useState(() => actions?.getApkPrefs?.() ?? null)
  if (!showsUpdateStatus(status)) return null
  const busy = status.state === 'checking'
  return (
    <section className="q3-set" aria-label="App updates" data-testid="update-status">
      <p className="q3-note" role="status" data-testid="update-status-line">{updateStatusLine(status)}</p>
      <div className="q3-actions">
        {actions ? <button type="button" className="q3-btn" disabled={busy} onClick={() => actions.check()}>{UPDATE_WORDS.checkButton}</button> : null}
        {actions?.installApk && status.apkReady ? (
          <button type="button" className="q3-btn q3-btn-primary" onClick={() => actions.installApk!()}>{UPDATE_WORDS.installButton}</button>
        ) : null}
        {actions && status.state === 'need-native' && status.apkUrl && !status.apkReady ? (
          <button type="button" className="q3-btn q3-btn-primary" onClick={() => actions.openApk(status.apkUrl!)}>{UPDATE_WORDS.openApk}</button>
        ) : null}
      </div>
      {actions?.setApkPrefs && prefs ? (
        <div className="q3-actions">
          <label className="q3-note"><input type="checkbox" checked={prefs.autoDownload} onChange={(e) => { const v = e.target.checked; actions.setApkPrefs!({ autoDownload: v }); setPrefs({ ...prefs, autoDownload: v }) }} /> {UPDATE_WORDS.autoSwitch}</label>
          <label className="q3-note"><input type="checkbox" checked={prefs.useMobileData} disabled={!prefs.autoDownload} onChange={(e) => { const v = e.target.checked; actions.setApkPrefs!({ useMobileData: v }); setPrefs({ ...prefs, useMobileData: v }) }} /> {UPDATE_WORDS.mobileDataSwitch}</label>
        </div>
      ) : null}
    </section>
  )
}
