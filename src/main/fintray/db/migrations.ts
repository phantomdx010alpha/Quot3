import type { MigrationFile } from '../../db/migrate'

/**
 * FinTray database migrations (M27-2 / D18): TypeScript string constants, applied by the existing
 * `applyMigrations` runner to the SEPARATE `fintray.db` (own `PRAGMA user_version`). Verbatim ports of
 * FinTray 1.0.2 `001_init.sql` + `002_review.sql`. NEVER edit a migration after a build shipped it: add a new one.
 * History is permanent: the `no_del_*` triggers abort every DELETE on the protected tables.
 */
const M0001_INIT = `
CREATE TABLE raw_emails (
  id INTEGER PRIMARY KEY,
  account_key TEXT NOT NULL,                 -- mail user, lowercased
  folder TEXT NOT NULL,
  uid INTEGER, uidvalidity INTEGER,          -- NULL for imported text samples
  message_id TEXT UNIQUE,                    -- may be NULL
  sha256 TEXT NOT NULL UNIQUE,               -- hash of raw bytes (or of body_text for samples)
  received_at INTEGER NOT NULL,              -- Date header
  from_addr TEXT NOT NULL,
  subject TEXT NOT NULL,
  auth_result TEXT,                          -- 'pass' | 'fail' | 'none'
  body_text TEXT NOT NULL,                   -- normalized text that was parsed
  raw BLOB,                                  -- full RFC822 source
  class TEXT NOT NULL CHECK (class IN ('txn','event','unknown')),
  parse_status TEXT NOT NULL CHECK (parse_status IN ('ok','partial','failed')),
  parser_version INTEGER NOT NULL,
  created_at INTEGER NOT NULL
) STRICT;

CREATE TABLE transactions (
  id INTEGER PRIMARY KEY,
  email_id INTEGER NOT NULL REFERENCES raw_emails(id),
  template TEXT NOT NULL,                    -- see KOTAK_TEMPLATES.md §3
  direction TEXT NOT NULL CHECK (direction IN ('credit','debit')),
  kind TEXT NOT NULL,                        -- NEFT RTGS IMPS UPI CARD CASH CHEQUE TRANSFER SI PG NETBANKING OTHER
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  occurred_at INTEGER NOT NULL,
  time_source TEXT NOT NULL CHECK (time_source IN ('body','header')),
  account_last4 TEXT,
  counterparty TEXT, counterparty_acct TEXT, counterparty_bank TEXT, counterparty_ifsc TEXT,
  ref_id TEXT, orig_ref_id TEXT,
  balance_paise INTEGER, combined_paise INTEGER,   -- NULL = not in the email (0 is a real value)
  narration TEXT,
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('requested','completed','returned')),
  fingerprint TEXT NOT NULL,                 -- sha1(acct|istDate|paise|direction|normName)
  dup_of INTEGER REFERENCES transactions(id),
  reversal_of INTEGER REFERENCES transactions(id),
  parse_status TEXT NOT NULL CHECK (parse_status IN ('ok','partial')),
  parser_version INTEGER NOT NULL,
  created_at INTEGER NOT NULL
) STRICT;
CREATE UNIQUE INDEX ux_txn_ref ON transactions(ref_id, direction) WHERE ref_id IS NOT NULL;
CREATE INDEX ix_txn_time ON transactions(occurred_at DESC);
CREATE INDEX ix_txn_fp ON transactions(fingerprint);
CREATE INDEX ix_txn_party ON transactions(counterparty);
CREATE INDEX ix_txn_acct_time ON transactions(account_last4, occurred_at);

CREATE TABLE txn_links (                     -- extra emails that describe the same txn, or notes
  id INTEGER PRIMARY KEY,
  txn_id INTEGER NOT NULL REFERENCES transactions(id),
  email_id INTEGER NOT NULL REFERENCES raw_emails(id),
  role TEXT NOT NULL CHECK (role IN ('origin','confirmation','event')),
  note TEXT, created_at INTEGER NOT NULL,
  UNIQUE (txn_id, email_id)
) STRICT;

CREATE TABLE user_meta (                     -- the owner's edits; NEVER touched by re-parsing
  txn_id INTEGER PRIMARY KEY REFERENCES transactions(id),
  category TEXT, note TEXT, tags TEXT NOT NULL DEFAULT '[]',   -- JSON array of strings
  hidden INTEGER NOT NULL DEFAULT 0, not_dup INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
) STRICT;

CREATE TABLE ignored_subjects (subject TEXT PRIMARY KEY, count INTEGER NOT NULL, first_seen INTEGER NOT NULL, last_seen INTEGER NOT NULL) STRICT;
CREATE TABLE alerts_shown (txn_id INTEGER PRIMARY KEY REFERENCES transactions(id), shown_at INTEGER NOT NULL) STRICT;
CREATE TABLE sync_state (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
-- keys: uidvalidity, last_uid, last_ok_at, last_error, last_error_at, last_backup_at, schema_note
CREATE VIRTUAL TABLE txn_fts USING fts5(counterparty, narration, note, tags, ref_id);  -- rowid = transactions.id, app-maintained

-- permanence (the owner's hard rule):
CREATE TRIGGER no_del_raw   BEFORE DELETE ON raw_emails   BEGIN SELECT RAISE(ABORT,'history is permanent'); END;
CREATE TRIGGER no_del_txn   BEFORE DELETE ON transactions BEGIN SELECT RAISE(ABORT,'history is permanent'); END;
CREATE TRIGGER no_del_links BEFORE DELETE ON txn_links    BEGIN SELECT RAISE(ABORT,'history is permanent'); END;
CREATE TRIGGER no_del_meta  BEFORE DELETE ON user_meta    BEGIN SELECT RAISE(ABORT,'history is permanent'); END;
CREATE TRIGGER raw_immutable BEFORE UPDATE OF raw, sha256, message_id, received_at, from_addr, subject ON raw_emails
  BEGIN SELECT RAISE(ABORT,'raw email is immutable'); END;
`

const M0002_REVIEW = `
-- Phase 4: "Mark reviewed" for the Needs-review queue. Rows are never deleted; un-marking is an UPDATE to 'open'.
CREATE TABLE review_state (
  email_id INTEGER PRIMARY KEY REFERENCES raw_emails(id),
  state TEXT NOT NULL CHECK (state IN ('open','reviewed')),
  updated_at INTEGER NOT NULL
) STRICT;
CREATE TRIGGER no_del_review BEFORE DELETE ON review_state BEGIN SELECT RAISE(ABORT,'history is permanent'); END;
`

/** One entry per migration; the whole script is ONE statement list item (`db.exec` runs a multi-statement script). */
/** Phase 319 (M27-2): the "While you were away" runs. History is permanent: DELETE is aborted like the other tables. */
const M0003_AWAY = `
CREATE TABLE away_runs (
  id INTEGER PRIMARY KEY,
  from_at INTEGER, to_at INTEGER,
  credit_count INTEGER NOT NULL DEFAULT 0, credit_paise INTEGER NOT NULL DEFAULT 0,
  debit_count INTEGER NOT NULL DEFAULT 0, debit_paise INTEGER NOT NULL DEFAULT 0,
  txn_ids TEXT NOT NULL DEFAULT '[]',        -- JSON array of transaction ids, at most 500
  kind TEXT NOT NULL DEFAULT 'away',         -- 'away' | 'first_scan'
  since_date TEXT,                           -- first_scan only: the scan-from date
  created_at INTEGER NOT NULL,
  shown_at INTEGER, dismissed_at INTEGER
) STRICT;
CREATE TRIGGER no_del_away BEFORE DELETE ON away_runs BEGIN SELECT RAISE(ABORT,'history is permanent'); END;
`

/** Phase 323 (M27-2): which synced record each transaction is, and what was last queued for it. Per PC; never synced. */
const M0004_SYNC = `
CREATE TABLE fintray_sync (
  txn_id INTEGER PRIMARY KEY REFERENCES transactions(id),
  rec_id TEXT NOT NULL UNIQUE,
  txn_hash TEXT, meta_hash TEXT,
  server_seq INTEGER, pushed_at INTEGER, applied_at INTEGER
) STRICT;
CREATE TRIGGER no_del_sync BEFORE DELETE ON fintray_sync BEGIN SELECT RAISE(ABORT,'history is permanent'); END;
`

export const FINTRAY_MIGRATIONS: MigrationFile[] = [
  { tag: '0001_init', statements: [M0001_INIT] },
  { tag: '0002_review', statements: [M0002_REVIEW] },
  { tag: '0003_away', statements: [M0003_AWAY] },
  { tag: '0004_sync', statements: [M0004_SYNC] }
]
