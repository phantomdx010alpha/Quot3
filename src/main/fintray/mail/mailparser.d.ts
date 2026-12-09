// Minimal typing for the one mailparser call we make (no @types package is installed on purpose).
declare module 'mailparser' {
  export interface ParsedMail {
    messageId?: string
    subject?: string
    date?: Date
    text?: string
    html?: string | false
    from?: { value: Array<{ address?: string }> }
    headers: Map<string, unknown>
  }
  export function simpleParser(source: Uint8Array | string): Promise<ParsedMail>
}
