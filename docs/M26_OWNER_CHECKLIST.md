# M26_OWNER_CHECKLIST - Milestone 26 (Android app, SQLite, self-update; releases 0.1.66 / 0.1.67 / 0.1.68 [A]), UNFILLED

For the OWNER, on a real Android phone and in GitHub. Nothing below was run by Claude: the sandbox has no Android phone, no Android SDK, no real Supabase and no GitHub Actions run. Tick a line only when YOU saw it work; write what you saw next to it. A line that fails goes to Claude as a Phase 313 fix-pack report (screenshot or the last ~40 lines of the failed GitHub step).

Design: `docs/MILESTONE26_DESIGN.md`. Release steps are in `GITHUB_UPDATE_PUSH.md` section 13 (each release phase fills in the exact steps with the real version). Result key: `[x]` = worked, `FAIL:` plus what you saw if not.

Date: ____   Phone model + Android version: ____   App version shown in About: ____

## 0. Before Phase 309 (do this ONCE, read it twice)
- [ ] 0.1 Make the signing keystore on your PC (Phase 309 gives the exact `keytool` command). Free. No certificate authority, no payment.
- [ ] 0.2 Save the keystore file in TWO safe places (not in the repo, not in the chat). Write the password, alias and key password in a password manager. **If you lose the keystore, every installed app has to be uninstalled before a new APK can be installed, and the app's local data is lost (sync and Export are the only safety net).**
- [ ] 0.3 GitHub repo > Settings > Secrets and variables > Actions: add `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`. (Phase 309 shows how to make the base64 text.)
- [ ] 0.4 The repo is still PUBLIC (needed for free Actions and for the app and the PC to read release files).
- [ ] 0.5 Optional: a 1024 px square launcher icon to put in `resources/` (otherwise the 512 px PWA icon is used).

## A. First release (0.1.66 [A]): the APK exists
- [ ] A1 Push + tag as in `GITHUB_UPDATE_PUSH.md` 13a. In GitHub > Actions, the **Release** run shows THREE jobs, `release-notes`, `desktop` and `android`, all green. (If the Android job is red, send the last 40 lines; the exe is still published by its own job.)
- [ ] A2 The release page lists `Quot3-Setup-0.1.66.exe`, its `.blockmap`, `latest.yml`, `Quot3-0.1.66.apk`, `quot3-web-0.1.66.zip`, `quot3-web.json`.
- [ ] A3 The installed Windows Quot3 still updates from this release as before (Settings > Updates > Check for updates). Nothing about the desktop changed.
- [ ] A4 On the phone: open the release page in Chrome, download the APK, open it. Android asks to allow installs from this source: allow once. Play Protect may say "unrecognized app": tap "Install anyway" / "More details". It installs and opens with the Quot3 icon.

## B. The app itself (real phone)
- [ ] B1 First launch: the one-code screen (or the connect screen) appears; type the code; the app links and shows the Dashboard.
- [ ] B2 Create a bill, save, close the app completely (swipe it away), reopen: the bill is still there. (This is the SQLite file, not browser storage.)
- [ ] B3 Switch the phone to airplane mode: the app opens and works offline; bills save; turn the network on and the bill reaches the PC (and the PC's bill reaches the app).
- [ ] B4 Share a bill as image and as PDF: the Android share sheet opens with the file; send to WhatsApp; it arrives readable (names, amounts, company block).
- [ ] B5 Payments: share a QR image for a bill; scan it with a real UPI app (the three URL shapes still work).
- [ ] B6 Settings > Storage and backup: Export saves / shares a backup file; Import of that file in a blank app restores the bills.
- [ ] B7 Copy buttons (diagnostics, e-mail address on About) put text on the clipboard.
- [ ] B8 The Back button goes back one screen, closes sheets, and leaves the app only from the Dashboard (with an unsaved bill it does not lose it silently).
- [ ] B9 The keyboard does not hide the field you are typing in (bill editor, customer, Price List search).
- [ ] B10 Big bill (many rows): sharing a long image / PDF works and is not cut off.
- [ ] B11 Rights (M25): a restricted seat on the app sees no address / contact / Price List / Payments, same as on the PWA.
- [ ] B12 App lock (if you use it): the PIN screen shows on a fresh start.
- [ ] B13 Profile / About show "App" as the kind, the app version, the web bundle version and the storage line (the database size), and no "install this app" or "browser may clear your data" text.

## C. Independence (the point of the milestone)
- [ ] C1 The PWA (Chrome link), the Android app and the Windows exe each have their OWN data: delete a bill's local copy in one (or use a fresh install) and the other two are untouched.
- [ ] C2 Each one syncs through Supabase on its own seat; a bill made in any of the three shows in the other two within a few minutes.
- [ ] C3 Uninstall the app, install it again, type the code: Phase 293 restore brings everything back from the server.
- [ ] C4 The PWA in Chrome still opens, installs and updates exactly as before (reload prompt); nothing in it mentions the app.

## D. Updates (second release, 0.1.67 [A], then 0.1.68 [A])
- [ ] D1 With 0.1.66 installed, push + tag 0.1.67. Open the app (or Settings > Updates > Check for updates): it says a new version is available and downloads it.
- [ ] D2 With an UNSAVED bill open, "Reload" is disabled and says to save first; after saving it is enabled; tapping it opens the new version; About now shows 0.1.67; the saved bills are all still there.
- [ ] D3 Switch to airplane mode and tap Check: a plain "could not check" line, no crash, the app keeps working.
- [ ] D4 (Rollback) Only if Claude gave a deliberately broken test bundle in Phase 310's note: the app falls back to the previous version by itself. Otherwise write "not tested".
  *How to make the deliberately broken bundle (Phase 310 note; Claude does not ship one):* only on a spare version number you are happy to burn. On your PC run `npm run build:app`, open `dist-app/index.html`, and add `<script>document.body.innerHTML='broken test bundle'</script>` as the FIRST line inside `<body>` plus remove the `<script type="module" ...>` line (so the app never starts and never reports ready). Use that `dist-app` for the web zip of a tag that is higher than the installed one (the zip and `quot3-web.json` must carry the real SHA-256 of the broken zip). The app downloads it; you tap Reload; after about 20 seconds the plugin puts the previous version back and the app shows "The update did not start; the previous version was restored." That version number is then skipped by this phone; the next higher one is offered normally.
- [ ] D5 A release whose manifest asks for a NEWER native level (Phase 311 explains how to fake one): the app says "A new app file is needed" and the button opens the APK download. Install it OVER the old app (no uninstall): it installs, data is kept.
- [ ] D6 The desktop installed Quot3 also updates to 0.1.67 / 0.1.68 and is unaffected.
- [ ] D7 (Release C, `GITHUB_UPDATE_PUSH.md` 13c) With the 0.1.67 app installed, push + tag 0.1.68 (it has no new native part, so no new APK is needed): the app downloads the web update, About shows `App 0.1.68 (web bundle 0.1.68, app file 0.1.67)` after Reload, and the release page lists the six files for 0.1.68.

## E. Failure checks
- [ ] E1 Wrong network (captive Wi-Fi) while checking for updates: a plain message, nothing breaks.
- [ ] E2 Kill the app while a web bundle is downloading and reopen: the old version runs; the next check downloads again.
- [ ] E3 Free storage nearly full: a plain error, no half-saved bill.
- [ ] E4 Android "Clear data" on the app: it behaves as a blank app (one code, restore). Write down what you saw.

## F. Sign-off
- [ ] F1 Keystore backup confirmed in two places.
- [ ] F2 Anything odd (write it here, with the phone model): ____
