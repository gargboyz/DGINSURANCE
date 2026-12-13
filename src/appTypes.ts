export type TransactionType = 'payin' | 'payout';

export type Transaction = {
  id: string;
  type: TransactionType;
  amount: number;
  date: string;
  remarks: string;
  policyNumber: string;
  transactionId?: string;
  collectingBranchCode?: string;
  paymentMethod?: string;
  receiptType?: string;
  installments?: number;
  premiumAmount?: number;
  lateFee?: number;
  extraCharges?: number;
  taxGst?: number;
  referenceNote?: string;
  paymentDateTime?: string;
  dueFrom?: string;
  dueTo?: string;
  updatedFup?: string;
  createdAt?: string;
};

export type Policy = {
  number: string;
  plan: string;
  mode: string;
  doc: string;
  premium: number;
  nextDue: string;
  holderName?: string;
  planNumber?: string;
  servicingBranchCode?: string;
  term?: number;
  ppt?: number;
  dom?: string;
  lpd?: string;
  totalInstallments?: number;
  sumAssured?: number;
};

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
  relation?: string;
  address?: string;
  pinCode?: string;
  email?: string;
  profilePhoto?: string;
  documents?: CustomerDocument[];
  policies: Policy[];
  transactions: Transaction[];
};

export type SearchResult = { customer: Customer; policy?: Policy };

export const modeIntervals: Record<string, number> = {
  Yearly: 12,
  'Half-yearly': 6,
  Quarterly: 3,
  Monthly: 1,
};

export const installmentsPerYear: Record<string, number> = {
  Yearly: 1,
  'Half-yearly': 2,
  Quarterly: 4,
  Monthly: 12,
};

export function addMonthsPreservingDay(value: string, months: number) {
  const source = new Date(`${value}T00:00:00`);
  if (Number.isNaN(source.getTime())) return value;
  const target = new Date(source.getFullYear(), source.getMonth() + months, 1);
  const finalDay = Math.min(source.getDate(), new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate());
  target.setDate(finalDay);
  return target.toISOString().slice(0, 10);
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
