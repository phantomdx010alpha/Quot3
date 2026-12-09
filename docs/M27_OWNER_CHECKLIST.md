# M27 OWNER CHECKLIST — FinTray inside Quot3, phone view, notifications, automatic APK download

**Written by Phase 314 (2026-12-07, docs only). EVERY box below is EMPTY on purpose.** Claude never ticks one: only you do, after you did the step on your own PC / phone. Part A you do BEFORE Phase 315 (so the APK can carry push). Parts B-E are finished by Phase 327 (the list may grow); do them when the phases that build them are done. Never paste a key, a password or a token into a chat or a file in the zip.

## Part A — Firebase and GitHub secrets (before Phase 315). Free: Firebase "Spark" plan, no card [CHECK: Google can change screens and prices]

- [ ] A1. Sign in at https://console.firebase.google.com with a Google account you will keep (your company one is best).
- [ ] A2. Click "Create a project". Name it, for example, `quot3-fintray`. When asked about Google Analytics, switch it OFF (not needed). Do NOT upgrade to the "Blaze" plan; stay on the free "Spark" plan.
- [ ] A3. In the project, click the Android icon ("Add app"). Android package name: `app.quot3.phone` (exactly, small letters). App nickname: `Quot3`. Leave the SHA-1 box empty. Click "Register app".
- [ ] A4. Download `google-services.json` from that page. Keep it private. (It is not a password, but it is yours: do not post it.)
- [ ] A5. In GitHub, open your Quot3 repository: Settings, Secrets and variables, Actions, "New repository secret". Name: `GOOGLE_SERVICES_JSON`. Value: the BASE64 text of the file. On Windows, in PowerShell: `[Convert]::ToBase64String([IO.File]::ReadAllBytes("$HOME\Downloads\google-services.json")) | Set-Clipboard` then paste into the value box. Save.
- [ ] A6. In Firebase: the gear icon, Project settings, "Service accounts" tab, "Generate new private key". A `.json` file downloads. This is the SENDER key the PC uses to send push. Keep it in a safe folder; you will pick it once in FinTray Settings on each PC that should send push (Phase 326). Never commit it, never send it to anyone. If it ever leaks, delete it in the Google Cloud console and generate a new one.
- [ ] A7. Write down the Firebase "Project ID" (Project settings, General). You will type it in FinTray Settings (Phase 326).
- [ ] A8. Confirm your signing keystore backup still exists in TWO safe places (needed for every APK; losing it means everyone must uninstall, see `docs/ANDROID_SIGNING.md`).
- [ ] A9. Answer the open questions (design section 9) if you want a default flipped: see `docs/MILESTONE27_DESIGN.md`; ALSO send the FinTray log folder from a run that missed mail (`%LOCALAPPDATA%\FinTray\logs`, question 4; you may remove anything you do not want to share; the logs hold no passwords) before Phase 319.

## Part B — RELEASE C: the one APK you install by hand (after Phase 315)

- [ ] B1. Follow `GITHUB_UPDATE_PUSH.md` section "RELEASE C" (written in Phase 315) with the real version number.
- [ ] B2. On the phone: install the new APK over the old one (same signing key, no uninstall needed). Open it once.
- [ ] B3. Allow notifications when Android asks (or later from Profile > FinTray).
- [ ] B4. Android may ask once: "Allow Quot3 to install unknown apps" — this is needed for the automatic update download; allow it when the app explains it.

## Part C — Automatic APK download (after Phase 316, tested across TWO real releases)

- [ ] C1. After the next release with a new APK, leave the phone on Wi-Fi with Quot3 open for a few minutes: a notification "Quot3 X.Y.Z is ready - tap to install" appears.
- [ ] C2. Tap it: Android's own installer opens and asks you to confirm; tap Install. (Quot3 never installs by itself.)
- [ ] C3. On mobile data only: nothing downloads (switch "Also use mobile data" is OFF); turn it ON and it downloads.
- [ ] C4. Put the phone in airplane mode during a download and back: the download resumes or restarts cleanly.
- [ ] C5. Second release in a row: the old downloaded file is gone (only one APK kept).

## Part D — FinTray on the PC (after Phases 317-322)

- [ ] D1. First run: the wizard asks for the Gmail address, the App Password (Google account, 2-step verification, App passwords), the sender; "Test login" says OK.
- [ ] D2. Import: "Import my FinTray data" shows counts for each table; run it; the counts match the old FinTray; running it again adds nothing.
- [ ] D3. The old standalone FinTray is closed (not uninstalled yet). A new bank mail produces ONE alert card in Quot3's FinTray.
- [ ] D4. The FinTray tray icon appears next to Quot3's; its menu works (History, Check now, Pause, Open FinTray, Quit FinTray). If Windows hides it in the overflow area, drag it out.
- [ ] D5. Switch the PC off for a few hours (or sleep it), receive bank mails meanwhile, start it: ONE "While you were away" card appears and History contains the mails.
- [ ] D6. Two PCs, same Gmail address, both running: a new bank mail is stored once on each (no duplicates in each History); both may show a card (by design).
- [ ] D7. Daily summary at the chosen time, backup file appears, CSV export opens in Excel.
- [ ] D9. (Phase 322) Settings: change the alert minimum and the card position, press Save, press "Show a test card": it follows the new values. A wrong value (for example a letter in an amount) is refused with a plain sentence and nothing is saved.
- [ ] D10. (Phase 322) Accounts: give an account a nickname; it appears instead of the last 4 digits in Insights. Untick "Count in totals" and check the totals change.
- [ ] D11. (Phase 322) Rules: add one name (`swiggy => Swiggy`) and one category rule; new mail and History use them; a bad pattern is named by line and not saved.
- [ ] D12. (Phase 322) Insights: balances match your bank; if a "Possible missed mail" line shows, "Read again from <date>" fixes it or you know why not.
- [ ] D13. (Phase 322) Import / Export: "Export everything as CSV" opens in Excel; the "Share FinTray with my other devices" box is visible and cannot be ticked.
- [ ] D8. Old FinTray retired only after D1-D7 are ticked: uninstall it yourself, keep its data folder as a backup for a while.

## Part E — Sharing, permission, phone view, notifications (after Phases 323-326)

- [ ] E1. In FinTray Settings turn ON "Share FinTray with my other devices" (default OFF). Add a bank mail: the phone with the right shows it after a sync.
- [ ] E2. Seat panel: the new permission "See FinTray (bank alerts)" is OFF for a staff seat by default; ON for seat 1.
- [ ] E3. A phone whose seat has the right shows Profile > FinTray (Today, History, detail, read only); a phone without the right shows no FinTray at all.
- [ ] E4. Turn the right OFF for a seat: after its next sync its FinTray data is gone from that phone.
- [ ] E5. The same pages work in the PWA in a browser; the PWA never asks for notification permission.
- [ ] E6. App open: a new transaction arrives through sync, a local notification "New bank transaction" shows once.
- [ ] E7. App closed: a new bank mail arrives on the PC (push on), the phone shows "New bank transaction"; tapping opens FinTray. (On Xiaomi / Oppo / Vivo phones set Quot3 to "no battery restrictions" and "autostart" or push may be delayed.)
- [ ] E8. Two PCs that both fetch the mail: the phone shows ONE notification (same tag), or at worst two that replace each other.

## Part F — Final check (Phase 327)

- [ ] F1. Classic phone layout looks and behaves exactly as before.
- [ ] F2. Desktop bills, history, backup and restore behave as before; FinTray data is not inside a bill backup (it has its own).
- [ ] F0. Release 0.1.78 pushed and tagged by you as in `GITHUB_UPDATE_PUSH.md` 14c (SQL 24, 25, 26 run first).
- [ ] F3. You read the "What was NOT verified" list in `PHASE_STATUS.md` and accept it.
- [ ] F4. Anything that failed above is written down and sent to Claude for Phase 328 (which step, what you saw).
