import { ROUTES, currentPath } from '@shared/routes'
import type { ActionId } from '@shared/shortcuts'
import { filterToInput, stepRange, todayFilter } from '@shared/fintray/uiModel'
import { useRouter } from '../router/routerStore'
import { fintrayApi, useFintrayStore } from './fintrayStore'

export type FintrayActionId = Extract<ActionId, 'fintray.today' | 'fintray.history' | 'fintray.search' | 'fintray.checkNow' | 'fintray.pause' | 'fintray.export' | 'fintray.prevDay' | 'fintray.nextDay' | 'fintray.testAlert' | 'fintray.settings' | 'fintray.insights' | 'fintray.import'>

const say = (t: string): void => useFintrayStore.getState().setNotice(t)

/** Run a page port; from another page, open History first and run it once that page has mounted (same pattern as `viaHistory`). */
function viaHistory(pick: () => (() => void) | null): void {
  const port = pick()
  if (port) { port(); return }
  useRouter.getState().navigate(ROUTES.fintrayHistory)
  setTimeout(() => { pick()?.() }, 0)
}

/** The ONE behaviour map for every FinTray command: the key listener, the palette and the buttons all call this (rule 4.7). */
export async function runFintray(id: FintrayActionId, now: number = Date.now()): Promise<void> {
  const nav = useRouter.getState().navigate
  const st = useFintrayStore.getState()
  const api = fintrayApi()
  switch (id) {
    case 'fintray.today': nav(ROUTES.fintray); return
    case 'fintray.history': nav(ROUTES.fintrayHistory); return
    case 'fintray.settings': nav(ROUTES.fintraySettings); return
    case 'fintray.insights': nav(ROUTES.fintrayInsights); return
    case 'fintray.import': nav(ROUTES.fintrayImport); return
    case 'fintray.search': viaHistory(() => useFintrayStore.getState().ports.focusSearch); return
    case 'fintray.prevDay':
    case 'fintray.nextDay': {
      const delta = id === 'fintray.prevDay' ? -1 : 1
      const port = st.ports.step
      if (port && currentPath(useRouter.getState().nav) === ROUTES.fintrayHistory) { port(delta); return }
      // From Today: History opens on the neighbouring day.
      useFintrayStore.setState({ pendingFilter: stepRange(todayFilter(now), delta, now) })
      nav(ROUTES.fintrayHistory)
      return
    }
    case 'fintray.checkNow': {
      if (!api) return
      say('Checking mail…')
      const r = await api.mailCheckNow(undefined)
      if (r.ok) { useFintrayStore.setState({ status: r.data, rev: useFintrayStore.getState().rev + 1 }); say('') } else say(r.error.message)
      return
    }
    case 'fintray.pause': {
      if (!api) return
      const paused = useFintrayStore.getState().status?.paused === true
      const r = await api.mailPause({ paused: !paused })
      if (r.ok) { useFintrayStore.setState({ status: r.data }); say(r.data.paused ? 'Alerts paused' : 'Alerts on') } else say(r.error.message)
      return
    }
    case 'fintray.export': {
      if (!api) return
      const r = await api.exportCsv(filterToInput(st.currentFilter))
      if (!r.ok) say(r.error.message)
      else say(r.data.path ? 'Saved the list as a CSV file' : 'Export cancelled')
      return
    }
    case 'fintray.testAlert': {
      if (!api) return
      const r = await api.alertTest(undefined)
      say(r.ok ? 'Test alert sent' : r.error.message)
      return
    }
  }
}

export const FINTRAY_ACTION_IDS: readonly FintrayActionId[] = ['fintray.today', 'fintray.history', 'fintray.search', 'fintray.checkNow', 'fintray.pause', 'fintray.export', 'fintray.prevDay', 'fintray.nextDay', 'fintray.testAlert', 'fintray.settings', 'fintray.insights', 'fintray.import']
