// Kotak alert templates (docs/reference/KOTAK_TEMPLATES.md §3). Input is normalizeText() output.
// Each template returns a "raw" object; parsers/index.js turns date/time into epoch ms.
import { parseRupees } from '../money'
import type { ChequeEvent, KotakResult, RawTxn } from '../types'

const A = '(?:Rs\\.?|INR)\\s*([\\d,]+(?:\\.\\d{1,2})?)';
const D = '(\\d{2}-(?:\\d{2}|[A-Za-z]{3})-\\d{4})';
const ACC = '([Xx]+\\d{4})';
const T = '(\\d{2}:\\d{2}:\\d{2})';
const NUM = '([\\d,]+(?:\\.\\d{1,2})?)';

const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const last4 = (s: string | null | undefined): string | null => { const m = /(\d{4})\s*$/.exec(s || ''); return m ? (m[1] ?? null) : null; };
const firstTok = (s: string | null | undefined): string | null => ((s || '').split(' ')[0]) || null;
export const money = (s: string | null | undefined): number | null => { const m = /(?:Rs\.?|INR)?\s*([\d,]+(?:\.\d{1,2})?)/.exec(s || ''); return m ? parseRupees(m[1]) : null; };
const clean = (s: string | null | undefined): string | null => { const v = (s || '').trim(); return v ? v : null; };
// free-text remarks run into the mail footer: cut at the first footer marker, cap length
const remarks = (s: string | null | undefined): string | null => clean((String(s || '').split(/\s(?:To raise dispute|IMPORTANT:|DISCLAIMER:|For any queries)/)[0] ?? '').slice(0, 120));

// Value of each "Label:" up to the next label found (labels may appear in any order).
export function labelled(n: string, labels: string[]): Record<string, string> {
  type Pos = { l: string; i: number; e: number }
  const pos = labels.map((l): Pos | null => {
    const m = new RegExp(esc(l) + '\\s*:', 'i').exec(n);
    return m ? { l, i: m.index, e: m.index + m[0].length } : null;
  }).filter((x): x is Pos => x !== null).sort((a, b) => a.i - b.i);
  const out: Record<string, string> = {};
  pos.forEach((p, k) => { out[p.l] = n.slice(p.e, k + 1 < pos.length ? (pos[k + 1]?.i ?? n.length) : n.length).trim(); });
  return out;
}

// ---- regex templates: [id, regex, build(m, n) -> raw] ------------------------------------------
type M = Record<0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9, string>
type Build = (m: M, n: string) => RawTxn
const REGEX_TEMPLATES: Array<[string, RegExp, Build]> = [
  ['payment_received',
    new RegExp(`${A} has been credited to your Kotak Bank a/c ${ACC} on ${D}(?: ${T})? via (\\w+) transaction from (.+?)\\. Your Unique Transaction Reference Number \\(UTR\\) is: ([A-Za-z0-9\\[\\]]+)`),
    (m, n) => { const f = /SENDER BRANCH IFSC\s*:\s*([A-Z0-9]{11})/i.exec(n);
      return { direction: 'credit', kind: m[5].toUpperCase(), amt: m[1], acct: m[2], date: m[3], time: m[4], counterparty: m[6], refId: m[7], counterpartyIfsc: f ? (f[1] ?? null) : null }; }],
  ['credit_cash',
    new RegExp(`${A} has been credited to your account ${ACC} on ${D} through a cash deposit at (.+?) Branch`),
    (m) => ({ direction: 'credit', kind: 'CASH', amt: m[1], acct: m[2], date: m[3], narration: 'Cash deposit ' + m[4] })],
  ['credit_alert',
    new RegExp(`${A} has been credited to your Kotak Bank account ${ACC} on account of (.+?) on ${D}`),
    (m) => ({ direction: 'credit', kind: 'TRANSFER', amt: m[1], acct: m[2], date: m[4], counterparty: m[3].replace(/^FUNDS TRANSFER FROM /, ''), narration: m[3] })],
  ['debit_cash',
    new RegExp(`${A} has been debited from your account ${ACC} on ${D} through a cash withdrawal at (.+?) Branch`),
    (m) => ({ direction: 'debit', kind: 'CASH', amt: m[1], acct: m[2], date: m[3], narration: 'Cash withdrawal ' + m[4] })],
  ['debit_alert',
    new RegExp(`${A} has been debited from your Kotak Bank account ${ACC} towards (.+?) on ${D}`),
    (m) => ({ direction: 'debit', kind: 'TRANSFER', amt: m[1], acct: m[2], date: m[4], counterparty: m[3].replace(/^FUNDS TRANSFER TO /, ''), narration: m[3] })],
  ['balance_alert',
    new RegExp(`INR ${NUM} is (credited|debited) to your account ${ACC} on ${D} on account of (.*?) Available Balance: INR ${NUM}\\. Combined Available Balance: INR ${NUM}`),
    (m) => ({ direction: m[2] === 'credited' ? 'credit' : 'debit', kind: /INST|Cheque/i.test(m[5]) ? 'CHEQUE' : 'TRANSFER',
      amt: m[1], acct: m[3], date: m[4], narration: clean(m[5]), balance: m[6], combined: m[7] })],
  ['gateway',
    new RegExp(`${A} ?has been debited from your Account No\\. ${ACC} on (.+?) through Kotak Mahindra Payment Gateway vide Ref No\\. (\\S+) against merchant (.+?) \\.`),
    (m) => ({ direction: 'debit', kind: 'PG', amt: m[1], acct: m[2], counterparty: m[5], refId: m[4] })],
  ['neft_return',
    new RegExp(`NEFT transaction of Rs\\.? ?${NUM} has been returned by the beneficiary bank\\. The amount has been successfully credited to your Kotak Account ending ${ACC} on ${D} at ${T}`),
    (m, n) => { const f = labelled(n, ['Bank Name', 'Beneficiary Name', 'Return Reason', 'Kotak Bank Account Number', 'Original UTR Number', 'Return UTR Number']);
      return { direction: 'credit', kind: 'NEFT', amt: m[1], acct: m[2], date: m[3], time: m[4], counterparty: clean(f['Beneficiary Name']),
        counterpartyBank: clean(f['Bank Name']), refId: firstTok(f['Return UTR Number']), origRefId: firstTok(f['Original UTR Number']),
        narration: f['Return Reason'] ? 'Returned: ' + f['Return Reason'].trim() : null, status: 'returned' }; }],
  ['neft_alert',
    new RegExp(`${A} has been processed as per your request for NEFT Transaction on ${D} at ${T}`),
    (m, n) => { const f = labelled(n, ['Destination Account Number', 'Beneficiary Name', 'UTR Reference Number']);
      return { direction: 'debit', kind: 'NEFT', amt: m[1], date: m[2], time: m[3], counterparty: clean(f['Beneficiary Name']),
        counterpartyAcct: clean(firstTok(f['Destination Account Number'])), refId: firstTok(f['UTR Reference Number']) }; }],
  ['imps_debit',
    new RegExp(`[Aa]ccount ${ACC} is debited for ${A} on ${D} towards IMPS`),
    (m, n) => { const f = labelled(n, ['Beneficiary Name', 'Beneficiary Account No', 'Beneficiary IFSC', 'IMPS Reference No', 'Remarks']);
      return { direction: 'debit', kind: 'IMPS', acct: m[1], amt: m[2], date: m[3], counterparty: clean(f['Beneficiary Name']),
        counterpartyAcct: clean(firstTok(f['Beneficiary Account No'])), counterpartyIfsc: clean(firstTok(f['Beneficiary IFSC'])),
        refId: firstTok(f['IMPS Reference No']), narration: remarks(f['Remarks']) }; }],
  ['si_success',
    new RegExp(`Standing Instruction of Rs\\.? ?${NUM} for beneficiary (.+?) a/c [Xx]+\\d{4} from your account ${ACC} scheduled on ${D} has been processed successfully`),
    (m) => ({ direction: 'debit', kind: 'SI', amt: m[1], counterparty: m[2], acct: m[3], date: m[4] })],
];

// ---- label-form templates ----------------------------------------------------------------------
function formTemplate(n: string): { id: string; raw: RawTxn } | null {
  if (/request for fund transfer to an account at another Bank/i.test(n)) {
    const f = labelled(n, ['Debit A/c Number', 'Amount', 'Transfer Type', 'Beneficiary Name', 'Beneficiary A/c', 'Beneficiary Bank',
      'Unique Transaction Reference Number(UTR)', 'Available balance', 'Combined balance']);
    const d = new RegExp('received for processing on ' + D).exec(n);
    return { id: 'ft_other_bank', raw: { direction: 'debit', kind: (firstTok(f['Transfer Type']) || 'OTHER').toUpperCase(),
      amt: f['Amount'], acct: f['Debit A/c Number'], date: d?.[1] ?? null, counterparty: clean(f['Beneficiary Name']),
      counterpartyAcct: clean(firstTok(f['Beneficiary A/c'])), counterpartyBank: clean(f['Beneficiary Bank']),
      refId: firstTok(f['Unique Transaction Reference Number(UTR)']), balance: f['Available balance'], combined: f['Combined balance'], status: 'requested' } };
  }
  if (/fund transfer to someone else's Kotak account/i.test(n)) {
    const f = labelled(n, ['Debit Account Number', 'Amount', 'Beneficiary Name', 'Beneficiary Account', 'Transaction Reference Number', 'Available balance', 'Combined Available balance']);
    const d = new RegExp('processed successfully on ' + D).exec(n);
    return { id: 'ft_kotak', raw: { direction: 'debit', kind: 'TRANSFER', amt: f['Amount'], acct: f['Debit Account Number'], date: d?.[1] ?? null,
      counterparty: clean(f['Beneficiary Name']), counterpartyAcct: clean(firstTok(f['Beneficiary Account'])),
      refId: firstTok(f['Transaction Reference Number']), balance: f['Available balance'], combined: f['Combined Available balance'] } };
  }
  if (/payment done on Kotak NetBanking/i.test(n)) {
    const f = labelled(n, ['Remarks', 'Merchant/Beneficiary Name', 'Amount INR', 'Debit Account', 'Bank Ref No.', 'Merchant Ref. No.', 'Payment Date', 'Created By/Date and Time']);
    return { id: 'netbanking_pay', raw: { direction: 'debit', kind: 'NETBANKING', amt: f['Amount INR'], acct: f['Debit Account'], date: f['Payment Date'],
      counterparty: clean((f['Merchant/Beneficiary Name'] || '').replace(/\s*-\s*$/, '')), refId: firstTok(f['Bank Ref No.']) } }; // 'Remarks' here is bank boilerplate: not kept
  }
  return null;
}

const CHEQUE_RETURNED = new RegExp(`cheque no (\\d+) for Rs\\.? ?${NUM} deposited in your account ${ACC} has been returned due to (.+?)\\.`);

// -> {type:'txn', template, raw} | {type:'event', template, event} | null
export function parseKotak(n: string): KotakResult | null {
  for (const [id, re, build] of REGEX_TEMPLATES) {
    const m = re.exec(n);
    if (m) return { type: 'txn', template: id, raw: build(Array.from(m, (x) => x ?? '') as unknown as M, n) };
  }
  const f = formTemplate(n);
  if (f) return { type: 'txn', template: f.id, raw: f.raw };
  const c = CHEQUE_RETURNED.exec(n);
  if (c) return { type: 'event', template: 'cheque_returned',
    event: { template: 'cheque_returned', note: 'Returned: ' + (c[4] ?? '').trim(), refHint: 'chq' + (c[1] ?? ''), amountPaise: parseRupees(c[2]), accountLast4: last4(c[3]) } };
  return null;
}

// templates that carry a reference id (missing ref => partial)
export const NEEDS_REF = new Set<string>(['payment_received', 'gateway', 'neft_return', 'neft_alert', 'imps_debit', 'ft_other_bank', 'ft_kotak', 'netbanking_pay']);
export const TEMPLATE_IDS: string[] = [...REGEX_TEMPLATES.map((t) => t[0]), 'ft_other_bank', 'ft_kotak', 'netbanking_pay'];

export const AMOUNT_SRC = A
export const DATE_SRC = D
