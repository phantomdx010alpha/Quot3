// Electron 22 clipboard facade (M28 Phase 335). PURE (no electron import; the real objects are passed in), so it is unit-tested under Node.
// The main process of the modern build uses Electron 44's async web-clipboard API: `clipboard.write([new ClipboardItem({...})])`,
// `clipboard.read()` and an async `readText()`. Electron 22 has none of them, only the synchronous `write({ text, html, image })`,
// `readText()`, `readBuffer(format)` and `availableFormats()`. This module gives the call sites the SAME async shape over the old API.
export interface RawClipboard22 {
  readText(): string
  write(data: { text?: string; html?: string; image?: unknown }): void
  readBuffer(format: string): Buffer
  availableFormats(): string[]
}
export interface ImageFactory22 { createFromBuffer(buffer: Buffer): unknown }
export interface BlobLike { arrayBuffer(): Promise<ArrayBuffer> }
export type ItemData = Record<string, string | BlobLike>

export class LegacyClipboardItem {
  readonly types: string[]
  constructor(readonly data: ItemData) { this.types = Object.keys(data) }
}

export interface ReadItem { types: string[]; getType(type: string): Promise<{ text(): Promise<string>; arrayBuffer(): Promise<ArrayBuffer>; type: string }> }

export interface LegacyClipboard {
  readText(): Promise<string>
  write(items: readonly LegacyClipboardItem[]): Promise<void>
  read(): Promise<ReadItem[]>
}

const asText = async (v: string | BlobLike): Promise<string> => (typeof v === 'string' ? v : Buffer.from(await v.arrayBuffer()).toString('utf8'))

export function createLegacyClipboard(raw: RawClipboard22, images: ImageFactory22): LegacyClipboard {
  return {
    readText: async () => raw.readText(),
    // One atomic write of every flavour, as the modern code expects: text/plain, text/html and image/png.
    async write(items) {
      const data: { text?: string; html?: string; image?: unknown } = {}
      for (const item of items) {
        for (const [type, value] of Object.entries(item.data)) {
          if (type === 'text/plain') data.text = await asText(value)
          else if (type === 'text/html') data.html = await asText(value)
          else if (type === 'image/png') {
            if (typeof value === 'string') throw new TypeError('An image needs binary data.')
            data.image = images.createFromBuffer(Buffer.from(await value.arrayBuffer()))
          } else throw new TypeError(`Clipboard format not supported in this edition: ${type}`)
        }
      }
      if (Object.keys(data).length > 0) raw.write(data)
    },
    // One item holding every format on the clipboard. A custom `web <format>` flavour made by a modern Quot3 may not be readable here:
    // the caller treats an unreadable one as absent and falls back to plain text (owner check, Windows 7 list).
    async read() {
      const formats = raw.availableFormats()
      if (formats.length === 0) return []
      return [{
        types: formats,
        getType: async (type: string) => {
          const buf = raw.readBuffer(type)
          return {
            type,
            text: async () => buf.toString('utf8'),
            arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer
          }
        }
      }]
    }
  }
}
