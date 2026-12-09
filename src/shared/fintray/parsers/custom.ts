import type { FintrayRules, RawTxn } from '../types'
// rules.json customTemplates (API_CONTRACTS §7): named groups amount (required), account, date, time, counterparty, ref.
export function parseCustom(n: string, rules: Pick<FintrayRules, 'customTemplates'> | null | undefined): { template: string | null; errors: string[]; raw: RawTxn | null } {
  const errors: string[] = [];
  for (const t of (rules && rules.customTemplates) || []) {
    let when: RegExp | null, re: RegExp;
    try { when = t.when ? new RegExp(t.when, 'i') : null; re = new RegExp(t.regex, 'i'); }
    catch { errors.push(t.id + ': invalid regex'); continue; }
    if (when && !when.test(n)) continue;
    const m = re.exec(n);
    if (!m || !m.groups || m.groups.amount == null) continue;
    const g = m.groups;
    return { template: 'custom:' + t.id, errors, raw: { direction: t.direction === 'debit' ? 'debit' : 'credit',
      kind: (t.kind || 'OTHER').toUpperCase(), amt: g.amount, acct: g.account || null, date: g.date || null, time: g.time || null,
      counterparty: g.counterparty ? g.counterparty.trim() : null, refId: g.ref ? g.ref.trim() : null } };
  }
  return { template: null, errors, raw: null };
}
