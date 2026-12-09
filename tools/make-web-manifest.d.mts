export const MANIFEST_FORMAT: 1
export const DEFAULT_REPO: string
export const NOTES_MAX: number
export const APK_SIZE_MAX: number
export const APK_SIZE_MAX: number
export function versionCodeOf(version: string): number
export function sha256Hex(bytes: Uint8Array): string
export function isNativePath(path: string): boolean
export function nativeDependencyChanged(diffText: string): boolean
export function checkNativeSince(a: { changedFiles: string[]; nativeSince: number; versionCode: number; depsChanged?: boolean }): string[]
export interface WebManifest { format: 1; version: string; webUrl: string; sha256: string; minNative: number; apkUrl: string; schemaMax: number; notes: string; apkSha256?: string; apkSize?: number; apkVersionCode?: number }
export function buildManifest(a: { version: string; repo?: string; sha256: string; minNative: number; schemaMax: number; notes?: string; apk?: { sha256: string; size: number } }): WebManifest
export function manifestText(m: WebManifest): string
export function readSchemaMax(dbTsText: string): number
export function main(argv: string[], cwd?: string, log?: (s: string) => void): number
