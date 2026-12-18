// Milestone 28 (Phase 335): the ONE place the main process gets `clipboard` and `ClipboardItem` from.
// Modern edition: exactly Electron's own objects (nothing changes). The Windows 7 build swaps this module for
// `legacy/shims/clipboardCompat.ts`, because Electron 22 has no async web-clipboard API (`clipboard.write([ClipboardItem])`).
export { clipboard, ClipboardItem } from 'electron'
