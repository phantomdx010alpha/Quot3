import { useEffect, useState } from 'react'
import { Button } from '../../components/ui'
import { bannerFor } from '@shared/fintray/uiModel'
import { runFintray } from '../../stores/fintrayActions'
import { useFintrayStore } from '../../stores/fintrayStore'
import { primaryKeys } from '@shared/shortcuts'

/** One bold line + a small grey detail: last OK, reconnecting, login rejected, not set up, paused. Words only (no server text, no addresses). */
export function StatusBanner(): React.JSX.Element {
  const status = useFintrayStore((s) => s.status)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(t)
  }, [])
  useEffect(() => { setNow(Date.now()) }, [status])
  const b = bannerFor(status, now)
  return (
    <div className={`ft-banner ft-banner--${b.tone}`} role="status" aria-live="polite">
      <span className="ft-banner__text">{b.text}</span>
      <span className="ft-banner__detail">{b.detail}</span>
      <span className="ft-spacer" />
      {b.action === 'checkNow' && <Button size="sm" onClick={() => void runFintray('fintray.checkNow')} shortcut={primaryKeys('fintray.checkNow')}>Check now</Button>}
      {b.action === 'resume' && <Button size="sm" onClick={() => void runFintray(status?.paused ? 'fintray.pause' : 'fintray.checkNow')}>{status?.paused ? 'Turn alerts on' : 'Check now'}</Button>}
      {b.action === 'settings' && <Button size="sm" onClick={() => void runFintray('fintray.settings')} shortcut={primaryKeys('fintray.settings')}>Open Settings</Button>}
    </div>
  )
}
