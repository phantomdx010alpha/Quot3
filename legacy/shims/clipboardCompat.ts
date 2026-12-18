// Legacy (Windows 7 / Electron 22) replacement for src/main/clipboardCompat.ts (M28 Phase 335). Swapped in by legacySwap.
// The call sites (ipc/register.ts, print/electronImagePort.ts) are written for Electron 44's async web clipboard; this gives them
// the same shape over Electron 22's synchronous clipboard (see legacyClipboard.ts). The two casts are the only place the types are bridged.
import { clipboard as rawClipboard, nativeImage } from 'electron'
import type { clipboard as ModernClipboard, ClipboardItem as ModernClipboardItem } from 'electron'
import { createLegacyClipboard, LegacyClipboardItem, type RawClipboard22 } from './legacyClipboard'

export const clipboard = createLegacyClipboard(rawClipboard as unknown as RawClipboard22, nativeImage) as unknown as typeof ModernClipboard
export const ClipboardItem = LegacyClipboardItem as unknown as typeof ModernClipboardItem
