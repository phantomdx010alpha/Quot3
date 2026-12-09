# ANDROID_SIGNING - the keystore that signs the Quot3 Android app (Phase 309)

Android only installs an APK over an older one when BOTH are signed with the SAME key. There is no certificate authority and no Play Store here: you make the key yourself, once, for free. GitHub signs every release APK with it.

**Read this first: if you lose the keystore (or its passwords), no new APK can be installed over an old app. Everyone must uninstall the app first, and the app's local data on that phone is gone. Sync and Export are the only safety net.** So: two backups, passwords in a password manager, never in the repo, never in a chat.

## 1. Make the keystore (once, on your PC)

Needs Java (any JDK that has `keytool`). In a folder that is NOT the repo (for example `C:\Users\Ankush\quot3-keys`):

```powershell
keytool -genkeypair -v -keystore quot3-release.jks -alias quot3 -keyalg RSA -keysize 2048 -validity 10000
```

It asks for a keystore password, then a key password (pressing Enter for "same as keystore password" is fine), then your name and organisation (any text is fine; it is shown to nobody). The alias is `quot3`. Valid for about 27 years.

## 2. Back it up

Copy `quot3-release.jks` to TWO places that are not this PC's repo folder (for example a USB stick and a private cloud drive). Write the keystore password, the alias and the key password in your password manager. `*.jks` and `*.keystore` are in `.gitignore`, so `git add .` will not pick the file up even if it lands in the repo folder by mistake; still, keep it out.

## 3. Turn it into text for GitHub

Windows PowerShell (prints nothing; copies the text to the clipboard):

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("quot3-release.jks")) | Set-Clipboard
```

(Linux / Mac: `base64 -w0 quot3-release.jks`.)

## 4. Add the four secrets

GitHub repo > Settings > Secrets and variables > Actions > New repository secret. Four secrets, exact names:

| Secret | Value |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | the clipboard text from step 3 (paste, save) |
| `ANDROID_KEYSTORE_PASSWORD` | the keystore password |
| `ANDROID_KEY_ALIAS` | `quot3` |
| `ANDROID_KEY_PASSWORD` | the key password |

Then clear the clipboard (copy any other text). Do not paste these anywhere else. GitHub hides secret values after saving; to change one you type it again.

## 5. What the workflow does with them

The Android job writes the keystore to a temporary file on the GitHub runner, gives Gradle the passwords through environment variables (`android/app/build.gradle` reads `ANDROID_KEYSTORE_PATH`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`; nothing secret is in the repo), checks the APK is signed, and deletes the temporary file at the end. No step prints a secret. If a secret is missing the job stops with a message naming it (not its value).

## 6. If something goes wrong

- **The Android job says a secret is missing:** add it (step 4) and re-run the failed job in GitHub > Actions.
- **"Keystore was tampered with, or password was incorrect" in the log:** the keystore password or the alias / key password secret is wrong. Fix the secret and re-run.
- **The keystore is lost:** make a NEW keystore (steps 1-4). New APKs then install only on phones that have no Quot3 app yet; every existing phone must uninstall the old app first (local data on it is lost; sign in again with sync, or Import a backup). Change nothing else.
- **The keystore leaked** (someone else has the file AND the passwords): treat it like a lost one: make a new keystore, replace the four secrets, and tell the people using the app to uninstall and reinstall.
- **How to rotate the key:** you cannot, without everyone uninstalling. There is no rotation in this setup. (Play Store key rotation is not used.)

## 7. Honest limits

The APK is signed by YOUR key, not by a company certificate, so on first install Android asks to allow "install unknown apps" for the browser, and Play Protect may say "unrecognised app": tap "Install anyway". That is expected for a sideloaded app. The signing key proves that an update comes from the same source; it does not encrypt the app's database.
