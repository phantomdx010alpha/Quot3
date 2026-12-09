// Phase 320: preload of the alert card window ONLY. The card page has no scripts (CSP `script-src 'none'`); this preload fills the
// text with `textContent` (never as markup) and sends the two card events. It exposes nothing to the page.
import { ipcRenderer } from 'electron'

// The node project has no DOM lib; only what this file touches is declared.
interface El { textContent: string | null; classList: { toggle(c: string, on: boolean): void }; addEventListener(t: string, fn: (e: { key?: string }) => void): void }
declare const document: { getElementById(id: string): El | null; addEventListener(t: string, fn: (e: { key?: string }) => void): void }
declare const window: { addEventListener(t: string, fn: () => void): void }

interface Card { title: string; detail: string; warn: string; highlight: boolean }
const set = (id: string, text: string): void => { const el = document.getElementById(id); if (el) el.textContent = text }

ipcRenderer.on('fintray:card', (_e, card: Card) => {
  if (!card || typeof card.title !== 'string') return
  set('t', card.title.slice(0, 200))
  set('d', String(card.detail ?? '').slice(0, 300))
  set('w', String(card.warn ?? '').slice(0, 200))
  document.getElementById('c')?.classList.toggle('hl', card.highlight === true)
})
window.addEventListener('DOMContentLoaded', () => {
  document.getElementById('c')?.addEventListener('click', () => ipcRenderer.send('fintray:alert:click'))
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') ipcRenderer.send('fintray:alert:close') })
})
