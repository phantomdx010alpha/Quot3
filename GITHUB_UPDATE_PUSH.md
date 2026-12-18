# GITHUB UPDATE PUSH — Guide for Claude and the owner

Read this whenever the owner asks for a change that must reach the installed Quot3 apps. It explains how updates are shipped and what Claude must hand back every time. Last verified working: 2026-10-13 (0.1.2 -> 0.1.3 update flow confirmed by the owner).

---

## 1. The setup in one paragraph

The code lives in the **public** GitHub repo `phantomdx010alpha/Quot3`. Pushing a git tag like `v0.1.4` starts the GitHub Action `.github/workflows/release.yml`. GitHub's Windows runner builds the installer and publishes it as a GitHub Release (`Quot3-Setup-X.Y.Z.exe`, its `.blockmap`, and `latest.yml`). Installed apps check that release (first check 45 s after launch, then every 6 h, or the "Check for updates" button), download the newer installer in the background, and install only when the owner clicks **Restart**. **Nothing is built on the owner's PC. `npm run dist` is not part of releasing.**

Key facts:

| Thing | Value |
|---|---|
| Repo | `github.com/phantomdx010alpha/Quot3` (must stay public: the app cannot read a private repo's releases) |
| Update address in the app | `github:phantomdx010alpha/Quot3` (Settings > Updates). **Hardcoded in the app since 0.1.4** (`DEFAULT_GITHUB_FEED` in `src/shared/updater.ts`, used by `updaterPort.ts` when the Settings box is empty), so a fresh install needs nothing typed. If the repo is ever renamed or moved, change that constant and ship a new version (an address typed in Settings overrides it) |
| Owner's local repo folder | `C:\Users\Ankush\Desktop\vvvv\release\quot3` (has the `.git` folder) |
| Release trigger | pushing a tag `vX.Y.Z` that equals `"version"` in `package.json` |
| Token | none needed; the workflow uses GitHub's automatic `GITHUB_TOKEN`. Never put a token in the repo or in a message |

---

## 2. What Claude must do for EVERY change request

1. Read `CLAUDE_MUST_READ.md` as usual, then this file. Make the change with `str_replace` (never rewrite whole files).
2. **Bump the version** to the next patch (`0.1.3` -> `0.1.4`) in all three places, or the update will not be offered:
   - `package.json` -> `"version"`
   - `package-lock.json` -> the first `"version"` (top of file) **and** the one under `"packages": { "": { ... } }`
3. Update the tests that pin whatever changed. Do not run `npm run build` / `dist` (not needed). Run `typecheck` and the relevant tests if a `node_modules` is available; if not, say plainly that nothing was run.
4. Add a short entry at the bottom of `PHASE_STATUS.md` (what changed, new version, what was NOT run).
5. Hand back **both**:
   - **Changed-files zip**: only the files that changed, keeping their folder structure, so the owner can extract it over the repo folder. Name it `quot3_vX.Y.Z_changed_files.zip`.
   - **Full project zip** per `CLAUDE_MUST_READ.md` section 8, named `quot3_phase144_vX.Y.Z.zip` (or the real phase name). It has no `.git` folder.
6. End the reply with the **push steps from section 3, with the real version number filled in** and a list of the files with their locations.
7. Tell the owner anything that changes behaviour for existing data (e.g. column order and pasted data), and what Claude did not test.

Do not touch these unless the owner asks, because they took several rounds to get right: the `publish:` block in `electron-builder.yml`, `src/main/services/updaterPort.ts`, `.github/workflows/release.yml`, the `.gitignore` entry for `docs/reference/legacy_import/Bills_JSON.zip`.

---

## 3. Push steps (Claude pastes these to the owner, with the version filled in)

1. Extract the **changed-files zip** over the repo folder `C:\Users\Ankush\Desktop\vvvv\release\quot3` and choose "Replace the files". (Do not push from a fresh unzip of the full zip: it has no `.git` folder and would not be linked to GitHub. If the full zip is used, copy its contents over the repo folder instead.)
2. Open the repo folder in VS Code, then **Terminal > New Terminal**, and run (replace `X.Y.Z`):

```powershell
git add .
git commit -m "Short description, version X.Y.Z"
git push origin main
git tag vX.Y.Z
git push origin vX.Y.Z
```

3. Open `github.com/phantomdx010alpha/Quot3/actions`. A run called **Release** appears; it takes about 3 to 5 minutes. Green tick = done.
4. Open **Releases** and check that `vX.Y.Z` has all three files: `Quot3-Setup-X.Y.Z.exe`, `Quot3-Setup-X.Y.Z.exe.blockmap`, `latest.yml`.
5. Open the installed Quot3 > **Settings > Updates > Check for updates**. It shows "Downloading version X.Y.Z", then "Version X.Y.Z is ready". Click **Restart**. Settings should then say the new version.

Rules: the tag must match the `package.json` version (the workflow stops with an error if not). A published version number is never reused: a broken release is fixed by shipping a higher number. Docs-only changes need only `git add/commit/push origin main`, with no tag and no release.

---

## 4. Setting up a new PC

Download `Quot3-Setup-X.Y.Z.exe` from the latest GitHub Release and run it. The first time Windows shows a blue SmartScreen warning because the installer is not code-signed: click **More info > Run anyway**. From 0.1.4 on the update address is built in, so nothing needs typing. (Installs of 0.1.2 / 0.1.3 still have the address typed in Settings; that keeps working and they update to 0.1.4 normally.) Bills and settings live in `%LOCALAPPDATA%\Quot3`, separate from the program, so updating or reinstalling keeps them.

Any install older than 0.1.2 can never update itself (an updater bug fixed in 0.1.2); it needs the newest installer run by hand once.

---

## 5. Troubleshooting

| What you see | Cause and fix |
|---|---|
| Actions tab shows **no run** after the push | The tag was not pushed. Run `git ls-remote --tags origin`; if the tag is missing, `git tag vX.Y.Z` then `git push origin vX.Y.Z` |
| Run is red: "Tag ... does not match package.json version" | Version in `package.json` differs from the tag. Fix the version or tag. Delete a wrong remote tag with `git push origin --delete vX.Y.Z` |
| Run is red with `422 already_exists` / the release has only the `.blockmap` | Upload race (installer and blockmap both created the release). The workflow now creates the release first, so this should not recur. If it does: Actions > the run > **Re-run all jobs** |
| Run is red somewhere else | Open the run > the failed step > send the last ~40 lines to Claude |
| Release exists but the app says "No update information was found" | The release has no `latest.yml`, or it is a draft, or the repo is private. Check the three files; re-run the job |
| App says "Could not check for updates" | Open `%LOCALAPPDATA%\Quot3\logs\quot3.log` (Win+R), find the last `Update check failed` line and send it to Claude. Also check the address is exactly `github:phantomdx010alpha/Quot3` (not an https link, no `.git`) |
| App says "Quot3 is up to date" but a newer release exists | The release version is not higher than the installed one, or the release is a draft |
| "Updates are not available here" | The app is running from source (`npm run dev`). Updates only work from an installed copy |
| SmartScreen warning on install | Expected while unsigned. Do **not** set `publisherName` in `electron-builder.yml` until a real certificate exists, or updates will fail verification (`docs/RELEASE_SIGNING.md`) |

Finding the app log without VS Code: **Win + R**, paste `%LOCALAPPDATA%\Quot3\logs`, Enter, open `quot3.log` in Notepad, Ctrl+F `Update check failed`.

---

## 6. For the owner: how to ask for a change

Start a Claude session with the zip and a message like:

> Read `CLAUDE_MUST_READ.md` and `GITHUB_UPDATE_PUSH.md` first. Change: (say what you want, in plain words, and where in the app). Give me the changed-files zip, the full zip, and the push steps with the new version number.

Good requests say **where** (which page, which format, GST or non-GST) and **what should happen**. After Claude replies, follow section 3. If anything goes red or the app does not update, send Claude a screenshot of the Actions run or the log line from section 5.

---

## 7. Known history (so nobody repeats it)

- 0.1.0 and 0.1.1: the updater never worked inside the packaged exe (`Cannot set properties of undefined (setting 'autoDownload')`). Cause: `electron-updater` is CommonJS and `autoUpdater` is not visible as a named export after bundling; fixed in 0.1.2 by also reading `default.autoUpdater` in `updaterPort.ts`.
- 0.1.2 and 0.1.3 first runs: release came out with missing files (`422 already_exists`) because two uploads raced to create the release; fixed by creating the release first in the workflow.
- The release repo is public, so the source is public. `docs/reference/legacy_import/Bills_JSON.zip` (real customer data) is in `.gitignore` and must never be pushed.
- 0.1.5: Settings > Updates > Choose app version (rollback). The workflow's "Create the GitHub release first" step writes `schema: N` (N = number of `src/main/db/migrations/*.sql`) at the top of the release notes; the app reads it to refuse versions that would make the bills read-only. Do not delete that line from release notes. Releases 0.1.2-0.1.4 have no line and count as schema 8. Choosing a version sets `updates.pinnedVersion` and switches `updates.auto` off (older builds only know `updates.auto`); "Back to latest" undoes it.
- Not done yet: code signing (unsigned installer), a beta channel, and the Phase 69 release gate.
- 0.1.7: Milestone 14 (Phases 145-153): party list full names, History by invoice number, toolbar names, print fit-to-page, Stock transfer (Alt+4), Hybrid format (Alt+3). First release with migration `0008_hybrid_second_table.sql`, so the release notes line is `schema: 9`; a rollback to 0.1.2-0.1.6 is blocked once the database is on schema 9.
- 0.1.7 also includes: several windows in one process (launching Quot3 again opens a new window); a save made second gets the next free PO and says so (Phase 154). No further schema change.
- 0.1.8: Create bar format is a dropdown, wider party name / phone / transport. (Phases 154 multi-window and 155 HD image were prepared during 0.1.7 work; if they were not in the pushed 0.1.7 they ship here.)
- 0.1.9: History shows only the last N days by default (Settings > Behaviour > History shows bills of the last (days), default 30, 0 = all); a search or a From / To range still finds older bills.
- 0.1.12: Milestone 15 (Phases 158-164), legacy watch: background mode (start at Windows sign-in, tray, close-to-tray, wake rescan; all OFF by default), automatic import of the legacy software's JSON folder with a content fingerprint (duplicates under another PO skipped, edited copies update the bill as a new revision, uncertain ones go to Needs review), Activity log with Undo, new Settings section "Background and legacy watch". Migration `0009_legacy_watch.sql`, so the release notes line is `schema: 10`; a rollback to 0.1.2-0.1.11 is blocked once the database is on schema 10 (0.1.7-0.1.11 stay at schema 9). (0.1.10 / 0.1.11 notes: see PHASE_STATUS.md.) First thing to verify on a real PC: bills imported on one PC arrive on the others through real sync.
- 0.1.13: print and image copy headers are now "S.No" and "Qty" by default (so they stay on one line), and every printed column header can be changed in Settings > Print (stored as `print.headerLabels`, blank = default). The Create screen keeps "Sl.No" / "Quantity". No schema change (`schema: 10`).
- 0.1.14 (Milestone 16, Themes 2.0): richer theme files (schema 2: gradients, fonts, shapes, animation presets, 3D backgrounds with Three.js), Settings controls for visual effects, and theme sharing between PCs through the shared notebook (switch OFF by default). New Supabase file `supabase/sql/17_themes.sql` must be run by the owner once (checklist F in `docs/SUPABASE_MIGRATIONS.md`) before sharing can work; the app's own database is unchanged (`schema: 10`). New dependency: `three` (pinned).

## 8. The phone version (Milestone 17; shell BUILT in Phase 174 / 0.1.15, not yet deployed)

Written 2026-10-21 (docs only). Desktop release steps in sections 2-3 are unchanged.
- The phone app is a second build of the same repo (`build:pwa`). **Vercel builds it on push**; no tag is needed for the phone. Tag a desktop release only when the desktop installer actually changes.
- Each code phase of Milestone 17 still bumps the version in `package.json` and both spots at the top of `package-lock.json` (section 2). One version number serves both platforms; the phone About page and the service-worker cache name use it. Placeholders: 0.1.15 ... 0.1.28, then 0.2.0 for the first public phone release.
- **Which branch is production on Vercel is Q8** (default [A]: a separate `pwa` branch until 0.2.0, so unfinished phone work cannot reach the live link by accident; other branches get preview URLs). Phase 174 built to that default and `vercel.json` sets `git.deploymentEnabled.main = false` (pushes to `main` build nothing on Vercel). If you choose `main` instead, change that line to `true`.
- **Vercel set-up (owner, once; [A] unconfirmed, nothing here was run on Vercel):** (1) Vercel -> Add New Project -> import the GitHub repo. (2) Framework Preset: Other. Leave build / output / install fields empty: `vercel.json` sets `npm ci --ignore-scripts`, `npm run build:pwa` and output `dist-pwa`. (3) Settings -> Git -> Production Branch: `pwa`; create that branch from the current code (`git checkout -b pwa && git push -u origin pwa`). (4) Open the deployment link on the phone in Chrome, menu -> Install app, open About and read the version (0.1.15) and the capability list, then report what you see. Roll back = redeploy an older deployment.
- The desktop release workflow is not changed by the phone: pushing the `v0.1.15` tag is not needed for this phase (the desktop did not change).
- **Roll back:** in Vercel, redeploy a previous deployment (no code change needed).
- **No secrets in Vercel.** The Supabase URL and anon key are typed by the owner in the phone app, as on desktop. Never commit keys, passwords or the anon key.
- The desktop `schema: N` release-notes line counts `src/main/db/migrations/*.sql` only; the phone's IndexedDB version is not counted.
- **Install on Android (owner):** open the Vercel link in Chrome, menu -> Install app. **Update:** open the app and accept the "New version, reload" prompt (it waits until no bill is unsaved).
- 0.1.29 (Phase 187b): the phone now has the real Supabase transport. It uses the SAME Supabase project and license key as the desktop (own seat login, own branch). No SQL and no desktop change, so no desktop tag. Push to `main`, then merge / push the same commit to the `pwa` branch (`git checkout pwa; git merge main; git push; git checkout main`) so Vercel builds it.
- 0.1.30 (Phase 187c): phone Settings sub pages, About page and the Windows app's built-in themes. Phone only: no desktop change, no tag, no SQL. Same push steps as 0.1.29 (push `main`, then merge into `pwa`).
- 0.1.31: DESKTOP release. Settings > Sync > Show license key (decrypts the stored key on a signed-in PC, shows it 30 s, Copy). First desktop release since 0.1.14: the phone phases 173-187 changed no desktop file, so it carries only this feature. No schema change (`schema: 10`). Tag `v0.1.31` after pushing `main`; then merge `main` into `pwa` so the phone shares the version number.
- 0.1.51 [A]: Milestone 21 (Phases 218-221): the app remembers the previous page and your position (Esc goes one page back), PageUp / PageDown step through bills opened from a list and through parties on Customers / History / Items sales, Ctrl+PageUp / Ctrl+PageDown page the grid in a stepped bill. UI only: no schema change (the release-notes `schema:` line stays as for 0.1.49). Run `docs/M21_OWNER_CHECKLIST.md` on a real PC. Skip the tag if M21 and M22 ship together.
- Docs-only changes: commit and push, no tag, no version bump.

## 9. The local AI model (Milestone 22, from 0.1.52)

- The release Action now runs a step "Fetch the AI model" (`node --experimental-strip-types tools/fetch-ai-model.mjs --skip-if-unpinned`) before the build and caches `resources/ai-models` by the hash of `src/shared/ai/modelConfig.ts`. The model files are NOT in the repo or the zip (`resources/ai-models/` is git-ignored).
- While `revision` and the SHA-256 values in `modelConfig.ts` are empty, the step is skipped and the installer has no model (Settings > AI says "Not installed"). Once the owner has pinned them (see `docs/M22_OWNER_CHECKLIST.md` section 1), the Action downloads the pinned revision, checks every file's SHA-256 (it refuses on a mismatch) and packages it through `extraResources`. The installer and the update download are then about 100+ MB bigger.
- Local build (only if you ever build on your PC; releasing never needs it): run `node --experimental-strip-types tools/fetch-ai-model.mjs` once in the repo folder before `npm run dist`. First time only: add `--allow-unpinned`; it prints the commit and the hashes to paste into `modelConfig.ts`.
- The app never downloads the model and never uses the network for AI.

## 10. The Price List (Milestone 23; built in Phases 233-248, release 0.1.55 [A] prepared in Phase 249, not yet pushed or tagged)

- Migration `0011_price_list.sql` is the 12th desktop migration (0000-0010 are the 11 that exist today), so the workflow's release-notes line becomes `schema: 12` automatically (it counts `src/main/db/migrations/*.sql`).
- The owner must run `supabase/sql/18_price_list.sql` ONCE on Supabase before the Price List syncs (checklist G in `docs/SUPABASE_MIGRATIONS.md`); without it the app still works on one PC and shared sync keeps working for everything else. The sandbox never runs it.
- Versions [A]: Phases 233-248 kept 0.1.52 in the files; the gate (Phase 249) bumped `package.json` and both spots of `package-lock.json` to 0.1.55 (skipping 0.1.53 / 0.1.54, which were never released). Phone phase 247 (bill features) was skipped by the owner.
- Phase 249 release: tag `v0.1.55` after the push steps in section 3. Order for the owner: run Supabase files 18, 19 and the log file ONCE, push + tag, install, then fill `docs/M23_OWNER_CHECKLIST.md`. The phone deploys from the `pwa` branch (section 8): merge `main` into `pwa` after the push. The phone is deployed from the `pwa` branch as in section 8.
- The legacy `bills_data.db` is private business data: never commit it (it is in `.gitignore`).

## 11. Milestone 24 (Phases 251-274; planned 2026-11-13; Release B steps in 11b)

- Release A = **0.1.56 [A]**, prepared by Phase 256 (quick fixes 251-254 and the price-rights fix 255-256 if done). Owner order: run `supabase/sql/21_price_perms_bell.sql` once on each company project (after 18, 19, 20), then push + tag `v0.1.56`, install, test two seats.
- Release B = **0.1.57 [A]**, prepared by the gate Phase 273 (master, one-code onboarding, seats, profile). Owner order: create the master Supabase project and follow `docs/MASTER_OWNER_SETUP.md` (master SQL `supabase/master/M01..`, deploy the Edge Functions, set the secrets, mint an enrol token), THEN push + tag `v0.1.57`, install, link the first company, fill `docs/M24_OWNER_CHECKLIST.md`.
- A phase other than 256 and 273 does NOT bump the version. The same push steps as section 3 apply; always hand back the changed-files zip, the full zip and the steps with the real version number.
- Do not build the exe locally; GitHub does it.

## 11b. Release B = 0.1.57 [A] (Phase 273, 2026-11-14): exact steps for the owner

What it contains: Phases 257-272 (master project, one-code phone onboarding, Seat-1 "Company seats", silent adopt / re-credential on PC and phone, company profile on PC print / image and on the phone). With NO master configured the app behaves exactly like 0.1.56.

**Master deploy order (once, details in `docs/MASTER_OWNER_SETUP.md`):**
1. Make the master Supabase project (2FA on, sign-ups OFF).
2. Run `supabase/master/M01_tables.sql`, `M02_rls.sql`, `M03_helpers.sql` in that order in the MASTER project only.
3. `node tools/master-cli.mjs init`; set `MASTER_KEK`, `MASTER_PEPPER`, `ALLOWED_ORIGIN` as function secrets.
4. `node tools/master-cli.mjs bundle`, then deploy the 13 functions with `--no-verify-jwt`.
5. **Put the master Project URL and anon key into `src/shared/master/config.ts` (`MASTER_URL`, `MASTER_ANON`; both are public values, NEVER the service_role key) before you commit.** Left empty, 0.1.57 ships with the master switched off (the safe default). Claude does not know these values; paste them yourself or give them to a Claude session to edit that one file.
6. Company projects need `supabase/sql/21_price_perms_bell.sql` if not already run (release 0.1.56 step 1).

**Then push and tag:**
1. Extract the **changed-files zip** over the repo folder, "Replace the files".
2. In the repo folder:

```powershell
git add .
git commit -m "Release B: master, one-code onboarding, company seats, company profile, version 0.1.57"
git push origin main
git tag v0.1.57
git push origin v0.1.57
```

3. Wait for the **Release** run (green tick); check `Quot3-Setup-0.1.57.exe`, its `.blockmap` and `latest.yml` are on the release; Settings > Updates > Check for updates > Restart.
4. Phone: merge `main` into `pwa` after the push (section 8).
5. Fill `docs/M24_OWNER_CHECKLIST.md` on real devices and send Claude the failed lines (Phase 274).

## 11a. Release A = 0.1.56 [A] (Phase 256, 2026-11-13): exact steps for the owner

What it contains: Phases 251-256 (Dashboard five tiles, one Price List search, phone stacked prices, AI off by default, price rights: automatic refresh + visible "Rights of this seat" block, a rights change rings the doorbell, refusals say "needs Overwrite" / "needs Add" / "needs Edit" / "needs Delete" / "needs Structure"). Phase 249 (0.1.55) was never pushed or tagged, so 0.1.56 also carries the whole Price List (Milestone 23): run Supabase files 18, 19, 20 and 21 in that order. [A]

1. **Supabase FIRST** (SQL editor, once per company project, in this order, skipping any that were already run): `supabase/sql/18_price_list.sql`, `19_price_perms.sql`, `20_price_log.sql`, then `21_price_perms_bell.sql`. Never edit a file after it was run. Each one is safe to run twice. The sandbox never runs them: checklist G in `docs/SUPABASE_MIGRATIONS.md` is yours to tick.
2. Extract the **changed-files zip** over the repo folder and choose "Replace the files" (see section 3, step 1).
3. In the repo folder run:

```powershell
git add .
git commit -m "Release A: price rights, Dashboard, Price List fixes, version 0.1.56"
git push origin main
git tag v0.1.56
git push origin v0.1.56
```

4. Wait for the **Release** run on GitHub Actions (green tick), check `Quot3-Setup-0.1.56.exe`, its `.blockmap` and `latest.yml` are on the release, then Settings > Updates > Check for updates > Restart.
5. Phone: merge `main` into `pwa` after the push (section 8).
6. Check with two seats: seat 1 changes a flag in Settings > Price List > Who can edit; seat 2 (PC and phone) shows the new rights within seconds without opening the Price List (Settings > Price List > "Rights of this seat" shows when it last checked); seat 2 trying a change it may not make says "needs Overwrite" (or the flag it lacks).

## 12. Milestone 25 (Phases 275-297; planned 2026-11-24): releases A, B, C

**Status 2026-11-25: all three sets of steps are written (12a, 12b, 12c); 12c (0.1.64, Phase 296) carries everything, so the earlier tags are optional.** Originally planned only; each release phase wrote its own exact steps here (12a, 12b, 12c) with the real version number, as Phases 256 and 273 did for 11a and 11b. Versions are placeholders [A]: **A = 0.1.62** (Phase 277: backups, phone share row, Country Wars; no Supabase step), **B = 0.1.63** (Phase 284: Payments), **C = 0.1.64** (Phase 296: rights, protection, restore, diff, Profile). Current code before M25 is 0.1.61; if the owner has pushed something newer, the phase that bumps checks `package.json` and never reuses a published number.
**Supabase order the owner will be given (never run from the sandbox):**
- Before release B reaches phones: master project `supabase/master/M05_payments.sql`, then `supabase functions deploy payments-get payments-set` (and, only if the phase says so, the other master functions).
- Before release C reaches phones: every company project `supabase/sql/23_seat_rights.sql` (it seeds all existing seats with every right, so nothing is restricted until seat 1 changes it).
- Update seat 1's PC to the release first, then the phones.
Each release is pushed like the earlier ones: extract the changed-files zip over the repo, `git add .`, `git commit`, `git push origin main`, tag `v<version>` (the GitHub Action builds the installer).

## 12a. Release A = 0.1.62 [A] (Phase 277, 2026-11-24): exact steps for the owner

What it contains: Phase 275 (desktop keeps the newest 3 automatic backups and 3 per safety kind; surplus dropped at the first start), Phase 276 (phone share image / PDF no longer shows the "Adjustments total" row), Phase 277 (Country Wars in the desktop Games list, fonts bundled, no internet needed). **No Supabase step, no SQL, no function deploy, no master change.** The version is [A]: if you have pushed something newer than 0.1.61, tell the next session and the number moves up.

1. Extract the **changed-files zip** (`quot3_phase277_changed_files.zip`) over the repo folder `C:\Users\Ankush\Desktop\vvvv\release\quot3`, choose "Replace the files". If you did not push Phases 275 and 276 yet, extract their changed-files zips first, in order (or use the full zip contents over the repo folder; never push from a fresh unzip, it has no `.git`).
2. In VS Code, **Terminal > New Terminal**:

```powershell
git add .
git commit -m "Phases 275-277: backups keep newest 3, phone share row, Country Wars, version 0.1.62"
git push origin main
git tag v0.1.62
git push origin v0.1.62
```

3. Open `github.com/phantomdx010alpha/Quot3/actions`; the **Release** run takes about 3 to 5 minutes; green tick = done.
4. Open **Releases** and check that `v0.1.62` has `Quot3-Setup-0.1.62.exe`, `Quot3-Setup-0.1.62.exe.blockmap`, `latest.yml`.
5. In the installed Quot3: **Settings > Updates > Check for updates**, then **Restart** when it says 0.1.62 is ready.

**Owner checks on the real PC (not done in the sandbox):** (a) open the backups folder after the first launch: 14 old automatic files become 3, manual files stay; (b) Settings > Backup shows the new sentence; (c) share a phone bill with an adjustment row as image and PDF: no "Adjustments total" line; (d) Games > Country Wars opens, the fonts look right, flags show, sound works, and it plays offline; Games > Credits and licences lists it as "Owner" with no repo line.

## 12b. Release B = 0.1.63 [A] (Phase 284, 2026-11-24): exact steps for the owner

What it contains: the phone Payments feature (Phases 279-284): the company payments list on the master, the Payments page and editor, and "Share QR" for a bill (the bill's grand total in the amount box, editable; "Pick a bill" on the Payments page). **This release HAS a Supabase step. Do it BEFORE the phones get 0.1.63.** The version is [A]: if you pushed something newer than 0.1.62, tell the next session and the number moves up.

**Phase 282 (the QR library and the QR picture) is NOT in this build** (see PHASE_STATUS.md). Until it is done, the QR card on the phone says "The QR picture could not be drawn on this phone." Do not hand 0.1.63 to staff before Phase 282 is in, or hold the release.

**Deploy order (never run from the sandbox; you run these yourself):**
1. Master Supabase project, SQL editor: run `supabase/master/M05_payments.sql` (safe to run twice).
2. In a terminal in the repo folder: `supabase functions deploy payments-get payments-set` (use the same project / flags you used for the earlier master functions).
3. Only then push and tag, as below.

1. Extract the **changed-files zip** (`quot3_phase284_changed_files.zip`) over the repo folder `C:\Users\Ankush\Desktop\vvvv\release\quot3`, choose "Replace the files". If you did not push Phases 279-283 yet, extract their zips first in order, or copy the full zip contents over the repo folder (never push from a fresh unzip: it has no `.git`).
2. In VS Code, **Terminal > New Terminal**:

```powershell
git add .
git commit -m "Phases 279-284: phone Payments, bill to QR, version 0.1.63"
git push origin main
git tag v0.1.63
git push origin v0.1.63
```

3. Open `github.com/phantomdx010alpha/Quot3/actions`; the **Release** run takes about 3 to 5 minutes; green tick = done.
4. Open **Releases** and check that `v0.1.63` has `Quot3-Setup-0.1.63.exe`, `Quot3-Setup-0.1.63.exe.blockmap`, `latest.yml`.
5. In the installed Quot3: **Settings > Updates > Check for updates**, then **Restart** when it says 0.1.63 is ready. Update seat 1's PC first, then the phones.

**Owner checks on a real phone (not done in the sandbox):** (a) Payments page opens from a new layout and shows your payees; (b) open a bill, tap Share QR: the amount is the bill's final total (with round-off), you can change or clear it; (c) the QR image names the bill (PO number and party name only, no address or phone) and goes to WhatsApp as its own picture, never inside the bill image; (d) a real UPI app scans it and shows the right payee and amount; (e) Classic layout has no Payments or Share QR yet (needs your approval, see PHASE_STATUS.md).

## 12c. Release C = 0.1.64 [A] (Phase 296, 2026-11-25): exact steps for the owner

What it contains: everything since 0.1.61 that is not yet on GitHub. Phases 275-277 (backups keep the newest 3, phone share row, Country Wars), 279-284 (phone Payments, bill to QR), 285-291 (per-phone rights), 292-295 (data protection, restore after a wipe, daily self-check, Profile page). The version is [A]: if you have pushed something newer than 0.1.61 (check `github.com/phantomdx010alpha/Quot3/releases`), tell the next session and the number moves up. A published number is never reused. **If you have NOT pushed 0.1.62 and 0.1.63, you do not need to: this one release carries all of it; skip the tags `v0.1.62` and `v0.1.63` (the steps of 12a and 12b are only needed if you want those tags).** Only the Supabase steps of 12b and below still matter.

**Phase 282 (the QR library and the QR picture) is still NOT built.** Until it is, the QR card on the phone says "The QR picture could not be drawn on this phone." Everything else in Payments works. Either hold the release for Phase 282 or release knowing the QR picture is missing; the checklist lines that need it are marked BLOCKED.

**Deploy order (never run from the sandbox; you run these yourself):**
1. **Master** Supabase project, SQL editor: run `supabase/master/M05_payments.sql` (safe to run twice). Then in a terminal in the repo folder: `supabase functions deploy payments-get payments-set` (same project and flags as the earlier master functions). If you never ran `M04_seats_50.sql` (0.1.61), run it too.
2. **Every company project**, SQL editor: run `supabase/sql/23_seat_rights.sql`. It gives every existing seat every right, so nothing is restricted until seat 1 changes it. (Also `22_seat_reuse.sql` if never run.) Company SQL 23 comes BEFORE the phones get 0.1.64; an old phone or a company without it keeps working with everything allowed.
3. **Then** push and tag, as below.
4. Update seat 1's PC to 0.1.64 first, then the other PCs, then the phones.

1. Extract the **changed-files zip** (`quot3_phase296_changed_files.zip`) over the repo folder `C:\Users\Ankush\Desktop\vvvv\release\quot3`, choose "Replace the files". If you did not push the earlier phases, copy the contents of the FULL zip over the repo folder instead (never push from a fresh unzip: it has no `.git`).
2. In VS Code, **Terminal > New Terminal**:

```powershell
git add .
git commit -m "Milestone 25: backups, phone Payments, per-phone rights, restore, self-check, Profile page, version 0.1.64"
git push origin main
git tag v0.1.64
git push origin v0.1.64
```

3. **Phone (PWA):** no tag is needed. Vercel builds the `pwa` branch (`vercel.json` turns `main` off), so after the push above, in the same terminal:

```powershell
git checkout pwa
git merge main
git push origin pwa
git checkout main
```

   Then open the Vercel link on the phone; accept the "New version, reload" prompt; Profile (or About) must say 0.1.64. If the `pwa` branch does not exist yet, see section 8 (`git checkout -b pwa && git push -u origin pwa`).
4. Open `github.com/phantomdx010alpha/Quot3/actions`; the **Release** run takes about 3 to 5 minutes; green tick = done.
5. Open **Releases** and check that `v0.1.64` has `Quot3-Setup-0.1.64.exe`, `Quot3-Setup-0.1.64.exe.blockmap`, `latest.yml`.
6. In the installed Quot3: **Settings > Updates > Check for updates**, then **Restart** when it says 0.1.64 is ready.

**Owner checks:** fill `docs/M25_OWNER_CHECKLIST.md` on the real PC and a real Android phone and send the failures back as a Phase 297 fix pack. Rights hide and block things inside the app only; the shared bill image still carries the customer address and contact (owner decision D6). Never describe the rights as "secure".

## 12d. Release 0.1.65 [A] (Phase 298, the work planned as Phase 282, built late, 2026-11-25): the QR picture

What it contains: Phase 298 only (the QR picture, planned as Phase 282). The phone Payments QR now draws (the matrix and the branded picture, offline, no network) and Share QR / Save work. New dependency `qrcode-generator@2.0.4` (`package.json` + `package-lock.json` change). **No SQL, no function deploy, no Supabase step.** The desktop app has no change, so **no tag is needed** (the phone is built by Vercel from the `pwa` branch); tag `v0.1.65` only if you also want the desktop version number to move, which gives an installer with no desktop change. Version 0.1.64 stays as published.

1. Extract `quot3_phase298_changed_files.zip` over the repo folder (replace files). It also contains `package.json` and `package-lock.json`.
2. In VS Code, **Terminal > New Terminal**:

```powershell
git add .
git commit -m "Phase 298: phone QR picture (qrcode-generator 2.0.4), version 0.1.65"
git push origin main
git checkout pwa
git merge main
git push origin pwa
git checkout main
```

3. Vercel builds the `pwa` branch (Deployments page: wait for Ready). On the phone: open the app, accept "New version, reload", Profile says 0.1.65.
4. Then redo the checklist lines D6-D8 and D10 in `docs/M25_OWNER_CHECKLIST.md` (a real UPI app scan, WhatsApp share of the QR image).

## 13. Milestone 26 (Phases 299-313; PLANNED 2026-12-02, nothing built or run): the Android app in the same release

**Status (Phase 312, 2026-12-02): Milestone 26 is built; the workflow, the signing, the updater and the update prompt exist (13a, 13b); the gate release is 13c (0.1.68 [A]). None of it was run on GitHub or on a phone from the sandbox. Sections 1-12 and the exe steps are unchanged.** Each release phase writes its own exact steps here with the real version (13a = Release A in Phase 309, 13b = Release B in Phase 311, 13c = the gate in Phase 312), as Phases 256, 273 and 296 did. Until Phase 309 NOTHING in this guide changes: the exe is released exactly as in sections 1-5 and the PWA exactly as in sections 8 and 12d.
**What will change from Phase 309 on (so nobody is surprised):**
- ONE tag `vX.Y.Z` builds the Windows installer AND a signed Android APK, and ONE release carries: `Quot3-Setup-X.Y.Z.exe`, its `.blockmap`, `latest.yml`, `Quot3-X.Y.Z.apk`, `quot3-web-X.Y.Z.zip`, `quot3-web.json` (uploaded last). The tag still must equal `package.json` `"version"`.
- **The old rule "phone only: no tag" stops being enough for the APP.** The PWA on Vercel still deploys from the `pwa` branch with no tag. An installed Android app only receives a change when a tag is pushed (its update comes from the release). A tag also rebuilds the exe, so installed PCs will offer an update that has no desktop change; that is harmless and expected.
- The Android job is separate from the desktop job: if it fails (red), the exe is still published by its own job; fix and re-run the failed job, or ship the next higher version. The app's update only sees a release once `quot3-web.json` exists.
- **One-time owner setup before 309** (full steps in `docs/ANDROID_SIGNING.md`, written in Phase 309): make the keystore with `keytool`, keep TWO backups, add the four secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`. Never commit the keystore, never paste a password anywhere. **If the keystore is lost, no new APK can be installed over an old app: everyone uninstalls first and the app's local data is gone (sync and Export are the safety net).**
- Installing: download the APK from the release page on the phone, allow "install unknown apps" once, tap "Install anyway" if Play Protect asks. Updating the web layer needs no APK: the app checks, downloads, and the owner taps Reload.
- `release.yml` may be edited only in Phase 309 (the one phase the owner allows to); the desktop steps are copied unchanged. Do not touch `electron-builder.yml`, `updaterPort.ts` or the `publish:` block.

**Phase 299 note (2026-12-02, docs only):** the exact job layout of `release.yml` (create-release -> desktop -> android, manifest uploaded last), the release asset names, the `versionCode` rule (0.1.66 = 166) and the keystore plan are frozen in `API_CONTRACTS.md` M26-8, M26-9 and M26-12. Nothing in sections 1-12 changes until Phase 309; this phase pushed no tag and bumped no version.


## 13a. Release A = 0.1.66 [A] (Phase 309, 2026-12-02): the first release that carries the Android app. Exact steps for the owner

**Phase 309 changed `.github/workflows/release.yml` (the one phase allowed to). Nothing was run on GitHub from the sandbox: the first real run is yours.** What the workflow is now: THREE jobs. `release-notes` (ubuntu) checks the tag and creates the release with the `schema: N` first line; `desktop` (windows) is the old exe build, its steps unchanged; `android` (ubuntu) runs beside `desktop`, builds and signs the APK and uploads `Quot3-0.1.66.apk`, `quot3-web-0.1.66.zip` and, LAST, `quot3-web.json`.

**Before the push (once; skip if done): `docs/ANDROID_SIGNING.md` steps 1-4** (keystore, two backups, four GitHub secrets). Without them the exe still builds, the Android job stops at the signing step naming the missing secret, and the manifest is never uploaded, so installed apps see no update.

1. Extract the changed-files zip over `C:\Users\Ankush\Desktop\vvvv\release\quot3` ("Replace the files").
2. VS Code > Terminal > New Terminal:

```powershell
git add .
git commit -m "Phase 309: CI Android job, signing, combined release, version 0.1.66"
git push origin main
git tag v0.1.66
git push origin v0.1.66
```

3. GitHub > Actions > the run called **Release**. Three jobs appear: `release-notes` (seconds), then `desktop` (about 3-5 minutes) and `android` (about 6-12 minutes the first time, Gradle downloads a lot). Green ticks on all three = done.
4. Releases > `v0.1.66` must list six files: `Quot3-Setup-0.1.66.exe`, `Quot3-Setup-0.1.66.exe.blockmap`, `latest.yml`, `Quot3-0.1.66.apk`, `quot3-web-0.1.66.zip`, `quot3-web.json`.
5. The PC updates as before (Settings > Updates > Check for updates). The phone steps are in `docs/M26_OWNER_CHECKLIST.md` section A.

**The new rule (from this release on): a change that must reach the installed Android app needs a tag.** The app updates from the release's `quot3-web.json`, not from Vercel. (The browser PWA on Vercel still deploys from the `pwa` branch with no tag.) A tag also rebuilds the exe, so PCs may offer an update with no desktop change; harmless. A tag must equal `package.json` `"version"`, and the next one must be higher (the Android job refuses an equal or lower `versionCode`: 0.1.66 = 166, 0.1.67 = 167, 0.2.0 = 200).

**If a native file changes** (anything under `android/`, `capacitor.config.ts`, or a `@capacitor/*`, `@capacitor-community/*`, `@capgo/*`, `@aparajita/*` dependency in `package.json`), `app-native.json` must say `{ "nativeSince": <this release's versionCode> }` in the same commit; the Android job fails early with that exact message otherwise. A web-only release leaves it alone, so older APKs keep getting web updates.

**How to read a red Android job (GitHub > Actions > Release > `android` > click the red step):**
- *Check the tag...* / *Check versionCode and app-native.json*: the message says what to change (version, or `nativeSince`). Fix, commit, and ship the NEXT version number (a published number is never reused).
- *Install the Android SDK...*: GitHub or Google was briefly down. Re-run the failed job.
- *Write the signing keystore* / *Build the signed APK* naming a missing secret: add it (`docs/ANDROID_SIGNING.md` step 4), then **Re-run failed jobs**.
- *Build the signed APK* with a Gradle error: send me the last 40 lines. Do not paste any password; none is printed.
- *Check the APK is signed*: the keystore password or alias is wrong, or no keystore was given.
- The upload steps: re-run the failed job; uploading uses `--clobber`, so a second run replaces the files.

**Why the exe is unaffected when the Android job fails:** `desktop` only waits for `release-notes`, not for `android`, and has no step that touches the APK. A red Android job leaves a normal exe release and no `quot3-web.json`; installed apps simply see nothing new. Re-run the Android job, or ship a higher version.

**Not verified (needs a real GitHub run and a real phone):** the YAML itself, the Android SDK / JDK setup actions, the Gradle build, the signature, the install. The workflow text is covered by `src/__tests__/releaseWorkflow309.test.ts` only (job order, unchanged desktop steps, the `schema:` line, manifest uploaded last, no secret in plain text).


## 13b. Release B = 0.1.67 [A] (Phase 311, 2026-12-02): the first release that lets an installed app update itself. Exact steps for the owner

**Phase 311 changed only the app's own screens and words (About shows the update status line and a "Check for updates" button; Profile and the diagnostics text show the kind, versions and last check). Nothing was run on GitHub or on a phone from the sandbox.** `release.yml` was NOT touched. Because Phase 310 added the live-update plugin (a NATIVE dependency), `app-native.json` now says `{ "nativeSince": 167 }` in this same commit: the Android job fails early with that exact message if it does not.

**Before the push:** Release A (0.1.66, section 13a) must already be tagged and installed on the phone, otherwise there is nothing to update FROM.

1. Extract the changed-files zip over `C:\Users\Ankush\Desktop\vvvv\release\quot3` ("Replace the files").
2. VS Code > Terminal > New Terminal:

```powershell
git add .
git commit -m "Phase 311: native-update prompt, update status line, version 0.1.67"
git push origin main
git tag v0.1.67
git push origin v0.1.67
```

3. GitHub > Actions > the run called **Release**: `release-notes`, `desktop` and `android` must all show green ticks. Releases > `v0.1.67` must list six files: `Quot3-Setup-0.1.67.exe`, its `.blockmap`, `latest.yml`, `Quot3-0.1.67.apk`, `quot3-web-0.1.67.zip`, `quot3-web.json`.

**How to test an update from 0.1.66 to 0.1.67 (phone with the 0.1.66 app installed, online):**
1. Open the app, then Settings > About. The status line reads like: `App 0.1.66 (web bundle 0.1.66, app file 0.1.66) - not checked yet`.
2. Tap **Check for updates** (or wait about 45 seconds after opening the app). The line changes to `New version downloaded, reload when ready` and the usual banner "New version available." appears.
3. Save any open bill, then tap **Reload** on the banner. The app restarts on 0.1.67. About now reads `App 0.1.67 (web bundle 0.1.67, app file 0.1.66) - last checked HH:MM, up to date`. The "app file" stays 0.1.66 because a web update does not change the APK; that is correct.
4. Offline check: switch on airplane mode and tap Check for updates. The line must say `Could not check: offline`.

**Important:** the 0.1.66 APK does NOT contain the updater plugin's final form unless 0.1.66 was built after Phase 310. If About on the 0.1.66 app has no status line at all, that APK predates the updater: install the 0.1.67 APK by hand once (download `Quot3-0.1.67.apk` from the release page on the phone); later releases then update themselves.

**How to fake a newer native level (to see "A new app file is needed" without a real new APK):** make a test release whose `quot3-web.json` has `minNative` higher than the installed `versionCode` (for 0.1.67 that is 167, so use `minNative: 168`), on a release you can delete afterwards. About then reads `... - A new app file is needed (X.Y.Z)` and a button **Download the new app file** opens the manifest's `apkUrl` in the phone's browser. Nothing is installed by the app itself: you tap the downloaded file and allow the install as in section 13a. Delete the test release afterwards.

**Not verified (needs a real phone and a real GitHub run):** the whole path above, that the system browser opens the GitHub download address, and that the plugin applies and rolls back as designed. The words and the button logic are covered by `src/pwa/__tests__/updateStatus311.test.ts` with fakes only.

## 13c. Release C = 0.1.68 [A] (Phase 312, 2026-12-02): the Milestone 26 gate. Exact steps for the owner

**Phase 312 added no feature.** It reconciled the docs, re-ran the named tests of Phases 299-311 (264 of 267 passed; the 3 failures were pre-existing or fixed, see `PHASE_STATUS.md`), left `release.yml` untouched and set the version to 0.1.68. Nothing was run on GitHub or on a phone from the sandbox. `app-native.json` still says `{ "nativeSince": 167 }`: 0.1.68 changes no native part, so an app already on the 0.1.67 APK takes 0.1.68 as a web update (no new APK to install).

**Order matters:** push 0.1.66 (13a), then 0.1.67 (13b), then 0.1.68, each as its own tag, OR (if you did not push the earlier ones) push this one alone: the workflow checks only that the tag equals `package.json` and that `versionCode` / `app-native.json` do not go backwards against the previous tag. The keystore and the four secrets (`docs/ANDROID_SIGNING.md`) must exist before the first tag that carries the app.

1. Extract the changed-files zip over `C:\Users\Ankush\Desktop\vvvv\release\quot3` ("Replace the files").
2. VS Code > Terminal > New Terminal:

```powershell
git add .
git commit -m "Phase 312: Milestone 26 QA gate, version 0.1.68"
git push origin main
git tag v0.1.68
git push origin v0.1.68
```

3. GitHub > Actions > **Release**: `release-notes`, `desktop` and `android` all green. Releases > `v0.1.68` lists six files: `Quot3-Setup-0.1.68.exe`, its `.blockmap`, `latest.yml`, `Quot3-0.1.68.apk`, `quot3-web-0.1.68.zip`, `quot3-web.json` (uploaded last).
4. Fill `docs/M26_OWNER_CHECKLIST.md` on the phone (sections A-F) and send the result; that file is the input of Phase 313.

**STANDING RELEASE RULE (from now on):**
- ONE tag `vX.Y.Z` = one release = exe + APK + web zip + manifest. The tag must equal `package.json` `"version"`.
- A change that must reach the Android app needs a tag. The PWA on Vercel still deploys from the `pwa` branch with no tag. A tag also makes installed PCs offer an update; harmless.
- A change to anything native (a new `@capacitor/*` or plugin, `android/**`, `capacitor.config.ts`) must raise `app-native.json` `nativeSince` to the new `versionCode` (major*10000 + minor*100 + patch, so 0.1.68 = 168) in the same commit; the app then shows "A new app file is needed" and the owner installs the new APK over the old one. A web-only change leaves `nativeSince` alone.
- Never change the Capacitor identity (`appId`, scheme, hostname) and never lose or replace the keystore (the same keystore must sign every APK). `release.yml`, `electron-builder.yml`, `updaterPort.ts` and the `publish:` block are not edited outside a phase that says so.

**Final layout of a release (what each job does):** `release-notes` (ubuntu) checks the tag and creates the release; `desktop` (windows) builds and uploads the exe, `.blockmap` and `latest.yml`; `android` (ubuntu) builds the web bundle, copies it into `android/`, signs the APK from the four secrets, checks the signature, zips the web bundle and uploads `Quot3-X.Y.Z.apk`, `quot3-web-X.Y.Z.zip` and, LAST, `quot3-web.json`. `desktop` and `android` run in parallel; one can be re-run alone.

**Troubleshooting the Android job**

| What you see | Cause and fix |
|---|---|
| `android` job red at "Check versionCode and app-native.json against the previous tag" | `versionCode` went backwards, or `nativeSince` is higher than the new `versionCode`. Fix the version or `app-native.json`, delete the wrong remote tag (`git push origin --delete vX.Y.Z`), tag again |
| `android` job red at "Write the signing keystore" or "Build the signed APK" | One of the four secrets is missing, mis-typed or the base64 text has line breaks (`docs/ANDROID_SIGNING.md`). Re-create the secret; Settings > Secrets does not show values, so paste again; re-run the failed job |
| `android` job red at the SDK step | The SDK platform / build-tools could not be installed on that runner. Re-run once; if it repeats send the last 40 lines |
| `android` job red at "Check the APK is signed" | The APK came out unsigned: the keystore or alias is wrong. Do not publish it; fix the secrets and re-run |
| Release has the exe but no `.apk` / `quot3-web.json` | The `android` job failed. The exe is fine. Fix and re-run only that job (or ship the next higher version). The app sees an update only once `quot3-web.json` exists |
| The phone says "App not installed" over an old app | The new APK is signed with a DIFFERENT keystore, or its versionCode is lower. Same keystore is mandatory; otherwise uninstall first (local data is lost; sync and Export are the safety net) |
| Play Protect warns on install | Expected for a sideloaded APK: "More details" > "Install anyway" |
| About shows no update status line | That APK predates the updater (before Phase 310). Install the newest APK by hand once; later releases update themselves |
| About says "Could not update: the download did not pass its check" | The zip's SHA-256 differs from the manifest. Re-run the `android` job so both are made together |
| About says "Not updated: this phone holds newer data than that version can read" | The manifest's `schemaMax` is lower than the phone's database. Ship a higher version; never roll the data backwards |

**Not verified (real phone / real GitHub run needed):** everything in this section and in `docs/M26_OWNER_CHECKLIST.md`. Claude never wrote any of it as "verified".

## 14. Milestone 27 (Phases 314-328; contract frozen 2026-12-07)

Contract: `API_CONTRACTS.md` "Milestone 27". Owner steps: `docs/M27_OWNER_CHECKLIST.md`. Each phase is pushed with the plain steps only (extract the changed-files zip, `git add .`, `git commit`, `git push origin main`, NO tag) except the releases named below.

## 14a. RELEASE C = 0.1.69 [A] (built in Phase 315, 2026-12-08): the LAST app file you install by hand

**Read this plainly: this APK must be installed BY HAND, once.** It adds the parts of the Android app that cannot be updated over the air (notifications, the "Install update" helper). The installed 0.1.66-0.1.68 apps cannot fetch it themselves; they will show "A new app file is needed" and the link. After this one, later releases download the new app file by themselves (Phase 316) and you only tap Install.

**Phase 315 did NOT bump the version** (the standing rule of this project: only the gate phase bumps). So `package.json` still says 0.1.68 and `app-native.json` says `{ "nativeSince": 168 }`. To cut RELEASE C you do these two things in the same commit, BEFORE tagging (the workflow stops loudly if you forget either):
1. VS Code terminal: `npm version 0.1.69 --no-git-tag-version` (changes `package.json` and `package-lock.json`).
2. Open `app-native.json` and change `168` to `169`.

Then, once you have done Part A of `docs/M27_OWNER_CHECKLIST.md` (the Firebase file as the GitHub secret `GOOGLE_SERVICES_JSON`; without it the APK still builds, just WITHOUT push, and the Actions log says so):

```powershell
git add .
git commit -m "Release 0.1.69: native bundle (notifications, app-file installer)"
git push origin main
git tag v0.1.69
git push origin v0.1.69
```

Check: Actions > **Release** all green (the `android` job has one new step "Write google-services.json from the secret"); Releases > `v0.1.69` has the six files. Install `Quot3-0.1.69.apk` on the phone over the old app (same keystore, no uninstall). Open it once. Then tick Part B of the checklist. Nothing about this APK was built, installed or run from the sandbox.

If a push-less build is fine for now, skip the secret: everything else works, and a later APK (needs another hand install) adds push. Tell Claude BEFORE Phase 326 if you did.

## 14b. Automatic app-file download (built in Phase 316, 2026-12-08): what to expect

Phase 316 changed no native file and no version. It ships as a normal web update, like any other, and it does nothing until a LATER release needs a new app file (`minNative` above the installed app). From then on the app does this by itself:
1. It finds the new `Quot3-X.Y.Z.apk` in the release manifest and downloads it to its own private folder (Wi-Fi only unless you switch on "Also use mobile data"). It checks the size and SHA-256, then shows "Quot3 X.Y.Z is ready - tap to install" on the About page and, if you allowed notifications, as a notification.
2. **You always tap Install.** Android's own installer screen opens and asks you again. Nothing is ever installed silently.
3. The first time, Android asks you to allow "Install unknown apps" for Quot3; the app explains this and opens that screen. Allow it once.
4. Settings (About page, in the app only): "Download updates automatically" (on by default) and "Also use mobile data" (off by default).

What the release workflow now does: the manifest step also hashes `Quot3-X.Y.Z.apk` (`--apk`) and writes `apkSha256`, `apkSize`, `apkVersionCode` into `quot3-web.json` (still format 1, so installed apps keep working). No new secret, no new step. The first release that carries these fields is the first one an app can auto-download.

NOT verified (needs a real phone and two real releases): the download from GitHub (redirects, resume), the SHA check on the real file, the install screen, the notification, the "Install unknown apps" screen. Not built: a periodic background check about every 12 h (it needs a native job, and no native change is allowed after RELEASE C); the app checks when it starts, 45 s later, every 6 h while open, when it comes back to the front, and on the "Check for updates" button.

Push (no tag needed for this phase): extract the changed-files zip over the repo folder, then `git add .`, `git commit -m "Phase 316: automatic app-file download"`, `git push origin main`.

## 14c. RELEASE 0.1.78 [A] (Phase 327, 2026-12-09): the Milestone 27 gate. Exact steps for the owner

**Phase 327 added no feature.** It reconciled the docs, ran the named tests of Phases 314-326 (see `PHASE_STATUS.md`), fixed two stale tests and set the version to **0.1.78** and `app-native.json` to `{ "nativeSince": 169 }`. Versions 0.1.69-0.1.77 were never tagged, so this one release carries everything: FinTray on the exe, sharing, the permission, the phone pages, notifications, the automatic app-file download, and the native bundle of 14a. Nothing was run on GitHub, on Windows or on a phone from the sandbox.

**Read this plainly (same as 14a): the APK of this release must be installed BY HAND, once**, over the old app (same keystore, no uninstall). Installed 0.1.66-0.1.68 apps will show "A new app file is needed". After it, later releases download the app file by themselves and you tap Install.

**Before you tag:** do Part A of `docs/M27_OWNER_CHECKLIST.md` (Firebase file as the GitHub secret `GOOGLE_SERVICES_JSON`; without it the APK builds WITHOUT push and the Actions log says so), and run the SQL files `24`, `25`, `26` in this order in each company Supabase project (`docs/SUPABASE_MIGRATIONS.md`), or sharing and push will not work (everything else does).

```powershell
# extract the changed-files zip over the repo folder, then:
git add .
git commit -m "Phase 327: Milestone 27 QA gate, version 0.1.78"
git push origin main
git tag v0.1.78
git push origin v0.1.78
```

Check: Actions > **Release**: `release-notes`, `desktop`, `android` green. Releases > `v0.1.78` lists six files: `Quot3-Setup-0.1.78.exe`, its `.blockmap`, `latest.yml`, `Quot3-0.1.78.apk`, `quot3-web-0.1.78.zip`, `quot3-web.json`. Install the exe on each PC, the APK on the phone, then work through Parts B-F of `docs/M27_OWNER_CHECKLIST.md` and tell Claude what failed (Phase 328).

If you would rather not release yet, push WITHOUT the tag: nothing changes for anyone.


## 15. Milestone 28 (Phases 329-341; planned 2026-12-18, docs only): the Windows 7 edition in the same release

Design: `docs/MILESTONE28_DESIGN.md`. Owner steps: `docs/M28_OWNER_CHECKLIST.md`. **Nothing here changes how the current exe is released or updated.** Phases up to 337 only needed the plain steps (extract the changed-files zip, `git add .`, `git commit`, `git push origin main`, NO tag). **Since Phase 338 the workflow has the extra job `desktop-legacy`, so the NEXT TAG you push (any version) will also build and attach the three legacy files.**

What changes at the release (Phase 338 built the job; Phase 340 re-checks these steps):
- One tag still makes ONE GitHub Release. It will carry the modern files exactly as today (`Quot3-Setup-X.Y.Z.exe`, its blockmap, `latest.yml`, the APK, the web zip, `quot3-web.json`) PLUS three legacy files: `Quot3-Legacy-Setup-X.Y.Z.exe`, its blockmap and `legacy.yml`.
- Windows 10/11 PCs keep updating from `latest.yml`. Windows 7 PCs update from `legacy.yml`. Neither reads the other's file.
- The legacy installer is built by GitHub in its own job. If that job fails, the modern release is still complete (the legacy job is independent); Check: Actions > **Release** > `desktop-legacy`.
- Do NOT build either installer on your PC. Do NOT install the legacy exe on a Windows 10/11 PC you use daily; test it on the Windows 7 PC or a Windows 7 virtual machine.
- Version numbers: both editions use the same number per tag. The job reads the version from the ROOT `package.json` (it must equal the tag, as for the modern exe) and gives it to the legacy package on the build machine, so nobody edits `legacy/package.json` for a release. The Phase 340 gate sets the number, [A] 0.1.79; the steps below use 0.1.79, replace it with the version Claude gives you.

**Owner steps for a release that includes the Windows 7 edition (version 0.1.79 [A]):**
1. Extract the **changed-files zip** over the repo folder `C:\Users\Ankush\Desktop\vvvv\release\quot3`, "Replace the files".
2. In the VS Code terminal:
```powershell
git add .
git commit -m "Short description, version 0.1.79"
git push origin main
git tag v0.1.79
git push origin v0.1.79
```
3. On GitHub: **Actions > Release**. Four jobs run: `release-notes`, `desktop`, `android` (as always) and `desktop-legacy` (new, takes longer, needs no secret of yours: it uses GitHub's own token and the same GitHub Release).
4. When `desktop-legacy` is green, the release page shows three extra files: `Quot3-Legacy-Setup-0.1.79.exe`, `Quot3-Legacy-Setup-0.1.79.exe.blockmap` and `legacy.yml`. If `desktop-legacy` is RED or yellow, the Windows 10/11 release is still complete; send Claude the red step's text. Re-run only that job (**Re-run jobs > desktop-legacy**) once it is fixed, or ship the next higher version.
5. Then follow `docs/M28_OWNER_CHECKLIST.md` Parts B-G on the Windows 7 PC (never the legacy exe on your daily Windows 10/11 PC).

**Phase 340 (gate, 2026-12-18):** the version is set to **0.1.79 [A]** in the root `package.json` and `package-lock.json` (Claude did not tag). The steps above are final for that number. A release carries SIX modern files (`Quot3-Setup-0.1.79.exe`, its `.blockmap`, `latest.yml`, `Quot3-0.1.79.apk`, `quot3-web-0.1.79.zip`, `quot3-web.json`) PLUS three legacy files (`Quot3-Legacy-Setup-0.1.79.exe`, its `.blockmap`, `legacy.yml`). Nothing was run on GitHub from the sandbox; if `desktop-legacy` is red, the modern release is still complete. If you would rather not release yet, push WITHOUT the tag: nothing changes for anyone.

**Correction (Phase 340 follow-up, 2026-12-18):** `v0.1.79` was already released before the Windows 7 edition existed, so the release that carries it is **0.1.80 [A]**. Everywhere above, read 0.1.80 instead of 0.1.79 for the Windows 7 steps (`git tag v0.1.80`, `Quot3-Legacy-Setup-0.1.80.exe`, and so on).
