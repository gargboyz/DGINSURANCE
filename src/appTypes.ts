export type TransactionType = 'payin' | 'payout';
export type IndirectEntryType = 'income' | 'expense';
export type EntryTagType = 'none' | 'family' | 'policy';
export type ReceiptAttachment = { customName: string; mimeType: string; dataUrl: string };

export type IndirectEntry = {
  id: string;
  type: IndirectEntryType;
  date: string;
  amount: number;
  source: string;
  accountId: string;
  accountName: string;
  tagType: EntryTagType;
  familyId?: string;
  policyNumber?: string;
  linkedTransactionId?: string;
  note?: string;
};

export type AdvisorSettings = {
  advisorName: string;
  agentCode: string;
  defaultCollectingBranchCode: string;
  receiptFooterContact: string;
};

export const defaultAdvisorSettings: AdvisorSettings = {
  advisorName: 'Deepak Garg',
  agentCode: '04877172',
  defaultCollectingBranchCode: '164',
  receiptFooterContact: 'ਹੋਰ ਜਾਣਕਾਰੀ ਲਈ ਸੰਪਰਕ ਕਰੋ: ਦੀਪਕ LIC ਲੌਂਗੋਵਾਲ 94646 30345',
};

export type Transaction = {
  id: string;
  type: TransactionType;
  ledgerScope?: 'family' | 'policy';
  amount: number;
  date: string;
  remarks: string;
  policyNumber: string;
  transactionId?: string;
  collectingBranchCode?: string;
  paymentMethod?: string;
  paymentAccountId?: string;
  paymentAccountName?: string;
  description?: string;
  receiptType?: string;
  installments?: number;
  premiumAmount?: number;
  lateFee?: number;
  extraCharges?: number;
  discountAmount?: number;
  taxGst?: number;
  referenceNote?: string;
  paymentDateTime?: string;
  dueFrom?: string;
  dueTo?: string;
  updatedFup?: string;
  receiptAttachment?: ReceiptAttachment;
  createdAt?: string;
  category?: 'indirect-income' | 'indirect-expense' | 'family-transfer-in' | 'family-transfer-out' | 'customer-self-paid';
};

export type Policy = {
  number: string;
  plan: string;
  mode: string;
  doc: string;
  premium: number;
  nextDue: string;
  relation?: string;
  status?: 'Lapsed' | 'Inforce';
  holderName?: string;
  planNumber?: string;
  servicingBranchCode?: string;
  term?: number;
  ppt?: number;
  dom?: string;
  lpd?: string;
  totalInstallments?: number;
  sumAssured?: number;
  installmentTransactionNumbers?: Record<string, string>;
  installmentReceipts?: Record<string, Transaction>;
  dob?: string;
  mobile?: string;
  address?: string;
  email?: string;
  customDate?: string;
};

export function normalizeRelation(value?: string) {
  const relation = value?.trim().toUpperCase().replace(/\s+/g, ' ');
  if (relation === 'W/O' || relation === 'WO' || relation === 'WIFE OF') return 'W/O';
  if (relation === 'S/O' || relation === 'SO' || relation === 'SON OF') return 'S/O';
  if (relation === 'D/O' || relation === 'DO' || relation === 'DAUGHTER OF') return 'D/O';
  if (relation === 'C/O' || relation === 'CO' || relation === 'CARE OF') return 'C/O';
  return '';
}

export type CustomerDocument = {
  id: string;
  label: string;
  fileName: string;
  mimeType: string;
  dataUrl: string;
  createdAt: string;
};

export type Customer = {
  id: string;
  name: string;
  phone: string;
  city: string;
  accountHidden?: boolean;
  openingBalance?: number;
  relation?: string;
  address?: string;
  district?: string;
  state?: string;
  tehsil?: string;
  pinCode?: string;
  country?: string;
  email?: string;
  dob?: string;
  profilePhoto?: string;
  documents?: CustomerDocument[];
  policies: Policy[];
  transactions: Transaction[];
  indirectEntries?: IndirectEntry[];
};

export function formatCustomerAddress(customer: Pick<Customer, 'address' | 'city' | 'tehsil' | 'district' | 'state' | 'pinCode'>): string[] {
  const addressLines = (customer.address || '').split(/[,\n]+/).map((line) => line.trim()).filter(Boolean);
  const city = customer.tehsil?.trim() || (customer.city || '').trim();
  return [
    ...addressLines,
    city ? `Tehsil / Post Office / City: ${city}` : '',
    customer.district?.trim() ? `District: ${customer.district.trim()}` : '',
    customer.state?.trim() ? `State: ${customer.state.trim()}` : '',
    customer.pinCode?.trim() ? `Pincode: ${customer.pinCode.trim()}` : '',
  ].filter(Boolean);
}

export type SearchResult = { customer: Customer; policy?: Policy };

export const modeIntervals: Record<string, number> = {
  Yearly: 12,
  YLY: 12,
  'Half-yearly': 6,
  HLY: 6,
  Quarterly: 3,
  QLY: 3,
  Monthly: 1,
  MLY: 1,
};

export const installmentsPerYear: Record<string, number> = {
  Yearly: 1,
  YLY: 1,
  'Half-yearly': 2,
  HLY: 2,
  Quarterly: 4,
  QLY: 4,
  Monthly: 12,
  MLY: 12,
};

export function addMonthsPreservingDay(value: string, months: number) {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return value;
  const [, yearText, monthText, dayText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const source = new Date(Date.UTC(year, month - 1, day));
  if (month < 1 || month > 12 || source.getUTCFullYear() !== year || source.getUTCMonth() !== month - 1 || source.getUTCDate() !== day) return value;
  const target = new Date(Date.UTC(year, month - 1 + months, 1));
  const finalDay = Math.min(day, new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate());
  target.setUTCDate(finalDay);
  return `${target.getUTCFullYear()}-${String(target.getUTCMonth() + 1).padStart(2, '0')}-${String(target.getUTCDate()).padStart(2, '0')}`;
}

export function addYearsPreservingDay(value: string, years: number) {
  return addMonthsPreservingDay(value, years * 12);
}

export function calculatePolicyDates(doc: string, term: number, ppt: number, mode: string) {
  const interval = modeIntervals[mode] ?? 12;
  const totalInstallments = Math.max(1, ppt * (installmentsPerYear[mode] ?? 1));
  return {
    dom: addYearsPreservingDay(doc, term),
    lpd: addMonthsPreservingDay(doc, (totalInstallments - 1) * interval),
    totalInstallments,
  };
}

export function advancePolicyDueDate(value: string, mode: string, installments = 1) {
  return addMonthsPreservingDay(value, (modeIntervals[mode] ?? 12) * installments);
}
