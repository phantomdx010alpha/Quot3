import type { Direction, FintrayRules } from './types'

export const DEFAULT_IGNORE: string[] = ['otp', 'one time password', 'logged in', 'login', 'maintenance', 're-kyc',
  'beneficiary (activation|registration)', 'activation key', 'positive pay', 'password', 'cheque book', 'offer\\?', 'LPG',
  'survey', 'statement', 'call away', 'branches remain', 'onepay', 'crazy dream', 'zero frauds', 'discontinuation',
  'standing instruction setup'];

export const DEFAULT_CATEGORIES: string[] = ['Sales / Customer Receipts', 'Refunds & Returns', 'Interest', 'Other Income',
  'Supplier Purchases', 'Salaries & Wages', 'GST & Taxes', 'Business Expenses',
  'Groceries', 'Food & Dining', 'Transport & Fuel', 'Bills & Utilities', 'Rent', 'Shopping', 'Health', 'Education',
  'Insurance', 'EMI & Loans', 'Investments', 'Bank Charges',
  'Transfers (own accounts)', 'Cash / ATM', 'Travel', 'Entertainment & Subscriptions', 'Uncategorized'];

// OWNER_RULES seed rules. field: counterparty | narration | kind | template | (match is a case-insensitive regex)
export const DEFAULT_CATEGORY_RULES: FintrayRules['categoryRules'] = [
  { match: '^(GST|DIRECT TAX)', field: 'counterparty', category: 'GST & Taxes', direction: 'debit' },
  { match: '^CASH$', field: 'kind', category: 'Sales / Customer Receipts', direction: 'credit' },
  { match: '^SI$', field: 'kind', category: 'Supplier Purchases', direction: 'debit' },
  { match: '^payment_received$', field: 'template', category: 'Sales / Customer Receipts', direction: 'credit' },
  { match: '^neft_return$', field: 'template', category: 'Refunds & Returns', direction: 'credit' },
];

export function defaults(): FintrayRules {
  return { version: 1, ignoreSubjects: DEFAULT_IGNORE.slice(), categories: DEFAULT_CATEGORIES.slice(), aliases: [],
    categoryRules: DEFAULT_CATEGORY_RULES.map((r) => ({ ...r })), customTemplates: [] };
}

const isStr = (x: unknown): x is string => typeof x === 'string';
function tryRe(src: string, errors: string[], where: string): boolean {
  try { new RegExp(src, 'i'); return true; } catch (e) { errors.push(where + ': invalid regex (' + (e instanceof Error ? e.message : String(e)) + ')'); return false; }
}
// validate(obj) -> {rules, errors}. Missing keys filled from defaults; invalid entries dropped + reported.
export function validateRules(obj: unknown): { rules: FintrayRules; errors: string[] } {
  const d = defaults(); const errors: string[] = [];
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { rules: d, errors: ['rules must be an object; using defaults'] };
  const o = obj as Record<string, unknown>
  const out = { ...o, version: 1 } as FintrayRules;
  out.ignoreSubjects = Array.isArray(o.ignoreSubjects) ? (o.ignoreSubjects as unknown[]).filter((s, i): s is string => isStr(s) && tryRe(s, errors, 'ignoreSubjects[' + i + ']')) : d.ignoreSubjects;
  out.categories = Array.isArray(o.categories) ? (o.categories as unknown[]).filter(isStr) : d.categories;
  out.aliases = Array.isArray(o.aliases) ? (o.aliases as FintrayRules['aliases']).filter((a, i) => a && isStr(a.match) && isStr(a.name) && tryRe(a.match, errors, 'aliases[' + i + ']')) : d.aliases;
  out.categoryRules = Array.isArray(o.categoryRules) ? (o.categoryRules as FintrayRules['categoryRules']).filter((r, i) => r && isStr(r.match) && isStr(r.category) && tryRe(r.match, errors, 'categoryRules[' + i + ']')) : d.categoryRules;
  out.customTemplates = Array.isArray(o.customTemplates) ? (o.customTemplates as FintrayRules['customTemplates']).filter((t, i) => t && isStr(t.id) && isStr(t.regex) && tryRe(t.regex, errors, 'customTemplates[' + i + ']')) : d.customTemplates;
  return { rules: out, errors };
}
const reCache = new Map<string, RegExp>();
function re(src: string): RegExp { let r = reCache.get(src); if (!r) { r = new RegExp(src, 'i'); reCache.set(src, r); } return r; }

// read-time helpers (never stored): alias for a counterparty, category from rules
export function applyAlias(rules: Pick<FintrayRules, 'aliases'>, name: string | null | undefined): string | null {
  if (!name) return null;
  for (const a of rules.aliases || []) if (re(a.match).test(name)) return a.name;
  return name;
}
export function applyCategory(rules: Pick<FintrayRules, 'categoryRules'>, txn: { direction: Direction } & Record<string, unknown>): string | null {
  for (const r of rules.categoryRules || []) {
    if (r.direction && r.direction !== txn.direction) continue;
    const v = txn[r.field || 'counterparty'];
    if (v != null && re(r.match).test(String(v))) return r.category;
  }
  return null;
}
export function isIgnoredSubject(rules: Pick<FintrayRules, 'ignoreSubjects'>, subject: string | null | undefined): boolean {
  return (rules.ignoreSubjects || []).some((s) => re(s).test(subject || ''));
}

// Phase 5a: "apply to all from this party". Returns a new rules object with an exact-match counterparty rule placed FIRST
// (first match wins, so the owner's choice beats seeded rules). An existing learned rule for the same party+direction is replaced.
const escRe = (x: unknown): string => String(x).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function learnCategoryRule(rules: FintrayRules, o: { counterparty: string; category: string; direction?: string }): FintrayRules {
  if (!o || !o.counterparty || !o.category) throw new Error('counterparty and category are required');
  const match = '^' + escRe(o.counterparty) + '$', dir: Direction | undefined = o.direction === 'credit' || o.direction === 'debit' ? o.direction : undefined;
  const rule: FintrayRules['categoryRules'][number] = { match, field: 'counterparty', category: o.category }; if (dir) rule.direction = dir;
  const rest = (rules.categoryRules || []).filter((r) => !(r.match === match && r.field === 'counterparty' && r.direction === dir));
  const cats = (rules.categories || []).includes(o.category) ? rules.categories : [...(rules.categories || []), o.category];
  return { ...rules, categories: cats, categoryRules: [rule, ...rest] };
}


