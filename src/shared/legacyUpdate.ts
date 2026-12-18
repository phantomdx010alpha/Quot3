// Milestone 28 (Phase 336): the update-channel facts that differ in the Windows 7 ("legacy") edition. Pure: no electron / node / DOM imports.
// Every helper takes the edition flag as an optional last argument (default: this build's `IS_LEGACY`), so a test can prove both answers.
// With the flag false (the modern edition) each helper returns its modern argument unchanged: nothing about the modern updater changes.
import { IS_LEGACY } from './edition'

/** electron-updater channel of the legacy edition: it reads `legacy.yml`, never `latest.yml` / `beta.yml`. */
export const LEGACY_CHANNEL = 'legacy'
/** Installer name of the legacy edition: `Quot3-Legacy-Setup-<version>.exe` (the modern one is `Quot3-Setup-<version>.exe`, so the two never match each other). */
export const LEGACY_INSTALLER_PREFIX = 'Quot3-Legacy-Setup-'
export const MODERN_INSTALLER_PREFIX = 'Quot3-Setup-'

export const updateChannelFor = (modernChannel: string, legacy: boolean = IS_LEGACY): string => (legacy ? LEGACY_CHANNEL : modernChannel)
export const installerNameFor = (version: string, legacy: boolean = IS_LEGACY): string => `${legacy ? LEGACY_INSTALLER_PREFIX : MODERN_INSTALLER_PREFIX}${version}.exe`
/** The legacy edition never takes pre-releases (it has one channel). */
export const allowPrereleaseFor = (modernValue: boolean, legacy: boolean = IS_LEGACY): boolean => (legacy ? false : modernValue)
/** '' in the modern edition (the caller keeps its own sentence). */
export const noUpdateMessage = (legacy: boolean = IS_LEGACY): string => (legacy ? 'There is no update for Windows 7 in this release.' : '')
/** Settings > About, second line; '' in the modern edition (nothing is drawn). Said once, plainly: Windows 7 is out of Microsoft support. */
export const aboutEditionLine = (legacy: boolean = IS_LEGACY): string =>
  legacy ? 'Windows 7 edition. Microsoft no longer supports Windows 7, so keep this PC away from untrusted files and websites.' : ''
