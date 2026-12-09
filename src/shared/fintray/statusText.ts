// Tooltip / status wording. Pure.
export function ago(ms: number): string { const m = Math.max(0, Math.round(ms / 60000)); if (m < 1) return 'just now'; if (m < 60) return m + ' min ago'; const h = Math.round(m / 60); return h < 48 ? h + ' h ago' : Math.round(h / 24) + ' d ago'; }
export interface MailStatus { state: string; lastOkAt?: number | null; retryInMs?: number | null }
export function statusText(st: MailStatus, o?: { now?: number; configured?: boolean; paused?: boolean }): string {
  o = o || {}; const now = o.now || Date.now();
  if (!o.configured) return 'FinTray · not set up (open Settings)';
  const last = st.lastOkAt ? ' · last check ' + ago(now - st.lastOkAt) : '';
  const p = o.paused ? ' · alerts paused' : '';
  switch (st.state) {
    case 'idling': return 'Listening' + last + p;
    case 'connecting': case 'catching_up': return 'Checking mail…' + p;
    case 'reconnecting': return 'Offline, retrying' + (st.retryInMs ? ' in ' + Math.round(st.retryInMs / 1000) + ' s' : '') + p;
    case 'auth_failed': return 'Login rejected: check the App Password in Settings';
    case 'stopped': return 'Not listening' + p;
    default: return String(st.state);
  }
}
