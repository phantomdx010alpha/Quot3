import { normalizeText } from '../text'
import { parseRupees } from '../money'
import { parseDate, parseTime, toEpochIST } from '../dates'
import { isIgnoredSubject, defaults } from '../rules'
import { parseKotak, last4, NEEDS_REF } from './kotak'
import { parseCustom } from './custom'
import { parseGeneric, hasMoneyWords } from './generic'
import type { FintrayRules, MailInput, ParseOutcome, ParsedTxn, RawTxn } from '../types'

export const PARSER_VERSION = 1;
const OTP_BODY = /\bOTP\b|one time password/i;

// 'ignore' (never store) | 'candidate'. Subject list + OTP body safety net.
export function classify(email: Pick<MailInput, 'subject' | 'text'>, rules?: FintrayRules): 'ignore' | 'candidate' {
  rules = rules || defaults();
  if (isIgnoredSubject(rules, email.subject)) return 'ignore';
  if (OTP_BODY.test(email.subject || '') || OTP_BODY.test(email.text || '')) return 'ignore';
  return 'candidate';
}

function toParsed(template: string, raw: RawTxn, headerMs: number, needsRef: boolean): ParsedTxn {
  const amountPaise = parseRupees(raw.amt);
  const when = toEpochIST(parseDate(raw.date), parseTime(raw.time), headerMs);
  const parsed: ParsedTxn = {
    template, direction: raw.direction, kind: raw.kind || 'OTHER', amountPaise,
    occurredAt: when.ms, timeSource: when.timeSource,
    accountLast4: last4(raw.acct), counterparty: raw.counterparty || null, counterpartyAcct: raw.counterpartyAcct || null,
    counterpartyBank: raw.counterpartyBank || null, counterpartyIfsc: raw.counterpartyIfsc || null,
    refId: raw.refId || null, origRefId: raw.origRefId || null,
    balancePaise: raw.balance != null ? parseRupees(raw.balance) : null,
    combinedPaise: raw.combined != null ? parseRupees(raw.combined) : null,
    narration: raw.narration || null, status: raw.status || 'completed', parseStatus: 'ok',
  };
  if (!((amountPaise ?? 0) > 0) || (needsRef && !parsed.refId)) parsed.parseStatus = 'partial';
  return parsed;
}

// parseEmail(email, {rules}) -> ParseOutcome (API_CONTRACTS §3)
export function parseEmail(email: MailInput, opts?: { rules?: FintrayRules }): ParseOutcome {
  const rules = (opts && opts.rules) || defaults();
  if (classify(email, rules) === 'ignore') return { class: 'ignore', parsed: null, event: null, parseStatus: 'ok', reason: 'ignored' };
  const n = normalizeText(email.text);
  const k = parseKotak(n);
  if (k && k.type === 'event') return { class: 'event', parsed: null, event: k.event, parseStatus: 'ok', reason: k.template };
  if (k) {
    const p = toParsed(k.template, k.raw, email.date, NEEDS_REF.has(k.template));
    return { class: 'txn', parsed: p, event: null, parseStatus: p.parseStatus, reason: k.template };
  }
  const c = parseCustom(n, rules);
  if (c.raw) {
    const p = toParsed(c.template ?? 'custom', c.raw, email.date, false);
    if (!parseDate(c.raw.date)) p.parseStatus = 'partial';
    return { class: 'txn', parsed: p, event: null, parseStatus: p.parseStatus, reason: c.template ?? 'custom' };
  }
  const g = parseGeneric(n);
  if (g) {
    const p = toParsed('generic', g, email.date, false);
    p.parseStatus = 'partial';
    return { class: 'txn', parsed: p, event: null, parseStatus: 'partial', reason: 'generic' };
  }
  if (hasMoneyWords(n)) return { class: 'unknown', parsed: null, event: null, parseStatus: 'failed', reason: 'money words but no amount' };
  return { class: 'ignore', parsed: null, event: null, parseStatus: 'ok', reason: 'no money words' };
}

