import { isNativeApp } from '../native/platform'
import { loadNativePorts } from '../native/ports'

/** Copies text. Browser: `navigator.clipboard` (unchanged). App (Phase 308): the Clipboard plugin through the native ports. Throws when it cannot. */
export async function copyText(text: string): Promise<void> {
  if (isNativeApp()) return (await loadNativePorts()).copyText(text)
  await navigator.clipboard.writeText(text)
}
