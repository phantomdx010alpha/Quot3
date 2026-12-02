/** Android system Back inside an installed app (Phase 180). Pure of React; the browser pieces are injected so tests can fake them.
 *  Scheme: one sentinel history entry sits above the app's first entry. A Back press consumes the sentinel and fires `popstate`;
 *  if the app can step back we do that and put the sentinel back, otherwise (Dashboard) we let the Back go through and the app closes.
 *  Real Android Back behaviour is a Standing gap until the owner tries it. */
import { isNativeApp } from '../native/platform'
import { loadNativePorts, type NativePorts } from '../native/ports'

export interface BackEnv {
  pushSentinel(): void
  /** Leave the app (a further `history.back()`). */
  exit(): void
  onPop(fn: () => void): () => void
}

export interface BackHandlers {
  /** True when the app handled the press (stepped back or blocked a leave); false at the Dashboard root. */
  handleBack(): boolean
}

export function installBackGuard(env: BackEnv, handlers: BackHandlers): () => void {
  env.pushSentinel()
  const off = env.onPop(() => {
    if (handlers.handleBack()) env.pushSentinel()
    else env.exit()
  })
  return off
}

/** Phase 308: the Android Back key in the app comes from the native ports (no history sentinel). `exit` closes the app. */
export function nativeBackEnv(ports: Promise<Pick<NativePorts, 'onBack' | 'exitApp'>> = loadNativePorts()): BackEnv {
  return {
    pushSentinel: () => undefined,
    exit: () => { void ports.then((p) => p.exitApp()).catch(() => undefined) },
    onPop: (fn) => {
      let off: (() => void) | null = null
      let stopped = false
      void ports.then((p) => { if (!stopped) off = p.onBack(() => { fn(); return true }) }).catch(() => undefined)
      return () => { stopped = true; off?.() }
    }
  }
}

export function browserBackEnv(): BackEnv {
  if (isNativeApp()) return nativeBackEnv()
  return {
    pushSentinel: () => window.history.pushState({ q3: 'sentinel' }, ''),
    exit: () => window.history.back(),
    onPop: (fn) => {
      window.addEventListener('popstate', fn)
      return () => window.removeEventListener('popstate', fn)
    }
  }
}
