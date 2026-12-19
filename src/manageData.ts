import { defaultAdvisorSettings, type AdvisorSettings, type Customer, type IndirectEntry, type Policy } from '@/appTypes';

const STORAGE_KEY = 'dg-insurance-manage-data';
const defaultExpenseCategories = ['Printing & Stationery', 'Fuel/Travel', 'Refreshment', 'Mobile/Internet', 'Office Maintenance'];
const defaultIncomeCategories = ['LIC Commission', 'Renewal Bonus', 'Bank Interest', 'Misc Income'];
const cashAccount: FinancialAccount = { id: 'cash', kind: 'cash', name: 'Cash', openingBalance: 0 };

export type AccountKind = 'cash' | 'bank' | 'credit-card' | 'debit-card' | 'upi';
export type FinancialAccount = {
  id: string;
  kind: AccountKind;
  name: string;
  openingBalance?: number;
  holderName?: string;
  accountNumber?: string;
  ifsc?: string;
  bankName?: string;
  branchName?: string;
  upiId?: string;
  upiApp?: 'Google Pay' | 'PhonePe' | 'Paytm' | 'Other UPI';
  lastSix?: string;
  cardExpiry?: string;
};
export type AccountLedgerEntry = {
  id: string;
  accountId: string;
  date: string;
  direction: 'credit' | 'debit';
  amount: number;
  description: string;
  statementBalance?: number;
};
export type ImportedPolicyBatch = {
  id: string;
  kind: 'master' | 'lapsed';
  label: string;
  importedAt: string;
  policyNumbers: string[];
  previousPolicies: { customerId: string; policy: Policy }[];
  locked: boolean;
};
export type ManageData = {
  accounts: FinancialAccount[];
  accountEntries: AccountLedgerEntry[];
  indirectEntries: IndirectEntry[];
  expenseCategories: string[];
  incomeCategories: string[];
  settings: AdvisorSettings;
  importedPolicyBatches: ImportedPolicyBatch[];
};

const accountKinds: AccountKind[] = ['cash', 'bank', 'credit-card', 'debit-card', 'upi'];

export function formatAccountDropdownLabel(account: FinancialAccount): string {
  if (account.kind === 'cash') return 'Cash';
  if (account.kind === 'upi') return `${account.upiApp || 'UPI'} • ${account.upiId || account.name}`;
  const suffix = account.kind === 'bank'
    ? account.accountNumber?.slice(-6)
    : account.lastSix || account.accountNumber?.slice(-6);
  return `${account.bankName || account.name} ••••${suffix || '—'}`;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function normalizeManageData(value: unknown, customers: Customer[]): ManageData | null {
  if (!isRecord(value) || !Array.isArray(value.accounts) || !Array.isArray(value.accountEntries) || !Array.isArray(value.indirectEntries) || !isRecord(value.settings)) return null;
  const upiApps = ['Google Pay', 'PhonePe', 'Paytm', 'Other UPI'];
  const accounts = value.accounts.filter((account): account is FinancialAccount => isRecord(account)
    && typeof account.id === 'string'
    && typeof account.name === 'string'
    && accountKinds.includes(account.kind as AccountKind)
    && (account.upiApp === undefined || typeof account.upiApp === 'string' && upiApps.includes(account.upiApp))
    && (account.openingBalance === undefined || typeof account.openingBalance === 'number' && Number.isFinite(account.openingBalance))
    && (account.lastSix === undefined || typeof account.lastSix === 'string' && /^\d{6}$/.test(account.lastSix))
    && (account.cardExpiry === undefined || typeof account.cardExpiry === 'string' && /^(0[1-9]|1[0-2])\/\d{2}$/.test(account.cardExpiry)));
  if (accounts.length !== value.accounts.length) return null;
  const settings = { ...defaultAdvisorSettings, ...value.settings };
  const settingKeys: (keyof AdvisorSettings)[] = ['advisorName', 'agentCode', 'defaultCollectingBranchCode', 'receiptFooterContact'];
  if (!settingKeys.every((key) => typeof settings[key] === 'string')) return null;
  const accountEntries = value.accountEntries.filter((entry): entry is AccountLedgerEntry => isRecord(entry) && typeof entry.id === 'string' && typeof entry.accountId === 'string' && typeof entry.date === 'string' && (entry.direction === 'credit' || entry.direction === 'debit') && typeof entry.amount === 'number' && Number.isFinite(entry.amount) && entry.amount >= 0 && typeof entry.description === 'string' && (entry.statementBalance === undefined || typeof entry.statementBalance === 'number' && Number.isFinite(entry.statementBalance)));
  if (accountEntries.length !== value.accountEntries.length) return null;
  const indirectEntries = value.indirectEntries.filter((entry): entry is IndirectEntry => isRecord(entry) && typeof entry.id === 'string' && (entry.type === 'income' || entry.type === 'expense') && typeof entry.date === 'string' && typeof entry.amount === 'number' && Number.isFinite(entry.amount) && entry.amount >= 0 && typeof entry.source === 'string' && typeof entry.accountId === 'string' && typeof entry.accountName === 'string' && (entry.tagType === 'none' || entry.tagType === 'family' || entry.tagType === 'policy') && (entry.familyId === undefined || typeof entry.familyId === 'string') && (entry.policyNumber === undefined || typeof entry.policyNumber === 'string') && (entry.linkedTransactionId === undefined || typeof entry.linkedTransactionId === 'string') && (entry.note === undefined || typeof entry.note === 'string'));
  if (indirectEntries.length !== value.indirectEntries.length) return null;
  const savedBatches = value.importedPolicyBatches ?? [];
  if (!Array.isArray(savedBatches) || savedBatches.some((batch) => !isRecord(batch)
    || typeof batch.id !== 'string'
    || (batch.kind !== 'master' && batch.kind !== 'lapsed')
    || typeof batch.label !== 'string'
    || typeof batch.importedAt !== 'string'
    || !Array.isArray(batch.policyNumbers) || batch.policyNumbers.some((number) => typeof number !== 'string')
    || typeof batch.locked !== 'boolean'
    || !Array.isArray(batch.previousPolicies)
    || batch.previousPolicies.some((item) => !isRecord(item) || typeof item.customerId !== 'string' || !isRecord(item.policy) || typeof item.policy.number !== 'string'))) return null;
  const accountIds = new Set([cashAccount.id, ...accounts.map((account) => account.id)]);
  if (accountEntries.some((entry) => !accountIds.has(entry.accountId)) || indirectEntries.some((entry) => !accountIds.has(entry.accountId))) return null;
  const linkedEntries = customers.flatMap((customer) => customer.indirectEntries ?? []);
  const byId = new Map([...indirectEntries, ...linkedEntries].map((entry) => [entry.id, entry]));
  const savedCashAccount = accounts.find((account) => account.id === cashAccount.id);
  return {
    accounts: [{ ...cashAccount, ...savedCashAccount, openingBalance: savedCashAccount?.openingBalance ?? 0 }, ...accounts.filter((account) => account.id !== cashAccount.id).map((account) => ({ ...account, openingBalance: account.openingBalance ?? 0 }))],
    accountEntries,
    indirectEntries: [...byId.values()],
    expenseCategories: Array.isArray(value.expenseCategories) ? value.expenseCategories.filter((item): item is string => typeof item === 'string') : defaultExpenseCategories,
    incomeCategories: Array.isArray(value.incomeCategories) ? value.incomeCategories.filter((item): item is string => typeof item === 'string') : defaultIncomeCategories,
    settings: settings as AdvisorSettings,
    importedPolicyBatches: savedBatches as ImportedPolicyBatch[],
  };
}

export function loadManageData(customers: Customer[]): ManageData {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const normalized = normalizeManageData(JSON.parse(saved) as unknown, customers);
      if (normalized) return normalized;
      console.error('Saved Manage data is invalid. Starting with default Manage data.');
    }
  } catch (error) {
    console.error('Unable to read saved Manage data.', error);
  }
  const cashEntries = customers.flatMap((customer) => customer.transactions
    .filter((transaction) => transaction.paymentMethod?.toLowerCase() === 'cash' && !transaction.category)
    .map((transaction) => ({
      id: `legacy-${customer.id}-${transaction.id}`,
      accountId: cashAccount.id,
      date: transaction.date,
      direction: transaction.type === 'payin' ? 'credit' as const : 'debit' as const,
      amount: transaction.amount,
      description: `${transaction.type === 'payin' ? 'Pay-In' : 'LIC Pay-Out'} · ${customer.name} · Policy ${transaction.policyNumber}`,
    })));
  return {
    accounts: [cashAccount],
    accountEntries: cashEntries,
    indirectEntries: customers.flatMap((customer) => customer.indirectEntries ?? []),
    expenseCategories: defaultExpenseCategories,
    incomeCategories: defaultIncomeCategories,
    settings: defaultAdvisorSettings,
    importedPolicyBatches: [],
  };
}

export function isValidBackup(value: unknown): value is { customers: Customer[]; manageData: ManageData } {
  if (!isRecord(value) || !Array.isArray(value.customers)) return false;
  const customers = value.customers.every((customer) => {
    if (!isRecord(customer) || typeof customer.id !== 'string' || typeof customer.name !== 'string' || typeof customer.phone !== 'string' || typeof customer.city !== 'string' || (customer.openingBalance !== undefined && (typeof customer.openingBalance !== 'number' || !Number.isFinite(customer.openingBalance))) || !Array.isArray(customer.policies) || !Array.isArray(customer.transactions)) return false;
    const policiesValid = customer.policies.every((policy) => isRecord(policy) && typeof policy.number === 'string' && typeof policy.plan === 'string' && typeof policy.mode === 'string' && typeof policy.doc === 'string' && typeof policy.premium === 'number' && Number.isFinite(policy.premium) && typeof policy.nextDue === 'string');
    const transactionsValid = customer.transactions.every((transaction) => isRecord(transaction) && typeof transaction.id === 'string' && (transaction.type === 'payin' || transaction.type === 'payout') && typeof transaction.amount === 'number' && Number.isFinite(transaction.amount) && typeof transaction.date === 'string' && typeof transaction.remarks === 'string' && typeof transaction.policyNumber === 'string' && (transaction.category === undefined || transaction.category === 'indirect-income' || transaction.category === 'indirect-expense' || transaction.category === 'family-transfer-in' || transaction.category === 'family-transfer-out' || transaction.category === 'customer-self-paid'));
    const entriesValid = customer.indirectEntries === undefined || Array.isArray(customer.indirectEntries) && customer.indirectEntries.every((entry) => isRecord(entry) && typeof entry.id === 'string' && (entry.type === 'income' || entry.type === 'expense') && typeof entry.amount === 'number' && Number.isFinite(entry.amount) && entry.amount >= 0 && typeof entry.source === 'string' && typeof entry.date === 'string' && typeof entry.accountId === 'string' && typeof entry.accountName === 'string' && (entry.tagType === 'none' || entry.tagType === 'family' || entry.tagType === 'policy') && (entry.familyId === undefined || typeof entry.familyId === 'string') && (entry.policyNumber === undefined || typeof entry.policyNumber === 'string') && (entry.linkedTransactionId === undefined || typeof entry.linkedTransactionId === 'string') && (entry.note === undefined || typeof entry.note === 'string'));
    return policiesValid && transactionsValid && entriesValid;
  });
  return customers && normalizeManageData(value.manageData, value.customers as Customer[]) !== null;
}
