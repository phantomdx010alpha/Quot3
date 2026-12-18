// What the legacy edition does when the schema guard refuses a database (M28-F7): one plain message, then quit; nothing is written.
// PURE: `proc` and `ui` are passed in (entry.ts supplies the real `process` and Electron's `dialog` / `app`), so it is unit-tested under Node 22.
// `src/main/index.ts` opens the database inside `app.whenReady().then(...)`, so the refusal arrives as an unhandled rejection.
import { isSchemaTooNew, SCHEMA_TOO_NEW_MESSAGE } from './migrate'

export interface GuardProc { on(event: 'unhandledRejection', fn: (reason: unknown) => void): unknown }
export interface GuardUi { showErrorBox(title: string, content: string): void; exit(code: number): void }

export const GUARD_TITLE = 'Quot3 (Windows 7)'

/** Handles ONLY the schema-too-new refusal. Any other reason is re-thrown, which is what Node's default ('throw') does without a listener. */
export function installSchemaGuardHandler(proc: GuardProc, ui: GuardUi): void {
  proc.on('unhandledRejection', (reason) => {
    if (!isSchemaTooNew(reason)) throw reason
    ui.showErrorBox(GUARD_TITLE, SCHEMA_TOO_NEW_MESSAGE)
    ui.exit(1)
  })
}
