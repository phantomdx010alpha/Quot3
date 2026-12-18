# DEPENDENCY_VERSIONS — Quot3

**This is the locked version manifest. Every session must install exactly these versions.**
**Do not upgrade any package without updating this file and recording the reason in `PHASE_STATUS.md`.**

**Provenance — read this honestly:** every version below was looked up on the npm registry on **2026-10-07**, and the peer-dependency constraints that decided the "do NOT use" notes were read from the registry metadata. The set was **NOT install-tested together** (no Windows machine, no Electron rebuild in the planning session). **Phase 1's first job is to run the real `npm install`, rebuild native modules, and record in this file's "Install-test log" (bottom) what actually happened, adjusting pins if needed.**

---

## Runtime environment

| Tool | Version | Notes |
|---|---|---|
| **Node.js** | `>=22.12.0 <23` for tooling | `.nvmrc` = `22`. Vitest 5 and electron-builder 26 both require ≥ 22.12. Note: Electron 44 **bundles its own newer Node** (its `@types/node` is `^24`) for the main process — tooling/tests run on Node 22, the app runs on Electron's Node. Don't use Node APIs that exist only in Node 24 in code shared with Vitest. |
| **npm** | `>=10` | npm 10.9 ships with Node 22. No yarn/pnpm. |
| **OS (target)** | Windows 10/11 x64 | Dev can happen anywhere; releases are built on Windows (or CI `windows-latest`). |

---

## Exact package versions — install these, no others

### Shell & build

| Package | Exact version | Install | Notes |
|---|---|---|---|
| `electron` | `44.6.0` | `npm i -D electron@44.6.0` | |
| `electron-vite` | `5.0.0` | `npm i -D electron-vite@5.0.0` | **Its peer range is `vite ^5 \|\| ^6 \|\| ^7` — so Vite 8 is NOT allowed.** Also peers `@swc/core ^1` only if the SWC option is used (we don't). |
| `vite` | `7.3.7` | `npm i -D vite@7.3.7` | **Do NOT use Vite 8** (electron-vite 5 does not accept it). |
| `@vitejs/plugin-react` | `5.2.0` | `npm i -D @vitejs/plugin-react@5.2.0` | **Use 5.x, not 6.x** — 6.x requires Vite 8. 5.2.0 accepts Vite 7. |
| `typescript` | `5.9.3` | `npm i -D typescript@5.9.3` | **Do NOT use TypeScript 7** (native-port major; untested with this toolchain). |
| `@types/node` | `22.20.5` | `npm i -D @types/node@22.20.5` | |
| `@electron/rebuild` | `4.2.1` | `npm i -D @electron/rebuild@4.2.1` | Rebuilds `better-sqlite3` against Electron's ABI (`postinstall`). |
| `pdf-to-printer` | `5.8.1` | `npm i pdf-to-printer@5.8.1 --save-exact --ignore-scripts` | Phase 144 follow-up: sends the Save-PDF bytes to the printer (bundles SumatraPDF 3.4.6, MIT wrapper). Runtime dependency; the exe is in `asarUnpack` (`electron-builder.yml`). Windows only (elsewhere it rejects and Print falls back to the HTML path). Installed with `--ignore-scripts`; lockfile gained 1 package. |
| `electron-builder` | `26.15.3` | `npm i -D electron-builder@26.15.3` | NSIS per-user installer. | **Installed in Phase 64** (devDependency, exact pin; lockfile only gained packages). Config `npmRebuild: false` because better-sqlite3 uses its shipped prebuilds (no Visual Studio Build Tools needed).
| `electron-updater` | `6.8.9` | `npm i electron-updater@6.8.9` | Phase 62. | **Installed in Phase 62** (dependency, exact pin; `package-lock.json` updated; type-checks and bundles through a lazy `import('electron-updater')` in `updaterPort.ts`).

### UI

| Package | Exact version | Install | Notes |
|---|---|---|---|
| `react` | `19.3.0` | `npm i react@19.3.0` | |
| `three` | `0.186.1` | `npm i three@0.186.1 --save-exact --ignore-scripts` | Phase 169: 3D / shader theme backgrounds. Runtime dependency, lazy-loaded (`import('three')` in `renderer/theme/scenes/sceneHost.ts` only; its own chunk), no network / remote assets / eval. Published 2026-09-24 (22 days before install; the two-week rule). |
| `@types/three` | `0.186.0` | `npm i -D @types/three@0.186.0 --save-exact --ignore-scripts` | Phase 169: types for `three` (three ships none). Dev only. Published 2026-09-11. |
| `@huggingface/transformers` | `4.3.2` | `npm i @huggingface/transformers@4.3.2 --save-exact --ignore-scripts` | Phase 223 (M22): runs the local embedding model; imported ONLY by `src/main/ai/embedWorker.ts` (utility process, a separate electron-vite main input). Runtime dependency, Apache-2.0. Published 2026-10-27 (16 days before install; newest stable older than 14 days; `latest` on the registry was 4.3.2). Brings `onnxruntime-node@1.30.0` (native, MIT, Windows x64 binaries are INSIDE the npm package, unpacked from the asar in `electron-builder.yml`), `onnxruntime-web@1.31.0-dev.20260914-8d85527a0` (a dev build pinned by transformers itself, not used by Quot3's node path [A]), `sharp@0.35.5`, `@huggingface/jinja@0.5.12`, `@huggingface/tokenizers@0.2.0`. 35 packages added. |
| `react-dom` | `19.3.0` | `npm i react-dom@19.3.0` | Must equal `react`. |
| `@types/react` | `19.3.0` | `npm i -D @types/react@19.3.0` | |
| `@types/react-dom` | `19.3.0` | `npm i -D @types/react-dom@19.3.0` | |
| `tailwindcss` | `3.4.19` | `npm i -D tailwindcss@3.4.19` | **Use v3, not v4** — v4 drops `tailwind.config` conventions this project uses. |
| `postcss` | `8.5.29` | `npm i -D postcss@8.5.29` | |
| `autoprefixer` | `10.6.1` | `npm i -D autoprefixer@10.6.1` | |
| `@phosphor-icons/react` | `2.1.10` | `npm i @phosphor-icons/react@2.1.10` | Only icon library. Peers `react >= 16.8`. |
| `@tanstack/react-virtual` | `3.14.13` | `npm i @tanstack/react-virtual@3.14.13` | **History and Customers lists only.** The bill grid has ≤ ~80 rows and uses its own lean renderer. |
| `zustand` | `5.0.15` | `npm i zustand@5.0.15` | Peers `immer >= 9.0.6` (optional). |
| `immer` | `11.1.21` | `npm i immer@11.1.21` | `produceWithPatches` for undo/redo. |

### Data, logic, import/export

| Package | Exact version | Install | Notes |
|---|---|---|---|
| `better-sqlite3` | `13.0.3` | `npm i better-sqlite3@13.0.3` | **Native module.** Requires Node ≥ 22 to build. Must be rebuilt for Electron (`@electron/rebuild`). Main process only. |
| `@types/better-sqlite3` | `9.6.0` | `npm i -D @types/better-sqlite3@9.6.0` | |
| `drizzle-orm` | `0.45.3` | `npm i drizzle-orm@0.45.3` | `better-sqlite3 >= 7` peer satisfied. |
| `drizzle-kit` | `0.31.11` | `npm i -D drizzle-kit@0.31.11` | Migration generation. |
| `zod` | `4.6.5` | `npm i zod@4.6.5` | IPC boundary validation. Zod 4 API (not 3). |
| `decimal.js` | `10.6.0` | `npm i decimal.js@10.6.0` | All money math. |
| `fuse.js` | `7.5.0` | `npm i fuse.js@7.5.0` | Fuzzy party search. |
| `exceljs` | `4.4.0` | `npm i exceljs@4.4.0` | Party import (Phase 47), optional Excel export. Main process only. |
| `@supabase/supabase-js` | `2.117.2` | `npm i @supabase/supabase-js@2.117.2` | Sync only, main process only (Phase 51+). Anon key only. |

### Testing

| Package | Exact version | Install | Notes |
|---|---|---|---|
| `vitest` | `5.0.3` | `npm i -D vitest@5.0.3` | Peers `vite ^6.4 \|\| ^7 \|\| ^8` — fine with Vite 7. |
| `jsdom` | `30.1.2` | `npm i -D jsdom@30.1.2` | Phase 9: DOM for renderer render-count tests (`// @vitest-environment jsdom` docblock; no React Testing Library — `react-dom/client` + `act` are enough). Dev-only. |
| `@playwright/test` | `1.63.0` | `npm i -D @playwright/test@1.63.0` | Electron e2e via `_electron`. **Installed in Phase 66** (devDependency, exact pin; lockfile only gained packages). Browser binaries are NOT needed: the suite drives Electron itself (`_electron`), so no `playwright install` step. (Earlier phases' Chromium print / image tests use the sandbox's own Chromium by path.) |

| `fake-indexeddb` | `6.2.5` | `npm i -D fake-indexeddb@6.2.5 --save-exact --ignore-scripts` | Phase 175: in-memory IndexedDB for the phone data-layer tests (`new IDBFactory()` per test, no globals). Dev only, tests only. Latest on the registry was 6.2.6 (published 2026-10-16, 5 days before install), so 6.2.5 (published 2025-11-07) is pinned to respect the two-week rule. |

**Not installed on purpose:** `glide-data-grid` / `ag-grid` / any grid library (custom grid — see MASTERPLAN §9), `moment`/`dayjs` (use `Intl` + small helpers), `lodash`, Redux, any CSS-in-JS, any second icon library, Python anything.

---

## Rules
1. Use exact versions (`npm i pkg@x.y.z`, `--save-exact`); `.npmrc` sets `save-exact=true`.
2. Commit `package-lock.json`. Never delete it to fix an install.
3. `better-sqlite3` rebuild: `package.json` `postinstall` runs `electron-builder install-app-deps` (or `@electron/rebuild -f -w better-sqlite3`). If the rebuild fails, that is a **blocker** for every later phase — record it and stop; do not substitute another database without owner approval.
4. If a pinned package cannot be installed, pick the nearest working version, update this table in place (`str_replace`), and log the reason in `PHASE_STATUS.md`.

## Milestone 17 candidates (names only; NOTHING installed or pinned yet)

Docs-only list written 2026-10-21. The phase that installs a package looks the exact version up on the registry, pins it (exact, no caret), records it in the Install-test log and respects the Rules above. None is mandatory; the phase may choose differently.
- An IndexedDB helper (candidate `idb`): **DECIDED in Phase 175: none**; `src/pwa/data/db.ts` has its own small promise wrapper.
- An in-memory IndexedDB fake for tests: **`fake-indexeddb` 6.2.5 installed in Phase 175** (see the Testing table).
- A service-worker / PWA build helper (candidates `vite-plugin-pwa`, `workbox-*`): **DECIDED in Phase 174: none; a hand-written `pwa-static/sw.js` plus a small plugin in `vite.pwa.config.ts` is used.**
- A PDF builder (candidates `pdf-lib`, `jspdf`): only if Phase 173 picks a real text PDF; a PDF made from the page image may need none. Phase 184.
- A font file with the rupee sign bundled as a static asset (not an npm package unless a font package is chosen). Phase 184.
- Already in the project and reused: `@supabase/supabase-js`, `fuse.js`, `decimal.js`, `zod`, `zustand`, `react`.
- Phone e2e (Playwright mobile emulation): `@playwright/test` is already present for desktop e2e; Phase 187 decides.

## Install-test log (append rows; first row is Phase 1's job)
| Date | Phase | Result | Adjustments |
|---|---|---|---|
| 2026-10-07 | 0 (planning) | Versions looked up on registry; peer constraints read; **not installed** | none yet |
| 2026-10-08 | 1 | All Phase 1–5 pins installed together on Node 22.22.2 / npm 10.9.7 with **no version changes**. `npm run typecheck` + `npm test` pass. `better-sqlite3@13.0.3` ships **N-API prebuilt binaries** (`prebuilds/win32-x64.node` etc.) — it loaded under Node (sqlite 3.53.4) and under **Electron 44.6.0 (ABI 149)** headless via xvfb (sqlite 3.53.4) with **no recompile**. `electron-rebuild -f -w better-sqlite3` itself FAILED in the sandbox: 403 downloading `https://www.electronjs.org/headers/v44.6.0/...` (sandbox network allow-list, not a package fault); `prebuild-install` found no electron prebuild (not needed). | `postinstall` changed from a blanket `electron-rebuild` to `scripts/postinstall.mjs`: loads the prebuilt binding and only falls back to `electron-rebuild` if it fails to load. Avoids requiring Visual Studio Build Tools on the owner's Windows PC. |
| 2026-11-25 | 298 (planned as 282) | `qrcode-generator@2.0.4` (MIT, released 2025-08-07, no dependencies) installed with `--save-exact --ignore-scripts` for the phone QR (M25). Lockfile changed only by that package + the version line. Bundled by esbuild (120 kB with decimal.js in the probe); the only `http` text inside is an SVG xmlns string and a comment, no request. | none |
| 2026-10-08 | 5 | `drizzle-orm@0.45.3` and `drizzle-kit@0.31.11` installed at the pinned versions (`--ignore-scripts`), no changes. `npx drizzle-kit generate` ran offline in the sandbox and produced `0000_init`. | none |
| 2026-10-08 | 26 | `fuse.js@7.5.0` installed at the pinned version (`--ignore-scripts`); used in `shared/party/fuzzy.ts` only; no other changes. | none |
| 2026-10-08 | 9 | `jsdom@30.1.2` installed (`--ignore-scripts`, dev-only) for renderer render-count tests; works on Node 22; no other changes. | none |
| 2026-10-09 | 41 | `@tanstack/react-virtual@3.14.13` installed at the pinned version (`--ignore-scripts`); used only by `renderer/components/history/BillList.tsx`; lockfile gained 2 packages (react-virtual + virtual-core). | none |
| 2026-10-09 | 42 | No new packages. `npm install --ignore-scripts` once to get a tree (node_modules was not in the zip); lockfile unchanged. `fuse.js` (already pinned) now also ranks History search. | none |
| 2026-10-09 | 43 | No new packages. `npm install --ignore-scripts` once to get a tree (node_modules was not in the zip); lockfile byte-identical. | none |
| 2026-10-09 | 44 | No new packages. `npm install --ignore-scripts` once to get a tree (node_modules was not in the zip); lockfile byte-identical (cmp against the zip's). | none |
| 2026-10-09 | 45 | No new packages. `npm install --ignore-scripts` once to get a tree (node_modules was not in the zip; a plain `npm install` fails in the sandbox because the postinstall falls back to node-gyp, which needs network for headers); lockfile byte-identical to the zip's. | none |
| 2026-10-09 | 46 | No new packages; no install needed (the Phase 45 tree was reused); lockfile untouched. | none |
| 2026-10-09 | 47 | `exceljs@4.4.0` added (exact pin, as planned in the table above) with `npm install exceljs@4.4.0 --ignore-scripts`; `package.json` + `package-lock.json` changed ONLY by that (+ its transitive deps). `npm install --ignore-scripts` once first to get a tree. | none |
| 2026-10-09 | 48 | No new packages. `npm install --ignore-scripts` once to get a tree (node_modules was not in the zip); lockfile untouched. | none |
| 2026-10-09 | 49 | No new packages. `npm install --ignore-scripts` was ATTEMPTED and failed (403 from the registry, no network in this sandbox), so there was no `node_modules`; lockfile untouched (byte-identical). | none |
| 2026-10-09 | 50 | No new packages. No install possible (registry 403, no network); lockfile untouched. | none |
| 2026-10-09 | 52 | No new packages and `package.json` / `package-lock.json` untouched. The registry WAS reachable this time: `npm ci --ignore-scripts` on a scratch copy installed the whole tree from the existing lockfile (450 packages, no changes), `better-sqlite3` was compiled with `node-gyp rebuild --nodedir=/opt/node22` (no prebuild for linux / Node 22.22 was downloadable) and the full `npx vitest run` + all three `tsc` projects were run there. `@supabase/supabase-js` is still NOT installed: `SupabaseTransport` uses `fetch` (see API_CONTRACTS, Phase 52). | none |
| 2026-10-10 | 53 | No new packages, `package.json` / lockfile untouched (Node built-ins `crypto` + `zlib` only). | none |
| 2026-10-10 | 54 | No new packages, `package.json` / lockfile untouched. | none |
| 2026-10-10 | 55 | No new packages, `package.json` / lockfile untouched. | none |
| 2026-10-10 | 56 | No new packages, `package.json` / lockfile untouched. | none |
| 2026-10-10 | 57 | No new packages, `package.json` / lockfile untouched. | none |
| 2026-10-10 | 58 | No new packages, `package.json` / lockfile untouched. | none |
| 2026-10-09 | 51 | No new packages (the generator uses only `node:crypto`; no `pg` / `pg-mem` added). No install possible (registry 403); lockfile untouched. | none |
| 2026-10-10 | 59 | No package added or changed. |
| 2026-10-12 | Milestone 12 planning | Docs only. No package change planned: Supabase Auth and Realtime ship inside `@supabase/supabase-js@2.117.2` (main process only). Phases 132 and 138 must confirm that against the installed tree and record any change here. | none |
| 2026-10-12 | 132 | `@supabase/supabase-js` `2.117.2` added to `dependencies` in `package.json` and `package-lock.json` (`npm install --package-lock-only --ignore-scripts`; the lockfile gained the package and its transitive entries only). Imported only by `src/main/sync/sharedTransport.ts` (checked by a test). Auth and Realtime are inside the package; no other package added. In the sandbox the package was installed in a scratch folder (with `--legacy-peer-deps` there) to run the new tests; a plain `npm install` in the repo was not run. | `@supabase/supabase-js` 2.117.2 |
| 2026-10-16 | 169 | `three@0.186.1` and `@types/three@0.186.0` added (exact pins, `--ignore-scripts`, one install each); `package.json` + `package-lock.json` changed ONLY by that (lockfile +65 lines: three, @types/three and the type package's own small dependencies). Version NOT bumped (0.1.13). Bundle-resolve check with esbuild: `three` lands in its own lazy chunk, no `eval` / `new Function`. A real `electron-vite build` was not run. | none |
| 2026-10-21 | 174 | No new packages. Registry was reachable: `npm ci --ignore-scripts` on the zip's lockfile installed the tree; `package-lock.json` changed ONLY in its two top-of-file version spots (0.1.14 -> 0.1.15). `vite build --config vite.pwa.config.ts` (Vite 7.3.7, `@vitejs/plugin-react` 5.2.0) built the phone shell. Vercel installs with `npm ci --ignore-scripts` (set in `vercel.json`) so the desktop `postinstall` does not run there. | none |
| 2026-10-21 | 175 | `fake-indexeddb@6.2.5` added (exact pin, dev, `--ignore-scripts`, one install); `package.json` + `package-lock.json` changed ONLY by that (+1 package entry) and the version bump 0.1.15 -> 0.1.16. No `idb`. Tests ran on Node 22 in the sandbox. | `fake-indexeddb` 6.2.5 (not the newest 6.2.6, age rule) |
| 2026-10-21 | 176 | No new packages. `npm ci --ignore-scripts` on the zip's lockfile (registry reachable); `package.json` + `package-lock.json` changed ONLY by the version bump 0.1.16 -> 0.1.17 (three spots). Tests ran on Node 22 against `fake-indexeddb` 6.2.5. | none |
| 2026-10-21 | 177 | No new packages. `npm ci --ignore-scripts` on the zip's lockfile (registry reachable); `package.json` + `package-lock.json` changed ONLY by the version bump 0.1.17 -> 0.1.18 (three spots). `fuse.js` (already pinned) is reused through `shared/party/fuzzy.ts`; `decimal.js` not involved. Tests ran on Node 22 against `fake-indexeddb` 6.2.5. | none |
| 2026-10-21 | 178 | No new packages. `npm ci --ignore-scripts` on the zip's lockfile (registry reachable); `package.json` + `package-lock.json` changed ONLY by the version bump 0.1.18 -> 0.1.19 (three spots). Browser Web Crypto (`crypto.subtle`) is used for the login vault and PIN hash: no crypto package. Tests ran on Node 22 against `fake-indexeddb` 6.2.5 and the desktop `InMemorySharedTransport` (tests only). | none |
| 2026-10-21 | 179 | No new packages. `npm ci --ignore-scripts` on the zip's lockfile (registry reachable); `package.json` + `package-lock.json` changed ONLY by the version bump 0.1.19 -> 0.1.20 (three spots). Tests ran on Node 22 against `fake-indexeddb` 6.2.5 and the desktop `InMemorySharedServer` / `InMemorySharedTransport` (tests only). `@supabase/supabase-js` is NOT in the phone bundle yet (real browser transport still to build). | none |
| 2026-10-21 | 180 | No new packages. `npm ci --ignore-scripts` on the zip's lockfile (registry reachable); `package.json` + `package-lock.json` changed ONLY by the version bump 0.1.20 -> 0.1.21 (three spots). `@phosphor-icons/react` (already pinned) is now also used by the phone bottom navigation. Tests ran on Node 22 with `jsdom` 30.1.2 and `fake-indexeddb` 6.2.5. | none |
| 2026-10-21 | 181 | No new packages. Tree from the Phase 180 session reused; `package.json` + `package-lock.json` changed ONLY by the version bump 0.1.21 -> 0.1.22 (three spots). `fuse.js` (already pinned) is reused through the shared History search. | none |
| 2026-10-21 | 182 | No new packages. `npm ci --ignore-scripts` on the zip's lockfile (registry reachable); `package.json` + `package-lock.json` changed ONLY by the version bump 0.1.22 -> 0.1.23 (three spots). `@phosphor-icons/react` (already pinned) is also used by the editor. Tests ran on Node 22 with `jsdom` 30.1.2 and `fake-indexeddb` 6.2.5. | none |
| 2026-10-21 | 183 | No new packages. Tree from the Phase 182 session reused; `package.json` + `package-lock.json` changed ONLY by the version bump 0.1.23 -> 0.1.24 (three spots). Shared `decimal.js` units / rich-text code reused unchanged. | none |
| 2026-10-21 | 184 | No new packages. `npm ci --ignore-scripts` on the zip's lockfile (registry reachable); `package.json` + `package-lock.json` changed ONLY by the version bump 0.1.24 -> 0.1.25 (three spots). No PDF library: the PDF is written by a built-in writer (`src/pwa/share/pdf.ts`). The bundled Noto Sans files (already in `resources/fonts`) were copied to `pwa-static/fonts/` for the phone. Shared `decimal.js` / print model reused unchanged. | none |
| 2026-10-21 | 185 | No new packages. `npm ci --ignore-scripts` on the zip's lockfile (registry reachable); `package.json` + `package-lock.json` changed ONLY by the version bump 0.1.25 -> 0.1.26 (three spots). Browser Web Crypto (PBKDF2, already used by the app lock) and `FileReader` are used by the new screens: no package. `@phosphor-icons/react` (already pinned) reused. Tests ran on Node 22 with `jsdom` 30.1.2 and `fake-indexeddb` 6.2.5. | none |
| 2026-10-21 | 186 | No new packages. `npm ci --ignore-scripts` on the zip's lockfile (registry reachable); `package.json` + `package-lock.json` changed ONLY by the version bump 0.1.26 -> 0.1.27 (three spots). Browser APIs only (service worker, `beforeinstallprompt`, `online` / `offline`, StorageManager). | none |
| 2026-10-21 | 187 | No new packages. Tree from the Phase 186 session reused; `package.json` + `package-lock.json` changed ONLY by the version bump 0.1.27 -> 0.1.28 (three spots). No Playwright browser installed (mobile e2e deferred). | none |

| 2026-11-12 | 223 | `@huggingface/transformers@4.3.2` installed with `--save-exact --ignore-scripts` (35 packages). Install scripts that did NOT run: `onnxruntime-node` `postinstall` (`node ./script/install`: it only fetches optional CUDA / extra binaries on Linux and Windows from NuGet; the Windows x64 `onnxruntime_binding.node`, `onnxruntime.dll`, `DirectML.dll`, `dxcompiler.dll`, `dxil.dll` are already in the package) and `protobufjs` `postinstall`. `npmRebuild: false` in `electron-builder.yml` is unchanged (no rebuild; onnxruntime-node is N-API prebuilt). The worker bundle was loaded under Node 22 on Linux and the real package refused a missing local model without any network call; the real model, Electron 44's utility process and the packaged Windows install were NOT run [A7]. | none |
| 2026-11-12 | 231 | No new packages. `npm ci --ignore-scripts` on the zip's lockfile; `package.json` + `package-lock.json` changed ONLY by the version bump 0.1.51 -> 0.1.52 (three spots). The M22 runtime packages were compared with the lockfile and match `docs/THIRD_PARTY_AI.md`. The AI model is not an npm dependency and is still unpinned (see that file). |

## Dependency for Milestone 22 (planned 2026-11-11; INSTALLED in Phase 223, see the table above)

Phase 223 adds `@huggingface/transformers` (which brings `onnxruntime-node`, a native module) for the local AI. Pick the newest stable release older than 14 days from the npm registry, install with `--save-exact`, and add the real row and install log here. It runs only in an Electron utility process (main side); `src/renderer` and `src/pwa` must never import it. The model files are not an npm dependency: `tools/fetch-ai-model.mjs` (Phase 222) downloads a pinned revision, checked by SHA-256, into `resources/ai-models/` (not committed). The Claude.ai sandbox cannot reach `huggingface.co`, so no session downloads the model. See `docs/MILESTONE22_DESIGN.md` sections 3-4.


## Milestone 26 (PINS CHOSEN by Phase 299, 2026-12-02): packages to be added; INSTALLED SO FAR: `@capacitor/core` 8.6.2, `@capacitor-community/sqlite` 8.1.1, `@aparajita/capacitor-secure-storage` 8.0.1 and (Phase 308, 2026-12-02, `npm install --save-exact --ignore-scripts`, lockfile only gained entries) `@capacitor/android` 8.6.2, `@capacitor/app` 8.1.2, `@capacitor/share` 8.0.3, `@capacitor/filesystem` 8.1.5, `@capacitor/clipboard` 8.0.1, `@capacitor/browser` 8.0.5 and, as a dev dependency, `@capacitor/cli` 8.6.2. Earlier, Phase 307, 2026-12-02: `npm install --save-exact --ignore-scripts`, `package.json` gained exactly one line, the lockfile gained that package only; the plugin's web fallback is never used because it is loaded only when `isNativeApp()`). Earlier, Phase 306: 2026-12-02: `npm install --save-exact --ignore-scripts`, 9 packages added, lockfile only gained entries, `package.json` gained exactly those two lines; the plugin's `jeep-sqlite` comes with it and is never imported by us)

**Provenance (read honestly):** looked up on the npm registry on 2026-12-02; the plugin type files and Android Gradle files were downloaded with `npm pack` and READ (never installed, never built, never run). Rule used: the newest release OLDER THAN 14 DAYS (published before 2026-11-18), as in Phase 223. NOT install-tested together; no APK was built. Install each package once, `--save-exact`, in the phase named, and add an install-log row here then.

**Capacitor major = 8 (decision D13).** Capacitor 9.0.0 was published 2026-12-01 and needs Node >= 24 (CLI `engines`; docs "NodeJS 24 or higher", Android Studio 2026.1.4, AGP 9.4.1, Gradle 9.8.2, compileSdk 37); this repo is Node 22 (`.nvmrc`, `engines` `>=22.12 <23`). Capacitor 8 fits Node 22 and both third-party plugins.

| Package | Pin | Published | Phase | Purpose / fit check |
|---|---|---|---|---|
| `@capacitor/core` | 8.6.2 | 2026-11-12 | 306 | runtime; `latest-8.x` is 8.6.3 (2026-11-25, newer than 14 days: not used) |
| `@capacitor/cli` | 8.6.2 | 2026-11-12 | 308 (dev) | `cap sync`; engines Node >= 22 |
| `@capacitor/android` | 8.6.2 | 2026-11-12 | 308 | Android project; peer `@capacitor/core ^8` |
| `@capacitor-community/sqlite` | 8.1.1 | 2026-08-06 | 306 | native SQLite; peer `@capacitor/core >=8`; MIT; Android needs `sqlcipher-android 4.17.0`, `androidx.room 2.6.1`, `security-crypto 1.1.0-alpha06`, `biometric 1.1.0`; brings `jeep-sqlite` (web only; never imported by us) |
| `@capacitor/share` | 8.0.3 | 2026-10-02 | 308 | share image / PDF |
| `@capacitor/filesystem` | 8.1.5 | 2026-10-15 | 308 | save backup / file (8.1.6 is 2026-11-27: not used) |
| `@capacitor/clipboard` | 8.0.1 | 2026-02-12 | 308 | copy text |
| `@capacitor/app` | 8.1.2 | 2026-10-02 | 308 | back button, `getInfo()` (version, build = versionCode) |
| `@capacitor/browser` | 8.0.5 | 2026-10-02 | 308 | open the APK address in the system browser |
| `@aparajita/capacitor-secure-storage` | 8.0.1 | 2026-09-23 | 307 | sync login key: AES-256-GCM, key generated by Android Keystore, ciphertext in app SharedPreferences (its README). Chosen over `capacitor-secure-storage-plugin` 0.15.0, whose latest needs Capacitor 9 |
| `@capgo/capacitor-updater` | 8.54.2 (**INSTALLED in Phase 310**, `--save-exact --ignore-scripts`; manual mode, used only through `pwa/native/updaterPlugin.ts`) | 2026-11-04 | 310 | web-layer updates; peer `@capacitor/core ^8`; MPL-2.0; MANUAL mode (`autoUpdate: false`), self-hosted zip + `checksum`, `statsUrl: ''`, no Capgo account; `httpsOnly` default true in 8.54 |

**Not chosen / not added:** SQLCipher use (D10; the plugin carries the library but we open unencrypted), `@capacitor/splash-screen`, any push, camera, biometric or background plugin. `better-sqlite3` 13.0.3 is ALREADY a dependency (desktop); Phase 305 uses it ONLY in the Node test driver. Optional dev-only icon tool (`@capacitor/assets`) is decided in Phase 308 and must also be a Capacitor-8-compatible pin.

**Build toolchain for Capacitor 8 (from the 8.x update guide and the pinned packages' Gradle files, not run):**
| Tool | Needs | Where it must come from |
|---|---|---|
| Node.js | >= 22 (CLI engines `>=22.0.0`) | already 22 on the runner (`actions/setup-node` node 22) |
| JDK | **21** (`@capacitor/android`, the sqlite and updater plugins all compile with `JavaVersion.VERSION_21`) | `actions/setup-java` Temurin 21 (do not rely on the runner default) |
| Android Gradle Plugin | 8.13.0 | named by the pinned packages' `build.gradle` |
| Gradle wrapper | 8.14.3 | set by `npx cap add android` / `cap migrate` in the generated project [CHECK] |
| compileSdk / targetSdk | 36 / 36 | Android SDK platform 36 + build-tools 36.0.0 |
| minSdk | 24 | (Android 7.0+; Capacitor 8 default; the WebView must be Chrome 60+) |
| Kotlin (if any) | 2.2.20 | only if a plugin needs it |
| Android Studio (owner's PC, optional) | Otter 2025.2.1 or newer | not needed for CI builds |
| GitHub Actions used by the Android job (Phase 309) | `actions/checkout@v4`, `actions/setup-node@v4`, `actions/setup-java@v4`, `android-actions/setup-android@v3` | major-version tags, as the existing workflow does; not run in the sandbox **[CHECK]** (the `setup-android` action's input names and that platform 36 / build-tools 36.0.0 install on the current image were not verified); no npm package was added by Phase 309 |
| Runner | `ubuntu-latest` | **[CHECK]** GitHub's current `ubuntu-latest` image is expected to ship JDK 17 / 21 and an Android SDK, but no document was read that lists the exact contents; Phase 309 installs JDK 21 and the SDK platform / build-tools it needs itself (`actions/setup-java`, `android-actions/setup-android`) instead of assuming them |

**Fallbacks (design section 9 item 4), only if a plugin fails in Phase 306 / 307 / 310 on a real phone:** SQLite: a different Capacitor SQLite plugin behind the same `SqlExec` port (the SQL stays in `sqlStore.ts`); vault: `@capacitor-community/sqlite` encrypted connection or a small own plugin using Android Keystore; updater: an own tiny plugin that unzips into the app's files dir and switches the WebView base path, or a manual swap of the web folder. None needs a paid service. No plugin was found that needs a paid cloud, lacks manual mode or lacks self-hosting, so NO STOP was raised in Phase 299.

**Milestone 26 closed (Phase 312, 2026-12-02):** no dependency was added, removed or changed in the gate. Installed M26 pins (exact, `--ignore-scripts`): `@capacitor/core` 8.6.2, `@capacitor/android` 8.6.2, `@capacitor/cli` 8.6.2 (dev), `@capacitor/app` 8.1.2, `@capacitor/share` 8.0.3, `@capacitor/filesystem` 8.1.5, `@capacitor/clipboard` 8.0.1, `@capacitor/browser` 8.0.5, `@capacitor-community/sqlite` 8.1.1, `@aparajita/capacitor-secure-storage` 8.0.1, `@capgo/capacitor-updater` 8.54.2; CI uses JDK 21 and Node 22. Capacitor 9 is still forbidden. Package version is now 0.1.68 [A].


## Milestone 27 (PINS CHOSEN by Phase 314, 2026-12-07). INSTALLED SO FAR (Phase 315, 2026-12-08, `npm install --package-lock-only --save-exact --ignore-scripts`, then `npm ci --ignore-scripts` ran clean): `@capacitor/push-notifications` 8.1.3 and `@capacitor/local-notifications` 8.3.1 (`package.json` gained exactly those two lines; the lockfile gained those two entries). `imapflow` 2.12.2 and `mailparser` 3.15.0 were INSTALLED in Phase 319 (2026-12-08, `npm install --save-exact --ignore-scripts --omit=optional`; lockfile additive, 45 packages; `iconv` not installed; licence check done: all MIT / ISC / BSD / Apache, `@zone-eu/mailsplit` is `MIT OR EUPL-1.1+` and is used under MIT; the Node version inside Electron 44.6.0 vs `engines.node >= 20` is still a [CHECK]). google-services plugin: the project's `android/build.gradle` already carries `com.google.gms:google-services:4.4.4` (from the Capacitor template, works with AGP 8.13.0); it was NOT raised to 4.6.0 (the 4.6.0 / AGP 8.13 pairing was never tried: keep 4.4.4 until a real build says otherwise).

**Provenance (read honestly):** looked up on the npm registry on 2026-12-07 with `npm view`; the four packages below were downloaded with `npm pack` into a scratch folder and their `package.json`, Android `build.gradle` / `AndroidManifest.xml` and README were READ. Never installed, never built, never run; the lockfile, `package.json` and `node_modules` of Quot3 did not change. Rule used (as Phases 223 and 299): the newest release OLDER THAN 14 DAYS (published before 2026-11-23). Install each package once, `--save-exact --ignore-scripts`, in the phase named; add the real install row to the table at the top of this file then.

| Package | Pin | Published | Phase | Fit check (read) |
|---|---|---|---|---|
| `@capacitor/push-notifications` | 8.1.3 | 2026-10-02 | 315 | MIT; peer `@capacitor/core >=8.0.0` (fits Capacitor 8.6.2); `latest` is 9.0.2 and needs core >= 9 (NOT used, same reason as M26 D13); Android: `compileSdk 36`, `minSdk 24`, Java 21, `com.google.firebase:firebase-messaging:25.0.1`, `androidx.appcompat 1.7.1`; its manifest declares `MessagingService` (`com.google.firebase.MESSAGING_EVENT`); README: no Firebase SDK to add, only `google-services.json`; data-only messages do not reach JS when the app is killed |
| `@capacitor/local-notifications` | 8.3.1 | 2026-08-19 | 315 | MIT; peer `@capacitor/core >=8.0.0`; `latest` is 9.0.0 (needs core >= 9, NOT used); Android: compileSdk 36, minSdk 24, Java 21; its manifest adds receivers, a `FileProvider`-style asset provider with authority `${applicationId}.localnotifications.fileprovider` and the permissions `RECEIVE_BOOT_COMPLETED`, `WAKE_LOCK`, `POST_NOTIFICATIONS`, `SCHEDULE_EXACT_ALARM` (the last one is removed in our manifest with `tools:node="remove"`, M27-12) |
| `imapflow` | 2.12.2 | 2026-11-20 | 319 | MIT; `engines.node >= 20` (repo Node 22 fits; the Node version embedded in Electron 44 was not looked up, **[CHECK]** in Phase 319); deps: `@zone-eu/mailsplit 5.4.31`, `encoding-japanese 2.5.0`, `iconv-lite 0.7.3`, `libbase64 1.4.1`, `libmime 5.6.5`, `libqp 3.0.2`, `pino 10.3.1`, `socks 2.8.11`; it is the same library family FinTray 1.0.2 used (compare `docs/reference/fintray/package.json`: Phase 319 diffs the version and reads its changelog for IDLE / fetch changes before porting) |
| `mailparser` | **3.15.0** | 2026-11-20 | 319 | MIT; `engines.node >= 20`; deps: `@zone-eu/mailsplit 5.4.31`, `he 1.2.0`, `html-to-text 10.0.1`, `libmime 5.6.5`, `linkify-it 6.1.0`, `nodemailer 10.6.1`, `punycode.js 2.3.1`, `tlds 1.261.0`; optional `iconv 3.0.1` (native, NOT wanted: install with `--ignore-scripts` and `--omit=optional` if npm tries it). The design doc said 3.15.2: that one (2026-12-02) and 3.15.1 (2026-11-30) are younger than 14 days, so 3.15.0 is pinned |

**Licences (docs/THIRD_PARTY_AI.md style note):** all four are MIT and may ship inside the exe and the APK. Transitive packages of `imapflow` / `mailparser` were NOT licence-audited one by one here; Phase 319 reads `npm ls --all` after its install and records any non-MIT / ISC / BSD / Apache entry in `PHASE_STATUS.md`. `mailparser` depends on `nodemailer` (MIT). The Firebase Cloud Messaging service itself: no cost on the Spark plan, no payment method (Firebase pricing page, read 2026-12-07); the Firebase SDK inside the APK (`firebase-messaging`) is Apache-2.0 and Google Play Services terms apply to the device, not to the repo.

**Not added (decisions):** `firebase-admin` and `google-auth-library` (the exe signs the OAuth JWT with `node:crypto`, M27-13); `@capacitor/preferences` (localStorage is enough for the downloader state); WorkManager / `androidx.work` (no background job in v1, M27-0 C6); any Kotlin plugin (the own plugin is Java); `@capacitor/assets` unchanged from M26. `uuid` is not needed (the existing `uuidFromText` helper builds the deterministic ids).

**Android build facts for Phase 315 (from current docs, not run):** Google Services Gradle plugin `com.google.gms.google-services` **4.6.0** (Firebase "Add Firebase to your Android project", read 2026-12-07), applied by id in the app module only when `google-services.json` exists; `REQUEST_INSTALL_PACKAGES` requires the user to allow "Install unknown apps" for the app (checked through `PackageManager.canRequestPackageInstalls()`, opened with `Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES` + `package:` URI); `FileProvider` needs `android:exported="false"`, `android:grantUriPermissions="true"` and a `<paths>` XML; Android 13+ needs the runtime `POST_NOTIFICATIONS` permission; FCM HTTP v1 needs an OAuth 2.0 token with scope `https://www.googleapis.com/auth/firebase.messaging` (token lifetime was not stated on the page read). The Android developer pages fetched on 2026-12-07 came back only in part (index text), so the `REQUEST_INSTALL_PACKAGES`, `FileProvider` and `PackageInstaller` details are the standard documented API from memory and are **[CHECK]** until Phase 315 reads them in Android Studio's reference or on a device.

**Milestone 27 closed (Phase 327, 2026-12-09):** no dependency was added, removed or changed in the gate. Installed M27 pins (exact): `@capacitor/push-notifications` 8.1.3, `@capacitor/local-notifications` 8.3.1, `imapflow` 2.12.2, `mailparser` 3.15.0, on top of the M26 pins above; google-services plugin stays 4.4.4 (4.6.0 never tried). The FCM sender uses `node:crypto` for JWT signing, no new package. Package version is now 0.1.78 [A].


## Milestone 28 (planned 2026-12-18, docs only): the Windows 7 "legacy" edition. NOTHING is installed, pinned or changed in the root `package.json` / `package-lock.json`.

The legacy edition has its OWN `legacy/package.json` + `legacy/package-lock.json` (Phase 330); the root manifest above stays exactly as it is. **Candidate pins (names and versions found on 2026-12-18 in a scratch folder; Phase 329 re-checks every one from the registry and writes the final pins here):** `electron` **22.3.27** (last line that runs on Windows 7 / 8 / 8.1; Node 16.x, Chromium 108 [CHECK]); `better-sqlite3` **9.6.0** (SQLite 3.45.3; binary `electron-v110-win32-x64` downloaded and seen to be a valid x64 DLL, never loaded on Windows; 13.x needs Node >= 22 and is NOT usable); `@supabase/supabase-js` **2.49.4** (started on Node 16.17.1 with `undici` + `ws`; current 2.9x needs Node >= 20 and is NOT usable); `undici` **5.28.4** (`fetch` for Node 16); `ws` **8.x**; `electron-updater` **6.8.9** if it runs on Electron 22, else the newest older 6.x [CHECK, not run]; build tools `electron-vite`, `electron-builder`, `vite`, `typescript` as in the modern table unless Phase 329 finds one cannot build for Electron 22 [CHECK]. **Not in the legacy edition (so their Node 20+ / native needs do not matter there):** `imapflow`, `mailparser` (FinTray), `@huggingface/transformers`, `onnxruntime-node`, `sharp` (AI), `three` / `@types/three` (3D themes), the Capacitor packages. The tooling that BUILDS the legacy edition runs on Node 22 in CI; the installed APP runs on Electron 22's own Node 16. Runtime facts the legacy edition must shim (design section 2): no global `fetch`, no `AbortSignal.timeout`, no `structuredClone`. Licences: Phase 329 checks each (all expected MIT / Apache-2.0 / ISC / BSD).

## Milestone 28 FINAL PINS (Phase 329, 2026-12-18, docs only). NOTHING installed; root `package.json` / lockfile unchanged. These go into `legacy/package.json` (Phase 330), `--ignore-scripts`, lockfile in `legacy/`.

Checked with `npm view` (registry) in a scratch folder on 2026-12-18; licences read from the registry.

| Package | Pin (exact) | Role | Licence | Evidence / note |
|---|---|---|---|---|
| `electron` | **22.3.27** | runtime (dev dependency, builder reads it) | MIT | Exists on the registry. `DEPS` at tag v22.3.27: Chromium **108.0.5359.215**, Node **v16.17.1**. Electron's blog "Windows 7 to 8.1 deprecation notice": Electron 22 is the last major line for Windows older than 10; 23 (Chromium 110) drops them. Electron 22 itself is end of life (2023-05-30). |
| `better-sqlite3` | **9.6.0** | database engine | MIT | Newest 9.x. GitHub release asset `better-sqlite3-v9.6.0-electron-v110-win32-x64.tar.gz` exists (1,170,188 bytes, HTTP 200). It contains `build/Release/better_sqlite3.node`; the PE imports only `KERNEL32.dll` (string scan). **asarUnpack path for the legacy edition: `node_modules/better-sqlite3/build/Release/better_sqlite3.node`** (the modern edition unpacks `prebuilds/win32-x64.node`, a different layout; Phase 337 must NOT copy the modern line). Electron 22 = ABI 110. Never loaded on a real Windows 7 PC. |
| `@supabase/supabase-js` | **2.49.4** | sync client | MIT | The version run on Node 16.17.1 in the study. Newest 2.49.x is 2.49.10 (not tried on Node 16, [A] stay on the tested one). Its dependencies at this version: `auth-js` 2.69.1, `postgrest-js` 1.19.4, `realtime-js` 2.11.2 (needs `ws ^8.18.0`), `storage-js` 2.7.1, `functions-js` 2.4.4, `@supabase/node-fetch` 2.6.15. |
| `undici` | **5.28.5** | `fetch` / `Headers` / `Request` / `Response` for Node 16 | MIT | `engines.node >= 14.0`. The study ran 5.28.4; 5.28.5 is the next patch of the same line (newest 5.x is 5.29.0), chosen so the pin is the patched 5.28 release [A, [CHECK] it starts on Node 16.17.1 in Phase 331's Node-level script]. |
| `ws` | **8.18.3** | WebSocket for realtime (`realtime.transport`) | MIT | `engines.node >= 10`; satisfies `realtime-js`'s `^8.18.0`. Newest 8.x is 8.23.3 (not needed). |
| `electron-updater` | **6.8.9** | updater (same as modern) | MIT | Runtime deps: `builder-util-runtime` 9.7.0 (`node >= 12`), `semver ~7.7.3`, `fs-extra ^10.1.0`, `js-yaml`, `lazy-val`, `lodash.*`, `tiny-typed-emitter`; none needs Node above 16 by its declared engines. 6.8.12 is the newest 6.x. [CHECK] inside Electron 22 (not run); fallback = the newest older 6.x that works. |
| `electron-builder` | **26.15.3** | installer (same as modern) | MIT | `engines.node >= 14`; runs on Node 22 in CI; targets Electron 22 through `electronVersion`. [CHECK] by the CI run (Phase 338). |
| `electron-vite` | **5.0.0** | build (same as modern) | MIT | peer `vite ^5 \|\| ^6 \|\| ^7`; `engines.node ^20.19 \|\| >=22.12` = CI Node 22. (6.0.0 is out; NOT used, it wants vite 6+ and is untested here.) |
| `vite` | **7.3.7**, `@vitejs/plugin-react` **5.2.0**, `typescript` **5.9.3** | build | MIT | Same as the modern edition. Targets are set by the config (`node16`, `chrome108`), not by the tool version. |
| `pdf-to-printer` | **5.8.1** | printing (same as modern) | MIT | Bundles `SumatraPDF-3.4.6-32.exe` [CHECK on Windows 7]. |
| runtime libs unchanged from the root manifest | `decimal.js` 10.6.0, `drizzle-orm` 0.45.3, `exceljs` 4.4.0, `fuse.js` 7.5.0, `immer` 11.1.21, `qrcode-generator` 2.0.4, `react` / `react-dom` 19.3.0, `zod` 4.6.5, `zustand` 5.0.15, `@tanstack/react-virtual` 3.14.13, `@phosphor-icons/react` 2.1.10 | | MIT / Apache-2.0 / ISC | Read for post-Chromium-108 / post-Node-16 APIs in the study: none found. |

**Not in `legacy/package.json`:** `imapflow`, `mailparser`, `@huggingface/transformers`, `onnxruntime-node`, `sharp`, `three`, `@types/three`, every `@capacitor*`, `@capgo/*`, `@aparajita/*` package. Only the packages the legacy bundle imports are listed; any other root dev tool (vitest etc.) is added in Phase 330 only if a legacy test needs it, with the same pin as the root.
**Rule:** if any pin above cannot be installed in Phase 330, write the replacement here (and the reason) before using it. The build TOOLS run on Node 22; the installed APP runs on Electron 22's Node 16.17.1.

**Phase 330 amendments to the Milestone 28 pins (2026-12-18):** `legacy/package.json` also lists the build tools `autoprefixer` 10.6.1, `postcss` 8.5.29, `tailwindcss` 3.4.19 (the renderer CSS needs them), `@types/react` / `@types/react-dom` 19.3.0, `@types/better-sqlite3` 9.6.0, `@types/ws` 8.5.14 and `@types/node` **22.20.5** (the root pin; `vite` 7 refuses `@types/node` 16: peer `^20.19 || >=22.12`; the types are only for the Node 22 build tools). **`vitest` is NOT in `legacy/`**: with npm 10.9 any manifest containing `vitest` 5.0.3 crashed the resolver ("Cannot read properties of null (reading 'edgesOut')"), also with `@playwright/test` or `jsdom` added; legacy tests are run by the ROOT's vitest through `legacy/vitest.config.ts`. Install check: `npm install --ignore-scripts` inside `legacy/` added 644 packages and wrote `legacy/package-lock.json` (electron 22.3.27 and better-sqlite3 9.6.0 resolved; no script run, no binary downloaded).

**Phase 340 gate (2026-12-18):** nothing was installed, pinned or changed. The root dependency blocks are unchanged (the `modernIsolation339` fingerprint still matches); the root version is 0.1.79 [A]; `legacy/package.json` keeps 0.1.78 (the CI job sets the version from the root).
