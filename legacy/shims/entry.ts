// Legacy main-process entry (M28-F4). Injected as the FIRST import of src/main/index.ts by `legacyEntry` (see electron.vite.config.ts),
// so the polyfills exist before any other module runs. Runs on Electron 22 (Node 16.17). Side effect only; exports nothing.
import * as v8 from 'node:v8'
import * as undici from 'undici'
import WebSocket from 'ws'
import { Blob } from 'node:buffer'
import { app, dialog } from 'electron'
import { installPolyfills } from './polyfills'
import { installSchemaGuardHandler } from './schemaGuardUi'

installPolyfills(globalThis as unknown as Record<string, unknown>, { undici: undici as never, ws: WebSocket, v8, Blob })
// Phase 333: a database from a newer Quot3 is refused by the swapped `db/migrate` (schema guard); say so plainly and quit without writing.
installSchemaGuardHandler(process, { showErrorBox: (t, c) => dialog.showErrorBox(t, c), exit: (code) => app.exit(code) })
// Phase 334: no sync code here on purpose. supabase-js 2.49.4 (realtime-js 2.11.2) is imported lazily AFTER this file, finds the global `WebSocket`
// (= `ws`, set by installPolyfills above) and wires it itself. Do NOT pass `realtime.transport`: 2.11.2 then never attaches its socket handlers (the doorbell would stay silent).
