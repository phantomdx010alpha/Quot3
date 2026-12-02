# MILESTONE 26 — Android app (Capacitor) with its own SQLite, GitHub-bundled APK, self-updating (Phases 299-313)

**Planned 2026-12-02 (docs only; nothing built, run or tested).** Binding for Phases 299-313. Rules: `CLAUDE_MUST_READ.md` section 10u and the "ONE PHASE PER SESSION" block at its top. Everything in 10t and earlier still holds, EXCEPT the three supersessions in section 2 below. The plan was read from the **0.1.65** code (zip name `quot3_phase298_v0_1_65`).
Items marked **[A]** are unconfirmed assumptions; items marked **[CHECK]** are facts nobody has verified (plugin behaviour, runner contents, device behaviour). Say so in every phase log. Nothing in this milestone was run: no APK was built, no Capacitor plugin was installed, no real phone was used.

---

## 1. What the owner asked for (2026-12-02, in his words, cleaned)

1. Add **Capacitor** to the PWA side so there is a **bundled, installable Android app**.
2. A **SQLite database replaces IndexedDB** (in the app), so that **all three sides exist independently: PWA, app and exe**.
3. **When an update is pushed it reaches the app side as well.**
4. **The app is bundled in the GitHub repo/release directly, like the exe.**
5. **No code-signing certificate and no Play Store** ("we dont need code signing or playstore shit"). Signing the APK with a self-made free keystore from GitHub Actions is accepted.
6. This milestone is built across new Claude sessions, one phase each, like every earlier milestone.

The owner did not answer three open questions; the defaults below are **[A]** and apply until he says otherwise (section 3).

## 2. Supersessions (the owner reverses his own earlier decisions; these are binding from Phase 299)

| Earlier text | Now |
|---|---|
| `docs/MILESTONE17_DESIGN.md` section 1 item 2: "PWA only ... No TWA, Capacitor, Play Store or native wrapper" | **Capacitor is allowed** for the Android app. Play Store and TWA stay out. The PWA on Vercel stays exactly as it is. |
| `docs/MILESTONE17_DESIGN.md` section 1 item 3: "IndexedDB with persistent storage. (No SQLite-wasm, no OPFS.)" | The **Capacitor app** stores in native SQLite. The **PWA keeps IndexedDB** (D1). No SQLite-wasm and no OPFS anywhere. |
| `MASTERPLAN.md` section 17: "no native, TWA or Capacitor builds" | Superseded by Milestone 26 for the Android app only. Still no iOS, no TWA, no Play Store. |

The two Milestone 17 notes and the `MASTERPLAN.md` section 17 note were written in the planning session (2026-12-02); Phase 299 only confirms they are present.

## 3. Decisions (D) — defaults [A]

- **D1 Storage per side.** exe = SQLite (unchanged, better-sqlite3). **App = native SQLite** (`@capacitor-community/sqlite`). **PWA = IndexedDB (unchanged).** Option for later, NOT in M26: SQLite-wasm in the PWA. Reason: browser storage is evictable either way, the old plugin-free path keeps 41 existing test files meaningful, and the owner's goal (independent sides) is met without it.
- **D2 One tag = one GitHub Release** that carries the exe, the APK, the web bundle zip and the update manifest. Reason: `electron-updater` reads the repo's latest release and the desktop "Choose app version" reads `schema: N` from its notes; a separate Android-only release could leave the desktop with no `latest.yml` [CHECK]. Cost: from Phase 309 a change that should reach the app needs a tag, and a tag also builds the exe (desktop users see an update with no desktop change). Separate tag namespaces are NOT used.
- **D3 Distribution: sideload only.** No Play Store, no paid certificate, no store listing. The APK is signed with a **self-made keystore** by GitHub Actions (section 8). Users allow "install unknown apps" once and may see a Play Protect "install anyway" prompt.
- **D4 Two update layers.** (a) **Web layer** (almost every update): the release carries a zip of the built web app + a manifest; the app downloads it and applies it at a safe moment. (b) **Native layer** (rare, new plugin / new Capacitor): a new APK; the app notices through the manifest and sends the user to the APK download.
- **D5 Independent sides.** The app is its own seat / branch like a phone: own local SQLite, own login, same Supabase sync (no protocol change, no SQL, no master change). Moving a PWA's data to the app = the existing Export / Import backup, or a blank app + one code (Phase 293 restore). There is NO in-place IndexedDB -> SQLite migration inside the app.
- **D6 Identity.** `appId` = `app.quot3.phone` [A] (desktop is `app.quot3.desktop`), app name `Quot3`, `androidScheme` `https`, hostname `localhost`, `server.url` NOT set (the web files are bundled in the APK, the app works offline). The origin is decided ONCE in Phase 299 and never changed afterwards (changing it makes the WebView forget localStorage).
- **D7 Store interface, not a rewrite.** The repos call a small async `PhoneStore` interface (section 5). The IndexedDB driver and the SQLite driver both implement it. Backup stays "store name -> JSON rows" and so stays driver-neutral.
- **D8 Records are stored as the exact JSON the repo writes** (one `json` column) plus a few real columns for keys and indexes, so no content hash and no sync record changes.
- **D9 The sync login vault** moves its AES key to Android Keystore through a secure-storage plugin in the app (SQLite cannot hold a `CryptoKey`). The PWA vault is unchanged (Phase 307).
- **D10 No database encryption at rest (SQLCipher) in M26 [A].** The app's data sits in the Android app sandbox. Never write that the app's data is "encrypted" or "secure"; write the honest limit (same style as `session.ts`).
- **D11 Update gate reused.** The existing `canApplyUpdate` / `updateBannerModel` rule decides when a downloaded web bundle may be switched in: never while a bill is unsaved.
- **D12 Version number.** One `package.json` version for all three sides. Release placeholders [A]: **A = 0.1.66** (Phase 309: first APK + CI), **B = 0.1.67** (Phase 311: self-update), **C = 0.1.68** (Phase 312 gate). A phase that bumps checks `package.json` first and never reuses a published number.

## 4. Facts found in the code (read 2026-12-02 in the 0.1.65 zip, not run; re-check before relying)

- **The phone app is a second Vite build** (`vite.pwa.config.ts`, `npm run build:pwa`, output `dist-pwa`, entry `src/pwa`, `base: '/'`), deployed by Vercel from the `pwa` branch. It writes `sw.js` with a precache list of every built file (`quot3ServiceWorker` plugin) and uses `pwa-static/` as the public folder. 25,935 lines in `src/pwa`.
- **The desktop is Electron** (`electron-vite`, electron-builder NSIS, `electron-updater` 6.8.9, SQLite via better-sqlite3 + Drizzle; 31 tables, 13 migration files; `schema: N` = number of migration files, written into the release notes by `release.yml`). A tag `v*` equal to `package.json` version starts `.github/workflows/release.yml` (windows-latest): create the release first (race fix), then `npm run release` uploads the installer, blockmap and `latest.yml`.
- **The PWA data layer is tied to IndexedDB:** `src/pwa/data/db.ts` (`PhoneDb` exposes `idb: IDBDatabase`; 14 stores: `meta settings bills bill_rows bill_revisions parties drafts sync_record_state sync_outbox sync_aside price_tiers price_categories price_tabs price_rows` and their indexes; upgrade steps v1, v2) and 21 non-test files touching `db.idb` / `IDBTransaction` / `IDBKeyRange` (counts of mentions: `sync/applier` 23, `data/billsRepo` 23, `sync/outbox` 19, `data/priceListRepo` 13, then `recordState`, `push`, `encode`, `partiesRepo`, `customersRepo`, `syncMeta`, `aside`, `backup`, `resetData`, `restore`, `historyRepo`, `priceSyncStatus`, `pull`, `firstSync`, `branch`, `asideRetry`, `priceRights`). **41 test files import `fake-indexeddb`.**
- **Transactions carry sync atomicity.** `billsRepo` runs ONE readwrite transaction over 8 stores and calls an `inTx(tx, info)` hook synchronously INSIDE it (the outbox row and record state commit or roll back WITH the bill); `resolveParty(tx, ...)` may `await` requests of the same `tx`; the PO number is taken from the counter inside that transaction. The store interface must keep exactly this guarantee.
- **The vault key is a non-extractable `CryptoKey` stored in IndexedDB** (`sync/session.ts`, setting `secret.syncVaultKey`). JSON cannot hold it: `JSON.stringify(cryptoKey)` gives `{}` (silent corruption). The app lock PIN is a PBKDF2 hash string (fine in SQLite).
- **Browser-only behaviour the WebView does not give for free:** `navigator.share` with files and the anchor-download fallback (`share/shareSheet.ts`, `ui/SettingsStorage.tsx`), the back button (`platform/backButton.ts`, popstate), the install prompt and standalone check (`platform/installPrompt.ts`, `flags.ts`), the service worker (`platform/swUpdate.ts`), clipboard (`ProfilePage`, `AboutPage`: `navigator.clipboard`), persistence request (`platform/storage.ts`, `ui/bootstrap.ts`). No camera, microphone, `getUserMedia`, barcode or WebSocket-of-our-own is used. Web Locks (`writerLock.ts`), Web Crypto, canvas (share image / PDF / QR image) and `supabase-js` (fetch + Realtime WebSocket) are expected to work in an Android WebView [CHECK on a real phone].
- **Vercel headers (`vercel.json`) do not apply inside the app.** The app needs its own CSP (a `<meta>` tag in the app build) that allows the user-typed Supabase URL (`https://*.supabase.co`, `wss://*.supabase.co`) and nothing else.
- **`src/__tests__/importBoundaries.test.ts`** forbids Electron / Node / Supabase imports in `renderer` and `pwa` (Supabase only in `pwa/sync/supabaseTransport.ts`). Capacitor imports and a `better-sqlite3` test driver need a minimal, named exception there (Phases 305-308).
- **Node is `>=22.12 <23`** (`.nvmrc` 22). Capacitor's current major needs a recent Node, JDK and Android SDK [CHECK the exact numbers when pinning in Phase 308].
- No Capacitor, Android, APK or Gradle file exists anywhere in the zip today.

## 5. The store interface (frozen in Phase 299, built in 300)

Proposal (names may change in 299; the properties are the contract):

```ts
interface PhoneStore {
  get<T>(store: StoreName, key: Key): Promise<T | undefined>
  getAll<T>(store: StoreName): Promise<T[]>
  count(store: StoreName): Promise<number>
  /** index = a name from STORE_DEFS; range bounds and direction as IndexedDB's; limit optional. */
  query<T>(store: StoreName, index: string, range: KeyRangeLike, opts?: { direction?: 'next' | 'prev'; limit?: number }): Promise<T[]>
  put(store: StoreName, value: unknown): Promise<void>
  putMany(store: StoreName, values: unknown[]): Promise<void>      // ONE batch: restore / first sync / applier of thousands of records
  delete(store: StoreName, key: Key): Promise<void>
  clear(store: StoreName): Promise<void>
  /** All-or-nothing over the named stores. Inside `fn` ONLY the `tx` methods may be awaited (no fetch, no timer, no other store call). */
  transaction<R>(stores: StoreName[], mode: 'readonly' | 'readwrite', fn: (tx: StoreTx) => Promise<R>): Promise<R>
}
```

`StoreTx` has the same `get / getAll / query / put / putMany / delete / count` as the store, bound to that transaction. The old `inTx(tx, info)` hook becomes `async (tx: StoreTx, info) => void`, awaited in order inside the transaction. `PhoneDb` keeps `canWrite()` / `assertWritable()` / `close()` and gains `store: PhoneStore`; **`idb` is removed from the type in Phase 304** (a source-scan test then forbids `.idb` outside the IndexedDB driver).

Rules of the contract (tested on BOTH drivers in Phase 305):
1. **Values are JSON-safe plain data** (strings, numbers, booleans, null, arrays, plain objects). No `Date`, `Map`, `Set`, `Uint8Array`, `CryptoKey`, no `undefined` that means something. The IndexedDB driver asserts this in tests so the SQLite driver can never receive something it would corrupt. The vault key in the PWA is the one named exception (stored through a separate `secureKey` seam, see Phase 307), not through `put`.
2. Keys: strings or `[string, number]`-style arrays as today; order = IndexedDB's key order for the index types in use.
3. A transaction that throws changes nothing. Two transactions never interleave.
4. A read after a committed write sees it.
5. A damaged row never crashes a list: the repos' existing tolerance (`DAMAGED`) stays.

**SQLite shape (Phase 305):** one table per store with the key columns + the indexed columns (`bill_date`, `party_id`, `po_number`, `deleted_at`, `bill_id`+`idx`, `name_norm`, `phone`, `tabId`+`idx`, `categoryId`, ...) + `json TEXT NOT NULL`; indexes mirror `STORE_DEFS`; schema version in `PRAGMA user_version` with add-only upgrade steps in JS (like `UPGRADES` today) so a web-layer update can migrate the database. The SQL text lives in ONE file that takes a tiny `SqlExec` port (`run`, `query`, `begin`, `commit`, `rollback`); the **Node test driver** (better-sqlite3) and the **Capacitor adapter** (plugin) both implement `SqlExec`. The SQL logic is therefore tested in Node; only the thin adapter needs a real phone. The plugin goes over an async bridge: all transactions run through a driver-level queue (one at a time) and bulk writes use `putMany` as one batch [A].

## 6. What changes in the PWA code for the native app (small, additive)

A single pure `isNativeApp()` (`Capacitor.isNativePlatform()` read lazily; false in the browser and in tests unless injected). Native-only code lives in `src/pwa/native/` and `src/pwa/data/sqlite/` and is loaded with a dynamic `import()` only when `isNativeApp()` is true, so the browser PWA bundle does not carry it.
- **No service worker, no install prompt** in the app (`swUpdate.ts`, `installPrompt.ts`, `flags.ts` read `isNativeApp()`); the app has its OWN update path (Phase 310).
- **Share / save / copy / back button / open link** go through `@capacitor/share`, `@capacitor/filesystem`, `@capacitor/clipboard`, `@capacitor/app`, `@capacitor/browser` in the app (Phase 308). The PWA code path is unchanged.
- **Protection wording** (Phases 292, 295): in the app, "the browser may clear your data" and the install nudge are replaced by the app's own words; the unsynced-bills warning and the one-code restore stay.
- **App build** `build:app` (Phase 308): the same Vite config in an `app` mode: no `sw.js`, no web manifest, a CSP `<meta>`, `__QUOT3_TARGET__ = 'app'`, output `dist-app` (Capacitor `webDir`). `build:pwa` output is unchanged byte-for-byte except the PWA precache must not list native-only chunks [A].
- **Classic layout and its pinned files are not touched** (10r / 10t): if `classicParity` would change, STOP and ask.

## 7. Updates (the part the owner cares about)

**Release layout (D2).** One tag `vX.Y.Z` -> one release with: `Quot3-Setup-X.Y.Z.exe` (+ `.blockmap`, `latest.yml`) [desktop job, unchanged], `Quot3-X.Y.Z.apk` [android job], `quot3-web-X.Y.Z.zip` (the `dist-app` folder) and `quot3-web.json` [android job]. **The manifest is uploaded LAST** so a half-finished release is never offered to an app.

`quot3-web.json` (frozen in 299): `{ "version": "0.1.67", "webUrl": "<download url of the zip>", "sha256": "<hex of the zip>", "minNative": 1, "apkUrl": "<download url of the apk>", "schemaMax": <highest phone SQLite schema version this web bundle writes>, "notes": "..." }`. The app reads it from one hardcoded address: `https://github.com/phantomdx010alpha/Quot3/releases/latest/download/quot3-web.json` (a constant like `DEFAULT_GITHUB_FEED`; if the repo is renamed, change the constant and ship a native update).

**Web layer (Phase 310).** After start (45 s, like the desktop) and every 6 h, plus a "Check for updates" button: fetch the manifest; if `version` is newer and `minNative` <= the installed native level, download the zip with the live-update plugin (self-hosted, manual mode; no paid cloud), verify the SHA-256, and show the existing banner "New version available." The user taps Reload (enabled only when `canApplyUpdate` says no bill is unsaved); the new files are used from the next load. The plugin's "notify app ready" safety net rolls back to the previous bundle if the new one fails to start [CHECK against the pinned plugin version]. Database upgrades run from the new JS on first open (add-only steps).
**Native layer (Phase 311).** If `minNative` > the installed native level, the app says plainly "A new app file is needed" and a button opens the APK address in the system browser (Android downloads it; the user taps it to install). No in-app installer, no `REQUEST_INSTALL_PACKAGES` permission [A]. The same keystore must sign every APK (section 8) or Android refuses to install it over the old one.
**Nothing is pushed to a phone without the phone asking:** like the desktop, the app only checks and downloads; the owner chooses when to reload.

## 8. Signing and secrets (owner, once; Phase 309 writes the exact commands)

- The owner makes ONE keystore with `keytool` (free, on his PC), saves the file in a safe place **and a second copy elsewhere**, and adds four GitHub repository secrets: `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`. Never commit the keystore, never paste a password in a chat or a file.
- The Android job decodes the secret to a file on the runner, builds `assembleRelease`, signs it, uploads, and the file dies with the runner.
- **Lose the keystore and the next APK cannot install over the old app**: every user uninstalls first and the app's local data is gone (sync and Export are the safety net). This is the one unrecoverable mistake of the milestone; Phase 309 and the owner checklist say it in plain words.
- `versionCode` = `major*10000 + minor*100 + patch` (0.1.66 -> 166) [A], always increasing. `versionName` = `package.json` version.

## 9. Risks the owner must know

1. **The data-layer refactor (Phases 300-304) is the riskiest work**: it touches the PWA's bills, sync and restore code, which the owner uses every day. Every phase keeps the PWA behaving the same and runs the named existing tests; no SQLite is involved until 306.
2. **Android WebView differences** that no sandbox can prove: sharing a picture / PDF, saving and importing a backup file, the keyboard pushing the layout, the back button, canvas size limits, Web Locks. All are in the owner checklist and none is ever written as "verified" by Claude.
3. **GitHub release layout (D2):** the Android job must never delay or break the desktop job. The desktop job's steps are copied unchanged into the new workflow shape (Phase 309), the old behaviour is kept for `schema:` and `latest.yml`, and the owner reads the first run line by line.
4. **Plugin facts are unverified [CHECK]:** `@capacitor-community/sqlite` and the live-update plugin were only seen listed as current on npm / the web (8.x), never installed. Phase 299 reads their current docs and pins exact versions in `DEPENDENCY_VERSIONS.md`; if a plugin does not fit, that phase stops and asks (fallbacks: a second SQLite plugin for the driver; a small own plugin or a manual swap of the web folder for the updater).
5. **Public repo only.** Free Actions and the app's update address both need the repo public (already true for the desktop updater).
6. **The app is not encrypted at rest (D10)** and the sync login is only as safe as Android Keystore plus an unlocked phone.

## 10. Phases (summary; full entries in `PHASES.md`)

299 D contract freeze · 300 E store interface + IndexedDB driver · 301 E port core repos · 302 E port remaining repos + backup · 303 E port sync part 1 · 304 E port sync part 2, remove `idb` · 305 E SQLite SQL + Node driver + contract tests · 306 E Capacitor SQLite adapter + boot selection · 307 E Keystore vault + native protection words · 308 E Capacitor Android project + `build:app` + native shims · 309 E CI Android job + signing + RELEASE A 0.1.66 · 310 E web-layer updater · 311 E native-update prompt + words + RELEASE B 0.1.67 · 312 G gate + checklist + 0.1.68 · 313 E fix pack.

**Order:** 299 first. 300 -> 301 -> 302 -> 303 -> 304 -> 305 -> 306 -> 307. 308 needs only 299. 309 needs 308, and 306 + 307 unless the owner picks the early-smoke path below. 310 needs 309. 311 needs 310. 312 last.
**Early-smoke path (owner's choice):** run 299, 308 and 309 first to get an installable APK early and learn about Play Protect, install and update behaviour on his phone. That first APK would still use IndexedDB; when 306 ships, an installed app has no SQLite data to migrate (D5), so he re-enters data by Export / Import or by the one code. Default is the normal order, so the first APK already stores in SQLite.

## 11. Owner-provided items

An optional high-resolution icon (1024 px) for the Android launcher (otherwise the 512 px maskable PWA icon is used [A]); the keystore and four secrets (section 8, Phase 309); a real Android phone for `docs/M26_OWNER_CHECKLIST.md`. Listed in `PHASE_STATUS.md` -> "Awaiting from owner".

---

## 12. Amendments frozen by Phase 299 (2026-12-02, docs only; where this section and sections 1-11 differ, THIS section wins)

The full frozen text is `API_CONTRACTS.md` "Milestone 26" (M26-0 .. M26-12); pins are in `DEPENDENCY_VERSIONS.md` "Milestone 26". Summary of what changed against the plan:
1. **Capacitor 8.6.2, not 9** (D13). Capacitor 9.0.0 is one day old and needs Node 24; the repo is Node 22. Sections 4 and 9 said "CHECK the exact numbers": JDK **21**, AGP 8.13.0, Gradle 8.14.3, compileSdk / targetSdk 36, minSdk 24, Node >= 22.
2. **`minNative` = an integer APK `versionCode`** (D14), fed by `app-native.json` `nativeSince`; the manifest gains `"format": 1`. Section 7's "native level" wording is replaced by this rule.
3. **Plugin choices fit; nothing STOPPED.** `@capacitor-community/sqlite` 8.1.1, `@capgo/capacitor-updater` 8.54.2 in manual mode with `statsUrl / channelUrl / updateUrl` set to empty, `@aparajita/capacitor-secure-storage` 8.0.1 (Android Keystore AES-GCM). The default of the updater is `autoUpdate: true` with the Capgo cloud addresses: Phase 308 MUST set the plugin config shown in M26-7 or the app would phone the cloud.
4. **The store interface got smaller than section 5** after reading the real queries: exactly five exact-match / range index queries, five primary-key range reads, `getAllKeys`, `count`, `clear`; NO cursors, NO direction, NO limit in use. `getAll` takes an optional primary-key range; `getAllKeys` was added; `query` keeps `direction` / `limit` as optional extras. Rule 2 of section 5 (key order) is now "primary-key order / index order then primary key".
5. **Update order tightened (D4a, D11):** apply only through the banner's Reload (`set`), never by `next()` on background; refuse a bundle whose `schemaMax` is lower than the database's `user_version`; `notifyAppReady()` only after the store opened and the first screen rendered; `appReadyTimeout` 20 s.
6. **`release.yml` shape:** `create-release` (ubuntu, moved step), `desktop` (windows, otherwise unchanged), `android` (ubuntu, `needs` both), manifest uploaded last (M26-9).
7. **[A] kept, not confirmed by the owner:** appId `app.quot3.phone`; database name `quot3_app`; app CSP list of GitHub hosts; Documents folder for saved files; `needs: [create-release, desktop]` for the Android job; runner contents ([CHECK]).
