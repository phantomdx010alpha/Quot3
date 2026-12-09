import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { defaults, validateRules } from '../../shared/fintray/rules'
import type { FintrayRules } from '../../shared/fintray/types'

/** loadRules(path) -> { rules, errors }; missing file => defaults; unreadable / invalid JSON => defaults + error. */
export function loadRules(file: string): { rules: FintrayRules; errors: string[] } {
  let txt: string
  try {
    txt = readFileSync(file, 'utf8')
  } catch (e) {
    return { rules: defaults(), errors: (e as NodeJS.ErrnoException).code === 'ENOENT' ? [] : ['cannot read rules file'] }
  }
  let obj: unknown
  try {
    obj = JSON.parse(txt)
  } catch {
    return { rules: defaults(), errors: ['rules.json is not valid JSON; using defaults'] }
  }
  return validateRules(obj)
}

/** Atomic write (tmp + rename); refuses invalid input and writes nothing then. */
export function saveRules(file: string, obj: unknown): { ok: boolean; errors: string[] } {
  const { rules, errors } = validateRules(obj)
  if (errors.length) return { ok: false, errors }
  mkdirSync(dirname(file), { recursive: true })
  const tmp = file + '.tmp'
  writeFileSync(tmp, JSON.stringify(rules, null, 2))
  renameSync(tmp, file)
  return { ok: true, errors: [] }
}
