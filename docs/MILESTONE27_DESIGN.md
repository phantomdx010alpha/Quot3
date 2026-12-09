# MILESTONE 27 — FinTray inside Quot3, phone view + notifications, automatic APK download (Phases 314-328)

**Planned 2026-12-07 (docs only; nothing built, run or tested).** Binding for Phases 314-328. Rules: `CLAUDE_MUST_READ.md` section 10v and the "ONE PHASE PER SESSION" block at its top. Everything in 10u and earlier still holds EXCEPT the supersessions in section 2. The plan was read from the **0.1.68** Quot3 code (zip `quot3_phase312_v0_1_68`) and **FinTray 1.0.2** (kept as a reference copy in `docs/reference/fintray/`, see its `README_REFERENCE.md`). Items marked **[A]** are unconfirmed assumptions; **[CHECK]** are facts nobody has verified (plugin behaviour, Android behaviour, Firebase behaviour, real Gmail). Say so in every phase log.

---

## 1. What the owner asked for (2026-12-07, in his words, cleaned)

1. Add the **FinTray app inside Quot3**, as a feature with **its own tray icon** and **its own UI, similar to the FinTray app's UI**.
2. It runs on several PCs, so it must **fetch Gmail from both sides, whichever comes up first**, the "branch or the main" (**exe only**; the phone cannot fetch mail).
3. Fix FinTray's own bug: on the **first run it does not scan Gmail for the mails that arrived while the machine was off**.
4. A **single view permission** for FinTray, for the **PWA and the app**.
5. FinTray must exist in the **PWA and the app** (phone side).
6. **Notifications in the app** (no extra PWA notification complexity); **no notifications in the PWA**.
7. Firebase for app notifications, if it is free (checked 2026-12-07: FCM is "No-cost" on the Spark plan, no card; see section 6).
8. A **full import** of FinTray: all its settings and extras.
9. **Automatic update download for the Android app**: the app downloads the new version by itself; the user only taps "Install" when the notification appears.
10. Put the **FinTray zip into the Quot3 zip as a reference folder** (done: `docs/reference/fintray/`).
11. Built across new Claude sessions, one phase each, like every earlier milestone.

Open questions the owner has NOT yet answered are in section 9. The defaults below are **[A]** and apply until he answers (Phase 314 applies his answers).

## 2. Supersessions (binding from Phase 314)

| Earlier text | Now |
|---|---|
| `CLAUDE_MUST_READ.md` "Windows-only, desktop-only" (section 0 / 2) | Still true for the exe. The Android app and PWA gain a **read-only FinTray view** only. No IMAP on the phone, ever. |
| Rule 4.3 "money is `decimal.js` decimal strings" | **Inside the FinTray namespace only**, money stays **integer paise** (FinTray's owner rule: exact, no floats). FinTray values never mix with bill money; the sync payload carries integer paise. Display goes through one FinTray `formatRupees`. |
| FinTray `OWNER_RULES` / `CLAUDE_MUST_READ` section 2 "100 % local, no cloud, no telemetry" | Stays the DEFAULT. Syncing FinTray data through Supabase is an **opt-in toggle, default OFF** [A] ("Share FinTray with my other devices"). With it OFF nothing leaves the PC except IMAP to Gmail. The Firebase push (D11) is also opt-in. |
| M26 D (section 7 / 10u): "no in-app installer, no `REQUEST_INSTALL_PACKAGES`" | The app may now **download the APK itself and hand it to Android's own installer** (D13). It still never installs silently: the user taps Install. The permission and Android's "Install unknown apps" switch are needed once. |
| M25 D4 "desktop never restricted by seat rights" | Unchanged: the exe shows FinTray to every seat. The new flag `seeFintray` restricts PHONES only. |

## 3. Decisions (D) — all [A] defaults

**D1. FinTray becomes a Quot3 feature, not a second app.** Code goes to `src/shared/fintray/*` (pure: parsers, rules, money, dates, insights, alert text), `src/main/fintray/*` (database, mail, worker, vault use, scheduler, tray, alert card, FCM sender), `src/renderer/pages/fintray/*` + components (React). The standalone FinTray exe is retired after the owner confirms the import. Quot3 stays on Electron 44; FinTray's `node:sqlite` becomes `better-sqlite3` (same shape, Quot3 already has it). New dependencies `imapflow` 2.12.2 and `mailparser` 3.15.2 are re-checked and pinned in Phase 314 / 319 (`DEPENDENCY_VERSIONS.md` first).

**D2. Own UI, same family.** Route `/fintray/*` with its own shell (own header, own sub-navigation: Today, History, Insights, Settings, Import), scoped look through tokens (`:root[data-app="fintray"]`, new tokens all have defaults + the theme parity test stays green), a Quot3 side-rail entry, shortcuts and palette entries (rule 4.7), Phosphor icons, no emoji, no hard-coded colours. The alert card stays its own frameless window (FinTray's `alertCard`), with Quot3's window security rules (sandbox, CSP, no remote content, no `window.open`).

**D3. Own tray icon.** A SECOND `Tray` object with its own icon and menu (History, Check now, Pause, Open FinTray, Quit FinTray = stop only the FinTray listener), next to Quot3's background-mode tray (`backgroundElectron.ts`). Turning FinTray on requires Quot3 background mode (login item, tray, close-to-tray) because the listener only runs while the process lives; Settings says so in plain words [A]. [CHECK] Windows may hide a second icon in the overflow area; nothing can be done about that.

**D4. Mail on the exe only; every exe fetches; no leader.** Each exe runs its own IMAP IDLE connection with its OWN cursor (`last_uid`, `uidvalidity` per device). Idempotent ingest (local `sha256` / `message_id` UNIQUE) makes replays safe. Gmail allows several concurrent IMAP connections [CHECK: about 15], so two or three exes are fine. "Whichever PC is up first" works automatically; the other receives the result through sync (if sync is on) or catches up from the mailbox when it starts. A lease / leader election was considered and rejected (more moving parts, nothing gained). No Main / Branch role: Quot3's rule 10g (all branches equal) stands.

**D5. Credentials.** The Gmail address, server, folder and sender list are settings. The **App Password is entered once per PC and stays in Windows secure storage (`safeStorage`) on that PC**; never synced, never logged, never in an error message (FinTray's scrub rule is ported). The FCM service-account key (D11) is stored the same way.

**D6. The "missed while the PC was off" fix.** (a) On start, on Windows resume / unlock (`powerMonitor`, as `backgroundElectron.ts` already does), and after every reconnect: scan everything after the saved cursor. (b) Nothing found is silently dropped: items older than `alerts.maxAgeHours` are NOT shown as separate cards; instead ONE **"While you were away"** card: "3 received ₹1.2L, 2 sent ₹40k" with a button to open History filtered to those. (c) First run: a short wizard step "Scan Gmail from [date]" with a progress bar (default `backfill.sinceDate`), resumable. (d) A "Rescan since..." button in FinTray Settings. (e) The tray tooltip and a banner show last-OK time; the balance-gap detector flags a possible miss. **Phase 319 starts by reading the owner's FinTray log** (`%LOCALAPPDATA%\FinTray\logs`): the cause is not proven (section 7 risk 2).

**D7. Data, sync and ids (opt-in).** New local tables (new numbered migration) ported from `001_init.sql` / `002_review.sql` including the "history is permanent" triggers (no delete code path; "hide" is a flag). When the sharing toggle is ON: two new record kinds `fintray_txn` and `fintray_meta` (notes, category, tags, hidden) go through the existing shared-notebook engine (latest wins, loser kept, aside rule, `min_reader_ver`). The sync payload is the PARSED transaction + the owner's edits; **raw e-mails never leave the PC** that fetched them (size, privacy; re-parse works only there). The record id is **deterministic** (a name-based UUID of account key + message-id/sha256) so two PCs ingesting the same mail produce the SAME record and never a duplicate. New SQL files, never edit one already run: `24_fintray_records.sql` (widen the `kind` check on `sn_records` / `sn_history`), `25_fintray_rights.sql`, `26_fintray_push.sql` (numbers re-checked in Phase 314). Never run against a real Supabase from the sandbox.

**D8. One permission: `seeFintray`.** A 12th seat flag (`SEAT_RIGHT_FLAGS`, labels, off-effect, presets, normalisers on both sides, the SQL `qt_rights_norm`), **default OFF** for every seat except seat 1 [A] (bank data is more sensitive than sales). It covers the PWA and the Android app (same code). Because the existing rights only hide things in the app (`SEAT_RIGHTS_HONEST_LIMIT`), for bank data the pull is ALSO filtered on the server: the pull RPC skips `fintray_*` kinds for a seat without the right, and the phone deletes its local FinTray data when the flag turns off. Say in words that a modified client could still ask the server for nothing but cannot get these records. Words never say "secure" or "leak-proof" beyond what is true.

**D9. Phone side is read-only.** Today, History (search, filters, totals), transaction detail. No IMAP, no edits, no rules, no import. Stored in both phone drivers (IndexedDB and native SQLite) behind `PhoneStore` (new stores / tables; `DB_VERSION` 2 -> 3, `schemaMax` follows; a new schema never breaks the contract tests). Entry point: a Settings / Profile row, NOT a new bottom tab and NOT a Home card [A], because the classic layout and its pinned files must not change (10r / 10t / 10u). If `classicParity` would change, STOP and ask.

**D10. Notifications.** Exe: the FinTray card window (and optional native notification), exactly FinTray's `alertPolicy` (credits / debits / minimum / highlight / digest). **PWA: none** (no service worker push, no Notification API). **Android app:** (1) a local notification when a new transaction arrives through sync while the app is alive; (2) an FCM push when the app is closed (D11). Notification text default is **generic** [A] ("New bank transaction"); amount-in-notification is an opt-in later step because it passes through Google (a data-only message does not reach JavaScript when the app is killed; showing an amount then needs a native `FirebaseMessagingService`, out of scope [CHECK]). Android 13+ permission request, notification channel and icon are part of the native bundle (D12).

**D11. Firebase (free).** Firebase's own pricing page lists Cloud Messaging as "No-cost" on the Spark plan with "No payment method needed" (read 2026-12-07; re-read in Phase 314). No Cloud Functions (needs the paid plan), no Blaze. The **sender is the exe**: after saving a new transaction it calls FCM HTTP v1 (`https://fcm.googleapis.com/v1/projects/<id>/messages:send`) with an OAuth 2.0 token made from the service-account key (scope `https://www.googleapis.com/auth/firebase.messaging`; the legacy server-key API is shut down). Phone push addresses (tokens) are stored per seat in a new table (SQL 26), written only by the phone, readable only by exes of the same company; dead tokens are pruned from FCM's error replies; a seat without `seeFintray` has no token stored. Two exes that both ingest the same mail send ONE push because the message carries the deterministic record id as the FCM collapse key / the phone de-duplicates by it. The Firebase project, `google-services.json` and the service-account key are the OWNER's to create (checklist); never commit them (`.gitignore`), never print them.

**D12. One native bundle, then everything over the air.** Phase 315 adds ALL native pieces in ONE APK (RELEASE C): `@capacitor/push-notifications`, `@capacitor/local-notifications`, `google-services.json` (git-ignored, injected by CI from a secret), notification icon + channel, permission flows, the installer plugin (D13), `FileProvider`, manifest entries; `app-native.json` `nativeSince` is bumped. **That is the last APK the owner has to install by hand.** Every later phase (FinTray pages, sync, flag, notification logic, the downloader's logic) ships as a web update. Native plugin versions are read from their CURRENT docs in Phase 314 and pinned (never from memory).

**D13. Automatic APK download (the update feature).** Manifest `quot3-web.json` gains `"format": 2` (additive; format 1 readers keep working): `apkSha256`, `apkSize`, `apkVersionCode`. The app (a) checks as today (45 s after start, every 6 h, button, and on resume); (b) when `minNative` > installed native level it **downloads `apkUrl` by itself** into app-private storage (resumable, one file kept, old file deleted), **Wi-Fi only by default** [A] (setting: "Also use mobile data"), never while storage is nearly full (the download itself is harmless, so no unsaved-bill check; only installing the APK needs the app to be closed by Android); (c) verifies **SHA-256 and size** before anything else (mismatch = delete, say so, retry next check); (d) shows a local notification **"Quot3 X.Y.Z is ready - tap to install"** and the same banner in About / the status line; (e) tapping it opens Android's own package installer through `FileProvider` (an install intent); the user taps **Install**; (f) if "Install unknown apps" is not yet allowed for Quot3, the app explains once and opens that Android settings screen. The same keystore must sign every APK (otherwise Android refuses; M26 section 8). **Never a silent install.** [CHECK] Android 12+ can skip the confirm step for updates from the same installer; do not rely on it. Web-only updates keep the M26 path (zip, SHA-256, Reload only through `canApplyUpdate`). The state machine (idle / checking / downloading / verifying / ready / failed) is pure and unit tested; the native download / install is a thin plugin.

**D14. Background download while the app is closed.** v1 downloads when the app runs (start, resume, 6 h timer). An optional periodic native job (WorkManager, about every 12 h, Android may delay it) is Phase 316 step (e); if it does not fit the session or fails twice it is logged as a standing gap, not forced [CHECK].

**D15. Import of the owner's existing FinTray data.** One-time **"Import my FinTray data"**: reads the old `fintray.db` (read-only, WAL-safe copy), `config.json`, `rules.json` and copies raw e-mails, transactions, links, user edits, rules, accounts and settings into Quot3 with counts before and after, in one transaction per batch, and a `pre-import` backup. The source is never modified or deleted. Re-running is a no-op (idempotent on `sha256`). The App Password is NOT importable (DPAPI is per user): the wizard asks for it once. [CHECK] real-data run is the owner's.

**D16. Reference folder.** `docs/reference/fintray/` (git-ignored; in the handoff zip only). Quot3 source never imports it (boundary test). `kotak_samples.txt` is private.

**D17. Data folder.** FinTray's "data folder" setting is dropped; everything lives under `%LOCALAPPDATA%\Quot3\` like all Quot3 data, with FinTray backups in `backups\` (or the user's chosen backup folder) [A].

## 4. How "full import" maps (feature checklist, every line must exist at the gate)

Kotak + generic + custom parsers and `rules.json` (aliases, categories, ignore list, extra patterns) · classify by body, OTP / login / marketing never stored · ingest, dedupe, reversal, echo detection · raw e-mail kept forever, re-parse · IMAP IDLE, catch-up, backfill, reconnect, sleep / Wi-Fi recovery, quarantine of bad mails · sender gate (SEARCH FROM, From check, DKIM / SPF / DMARC) · alerts (card / native / both, credits / debits, minimum, highlight, duration, sound, position, stack, max age, digest above, daily summary) · insights (balance gap, unusual payment, summary) · History (search, filters, notes, categories, tags, hide, export) · accounts and nicknames, totals options · backup (keep N, every N hours, folder) · scheduler (daily summary, backup) · autostart / start hidden · test alert, check now, pause · tray menu · first-run setup + "Test login". **Anything FinTray 1.0.2 does that is not on this list is found in Phase 314 by reading `docs/reference/fintray/src/renderer/*` and added.**

## 5. Phones: what exists where

| Side | FinTray | Notifications |
|---|---|---|
| Exe | full (mail, parse, alerts, History, Settings, import) | card window |
| Android app | read-only view (needs `seeFintray`) | local + FCM push |
| PWA | read-only view (needs `seeFintray`) | none |

## 6. Firebase facts (read 2026-12-07; re-read in Phase 314)

FCM is listed "No-cost" in the Spark plan, no payment method; HTTP v1 needs an OAuth 2.0 access token (legacy API shut down from 2024-07-22); the Capacitor push plugin needs `google-services.json` in the app module, Android 13+ needs the runtime notification permission, a channel must be created in code, and **data-only messages do not reach JS when the app is killed** (needs a native service); Doze can delay delivery (use high priority). Sources: firebase.google.com/pricing, firebase.google.com/docs/cloud-messaging/migrate-v1, capacitorjs.com/docs/apis/push-notifications.

## 7. Risks the owner must know

1. **Bank data in Supabase.** With sharing ON the transactions are readable data in the company Supabase project (RLS, no client encryption, as for bills). That is why it is opt-in and why `seeFintray` filters on the server. The owner decides (question 2).
2. **The missed-mail cause is not proven.** FinTray's catch-up reads correctly; suspects are the 6-hour alert cut-off with no summary, no resume trigger, and start-before-network. Phase 319 needs the owner's log. IMAP is unreachable from the sandbox; real Gmail is never "verified" by Claude.
3. **Native bundle is the one big manual step** (RELEASE C). Lose the keystore = uninstall everyone (M26). Firebase files are the owner's to create and keep private.
4. **Push reliability on Xiaomi / Oppo / Vivo-type phones** depends on battery settings only the owner can fix; never written "verified".
5. **Parser regression.** FinTray's parser / ingest tests are ported UNCHANGED in meaning; any failure is a stop sign.
6. **Phone schema bump** touches the daily-use PWA store: both drivers, contract tests, classic untouched; Phases 325 only after 323 / 324.
7. **Two exes, one mailbox** is safe because ingest is idempotent and ids are deterministic; the only visible effect is two cards (one per PC), by design.
8. **The reference folder holds private fixtures**; it must never reach GitHub or the exe.

## 8. Phases (summary; full entries in `PHASES.md`)

314 D contract freeze · 315 E native bundle + RELEASE C · 316 E automatic APK download · 317 E FinTray core port (pure + DB) · 318 E importer of the owner's FinTray data · 319 E mail engine + catch-up fix · 320 E main wiring (IPC, settings, vault, scheduler, background, tray, alert card) · 321 E desktop UI 1 · 322 E desktop UI 2 · 323 E sync 1 (opt-in, SQL, deterministic ids) · 324 E `seeFintray` + server filter · 325 E phone store + pages · 326 E FCM sender + phone notifications · 327 G QA gate + checklist · 328 E fix pack. Version numbers are assigned in Phase 314 (planned releases: C after 315, D after 316 [web], E after 322, F after 326, gate 327).

## 9. Open questions (owner, not yet answered; defaults above)

1. "try icon": the Windows tray icon, a side-rail icon, or both? [A: both]
2. May FinTray data sync through the company Supabase? [A: yes but opt-in, default OFF]
3. "Branch or main": two or more PCs each running the exe, all equal? [A: yes]
4. The FinTray log folder from a run that missed mail (needed by Phase 319).
5. Notification when the app is closed: needed in v1? [A: yes, generic text]
6. Amount in the notification (passes through Google) or generic text? [A: generic]
7. Is `seeFintray` OFF by default for staff seats right? [A: yes]
8. Automatic download on mobile data too, or Wi-Fi only? [A: Wi-Fi only, switch in Settings]
9. FinTray's own data-folder setting dropped in favour of Quot3's folder? [A: yes]
10. Standalone FinTray retired after the import is confirmed? [A: yes]

## 10. Not in this milestone

IMAP on the phone · editing FinTray on the phone · iOS · Play Store · PWA push or service-worker notifications · amount-in-notification through a native service · other banks beyond FinTray's parsers (extendable via rules) · Cloud Functions · a silent install.

---

## 11. Phase 314 corrections and answers (2026-12-07, docs only) — THIS SECTION AND `API_CONTRACTS.md` "Milestone 27" WIN over sections 3 and 8 above

The owner did not answer section 9 before Phase 314, so every [A] default stands. Reading the real code found these differences (full text: `API_CONTRACTS.md` M27-0):
1. **D13 "manifest format 2" is WRONG as written:** the installed apps' `parseManifest` rejects any `format` other than 1, so a format-2 manifest would freeze every installed app. The manifest stays `format: 1` and gains the optional fields `apkSha256`, `apkSize`, `apkVersionCode`.
2. **D1 `mailparser` 3.15.2 -> 3.15.0** (14-day rule). `imapflow` 2.12.2 stays.
3. **D11 "collapse key = record id" is wrong:** FCM allows 4 collapse keys per device and only replaces waiting messages. Constant collapse key `fintray` + per-transaction notification `tag` instead.
4. **D7 "new numbered migration" -> a separate `fintray.db`** (D18): bill wipe / restore / backup-cap must never touch the permanent bank history.
5. **D8 "the pull RPC skips fintray kinds" -> a separate `qt_fintray_pull`** (own cursor); `sn_pull` hides the kinds from everyone. SQL numbering stays 24 (records) / 25 (flag) / 26 (push tokens), run in that order; 24 works before 25.
6. **D14 closed:** no background download job in v1 (Phase 315 is the last native change and a job would need the whole update logic in Java). Say so now if you want it.
7. **D10 / section 6:** an amount in the push text does NOT need a native service when the message is a display (`notification`) message; it stays an opt-in later step, default OFF.
8. **New:** D18 separate database; D19 a seat without `seeFintray` uses FinTray locally but cannot share; D20 settings / rules / vault files; D21 Profile row and routes; D22 versions 0.1.69 - 0.1.78; D23 phone never writes FinTray; D24 notification channels; D25 "While you were away" is its own alert kind.
9. **FinTray 1.0.2 features missing from section 4 (found by reading `renderer/*`, `main/*`):** the **Parties** tab (totals per counterparty, by month), the **Needs review** queue (re-parse a mail, mark reviewed), the **Ignored subjects** list with learned patterns and a toggle, **learn category** from an edit, the **latest balances** strip, History keyboard keys (`/` search, Left / Right = previous / next day or month), deep link to one transaction's drawer, the "N new transaction(s)" toast on `txn:new`, the tray items "Latest alert" and "Open data folder" (the latter now opens Quot3's data folder), the daily summary card, "Copy email" and the Credits tab of Settings (kept as an About section), `mail:test` step-by-step result, `backfill:run` progress. Each is covered by an IPC channel in M27-3 and is part of the Phase 321 / 322 checklist.
10. **The likely cause of the first-run gap** (design D6, risk 2) is now stated precisely in M27-5: the mails are stored but the 6-hour `too_old` rule shows nothing and no summary exists. Still [A] until the owner's log (question 4).
