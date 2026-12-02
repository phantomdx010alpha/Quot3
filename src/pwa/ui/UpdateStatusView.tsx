import { useSyncExternalStore, type ReactElement } from 'react'
import { UPDATE_WORDS, getUpdateActions, getUpdateStatus, showsUpdateStatus, subscribeUpdateStatus, updateStatusLine } from '../platform/updateStatus'

/** Phase 311: the update status line, the "Check for updates" button and, when a newer APK is needed, the button that opens its address in the browser.
 *  Plain `q3-*` classes only. Renders NOTHING in a browser (the PWA): only the Android app's updater ever writes the status. Imports nothing native. */
export function UpdateStatusView(): ReactElement | null {
  const status = useSyncExternalStore(subscribeUpdateStatus, getUpdateStatus, getUpdateStatus)
  const actions = getUpdateActions()
  if (!showsUpdateStatus(status)) return null
  const busy = status.state === 'checking'
  return (
    <section className="q3-set" aria-label="App updates" data-testid="update-status">
      <p className="q3-note" role="status" data-testid="update-status-line">{updateStatusLine(status)}</p>
      <div className="q3-actions">
        {actions ? <button type="button" className="q3-btn" disabled={busy} onClick={() => actions.check()}>{UPDATE_WORDS.checkButton}</button> : null}
        {actions && status.state === 'need-native' && status.apkUrl ? (
          <button type="button" className="q3-btn q3-btn-primary" onClick={() => actions.openApk(status.apkUrl!)}>{UPDATE_WORDS.openApk}</button>
        ) : null}
      </div>
    </section>
  )
}
