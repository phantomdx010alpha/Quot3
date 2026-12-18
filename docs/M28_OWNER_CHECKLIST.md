# M28 OWNER CHECKLIST — Quot3 for Windows 7 (legacy edition)

**Written when Milestone 28 was planned (2026-12-18, docs only); Phase 340 finishes it. EVERY box below is EMPTY on purpose.** Claude never ticks one: only you do, after you did the step on a real PC. Nothing in the legacy edition counts as "working on Windows 7" until the boxes in Parts B-E are ticked. Do NOT test on your daily Windows 10/11 PC with the legacy installer (use the old Windows 7 PC or a Windows 7 virtual machine).

## Part A — Answers before Phase 329 (reply in plain words; a default is used if you do not)

- [ ] A1. Data folder / identity (design D3). Default: the legacy edition has its OWN name and data folder (`%LOCALAPPDATA%\Quot3Legacy`), so it can never touch or replace a Windows 10/11 install and two engines never open one database. Say "shared folder" if you want it to use `%LOCALAPPDATA%\Quot3` instead.
- [ ] A2. Is the Windows 7 PC 64-bit (x64) with Service Pack 1? (Right-click Computer, Properties.) The legacy edition is x64 only [A]. If it is 32-bit, tell Claude now.
- [ ] A3. Which of these must work on the Windows 7 PC: bills, rates (price list), history, customers, printing, Excel import / export, sync (license key postbox, shared logins). Anything else you want kept (default: everything not listed as dropped in `docs/MILESTONE28_DESIGN.md` section 3).
- [ ] A4. Confirm the dropped list is fine: FinTray, local AI and sentence search, games, 3D / shader theme backgrounds.

## Part B — Windows 7 PC preparation (before installing the legacy exe)

- [ ] B1. Windows 7 SP1 is installed (Computer > Properties shows "Service Pack 1").
- [ ] B2. The Windows 7 updates named in the release notes are installed: the SHA-2 code-signing support update and the Universal C Runtime update. Exact names (Phase 329): first the servicing stack update **KB4490628**, restart, then **KB4474419** (SHA-2 code signing support), then **KB3118401** (Update for Universal C Runtime in Windows). Microsoft stopped the old Windows Update servers for Windows 7 in 2020, so you may need to download them by hand from the Microsoft Update Catalog.
- [ ] B3. The Microsoft Visual C++ 2015-2022 x64 runtime: NOT expected to be needed (the database engine file only uses a Windows system library); install it only if the app does not start and the error names `VCRUNTIME140` or `MSVCP140` (Phase 329 [CHECK], proven only on your PC).
- [ ] B4. You made a copy of any important files from the PC (Windows 7 is out of Microsoft support; this edition is for your old PCs only).

## Part C — Install and first run (after the release, see `GITHUB_UPDATE_PUSH.md` section 15)

- [ ] C1. Download `Quot3-Legacy-Setup-<version>.exe` from the GitHub release (NOT `Quot3-Setup-<version>.exe`, which is for Windows 10/11).
- [ ] C2. Run it. It installs for your user only, without an administrator prompt. A shortcut named "Quot3 (Windows 7)" appears.
- [ ] C3. The app opens and the window has working minimize, maximize and close buttons.
- [ ] C4. FinTray, Games, AI settings and the effect themes are NOT shown anywhere (menu, side rail, settings, command palette, dashboard).
- [ ] C5. Settings > About shows the version and the "Windows 7 edition" line.

## Part D — The things that matter: bills, rates, sync

- [ ] D1. Create a bill with several rows (GST and non-GST), save it, reopen it from History: totals are right.
- [ ] D2. Edit rates in the Price List; use a rate in a bill.
- [ ] D3. Print a bill (A4 and A5; to a real printer or "Save PDF"). Report anything missing or shifted.
- [ ] D4. Copy a bill as an image and paste it (WhatsApp Web or Paint).
- [ ] D5. Import a party / price list from Excel and export a bill to Excel.
- [ ] D6. Make a backup, then restore a backup made on your Windows 10/11 PC (Settings > Backup). Bills and rates appear.
- [ ] D7. Sign in to sync (license key mode, then shared mode if you use it). Make a bill on the Windows 7 PC: it appears on the other PC. Make one on the other PC: it appears on the Windows 7 PC. Rates and parties follow.
- [ ] D8. Switch the Windows 7 PC off and on again; open the app: data is still there.

## Part E — Updates and the modern edition (needs two releases)

- [ ] E1. Push the next release (Claude gives the steps). On the Windows 7 PC: Settings > Updates finds the new LEGACY version and offers it; install it; the data is still there.
- [ ] E2. The Windows 7 app never offers or installs `Quot3-Setup-<version>.exe` (the Windows 10/11 file).
- [ ] E3. On a Windows 10/11 PC the normal app still updates as before and never offers the legacy file.
- [ ] E4. "Choose app version" on the Windows 7 PC lists only legacy versions.
- [ ] E4b. Settings > About on the Windows 7 PC shows the line "Windows 7 edition. Microsoft no longer supports Windows 7, ..."; the Windows 10/11 app shows no such line.
- [ ] E4c. If a release has no Windows 7 file, "Check for updates" on the Windows 7 PC says "There is no update for Windows 7 in this release." (not a raw error).
- [ ] E5. If the legacy file is ever missing from a release, the Windows 10/11 release is still complete (check the release page).

## Part F — Window, printing and clipboard on Windows 7 (added by Phase 335; none of this could be run here)

- [ ] F1. The window has the normal Windows caption (Quot3 name, minimize / maximize / close at the top right) and there is NO second dark strip with the name "Quot3" under it. Double-click the caption maximises; dragging the edges resizes; the window cannot be made smaller than about 1024 x 600.
- [ ] F2. The menu bar is hidden; pressing Alt may show it (as on the modern edition).
- [ ] F3. Change the theme in Settings > Themes: the window caption does not change colour and nothing breaks (the caption colour is Windows' own on this edition).
- [ ] F4. Print a bill with Settings > Print set to "viewer" (the default) on a PC that HAS a PDF app: the PDF opens or prints as on Windows 10.
- [ ] F5. Same, on a PC with NO PDF app: the bill still prints through the browser (HTML) print route (the Windows print dialog appears) instead of an error.
- [ ] F6. Print with the "direct" method: the bill goes to the printer through SumatraPDF, or, if SumatraPDF cannot start on this PC, through the browser print route. Note which one happened. [CHECK: the SumatraPDF build inside `pdf-to-printer` 5.8.1 must run on Windows 7; if not, F6 shows the fallback]
- [ ] F7. Save PDF writes a file that opens, with the right paper size (A4 / A5) and no header or footer.
- [ ] F8. Copy a few grid cells, paste them into Excel or Notepad: the text arrives in columns. Copy a bill "as image" and paste it into Paint: the picture arrives.
- [ ] F9. Copy cells inside Quot3 and paste them back into the grid. If it pastes as plain text only (no special cell flavour), write that down: it is expected to be possible on this edition, not a fault. [CHECK]
- [ ] F10. "Open data folder" and "Save PDF" dialogs open; a saved file path can be opened from the app.
- [ ] F11. Sign in to sync (any mode) and confirm the secret is remembered after restarting the app (safe storage uses the Windows data-protection service). [CHECK]

## Report format (for Phase 341)

For every box you could not tick, write: the box number, what you saw (words or a screenshot), and the Windows 7 details (Service Pack, 32/64-bit, updates installed). Send the app's log folder: `%LOCALAPPDATA%\Quot3Legacy\logs` (or `Quot3` if you chose a shared folder). The logs hold no bill content.

## Part G — Installer (added by Phase 337; the installer was NOT built or run here)

- [ ] G1. When you start `Quot3-Legacy-Setup-<version>.exe` on the Windows 7 PC, a message lists the three Windows updates (KB4490628 then restart, KB4474419, KB3118401) and says Windows 7 is no longer supported. OK continues, Cancel stops without installing.
- [ ] G2. No administrator prompt appears. The app is installed under `%LOCALAPPDATA%\Programs\Quot3 Legacy` (check the folder name), with the program file `Quot3Legacy.exe`.
- [ ] G3. The desktop and Start menu shortcuts are named "Quot3 (Windows 7)", and Control Panel > Programs shows "Quot3 (Windows 7)". (The installer's title bar may say "Quot3 Legacy Setup": expected.)
- [ ] G4. The app starts after the installer finishes. Its data folder is `%LOCALAPPDATA%\Quot3Legacy`, and `%LOCALAPPDATA%\Quot3` (the modern app's) is not created by it.
- [ ] G5. Uninstall asks "Also delete your Quot3 (Windows 7) data...": No keeps `%LOCALAPPDATA%\Quot3Legacy`; Yes removes only that folder.
- [ ] G6. An update (a later version installed over this one) does NOT show the prerequisites message or the delete question, and keeps your data.
- [ ] G7. The install folder is small: there is no `games` or `ai-models` folder inside its `resources` folder.

## Part H — Release gate (added by Phase 340; nothing here was run by Claude)

Do these in order after you push the tag `v0.1.79` [A] (steps: `GITHUB_UPDATE_PUSH.md` section 15). Every box is EMPTY.

- [ ] H1. Actions > **Release**: `release-notes`, `desktop`, `android` and `desktop-legacy` are all green. If only `desktop-legacy` is red, send Claude its red step.
- [ ] H2. The release page `v0.1.79` lists the six modern files (`Quot3-Setup-0.1.79.exe`, its `.blockmap`, `latest.yml`, `Quot3-0.1.79.apk`, `quot3-web-0.1.79.zip`, `quot3-web.json`) AND the three legacy files (`Quot3-Legacy-Setup-0.1.79.exe`, its `.blockmap`, `legacy.yml`).
- [ ] H3. On your normal Windows 10/11 PC (NOT the legacy exe): Settings > Updates still finds and installs the modern version from `latest.yml`, and never offers a legacy file (same as E3).
- [ ] H4. On the Windows 7 PC or VM: do Parts B, C, D, F, G in that order (prerequisites, install, bill + print, backup restore from the modern edition, sync exchange with a modern PC).
- [ ] H5. After the NEXT release, do Part E on the Windows 7 PC (legacy-to-legacy update).
- [ ] H6. Send Claude the Report format above for every box you could not tick (that starts Phase 341).
