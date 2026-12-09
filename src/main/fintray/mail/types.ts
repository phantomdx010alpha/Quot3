// Mail engine types (Phase 319). The IMAP client is injectable (imapflow-shaped); no Electron import anywhere in this folder.
import type { AlertCfg } from '../../../shared/fintray/alertPolicy'

export interface MailCfg { host: string; port: number; secure?: boolean; user: string; folder?: string; senders: string[]; requireAuthPass?: boolean }
export interface EngineAlertsCfg extends AlertCfg { away?: { enabled?: boolean; minCount?: number } }
/** The slice of FinTray's settings the engine reads (the full settings schema + service are Phase 320). */
export interface EngineConfig {
  mail: MailCfg
  alerts: EngineAlertsCfg
  accounts?: Array<{ last4: string; nickname?: string }>
  backfill?: { sinceDate?: string }
}

export interface ImapMessage { uid: number; source?: Uint8Array; internalDate?: Date | string | number }
export interface ImapClientLike {
  on(event: 'error' | 'close' | 'exists', fn: (...args: unknown[]) => void): unknown
  connect(): Promise<void>
  getMailboxLock(folder: string): Promise<{ release(): void }>
  readonly mailbox?: { uidValidity?: bigint | number } | false | null
  search(query: Record<string, unknown>, opts?: { uid?: boolean }): Promise<number[] | false>
  fetch(range: string, query: Record<string, unknown>, opts?: { uid?: boolean }): AsyncIterable<ImapMessage>
  noop(): Promise<unknown>
  logout(): Promise<unknown>
  close(): void | Promise<void>
}
export interface ClientOpts { host: string; port: number; secure: boolean; user: string; pass: string }
export type ClientFactory = (o: ClientOpts) => ImapClientLike

export interface KeyValueStore { get(key: string): Promise<string | null>; set(key: string, value: string): Promise<void> }
export interface Clock {
  now(): number
  mono(): number
  random(): number
  setTimeout(fn: () => void, ms: number): unknown
  clearTimeout(t: unknown): void
  setInterval(fn: () => void, ms: number): unknown
  clearInterval(t: unknown): void
}
/** One mail as the fetcher hands it over. `source` is the raw RFC822 bytes (kept in memory only until ingest). */
export interface FetchedMail { uid: number; uidvalidity: string; source: Uint8Array; internalDate?: Date | string | number }
export type MessageHandler = (m: FetchedMail) => Promise<void>
export type LogFn = (e: Record<string, unknown>) => void
export type ListenerState = 'stopped' | 'connecting' | 'catching_up' | 'idling' | 'reconnecting' | 'auth_failed'
export interface ListenerStatus { state: ListenerState; since: number; lastOkAt: number | null; lastError: string | null; retryInMs: number | null; newMails: number }
export type WakeReason = 'start' | 'resume' | 'unlock' | 'network' | 'manual' | 'rescan'
