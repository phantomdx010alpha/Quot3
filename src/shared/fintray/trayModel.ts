// Phase 320 (M27-1): the SECOND tray icon's menu and the background-mode rule for FinTray. Pure (no Electron).
// "FinTray on" = a Gmail address is set AND the App Password is stored. While it is on, Quot3 keeps running in the background
// (the listener only runs while the app runs), and says so in plain words.
import type { FintrayStatus } from './channels'

export type FintrayTrayItemId = 'open' | 'checkNow' | 'pause' | 'away'
export interface FintrayTrayModel { tooltip: string; items: Array<{ id: FintrayTrayItemId; label: string }> }

export function fintrayTrayModel(s: Pick<FintrayStatus, 'state' | 'paused' | 'configured' | 'awayPending'>): FintrayTrayModel {
  const items: FintrayTrayModel['items'] = [{ id: 'open', label: 'Open FinTray' }]
  if (s.awayPending > 0) items.push({ id: 'away', label: 'Show what came in while I was away' })
  if (s.configured) {
    items.push({ id: 'checkNow', label: 'Check mail now' })
    items.push({ id: 'pause', label: s.paused ? 'Resume alerts' : 'Pause alerts' })
  }
  let tooltip = 'FinTray'
  if (!s.configured) tooltip = 'FinTray (not set up yet)'
  else if (s.paused) tooltip = 'FinTray (alerts paused)'
  else if (s.state === 'auth_failed') tooltip = 'FinTray (Gmail sign-in needs attention)'
  else if (s.state === 'reconnecting') tooltip = 'FinTray (reconnecting)'
  else if (s.state === 'idling') tooltip = 'FinTray (watching your mail)'
  return { tooltip, items }
}

export interface FintrayBackgroundInput { configured: boolean; startWithQuot3: boolean }
/** What FinTray forces on top of the owner's own background settings (it never switches anything OFF). */
export function fintrayBackgroundForce(i: FintrayBackgroundInput): { keepRunning: boolean; startWithWindows: boolean } {
  return { keepRunning: i.configured, startWithWindows: i.configured && i.startWithQuot3 }
}

/** Plain words for Settings: shown whenever FinTray is on, so nobody is surprised that closing the window keeps Quot3 running. */
export function fintrayBackgroundNotice(i: FintrayBackgroundInput & { storedKeepRunning: boolean }): string {
  if (!i.configured) return ''
  const base = 'FinTray is on, so Quot3 keeps running in the background when you close its window. Use Quit Quot3 in the tray menu to stop it.'
  return i.startWithQuot3 ? `${base} It also starts with Windows.` : base
}
