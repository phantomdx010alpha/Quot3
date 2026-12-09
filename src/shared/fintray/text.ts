// KOTAK_TEMPLATES §1: one-line normalised text; regexes anchor on words/labels, never line breaks.
export function normalizeText(s: unknown): string {
  return String(s == null ? '' : s)
    .replace(/\r/g, '')
    .replace(/<https?:[^>\s]*>/gi, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\*/g, ' ')
    .replace(/[\s\u00a0\u200b]+/g, ' ')
    .trim();
}
