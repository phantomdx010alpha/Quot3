import { create } from 'zustand'
import type { Quot3Bridge } from '@shared/ipc'
import type { FintrayStatus } from '@shared/fintray/channels'
import type { FintraySettings } from '@shared/fintray/settings'
import { shouldAutoOpenWizard } from '@shared/fintray/settingsModel'
import { EMPTY_FILTER, type UiFilter } from '@shared/fintray/uiModel'

type Api = Quot3Bridge['fintray']
type Win = { quot3?: { fintray?: Api; on?: Quot3Bridge['on'] } }
export const fintrayApi = (): Api | undefined => (window as unknown as Win).quot3?.fintray
const bridge = (): Win['quot3'] => (window as unknown as Win).quot3

export interface Facets { accounts: string[]; kinds: string[]; categories: string[]; total: number }

/** Phase 321 (M27): FinTray UI state shared by the shell, the pages and the palette actions. The transaction rows themselves live in the page (never in a global list). */
export interface FintrayUi {
  status: FintrayStatus | null
  facets: Facets | null
  /** Bumped when new data arrived (a new transaction, an away run): lists reload and merge. */
  rev: number
  /** One short line shown in the header for a few seconds ("Exported", "Nothing to check"). */
  notice: string
  /** The filter the page on screen is showing; Export and the palette read it. */
  currentFilter: UiFilter
  /** A filter another page wants History to open with (previous / next day from Today). Consumed once. */
  pendingFilter: UiFilter | null
  ports: { focusSearch: (() => void) | null; step: ((delta: number) => void) | null }
  /** Phase 322: the saved settings (no secrets), the first-run wizard state. The wizard closes for the session once the owner leaves it. */
  settings: FintraySettings | null
  wizardOpen: boolean
  wizardClosed: boolean
  loadSettings: () => Promise<void>
  openWizard: () => void
  closeWizard: () => void
  loadStatus: () => Promise<void>
  loadFacets: () => Promise<void>
  setNotice: (text: string) => void
}

let noticeTimer: ReturnType<typeof setTimeout> | undefined

export const useFintrayStore = create<FintrayUi>((set) => ({
  status: null,
  facets: null,
  rev: 0,
  notice: '',
  currentFilter: EMPTY_FILTER,
  pendingFilter: null,
  ports: { focusSearch: null, step: null },
  settings: null,
  wizardOpen: false,
  wizardClosed: false,
  loadSettings: async () => {
    const a = fintrayApi()
    if (!a) return
    try {
      const r = await a.settingsGet(undefined)
      if (r.ok) set((s) => ({ settings: r.data, wizardOpen: s.wizardOpen || shouldAutoOpenWizard(s.status, r.data, s.wizardClosed) }))
    } catch { /* the pages keep the last settings */ }
  },
  openWizard: () => set({ wizardOpen: true }),
  closeWizard: () => set({ wizardOpen: false, wizardClosed: true }),
  loadStatus: async () => {
    const a = fintrayApi()
    if (!a) return
    try { const r = await a.mailStatus(undefined); if (r.ok) set({ status: r.data }) } catch { /* the banner keeps its last value */ }
  },
  loadFacets: async () => {
    const a = fintrayApi()
    if (!a) return
    try { const r = await a.txnFacets(undefined); if (r.ok) set({ facets: r.data }) } catch { /* empty states fall back to "nothing here yet" */ }
  },
  setNotice: (text) => {
    set({ notice: text })
    if (noticeTimer) clearTimeout(noticeTimer)
    if (text) noticeTimer = setTimeout(() => set({ notice: '' }), 4000)
  }
}))

/** Listen to the main-process events while the FinTray shell is mounted; returns the unsubscribe. */
export function subscribeFintrayEvents(onOpen: (target: 'today' | 'history') => void): () => void {
  const b = bridge()
  if (!b?.on) return () => undefined
  const offs = [
    b.on('fintray:status', (p) => { if (p && typeof p === 'object') useFintrayStore.setState({ status: p as FintrayStatus }) }),
    b.on('fintray:txn-new', (p) => {
      useFintrayStore.setState((s) => ({ rev: s.rev + 1 }))
      void useFintrayStore.getState().loadFacets()
      if (p && typeof p === 'object' && (p as { open?: boolean }).open === true) onOpen('today')
    }),
    b.on('fintray:away', (p) => {
      useFintrayStore.setState((s) => ({ rev: s.rev + 1 }))
      void useFintrayStore.getState().loadStatus()
      const o = p && typeof p === 'object' ? (p as { open?: unknown }) : {}
      if (o.open === 'today') onOpen('today')
      else if (o.open === true) onOpen('history')
    })
  ]
  return () => offs.forEach((off) => off())
}
