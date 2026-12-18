# MILESTONE 28 — Quot3 for Windows 7 (a second, "legacy" edition), design

**Planned 2026-12-18, docs only. Nothing was built in the project. Binding for Phases 329-341; Phase 329 freezes it into `API_CONTRACTS.md` "Milestone 28" and its corrections win.** Read from the 0.1.78 zip.

## 0. The owner's request, in his words

- The exe supports Windows 11 perfectly. Make a version for Windows 7 too.
- Ship it from GitHub next to the existing exe, downloadable and updatable the same way, each edition updating only itself.
- For the Windows 7 edition only **bills, rates and sync matter**. Drop the AI model, FinTray, themes with effects, games and anything else that is in the way.
- **Without risking anything on the current version. This milestone is additions only.**

## 1. The safety rule of this milestone (binding, read before any phase)

The modern edition (Electron 44, Windows 10/11) must stay byte-for-byte equivalent in behaviour. Therefore:

1. **No dependency of the root `package.json` / `package-lock.json` changes** (the gate's version bump is the only edit, same as every milestone). The legacy edition has its OWN `legacy/package.json` + `legacy/package-lock.json`.
2. **`electron-builder.yml`, `electron.vite.config.ts`, `vite.pwa.config.ts`, `capacitor.config.ts` and `android/**` are never edited.** The legacy edition has its own config files inside `legacy/`.
3. **Edits to files under `src/` are allowed ONLY when all three hold:** (a) tiny and additive; (b) with the edition switch OFF (the modern edition) the behaviour is identical (same output, same values, same call order); (c) the existing tests of that file pass UNCHANGED. The switch is one typed module `src/shared/edition.ts` (`export const IS_LEGACY = false`); the legacy build replaces that module by an alias with `true`. No `define` globals, no environment sniffing at run time.
4. **Preferred technique: replace, do not edit.** The legacy build swaps whole modules by alias (stubs for FinTray, AI, games, 3D theme scenes; legacy versions of the window and polyfill entry) so most of the work touches no existing file.
5. **`.github/workflows/release.yml` may gain ONE new additive job (Phase 338); no existing job or step is edited.** If the legacy job fails, the modern installer is still published (the release step must not `needs` the legacy job; see Phase 338).
6. **A test (Phase 339) fails if** the root dependency set, `electron-builder.yml`, or the modern updater feed behaviour changed.
7. Any later phase that adds a database migration or a sync record kind must say in its log whether the legacy edition can read it (the lockstep rule, D4 below).

## 2. Evidence: what the 2026-12-18 feasibility study tested (scratch folder, nothing in the project changed)

| Check | Result |
|---|---|
| Electron 22.3.27 exists; last Electron line for Windows 7 / 8 / 8.1 (support removed in 23). | Fact from Electron's release notes [CHECK: re-read the breaking-changes page in Phase 329]. |
| `better-sqlite3` 9.6.0 prebuilt binary for `electron-v110-win32-x64` (Electron 22). | Downloaded with `prebuild-install`; the file is a valid x64 Windows DLL. SQLite inside: 3.45.3. **Never loaded on a real Windows machine.** |
| All 12 migrations (`0000`-`0011`) on SQLite. | Ran clean (on a newer SQLite; no SQL newer than 3.45.3 is used: only `json_extract`, which is old). |
| Sync encryption (`src/main/sync/crypto.ts`: PBKDF2 + AES-256-GCM). | Bundled for Node 16; a sealed bill made on Node 22 opened on Node 16 and the reverse, same output. |
| Supabase client on Node 16. | `@supabase/supabase-js` 2.49.4 + `undici` 5.28.4 (a `fetch`) + `ws` 8 loaded on Node 16.17.1; client, auth, rpc and `channel()` objects built. A real server was NOT reachable from the sandbox. |
| Syntax of all app code. | `src/main` (208 files), `src/shared` (230), `src/preload` (2) compile for target node16; `src/renderer` (265) and `src/shared` compile for chrome108: zero problems. |
| Newer-than-Chromium-108 / newer-than-Node-16 APIs in app code. | None (`.union(` hits were zod). In the runtime dependencies read (`react-dom`, `zod`, `immer`, `zustand`, `@tanstack/*`, `decimal.js`, `fuse.js`, `exceljs`, `qrcode-generator`) none; `drizzle-orm` only `.at(-1)` (fine). |
| Node 16 gaps in the main process that the app DOES use. | Global `fetch` (3 places: `index.ts` master client, `sync/transport.ts`, `services/releaseFeed.ts`, plus `fintray/push`), `AbortSignal.timeout` (`releaseFeed.ts`, `masterClient.ts`), `structuredClone` (only `fintray/settingsStore.ts`, dropped). Shim once in the legacy entry. |
| Window controls. | `src/main/window.ts` uses `titleBarStyle: 'hidden'` + `titleBarOverlay` (Windows 10/11 only): on Windows 7 this very likely leaves NO minimize / maximize / close buttons. The legacy window must use the normal frame. [CHECK on a real Windows 7 PC] |

**NOT tested (stays a standing gap until the owner's `docs/M28_OWNER_CHECKLIST.md`):** the app starting on a real Windows 7 SP1 x64 PC; the legacy `better-sqlite3` DLL loading inside Electron 22; live Supabase (auth, realtime, RPC) from the old stack; printing (SumatraPDF 3.4.6 on Windows 7 [CHECK], `printToPDF` options on Electron 22); `electron-updater` 6.8.9 inside Electron 22 [CHECK, else pin an older 6.x]; `electron-vite` 5 + `electron-builder` 26 producing an Electron 22 build [CHECK]; the NSIS installer on Windows 7.

## 3. Keep / drop / change

**Keep (must work, owner's priority):** bills (grid, formats, GST / non-GST, calc, rate rules, undo / redo), history, customers, price list (rates), parties, backups and restore, print (A4 / A5, rough / professional), copy as image, Excel import / export, the Supabase sync in BOTH modes (the license-key postbox and the shared notebook with logins), the master onboarding (one code), seat rights, company profile, the updater, settings, shortcuts and the command palette.

**Drop in the legacy edition (stubbed, not deleted from the repo):**
- FinTray (`src/main/fintray`, `src/shared/fintray`, its renderer pages / settings / stores, tray icon, alert card window, vault, mail engine). This also removes `imapflow` and `mailparser` (they need Node 20+).
- Local AI (`src/main/ai`, `src/shared/ai`, sentence search, suggestions, the embedding worker, `@huggingface/transformers`, `onnxruntime-node`, `sharp`). Price-list search stays on the non-AI (Fuse) path.
- Games (`src/main/games`, `resources/games`, 8 MB, the `q3game://` protocol which needs an Electron 25+ API).
- 3D / shader theme backgrounds (`three`). Plain CSS themes stay [CHECK on Chromium 108].
- Anything else a phase finds that needs a newer runtime: it is listed in that phase's log and in section 8 here, never silently removed.

**Change (legacy only):** Electron 22.3.27 instead of 44.6.0; `better-sqlite3` 9.6.0 instead of 13.0.3; `@supabase/supabase-js` 2.49.4 instead of 2.117.2; `undici` and `ws` added; `electron-updater` an older 6.x only if 6.8.9 fails [CHECK]; the window frame; the polyfills; the build target (`chrome108`, `node16`); the installer and update channel names.

## 4. Decisions (all [A] = default; the owner may flip one before Phase 329, which then applies his answer)

- **D1. Layout.** A new folder `legacy/` at the repo root: `package.json` + lockfile (own pins), `electron.vite.config.ts`, `electron-builder.yml`, `tsconfig*.json`, `shims/` (polyfills, window, stubs), `README.md`, `__tests__/`. It builds the SAME `src/` through aliases. No second copy of the app source.
- **D2. The switch.** `src/shared/edition.ts` (`IS_LEGACY = false`; legacy aliases it to `true`) plus a `FEATURES` capability object (`fintray`, `ai`, `games`, `effectThemes`) that the renderer reads to hide nav items, settings sections, palette commands and dashboard tiles. Modern: every feature `true`, nothing hidden.
- **D3. Identity.** Separate `APP_ID` (`app.quot3.desktop.legacy`), product name "Quot3 (Windows 7)", executable `Quot3Legacy`, install folder `%LOCALAPPDATA%\Programs\Quot3 Legacy`, **separate data folder** `%LOCALAPPDATA%\Quot3Legacy`. Reason: two different SQLite engines must never open one database file, and the legacy edition can never replace or break a modern install on the same PC. Moving a PC to Windows 10: install the modern edition, restore a backup (or just sign in to sync). **If the owner prefers one shared folder, flip D3 before Phase 329.**
- **D4. Lockstep rule.** The legacy edition ships in EVERY tag. It knows migrations `0000`-`latest` of the same repo. If an opened database has a migration the legacy build does not know (should never happen), it refuses to open it and shows a plain message (never writes). Every future phase that adds a migration or a record kind states its legacy effect.
- **D5. Update channel.** Same GitHub repo, same release (tag), two feeds: modern `latest.yml` (unchanged), legacy `legacy.yml` (electron-builder `channel: legacy`; the legacy app sets `channel = 'legacy'` and `allowDowngrade = false`). Neither app reads the other's yml.
- **D6. Names.** Installer `Quot3-Legacy-Setup-${version}.exe` (+ `.blockmap`), feed `legacy.yml`. The "Choose app version" (rollback) list in the legacy app shows only releases that contain a `Quot3-Legacy-Setup-*` asset; the modern list ignores legacy assets (Phase 336).
- **D7. Version.** The same number as the modern edition in the same tag (the gate bumps to 0.1.79 [A]).
- **D8. Sync.** Both modes kept. The legacy main process gets `fetch` / `AbortSignal.timeout` from `undici` + a tiny shim, WebSocket from `ws` (supabase-js `realtime.transport`). No change to the wire format, SQL or encryption (proved interoperable in section 2).
- **D9. Themes.** Keep the plain CSS themes; drop the 3D / shader scenes. Anything the user already saved that points to a dropped theme falls back to the default theme (never an error).
- **D10. Print.** Same print path; `printToPDF` options checked against Electron 22 in Phase 335; if SumatraPDF fails on Windows 7 the existing HTML print fallback stays.
- **D11. CI.** One new additive job `desktop-legacy` on `windows-latest` with Node 22 (the build TOOLS need Node 22; the APP runs on Electron 22's Node 16); it does not touch `desktop`. The legacy installer is built by GitHub, never locally (CLAUDE_MUST_READ rule).
- **D12. Windows 7 prerequisites** (shown in `docs/M28_OWNER_CHECKLIST.md` and the release notes): Windows 7 **SP1 x64**, the SHA-2 code-signing support update and the Universal C Runtime update [CHECK the exact update names / numbers in Phase 329 from Microsoft's pages], the Visual C++ 2015-2022 x64 runtime if the DLL needs it [CHECK]. Windows 7 is out of support: the edition is for the owner's old PCs, said once in the About line, never advertised as secure.
- **D13. No signing.** Same as today: no certificate, the installer is unsigned.
- **D14. Tests.** Legacy-only tests live in `legacy/__tests__`; modern tests are not edited except where rule 1.3 allows. The full suite is not run (standing rule).

## 5. Release / update model (what the owner will see)

One tag `vX.Y.Z` -> one GitHub Release with: `Quot3-Setup-X.Y.Z.exe`, its blockmap, `latest.yml` (modern, as today); `Quot3-Legacy-Setup-X.Y.Z.exe`, its blockmap, `legacy.yml` (new); the APK, web zip, `quot3-web.json` (as today). Windows 10/11 PCs keep updating from `latest.yml`; Windows 7 PCs update from `legacy.yml`. If the legacy job fails, the release still contains everything modern (Phase 338 makes the legacy job independent) and the owner is told plainly that the legacy file is missing.

## 6. Risks and how a phase proves them (all [CHECK] until then)

1. Electron 22 + electron-vite 5 / electron-builder 26 / Node 22 tooling: Phase 330 (typecheck) and the CI run (338). If electron-vite 5 refuses Electron 22, pin an older electron-vite inside `legacy/` only.
2. `better-sqlite3` 9.6 API parity with 13.x for every call in `src/main/db`, `src/main/sync`: Phase 333 (grep the used API, tests with the legacy engine built on Node 20 in CI).
3. The preload under Electron 22's sandbox: Phase 331.
4. Chromium 108 CSS / JS: Phase 332 (static scan + esbuild target `chrome108` test).
5. Realtime over `ws`: Phase 334 (fake channel tests; a real run is the owner's).
6. Windows 7 specifics (frame, `safeStorage`, printing, installer): Phases 335, 337 and the owner's checklist.
7. A migration added later that legacy cannot read: D4.

## 7. Phase map

329 D contract freeze · 330 `legacy/` scaffold + edition switch · 331 main-process stubs + legacy entry (polyfills) · 332 renderer gating + Chromium 108 · 333 database layer on `better-sqlite3` 9.x + schema guard · 334 sync on the old stack · 335 Windows 7 window / print / OS shims · 336 legacy updater channel + release feed + About line · 337 installer config + native binary · 338 CI additive job + owner push steps · 339 isolation and parity guard tests · 340 gate [G] · 341 fix pack.

## 8. Dropped-feature register (Phases append here as they find more)

FinTray; local AI and sentence search; games and `q3game://`; 3D / shader theme backgrounds. (Nothing else is known to be dropped as of planning.)

Phase 335 additions (not dropped features, differences): the themed title-bar overlay (the legacy window keeps the normal native caption; the renderer strip is not drawn), the games "leave the game" key hook (games are not in the edition), and the web-clipboard custom `web <format>` flavour on paste (best effort; plain text always works).

Phase 340 (gate) reconciliation (2026-12-18): the register above is complete. `FEATURES` has exactly `fintray`, `ai`, `games`, `effectThemes` (legacy all false, modern all true), the swap map holds the stubs for them, and `legacy/__tests__/parity339.test.ts` (e) keeps text, flags and stubs in step. No further dropped feature was found.

## 9. Corrections written by Phase 329 (2026-12-18, binding; details in `API_CONTRACTS.md` "Milestone 28 - FROZEN")

1. "Alias" means a small build plugin that swaps an ABSOLUTE source file for a shim (the code imports by relative path, so a bare alias cannot do it). Typecheck of the legacy side = shim compile + a conformance file; the root typecheck is untouched.
2. `src/shared/fintray/syncRecords` and the pure `shared/ai`, `shared/games` modules stay real; only main-process modules that start things are stubbed (list in M28-F3). The legacy sync therefore recognises and skips FinTray kinds.
3. Window, identity (`appInfo`, `paths`), rollback names and the schema guard (`db/migrate`) are all swaps: no `src/` edit. Renderer gating is the only place with small `src/` edits (M28-F11).
4. Pins are final (`DEPENDENCY_VERSIONS.md` "Milestone 28 FINAL PINS"): `undici` 5.28.5 and `ws` 8.18.3 were chosen; `supabase-js` stays 2.49.4; the legacy engine's `asarUnpack` path is `build/Release/better_sqlite3.node`.
5. Windows 7 updates: KB4490628 then KB4474419 (SHA-2), KB3118401 (Universal C Runtime). The engine DLL imports only `KERNEL32.dll`.
6. Owner answers: none received; every [A] default stands.
7. **Phase 334 correction (2026-12-18, proved against supabase-js 2.49.4 / realtime-js 2.11.2):** do NOT pass `realtime.transport = ws`; with that option realtime-js 2.11.2 skips `setupConnection()` and the doorbell never joins. The global `WebSocket` set by the Phase 331 polyfill (before the lazy supabase import) is the working path. Details in `PHASE_STATUS.md` Phase 334.
8. **Phase 335 (2026-12-18):** the Windows 7 window, the renderer title-bar strip and the clipboard are swaps (`src/main/window`, `src/renderer/components/layout/TitleBar`, new `src/main/clipboardCompat`); the print fallback for a PC with no PDF app is one gated line in `electronPrintPort.ts` (`IS_LEGACY`). Electron 44's clipboard (`clipboard.write([ClipboardItem])`, `clipboard.read()`) does not exist in Electron 22: the legacy `clipboardCompat` gives the call sites the same async shape over the old sync API, and the polyfill adds the global `Blob` (Node 16 has none). `printToPDF` and `webContents.print` options were compared with the Electron 22 documentation [A: from the docs, not run]: every option the code passes exists in 22.
9. **Phase 336 (2026-12-18):** update channel / installer name / About line / plain "no update" sentence live in `src/shared/legacyUpdate.ts` with four gated one-line edits (D5, D6). No change was needed in `releaseFeed.ts` or the modern list: `parseReleaseList` matches asset names exactly, so legacy files never satisfy the modern test and the reverse.
