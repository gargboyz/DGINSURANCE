import { useEffect, useMemo, useState, type ChangeEvent, type Dispatch, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type SetStateAction } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  Banknote,
  BriefcaseBusiness,
  CalendarDays,
  CreditCard,
  FileDown,
  FileUp,
  FileText,
  Landmark,
  LockKeyhole,
  Menu,
  Pencil,
  ShieldAlert,
  Plus,
  Printer,
  RefreshCw,
  Settings,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  Trash2,
  UsersRound,
  Wallet,
  X,
} from 'lucide-react';
import {
  advancePolicyDueDate,
  type AdvisorSettings,
  type Customer,
  type IndirectEntry,
  type Policy,
  type Transaction,
} from '@/appTypes';
import { LICReceiptModal, type LICReceiptEntry } from '@/LICReceiptModal';
import { type PaidInstallmentEdit } from '@/PolicyProfile';
import { formatAccountDropdownLabel, isRecord, isValidBackup, normalizeManageData, type AccountKind, type AccountLedgerEntry, type FinancialAccount, type ImportedPolicyBatch, type ManageData } from '@/manageData';
import { formatAmountInput, formatCurrency } from '@/lib/money';
import { ImportPasswordError, readImportFile } from '@/lib/importFiles';
import { FilePasswordModal } from '@/lib/FilePasswordModal';
import { StatementActions, type StatementRow } from '@/lib/StatementActions';

const today = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};
const formatDate = (value: string) => value ? new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(`${value}T00:00:00`)) : '—';

const normalizedModes: Record<string, string> = { Monthly: 'Monthly', MLY: 'Monthly', Quarterly: 'Quarterly', QLY: 'Quarterly', 'Half-yearly': 'Half-yearly', HLY: 'Half-yearly', Yearly: 'Yearly', YLY: 'Yearly' };
const installmentsPerYear: Record<string, number> = { Monthly: 12, Quarterly: 4, 'Half-yearly': 2, Yearly: 1 };
const isIsoDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(new Date(`${value}T00:00:00`).getTime());

function currentFinancialYearStart() {
  const now = new Date();
  return now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
}

function financialYearOptions() {
  const lastYear = Math.max(2026, currentFinancialYearStart());
  return Array.from({ length: lastYear - 2022 + 1 }, (_, index) => {
    const start = 2022 + index;
    return { value: String(start), label: `FY ${start}-${String(start + 1).slice(-2)}${start === 2026 ? '+' : ''}` };
  });
}

function isWithinReportDates(date: string, financialYear: string, from: string, to: string) {
  if (financialYear !== 'all') {
    const year = Number(financialYear);
    if (date < `${year}-04-01` || date > `${year + 1}-03-31`) return false;
  }
  return (!from || date >= from) && (!to || date <= to);
}

function downloadCsv(filename: string, columns: string[], rows: unknown[][]) {
  const escape = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`;
  const content = [columns, ...rows].map((row) => row.map(escape).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function formatAmountOnEnter(event: ReactKeyboardEvent<HTMLInputElement>, commit: (value: string) => void) {
  if (event.key !== 'Enter') return;
  commit(formatAmountInput(event.currentTarget.value));
  event.currentTarget.blur();
}

type Props = {
  customers: Customer[];
  onCustomersChange: Dispatch<SetStateAction<Customer[]>>;
  data: ManageData;
  onDataChange: Dispatch<SetStateAction<ManageData>>;
  onToast: (message: string) => void;
  onPageChange: (title: string | null, onBack?: () => void) => void;
  onLogout: () => void;
  cloudSyncStatus: 'syncing' | 'synced' | 'offline';
  onForceCloudSync: () => Promise<void>;
  onEditPaidInstallment?: (customer: Customer, policy: Policy, installment: PaidInstallmentEdit) => void;
};

type ManagePage = 'home' | 'receipts' | 'banking' | 'self-payout' | 'f2f' | 'p2p' | 'expenses' | 'income' | 'profit' | 'imports' | 'settings';

const pageTitles: Record<Exclude<ManagePage, 'home'>, string> = {
  receipts: 'Receipt Printing',
  banking: 'Banking & Accounts',
  'self-payout': 'Policyholder Self Pay-Out',
  f2f: 'F2F Transfer',
  p2p: 'P2P Transfer',
  expenses: 'Indirect Expenses',
  income: 'Indirect Income',
  profit: 'Profit & Loss',
  imports: 'Imported Policy Lists',
  settings: 'Settings',
};

const cards: { page: Exclude<ManagePage, 'home'>; icon: typeof Printer; description: string }[] = [
  { page: 'receipts', icon: Printer, description: 'Find and print LIC Pay-Out receipts' },
  { page: 'banking', icon: Landmark, description: 'Manage cash, bank, cards, and UPI ledgers' },
  { page: 'self-payout', icon: UsersRound, description: 'View self-paid policy installments by date and mode' },
  { page: 'f2f', icon: ArrowLeftRight, description: 'Correct a transfer between family ledgers' },
  { page: 'p2p', icon: FileText, description: 'Move a LIC payment to the correct policy' },
  { page: 'expenses', icon: TrendingDown, description: 'Record and review indirect expenses' },
  { page: 'income', icon: TrendingUp, description: 'Record and review indirect income' },
  { page: 'profit', icon: BriefcaseBusiness, description: 'Review financial-year income and expenses' },
  { page: 'imports', icon: ShieldCheck, description: 'Review, protect, and delete imported policy batches' },
  { page: 'settings', icon: Settings, description: 'Advisor details and data backup' },
];

export function ManageTab({ customers, onCustomersChange, data, onDataChange, onToast, onPageChange, onLogout, cloudSyncStatus, onForceCloudSync, onEditPaidInstallment }: Props) {
  const [page, setPage] = useState<ManagePage>('home');
  const navigate = (next: Exclude<ManagePage, 'home'>) => {
    setPage(next);
    onPageChange(pageTitles[next], () => {
      setPage('home');
      onPageChange(null);
    });
  };
  const requestLogout = () => {
    if (window.confirm('Are you sure you want to logout?')) onLogout();
  };

  if (page === 'receipts') return <ReceiptsPage customers={customers} settings={data.settings} onEditPaidInstallment={onEditPaidInstallment} />;
  if (page === 'banking') return <BankingPage customers={customers} onCustomersChange={onCustomersChange} data={data} onDataChange={onDataChange} onToast={onToast} onPageChange={onPageChange} onExitToManage={() => { setPage('home'); onPageChange(null); }} />;
  if (page === 'self-payout') return <SelfPayoutPage customers={customers} settings={data.settings} />;
  if (page === 'f2f') return <FamilyTransferPage customers={customers} onCustomersChange={onCustomersChange} onToast={onToast} />;
  if (page === 'p2p') return <PolicyTransferPage customers={customers} onDataChange={onDataChange} onCustomersChange={onCustomersChange} onToast={onToast} />;
  if (page === 'expenses' || page === 'income') return <IndirectEntriesPage type={page === 'income' ? 'income' : 'expense'} customers={customers} data={data} onCustomersChange={onCustomersChange} onDataChange={onDataChange} onToast={onToast} onPageChange={onPageChange} onExitToManage={() => { setPage('home'); onPageChange(null); }} />;
  if (page === 'profit') return <ProfitLossPage customers={customers} entries={data.indirectEntries} onPageChange={onPageChange} onExitToManage={() => { setPage('home'); onPageChange(null); }} />;
  if (page === 'imports') return <ImportedPolicyListsPage customers={customers} data={data} onDataChange={onDataChange} onCustomersChange={onCustomersChange} onToast={onToast} />;
  if (page === 'settings') return <SettingsPage customers={customers} data={data} onDataChange={onDataChange} onCustomersChange={onCustomersChange} onToast={onToast} onLogout={requestLogout} cloudSyncStatus={cloudSyncStatus} onForceCloudSync={onForceCloudSync} />;

  return <section className="space-y-5">
    <div><p className="text-xs font-black uppercase tracking-[0.18em] text-[#003399]">Business tools</p><h2 className="mt-1 text-2xl font-black text-slate-950">Manage</h2></div>
    <div className="grid gap-3 sm:grid-cols-2">
      {cards.map(({ page: destination, icon: Icon, description }) => <button key={destination} onClick={() => navigate(destination)} className="group flex min-h-24 items-center gap-4 rounded-2xl border-2 border-[#003399] bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:bg-blue-50 hover:shadow-md"><span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl border-2 border-[#FFD700] bg-[#003399] text-white"><Icon size={21} /></span><span className="min-w-0 flex-1"><span className="block text-sm font-black text-slate-950">{pageTitles[destination]}</span><span className="mt-1 block text-xs text-slate-500">{description}</span></span><span className="text-xl font-black text-slate-300 group-hover:text-[#003399]">›</span></button>)}
    </div>
    <button onClick={requestLogout} className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl border-2 border-red-300 bg-red-50 px-5 text-sm font-black text-red-700 transition hover:bg-red-100"><LockKeyhole size={18} />Logout</button>
  </section>;
}

const IMPORT_PIN_STORAGE_KEY = 'dg-insurance-import-list-pins';

async function hashImportPin(batchId: string, pin: string) {
  const cryptoApi = globalThis.crypto?.subtle;
  if (!cryptoApi) throw new Error('Secure PIN storage is unavailable in this browser.');
  const encoder = new TextEncoder();
  const key = await cryptoApi.importKey('raw', encoder.encode(pin), 'PBKDF2', false, ['deriveBits']);
  const result = await cryptoApi.deriveBits({ name: 'PBKDF2', salt: encoder.encode(`dg-insurance:${batchId}`), iterations: 120000, hash: 'SHA-256' }, key, 256);
  return Array.from(new Uint8Array(result), (value) => value.toString(16).padStart(2, '0')).join('');
}

function ImportedPolicyListsPage({ customers, data, onDataChange, onCustomersChange, onToast }: {
  customers: Customer[];
  data: ManageData;
  onDataChange: Dispatch<SetStateAction<ManageData>>;
  onCustomersChange: Dispatch<SetStateAction<Customer[]>>;
  onToast: (message: string) => void;
}) {
  const [pins, setPins] = useState<Record<string, string>>(() => {
    try {
      const saved = localStorage.getItem(IMPORT_PIN_STORAGE_KEY);
      if (!saved) return {};
      const parsed: unknown = JSON.parse(saved);
      if (!isRecord(parsed)) return {};
      return Object.entries(parsed).reduce<Record<string, string>>((validPins, [key, value]) => {
        if (typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value)) validPins[key] = value;
        return validPins;
      }, {});
    } catch (error) {
      console.error('Unable to read imported-list PINs.', error);
      return {};
    }
  });
  const [pinDrafts, setPinDrafts] = useState<Record<string, string>>({});

  const savePin = async (batchId: string) => {
    const pin = pinDrafts[batchId] || '';
    if (!/^\d{4}$/.test(pin)) {
      onToast('Create a 4-digit security PIN for this import list.');
      return;
    }
    try {
      const hashedPin = await hashImportPin(batchId, pin);
      const next = { ...pins, [batchId]: hashedPin };
      localStorage.setItem(IMPORT_PIN_STORAGE_KEY, JSON.stringify(next));
      setPins(next);
      setPinDrafts((current) => ({ ...current, [batchId]: '' }));
      onToast('Security PIN saved on this device.');
    } catch (error) {
      console.error('Unable to securely save the imported-list PIN.', error);
      onToast(error instanceof Error ? error.message : 'The security PIN could not be saved.');
    }
  };

  const lockBatch = (batch: ImportedPolicyBatch) => {
    if (batch.locked) return;
    if (!window.confirm('Lock this import list permanently inside the app? Deletion will then only be possible directly from the Supabase Dashboard.')) return;
    onDataChange((current) => ({
      ...current,
      importedPolicyBatches: current.importedPolicyBatches.map((item) => item.id === batch.id ? { ...item, locked: true } : item),
    }));
    onToast('Import list locked. App deletion is permanently disabled for this batch.');
  };

  const deleteBatch = async (batch: ImportedPolicyBatch) => {
    if (batch.locked) {
      onToast('This list is locked. Delete it only directly from the Supabase Dashboard.');
      return;
    }
    const protectedNumbers = new Set(data.importedPolicyBatches
      .filter((item) => item.id !== batch.id && item.locked)
      .flatMap((item) => item.policyNumbers));
    if (batch.policyNumbers.some((number) => protectedNumbers.has(number))) {
      onToast('This batch contains policies protected by another locked import list and cannot be deleted inside the app.');
      return;
    }
    const expectedPin = pins[batch.id];
    if (!expectedPin) {
      onToast('Set a 4-digit security PIN before deleting this import list.');
      return;
    }
    const enteredPin = window.prompt('Enter the 4-digit security PIN to delete this unlocked import list.');
    if (enteredPin === null) return;
    let enteredHash = '';
    try {
      if (!/^\d{4}$/.test(enteredPin)) throw new Error('Incorrect security PIN. The import list was not deleted.');
      enteredHash = await hashImportPin(batch.id, enteredPin);
    } catch (error) {
      onToast(error instanceof Error ? error.message : 'The PIN could not be verified.');
      return;
    }
    if (enteredHash !== expectedPin) {
      onToast('Incorrect security PIN. The import list was not deleted.');
      return;
    }
    if (!window.confirm(`Permanently delete ${batch.label} (${batch.policyNumbers.length} policies)?`)) return;
    const batchNumbers = new Set(batch.policyNumbers);
    onCustomersChange((current) => {
      const withoutBatch = current.map((customer) => ({
        ...customer,
        policies: customer.policies.filter((policy) => !batchNumbers.has(policy.number)),
      }));
      const restored = withoutBatch.map((customer) => ({
        ...customer,
        policies: [
          ...customer.policies,
          ...batch.previousPolicies.filter((snapshot) => snapshot.customerId === customer.id).map((snapshot) => snapshot.policy),
        ],
      }));
      return restored.filter((customer) => !(customer.policies.length === 0 && customer.transactions.length === 0 && /^family-(?:import|lapsed)-/.test(customer.id)));
    });
    onDataChange((current) => ({ ...current, importedPolicyBatches: current.importedPolicyBatches.filter((item) => item.id !== batch.id) }));
    const nextPins = { ...pins };
    delete nextPins[batch.id];
    try {
      localStorage.setItem(IMPORT_PIN_STORAGE_KEY, JSON.stringify(nextPins));
      setPins(nextPins);
    } catch (error) {
      console.error('Unable to remove the deleted import list PIN.', error);
    }
    onToast('Imported policy list and its policies were deleted.');
  };

  return <section>
    <PageHeading title="Imported Policy Lists" text="Every batch records its import time and policy count. Unlocked deletion always requires that list’s 4-digit PIN." />
    <div className="space-y-3">
      {data.importedPolicyBatches.slice().sort((first, second) => second.importedAt.localeCompare(first.importedAt)).map((batch) => {
        const policyCount = batch.policyNumbers.filter((number) => customers.some((customer) => customer.policies.some((policy) => policy.number === number))).length;
        const overlapsLockedBatch = !batch.locked && data.importedPolicyBatches.some((other) => other.id !== batch.id && other.locked && other.policyNumbers.some((number) => batch.policyNumbers.includes(number)));
        const importedAt = new Date(batch.importedAt);
        const importDate = Number.isNaN(importedAt.getTime()) ? batch.importedAt : new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'medium' }).format(importedAt);
        return <article key={batch.id} className="rounded-2xl border-2 border-[#003399] bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div><h3 className="text-sm font-black text-slate-950">{batch.label}</h3><p className="mt-1 text-xs text-slate-500">Imported {importDate} · {policyCount} of {batch.policyNumbers.length} policies currently present</p></div>
            <span className={`rounded-full px-3 py-1 text-[10px] font-black ${batch.locked ? 'bg-amber-100 text-amber-900' : 'bg-emerald-50 text-emerald-800'}`}>{batch.locked ? 'Locked — Delete allowed only directly from Supabase Dashboard' : 'Unlocked'}</span>
          </div>
          {overlapsLockedBatch && <p className="mt-3 text-xs font-bold text-amber-800">This batch contains policies protected by another locked list; deleting it is disabled to preserve those policies.</p>}
          {!batch.locked && <div className="mt-4 flex flex-wrap items-end gap-2">
            {!pins[batch.id] && <form onSubmit={(event) => { event.preventDefault(); void savePin(batch.id); }} className="flex flex-wrap items-end gap-2">
              <label className="text-xs font-bold text-slate-600">Create 4-digit Security PIN<input value={pinDrafts[batch.id] || ''} onChange={(event) => setPinDrafts((current) => ({ ...current, [batch.id]: event.target.value.replace(/\D/g, '').slice(0, 4) }))} inputMode="numeric" autoComplete="new-password" maxLength={4} type="password" className="field mt-1 h-10 w-36" placeholder="4 digits" /></label>
              <button type="submit" className="h-10 rounded-xl border-2 border-[#003399] px-3 text-xs font-black text-[#003399]">Save PIN</button>
            </form>}
            <button onClick={() => lockBatch(batch)} className="inline-flex h-10 items-center gap-2 rounded-xl border-2 border-amber-500 px-3 text-xs font-black text-amber-900"><ShieldAlert size={15} />Lock List (Supabase-Only Delete)</button>
            <button onClick={() => void deleteBatch(batch)} disabled={!pins[batch.id] || overlapsLockedBatch} className="inline-flex h-10 items-center gap-2 rounded-xl border-2 border-red-300 px-3 text-xs font-black text-red-700 disabled:cursor-not-allowed disabled:opacity-40"><LockKeyhole size={15} />Delete Import List</button>
          </div>}
        </article>;
      })}
      {!data.importedPolicyBatches.length && <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-10 text-center text-sm font-semibold text-slate-500">No Active / Master or Lapsed imports have been recorded yet.</div>}
    </div>
  </section>;
}

function PageHeading({ title, text }: { title: string; text?: string }) {
  return <div className="mb-5"><h2 className="text-2xl font-black text-slate-950">{title}</h2>{text && <p className="mt-1 text-sm text-slate-500">{text}</p>}</div>;
}

type ReceiptDateFilter = 'all' | 'custom' | 'month' | 'year' | 'financial-year';
type ReceiptListRecord = {
  customer: Customer;
  policy: Policy;
  transaction: Transaction;
  installmentEdit: PaidInstallmentEdit;
  key: string;
};

function ReceiptsPage({ customers, settings, onEditPaidInstallment }: { customers: Customer[]; settings: AdvisorSettings; onEditPaidInstallment?: Props['onEditPaidInstallment'] }) {
  const [query, setQuery] = useState('');
  const [dateFilterOpen, setDateFilterOpen] = useState(false);
  const [dateFilter, setDateFilter] = useState<ReceiptDateFilter>('all');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [receiptMonth, setReceiptMonth] = useState(today().slice(0, 7));
  const [receiptYear, setReceiptYear] = useState(String(new Date().getFullYear()));
  const [receiptFinancialYear, setReceiptFinancialYear] = useState(String(currentFinancialYearStart()));
  const [receiptPreview, setReceiptPreview] = useState<{ entries: LICReceiptEntry[]; layout: 'single' | 'combined' | 'separate' } | null>(null);
  const [multipleOpen, setMultipleOpen] = useState(false);
  const [multipleQuery, setMultipleQuery] = useState('');
  const [selectedReceiptKeys, setSelectedReceiptKeys] = useState<string[]>([]);
  const [visibleCount, setVisibleCount] = useState(30);
  const [multipleVisibleCount, setMultipleVisibleCount] = useState(30);
  const allRecords = useMemo<ReceiptListRecord[]>(() => {
    const manualRecords: ReceiptListRecord[] = customers.flatMap((customer) => customer.transactions
      .filter((transaction) => transaction.type === 'payout' && Boolean(transaction.policyNumber) && (!transaction.category || transaction.category === 'customer-self-paid'))
      .map((transaction) => {
        const policy = customer.policies.find((item) => item.number === transaction.policyNumber) ?? {
          number: transaction.policyNumber,
          plan: 'LIC Policy',
          mode: '',
          doc: '',
          premium: transaction.premiumAmount ?? 0,
          nextDue: '',
        };
        const dueDate = transaction.dueFrom || transaction.date;
        return {
          customer,
          policy,
          transaction,
          key: `${customer.id}-tx-${transaction.id}`,
          installmentEdit: { number: 1, dueDate, paid: true, transaction, receipt: transaction },
        };
      }));

    const coveredPolicyDues = new Set(
      manualRecords.map(({ transaction }) => `${transaction.policyNumber}::${transaction.dueFrom || transaction.date}`)
    );

    const autoRecords: ReceiptListRecord[] = customers.flatMap((customer) => customer.policies.flatMap((policy) => {
      const scheduleMode = normalizedModes[policy.mode] || '';
      const pptYears = typeof policy.ppt === 'number' && Number.isFinite(policy.ppt) ? Math.max(0, Math.floor(policy.ppt)) : 0;
      const totalInstallments = pptYears * (installmentsPerYear[scheduleMode] ?? 0);
      const fupDate = policy.nextDue || policy.lpd || '';
      if (!isIsoDate(policy.doc) || !isIsoDate(fupDate) || totalInstallments <= 0) return [];

      const rows: ReceiptListRecord[] = [];
      for (let index = 0; index < totalInstallments; index += 1) {
        const dueDate = advancePolicyDueDate(policy.doc, scheduleMode, index);
        if (dueDate >= fupDate) break;
        if (coveredPolicyDues.has(`${policy.number}::${dueDate}`)) continue;

        const savedReceipt = policy.installmentReceipts?.[dueDate];
        const receipt: Transaction = {
          ...(savedReceipt ?? {
            id: `scheduled-installment-${policy.number}-${index + 1}`,
            type: 'payout' as const,
            amount: policy.premium,
            date: dueDate,
            remarks: 'FUP-derived installment summary',
            description: 'Payment details not recorded; installment shown as paid based on current FUP.',
            policyNumber: policy.number,
            receiptType: 'Renewal Premium',
            installments: 1,
            premiumAmount: policy.premium,
            lateFee: 0,
            extraCharges: 0,
            paymentMethod: 'Cash',
            dueFrom: dueDate,
            dueTo: dueDate,
            updatedFup: dueDate,
          }),
          transactionId: policy.installmentTransactionNumbers?.[dueDate] ?? savedReceipt?.transactionId,
        };

        rows.push({
          customer,
          policy,
          transaction: receipt,
          key: `${customer.id}-auto-${policy.number}-${dueDate}`,
          installmentEdit: { number: index + 1, dueDate, paid: true, receipt },
        });
      }
      return rows;
    }));

    return [...manualRecords, ...autoRecords].sort((first, second) => second.transaction.date.localeCompare(first.transaction.date));
  }, [customers]);

  const records = useMemo(() => allRecords
    .filter(({ customer, policy, transaction }) => `${customer.name} ${policy.holderName ?? ''} ${transaction.policyNumber} ${transaction.date} ${transaction.transactionId ?? ''}`.toLowerCase().includes(query.trim().toLowerCase()))
    .filter(({ transaction }) => {
      if (dateFilter === 'custom') return (!customFrom || transaction.date >= customFrom) && (!customTo || transaction.date <= customTo);
      if (dateFilter === 'month') return transaction.date.startsWith(receiptMonth);
      if (dateFilter === 'year') return transaction.date.startsWith(`${receiptYear}-`);
      if (dateFilter === 'financial-year') {
        const start = Number(receiptFinancialYear);
        return isWithinReportDates(transaction.date, String(start), '', '');
      }
      return true;
    }), [allRecords, query, dateFilter, customFrom, customTo, receiptMonth, receiptYear, receiptFinancialYear]);

  const multipleRecords = useMemo(() => allRecords.filter(({ customer, policy, transaction }) =>
    `${customer.name} ${policy.holderName ?? ''} ${transaction.policyNumber}`.toLowerCase().includes(multipleQuery.trim().toLowerCase())), [allRecords, multipleQuery]);

  const receiptEntry = (record: ReceiptListRecord): LICReceiptEntry => ({
    customer: record.customer,
    transaction: record.transaction,
    policy: record.policy,
  });

  const selectedEntries = allRecords.filter((record) => selectedReceiptKeys.includes(record.key)).map(receiptEntry);

  const openMultipleReceiptPreview = (layout: 'combined' | 'separate') => {
    if (!selectedEntries.length) return;
    setMultipleOpen(false);
    setReceiptPreview({ entries: selectedEntries, layout });
  };

  return <section>
    <PageHeading title="Receipt Printing" text="Recorded and FUP-derived paid LIC Pay-Out receipts." />
    <div className="mb-4 flex justify-end">
      <button type="button" onClick={() => setMultipleOpen(true)} className="inline-flex min-h-11 items-center gap-2 rounded-xl border-2 border-[#FFD700] bg-[#003399] px-4 py-2 text-xs font-black text-white"><Printer size={16} />Multiple Receipt Printing</button>
    </div>
    <div className="mb-4 flex gap-2">
      <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search policy, policyholder, date, or transaction ID" className="h-12 min-w-0 flex-1 rounded-xl border-2 border-[#003399] bg-white px-4 text-sm outline-none focus:ring-4 focus:ring-blue-100" />
      <button type="button" onClick={() => setDateFilterOpen((open) => !open)} aria-label="Toggle receipt date filters" aria-expanded={dateFilterOpen} className={`grid h-12 w-12 shrink-0 place-items-center rounded-xl border-2 ${dateFilter !== 'all' ? 'border-[#FFD700] bg-blue-50 text-[#003399]' : 'border-[#003399] bg-white text-[#003399]'}`}><CalendarDays size={20} /></button>
    </div>
    {dateFilterOpen && <div className="mb-4 grid gap-3 rounded-2xl border-2 border-[#003399] bg-white p-4 sm:grid-cols-2">
      <label className="text-xs font-bold text-slate-600">Date Filter<select value={dateFilter} onChange={(event) => setDateFilter(event.target.value as ReceiptDateFilter)} className="field mt-2"><option value="all">All Dates</option><option value="custom">Custom Date Range</option><option value="month">Month</option><option value="year">Year</option><option value="financial-year">Financial Year</option></select></label>
      {dateFilter === 'custom' && <div className="grid grid-cols-2 gap-3"><label className="text-xs font-bold text-slate-600">From<input type="date" value={customFrom} onChange={(event) => setCustomFrom(event.target.value)} className="field mt-2" /></label><label className="text-xs font-bold text-slate-600">To<input type="date" value={customTo} onChange={(event) => setCustomTo(event.target.value)} className="field mt-2" /></label></div>}
      {dateFilter === 'month' && <label className="text-xs font-bold text-slate-600">Month<input type="month" value={receiptMonth} onChange={(event) => setReceiptMonth(event.target.value)} className="field mt-2" /></label>}
      {dateFilter === 'year' && <label className="text-xs font-bold text-slate-600">Year<input type="number" min="1900" max="9999" value={receiptYear} onChange={(event) => setReceiptYear(event.target.value)} className="field mt-2" /></label>}
      {dateFilter === 'financial-year' && <label className="text-xs font-bold text-slate-600">Financial Year<select value={receiptFinancialYear} onChange={(event) => setReceiptFinancialYear(event.target.value)} className="field mt-2">{financialYearOptions().map((year) => <option key={year.value} value={year.value}>{year.label}</option>)}</select></label>}
    </div>}
    <div className="divide-y divide-slate-100 rounded-2xl border-2 border-[#003399] bg-white px-4">
      {records.slice(0, visibleCount).map((record) => <article key={record.key} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div><p className="text-sm font-black text-slate-900">Policy {record.transaction.policyNumber} · {record.policy.holderName || record.customer.name}</p><p className="mt-1 text-xs text-slate-500">{formatDate(record.transaction.date)} · Transaction ID: {record.transaction.transactionId || '—'}</p></div>
        <div className="flex items-center justify-between gap-2 sm:justify-end">
          <strong className="mr-2 text-base font-black text-[#003399]">{formatCurrency(record.transaction.amount)}</strong>
          <button onClick={() => setReceiptPreview({ entries: [receiptEntry(record)], layout: 'single' })} className="rounded-xl border-2 border-[#FFD700] bg-[#003399] px-4 py-2.5 text-xs font-black text-white">View Receipt</button>
          {onEditPaidInstallment && <button type="button" onClick={() => onEditPaidInstallment(record.customer, record.policy, record.installmentEdit)} aria-label={`Edit receipt for policy ${record.transaction.policyNumber}`} title="Edit" className="inline-flex h-10 w-10 items-center justify-center rounded-xl border-2 border-[#003399] bg-white text-[#003399] hover:bg-blue-50"><Pencil size={15} /></button>}
        </div>
      </article>)}
      {records.length > visibleCount && (
        <div className="py-4 text-center">
          <button type="button" onClick={() => setVisibleCount((c) => c + 30)} className="rounded-xl border-2 border-[#003399] bg-blue-50 px-5 py-2.5 text-xs font-black text-[#003399] hover:bg-blue-100">
            Load More ({records.length - visibleCount} remaining)
          </button>
        </div>
      )}
      {!records.length && <p className="py-10 text-center text-sm text-slate-500">No LIC Pay-Out receipts match this search.</p>}
    </div>
    {multipleOpen && <div className="fixed inset-0 z-40 grid place-items-center bg-slate-950/60 p-3 sm:p-6">
      <section role="dialog" aria-modal="true" aria-labelledby="multiple-receipt-title" className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border-2 border-[#FFD700] bg-white shadow-2xl">
        <div className="border-b border-slate-200 p-4 sm:p-5">
          <div className="flex items-start justify-between gap-3"><div><p className="text-xs font-black uppercase tracking-wider text-[#003399]">Receipt selection</p><h2 id="multiple-receipt-title" className="mt-1 text-lg font-black">Multiple Receipt Printing</h2></div><button type="button" onClick={() => setMultipleOpen(false)} aria-label="Close selection" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X size={18} /></button></div>
          <input autoFocus value={multipleQuery} onChange={(event) => setMultipleQuery(event.target.value)} placeholder="Search policyholder name or policy number" className="mt-4 h-11 w-full rounded-xl border-2 border-[#003399] px-3 text-sm outline-none focus:ring-4 focus:ring-blue-100" />
          <p className="mt-2 text-xs font-semibold text-slate-500">{selectedEntries.length} receipt{selectedEntries.length === 1 ? '' : 's'} selected</p>
        </div>
        <div className="min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto px-4">
          {multipleRecords.slice(0, multipleVisibleCount).map((record) => {
            const policyholder = record.policy.holderName || record.customer.name;
            return <label key={record.key} className="flex cursor-pointer items-center gap-3 py-3">
              <input type="checkbox" checked={selectedReceiptKeys.includes(record.key)} onChange={(event) => setSelectedReceiptKeys((current) => event.target.checked ? [...current, record.key] : current.filter((value) => value !== record.key))} className="h-5 w-5 shrink-0 accent-[#003399]" />
              <span className="min-w-0 flex-1"><span className="block truncate text-sm font-black text-slate-900">{policyholder}</span><span className="mt-1 block text-xs text-slate-500">Policy {record.transaction.policyNumber} · {formatDate(record.transaction.date)} · {record.transaction.transactionId || 'No transaction ID'}</span></span>
              <strong className="shrink-0 text-sm font-black text-[#003399]">{formatCurrency(record.transaction.amount)}</strong>
            </label>;
          })}
          {multipleRecords.length > multipleVisibleCount && (
            <div className="py-3 text-center">
              <button type="button" onClick={() => setMultipleVisibleCount((c) => c + 30)} className="rounded-xl border border-[#003399] bg-blue-50 px-4 py-2 text-xs font-black text-[#003399]">
                Load More ({multipleRecords.length - multipleVisibleCount} remaining)
              </button>
            </div>
          )}
          {!multipleRecords.length && <p className="py-8 text-center text-sm text-slate-500">No paid policy receipts match this search.</p>}
        </div>
        {selectedEntries.length > 0 && <div className="flex flex-col gap-2 border-t border-slate-200 bg-slate-50 p-4 sm:flex-row sm:justify-end">
          <button type="button" onClick={() => openMultipleReceiptPreview('combined')} className="min-h-11 rounded-xl border-2 border-[#003399] bg-white px-4 py-2 text-xs font-black text-[#003399]">Combined Receipt</button>
          <button type="button" onClick={() => openMultipleReceiptPreview('separate')} className="min-h-11 rounded-xl border-2 border-[#FFD700] bg-[#003399] px-4 py-2 text-xs font-black text-white">Separate Receipts</button>
        </div>}
      </section>
    </div>}
    {receiptPreview && <LICReceiptModal customers={customers} entries={receiptPreview.entries} layout={receiptPreview.layout} onClose={() => setReceiptPreview(null)} settings={settings} />}
  </section>;
}
const selfPayoutModeOptions: { value: string; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'MLY', label: 'MLY' },
  { value: 'QLY', label: 'QLY' },
  { value: 'HLY', label: 'HLY' },
  { value: 'YLY', label: 'YLY' },
];
const selfPayoutModeCode: Record<string, string> = { Monthly: 'MLY', MLY: 'MLY', Quarterly: 'QLY', QLY: 'QLY', 'Half-yearly': 'HLY', HLY: 'HLY', Yearly: 'YLY', YLY: 'YLY' };

function SelfPayoutPage({ customers, settings }: { customers: Customer[]; settings: AdvisorSettings }) {
  const [query, setQuery] = useState('');
  const [filterOpen, setFilterOpen] = useState(false);
  const [dateFilter, setDateFilter] = useState<ReceiptDateFilter>('all');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [selectedMonth, setSelectedMonth] = useState(today().slice(0, 7));
  const [selectedYear, setSelectedYear] = useState(String(new Date().getFullYear()));
  const [selectedFinancialYear, setSelectedFinancialYear] = useState(String(currentFinancialYearStart()));
  const [modeFilter, setModeFilter] = useState('all');
  const [receiptPreview, setReceiptPreview] = useState<LICReceiptEntry | null>(null);

  const allSelfPayouts = useMemo(() => customers.flatMap((customer) => customer.transactions
    .filter((transaction) => transaction.type === 'payout' && transaction.category === 'customer-self-paid')
    .map((transaction) => {
      const policy = customer.policies.find((item) => item.number === transaction.policyNumber) ?? {
        number: transaction.policyNumber,
        plan: 'LIC Policy',
        mode: '',
        doc: '',
        premium: transaction.premiumAmount ?? 0,
        nextDue: '',
      };
      return {
        customer,
        policy,
        transaction,
        modeCode: selfPayoutModeCode[policy.mode] || '',
      };
    }))
    .sort((first, second) => second.transaction.date.localeCompare(first.transaction.date)), [customers]);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return allSelfPayouts.filter(({ customer, policy, transaction, modeCode }) => {
      const matchesText = !term || `${customer.name} ${policy.holderName ?? ''} ${transaction.policyNumber} ${transaction.transactionId ?? ''} ${transaction.referenceNote ?? ''} ${transaction.date}`.toLowerCase().includes(term);
      if (!matchesText) return false;
      if (modeFilter !== 'all' && modeCode !== modeFilter) return false;
      if (dateFilter === 'custom') return (!customFrom || transaction.date >= customFrom) && (!customTo || transaction.date <= customTo);
      if (dateFilter === 'month') return transaction.date.startsWith(selectedMonth);
      if (dateFilter === 'year') return transaction.date.startsWith(`${selectedYear}-`);
      if (dateFilter === 'financial-year') return isWithinReportDates(transaction.date, selectedFinancialYear, '', '');
      return true;
    });
  }, [allSelfPayouts, query, modeFilter, dateFilter, customFrom, customTo, selectedMonth, selectedYear, selectedFinancialYear]);

  const totalAmount = filtered.reduce((sum, item) => sum + item.transaction.amount, 0);
  const hasActiveFilter = dateFilter !== 'all' || modeFilter !== 'all';

  return <section>
    <PageHeading title="Policyholder Self Pay-Out" text="Read-only record of installments paid directly by policyholders (excluded from bank/cash accounts)." />

    <div className="mb-4 grid grid-cols-2 gap-3 rounded-2xl border-2 border-[#003399] bg-white p-4 shadow-sm">
      <div>
        <p className="text-[10px] font-black uppercase tracking-wider text-slate-500">Total Installments</p>
        <p className="mt-1 text-xl font-black text-slate-950">{filtered.length}</p>
      </div>
      <div className="text-right">
        <p className="text-[10px] font-black uppercase tracking-wider text-slate-500">Total Self Pay-Out</p>
        <p className="mt-1 text-xl font-black text-[#003399]">{formatCurrency(totalAmount)}</p>
      </div>
    </div>

    <div className="relative mb-4 flex items-center gap-2">
      <input
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Search policy, policyholder, reference..."
        className="h-12 min-w-0 flex-1 rounded-xl border-2 border-[#003399] bg-white px-4 text-sm outline-none focus:ring-4 focus:ring-blue-100"
      />
      <button
        type="button"
        onClick={() => setFilterOpen((open) => !open)}
        aria-label="Toggle date and mode filters"
        aria-expanded={filterOpen}
        className={`grid h-12 w-12 shrink-0 place-items-center rounded-xl border-2 transition ${filterOpen || hasActiveFilter ? 'border-[#FFD700] bg-[#003399] text-white' : 'border-[#003399] bg-white text-[#003399] hover:bg-blue-50'}`}
      >
        <CalendarDays size={20} />
      </button>

      {filterOpen && (
        <div className="absolute right-0 top-[calc(100%+8px)] z-30 w-full max-w-sm space-y-3 rounded-2xl border-2 border-[#003399] bg-white p-4 shadow-xl">
          <label className="block text-xs font-bold text-slate-600">
            Date Filter
            <select
              value={dateFilter}
              onChange={(event) => setDateFilter(event.target.value as ReceiptDateFilter)}
              className="field mt-1.5"
            >
              <option value="all">All Dates</option>
              <option value="month">Month</option>
              <option value="year">Current / Selected Year</option>
              <option value="financial-year">Financial Year (FY)</option>
              <option value="custom">Custom Date Range</option>
            </select>
          </label>

          {dateFilter === 'custom' && (
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs font-bold text-slate-600">From<input type="date" value={customFrom} onChange={(event) => setCustomFrom(event.target.value)} className="field mt-1.5" /></label>
              <label className="text-xs font-bold text-slate-600">To<input type="date" value={customTo} onChange={(event) => setCustomTo(event.target.value)} className="field mt-1.5" /></label>
            </div>
          )}
          {dateFilter === 'month' && (
            <label className="block text-xs font-bold text-slate-600">Month<input type="month" value={selectedMonth} onChange={(event) => setSelectedMonth(event.target.value)} className="field mt-1.5" /></label>
          )}
          {dateFilter === 'year' && (
            <label className="block text-xs font-bold text-slate-600">Year<input type="number" min="1900" max="9999" value={selectedYear} onChange={(event) => setSelectedYear(event.target.value)} className="field mt-1.5" /></label>
          )}
          {dateFilter === 'financial-year' && (
            <label className="block text-xs font-bold text-slate-600">Financial Year<select value={selectedFinancialYear} onChange={(event) => setSelectedFinancialYear(event.target.value)} className="field mt-1.5">{financialYearOptions().map((year) => <option key={year.value} value={year.value}>{year.label}</option>)}</select></label>
          )}

          <div className="border-t border-slate-100 pt-3">
            <p className="mb-2 text-xs font-bold text-slate-600">Payment Mode</p>
            <div className="grid grid-cols-5 gap-1.5">
              {selfPayoutModeOptions.map(({ value, label }) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={modeFilter === value}
                  onClick={() => setModeFilter(value)}
                  className={`h-9 rounded-lg border text-[11px] font-black transition ${modeFilter === value ? 'border-[#003399] bg-[#003399] text-white' : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-blue-50'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <button type="button" onClick={() => setFilterOpen(false)} className="h-10 w-full rounded-xl bg-[#003399] text-xs font-black text-white hover:bg-[#1E3A8A]">
            Apply / Close
          </button>
        </div>
      )}
    </div>

    <div className="divide-y divide-slate-100 rounded-2xl border-2 border-[#003399] bg-white px-4">
      {filtered.map(({ customer, policy, transaction, modeCode }) => (
        <article key={`${customer.id}-${transaction.id}`} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-sm font-black text-slate-900">
              Policy {transaction.policyNumber} · {policy.holderName || customer.name}
              {modeCode && <span className="ml-2 rounded-md bg-blue-50 px-2 py-0.5 text-[10px] font-black text-[#003399]">{modeCode}</span>}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {formatDate(transaction.date)} · Ref: {transaction.referenceNote || transaction.transactionId || 'Customer Self Paid'}
            </p>
          </div>
          <div className="flex items-center justify-between gap-3 sm:justify-end">
            <strong className="text-base font-black text-[#003399]">{formatCurrency(transaction.amount)}</strong>
            <button
              type="button"
              onClick={() => setReceiptPreview({ customer, policy, transaction })}
              className="rounded-xl border-2 border-[#FFD700] bg-[#003399] px-4 py-2.5 text-xs font-black text-white"
            >
              View Receipt
            </button>
          </div>
        </article>
      ))}
      {!filtered.length && (
        <p className="py-10 text-center text-sm text-slate-500">No policyholder self pay-out records match these filters.</p>
      )}
    </div>

    {receiptPreview && <LICReceiptModal customers={customers} entries={[receiptPreview]} layout="single" onClose={() => setReceiptPreview(null)} settings={settings} />}
  </section>;
}
const accountKinds: { value: AccountKind; label: string }[] = [
  { value: 'bank', label: 'Bank Account' },
  { value: 'credit-card', label: 'Credit Card' },
  { value: 'debit-card', label: 'Debit Card' },
  { value: 'upi', label: 'UPI ID' },
];

type AccountDraft = { name: string; holderName: string; accountNumber: string; ifsc: string; bankName: string; branchName: string; upiId: string; upiApp: NonNullable<FinancialAccount['upiApp']>; cardNumber: string; cardExpiry: string; openingBalance: string };
const emptyAccountDraft = (): AccountDraft => ({ name: '', holderName: '', accountNumber: '', ifsc: '', bankName: '', branchName: '', upiId: '', upiApp: 'Google Pay', cardNumber: '', cardExpiry: '', openingBalance: '0.00' });

function BankingPage({ customers, onCustomersChange, data, onDataChange, onToast, onPageChange, onExitToManage }: { customers: Customer[]; onCustomersChange: Dispatch<SetStateAction<Customer[]>>; data: ManageData; onDataChange: Dispatch<SetStateAction<ManageData>>; onToast: (message: string) => void; onPageChange: Props['onPageChange']; onExitToManage: () => void }) {
  const [accountId, setAccountId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [editingAccount, setEditingAccount] = useState<FinancialAccount | null>(null);
  const [selfTransferOpen, setSelfTransferOpen] = useState(false);
  const [statementImportOpen, setStatementImportOpen] = useState(false);
  const [statementMenuOpen, setStatementMenuOpen] = useState(false);
  const [auditOpen, setAuditOpen] = useState(false);
  const [kind, setKind] = useState<AccountKind>('bank');
  const [draft, setDraft] = useState<AccountDraft>(emptyAccountDraft);
  const [financialYear, setFinancialYear] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [addingLedgerEntry, setAddingLedgerEntry] = useState(false);
  const [entryDraft, setEntryDraft] = useState({ date: today(), direction: 'credit' as 'credit' | 'debit', amount: '', description: '' });
  const [transferDraft, setTransferDraft] = useState({ fromId: '', toId: '', date: today(), amount: '' });
  const [lookupStatus, setLookupStatus] = useState('');
  const [error, setError] = useState('');
  const account = data.accounts.find((item) => item.id === accountId);
  const lookupIfsc = async () => {
    const ifsc = draft.ifsc.trim().toUpperCase();
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) {
      setLookupStatus('Enter a valid IFSC. Bank and branch fields can be completed manually.');
      return;
    }
    setLookupStatus('Looking up IFSC…');
    try {
      const response = await fetch(`https://ifsc.razorpay.com/${encodeURIComponent(ifsc)}`);
      if (!response.ok) throw new Error(`IFSC lookup returned ${response.status}`);
      const result: unknown = await response.json();
      if (!isRecord(result) || typeof result.BANK !== 'string' || typeof result.BRANCH !== 'string') throw new Error('The IFSC lookup response is incomplete.');
      setDraft((current) => ({ ...current, bankName: result.BANK as string, branchName: [result.BRANCH, typeof result.CITY === 'string' ? result.CITY : ''].filter(Boolean).join(', ') }));
      setLookupStatus('Bank details found. You can edit these fields if needed.');
    } catch (lookupError) {
      console.error('IFSC lookup failed.', lookupError);
      setLookupStatus('IFSC lookup unavailable. Enter the bank and branch details manually.');
    }
  };
  const saveAccount = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cardDigits = draft.cardNumber.replace(/\D/g, '');
    const cardName = draft.name.trim();
    const openingBalance = Number(draft.openingBalance.replace(/,/g, '').trim() || 0);
    if (!Number.isFinite(openingBalance)) {
      setError('Enter a valid signed opening balance.');
      return;
    }
    if (editingAccount?.kind === 'cash') {
      onDataChange((current) => ({ ...current, accounts: current.accounts.map((item) => item.id === editingAccount.id ? { ...item, openingBalance } : item) }));
      setAdding(false);
      setEditingAccount(null);
      setError('');
      onToast('Cash opening balance updated.');
      return;
    }
    const name = kind === 'bank'
      ? `${draft.bankName.trim() || 'Bank'} · ${draft.holderName.trim()}`
      : kind === 'upi'
        ? draft.upiId.trim()
        : `${cardName || (kind === 'credit-card' ? 'Credit Card' : 'Debit Card')}${cardName && !/card/i.test(cardName) ? (kind === 'credit-card' ? ' Credit Card' : ' Debit Card') : ''}`;
    if (!name
      || (kind === 'bank' && (!draft.holderName.trim() || !draft.accountNumber.trim() || !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(draft.ifsc.trim()) || !draft.bankName.trim() || !draft.branchName.trim()))
      || (kind === 'upi' && !draft.upiId.trim())
      || ((kind === 'credit-card' || kind === 'debit-card') && (!draft.holderName.trim() || (cardDigits.length !== 16 && !(editingAccount && cardDigits.length === 0)) || !/^(0[1-9]|1[0-2])\/\d{2}$/.test(draft.cardExpiry)))) {
      setError(kind === 'credit-card' || kind === 'debit-card'
        ? 'Enter the cardholder name, full 16-digit card number, and a valid MM/YY expiry date.'
        : 'Complete the required account details, including a valid IFSC and bank / branch names.');
      return;
    }
    const nextAccount: FinancialAccount = {
      ...(editingAccount ?? {}),
      id: editingAccount?.id ?? `account-${Date.now()}`, kind, name, openingBalance,
      holderName: draft.holderName.trim() || undefined,
      accountNumber: kind === 'bank' ? draft.accountNumber.trim() || undefined : undefined,
      ifsc: draft.ifsc.trim().toUpperCase() || undefined,
      bankName: draft.bankName.trim() || undefined,
      branchName: draft.branchName.trim() || undefined,
      upiId: kind === 'upi' ? draft.upiId.trim() : undefined,
      upiApp: kind === 'upi' ? draft.upiApp : undefined,
      lastSix: kind === 'credit-card' || kind === 'debit-card' ? cardDigits ? cardDigits.slice(-6) : editingAccount?.lastSix : undefined,
      cardExpiry: kind === 'credit-card' || kind === 'debit-card' ? draft.cardExpiry : undefined,
    };
    onDataChange((current) => ({ ...current, accounts: editingAccount
      ? current.accounts.map((item) => item.id === editingAccount.id ? nextAccount : item)
      : [...current.accounts, nextAccount] }));
    setAdding(false);
    setEditingAccount(null);
    setDraft(emptyAccountDraft());
    setError('');
    onToast(editingAccount ? 'Account updated.' : 'Account added.');
  };
  const editAccount = (item: FinancialAccount) => {
    setEditingAccount(item);
    setKind(item.kind === 'cash' ? 'bank' : item.kind);
    setDraft({
      name: item.name,
      holderName: item.holderName || '',
      accountNumber: item.accountNumber || '',
      ifsc: item.ifsc || '',
      bankName: item.bankName || '',
      branchName: item.branchName || '',
      upiId: item.upiId || '',
      upiApp: item.upiApp || 'Google Pay',
      cardNumber: '',
      cardExpiry: item.cardExpiry || '',
      openingBalance: formatAmountInput(String(item.openingBalance ?? 0)),
    });
    setError('');
    setAdding(true);
  };
  const accountEntries = data.accountEntries.filter((entry) => entry.accountId === account?.id).sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const updateAuditEntry = (entryId: string, values: Pick<AccountLedgerEntry, 'date' | 'direction' | 'amount' | 'description'>) => {
    const target = data.accountEntries.find((entry) => entry.id === entryId);
    if (!target) return;
    const linkedIndirectEntry = data.indirectEntries.find((entry) => entryId === `account-entry-${entry.id}`);
    const linkedTransactionId = linkedIndirectEntry ? undefined : customers.flatMap((customer) => customer.transactions)
      .find((transaction) => entryId === `account-entry-${transaction.id}` || customers.some((customer) => entryId === `legacy-${customer.id}-${transaction.id}`))?.id;
    const linkedTransactionIndirectIds = new Set([
      ...data.indirectEntries,
      ...customers.flatMap((customer) => customer.indirectEntries ?? []),
    ].filter((entry) => Boolean(linkedTransactionId && entry.linkedTransactionId === linkedTransactionId)).map((entry) => entry.id));
    onDataChange((current) => ({
      ...current,
      accountEntries: current.accountEntries.map((entry) => entry.accountId === target.accountId
        ? entry.id === entryId ? { ...entry, ...values, statementBalance: undefined } : { ...entry, statementBalance: undefined }
        : entry),
      indirectEntries: current.indirectEntries.map((entry) => entry.id === linkedIndirectEntry?.id
        ? { ...entry, date: values.date, amount: values.amount, type: values.direction === 'credit' ? 'income' : 'expense', source: values.description.replace(/^Indirect (?:income|expense)\s*·\s*/i, '') }
        : linkedTransactionId && entry.linkedTransactionId === linkedTransactionId ? { ...entry, date: values.date } : entry),
    }));
    if (linkedIndirectEntry) onCustomersChange((current) => current.map((customer) => ({
      ...customer,
      indirectEntries: (customer.indirectEntries ?? []).map((entry) => entry.id === linkedIndirectEntry.id
        ? { ...entry, date: values.date, amount: values.amount, type: values.direction === 'credit' ? 'income' : 'expense', source: values.description.replace(/^Indirect (?:income|expense)\s*·\s*/i, '') }
        : entry),
    })));
    if (linkedTransactionId) onCustomersChange((current) => current.map((customer) => ({
      ...customer,
      transactions: customer.transactions.map((transaction) => transaction.id === linkedTransactionId
        ? {
          ...transaction,
          date: values.date,
          amount: values.amount,
          type: values.direction === 'credit' ? 'payin' : 'payout',
          description: values.description,
          category: transaction.category === 'indirect-income' || transaction.category === 'indirect-expense'
            ? values.direction === 'credit' ? 'indirect-income' : 'indirect-expense'
            : transaction.category === 'family-transfer-in' || transaction.category === 'family-transfer-out'
              ? values.direction === 'credit' ? 'family-transfer-in' : 'family-transfer-out'
              : transaction.category,
        }
        : transaction),
      indirectEntries: (customer.indirectEntries ?? []).map((entry) => linkedTransactionIndirectIds.has(entry.id) ? { ...entry, date: values.date } : entry),
    })));
  };
  const deleteAuditEntry = (entryId: string) => {
    const target = data.accountEntries.find((entry) => entry.id === entryId);
    if (!target) return;
    const linkedIndirectEntry = data.indirectEntries.find((entry) => entryId === `account-entry-${entry.id}`);
    const linkedTransactionId = linkedIndirectEntry ? undefined : customers.flatMap((customer) => customer.transactions)
      .find((transaction) => entryId === `account-entry-${transaction.id}` || customers.some((customer) => entryId === `legacy-${customer.id}-${transaction.id}`))?.id;
    const deletedIndirectIds = new Set(linkedIndirectEntry ? [linkedIndirectEntry.id] : []);
    for (const entry of [...data.indirectEntries, ...customers.flatMap((customer) => customer.indirectEntries ?? [])]) {
      if (linkedTransactionId && entry.linkedTransactionId === linkedTransactionId) deletedIndirectIds.add(entry.id);
    }
    onDataChange((current) => ({
      ...current,
      accountEntries: current.accountEntries.filter((entry) => entry.id !== entryId
        && (!linkedTransactionId || (entry.id !== `account-entry-${linkedTransactionId}` && entry.id !== `account-entry-discount-${linkedTransactionId}`))
        && !(entry.id.startsWith('account-entry-') && deletedIndirectIds.has(entry.id.slice('account-entry-'.length)))).map((entry) => entry.accountId === target.accountId ? { ...entry, statementBalance: undefined } : entry),
      indirectEntries: current.indirectEntries.filter((entry) => !deletedIndirectIds.has(entry.id) && (!linkedTransactionId || entry.linkedTransactionId !== linkedTransactionId)),
    }));
    onCustomersChange((current) => current.map((customer) => ({
      ...customer,
      transactions: linkedTransactionId ? customer.transactions.filter((transaction) => transaction.id !== linkedTransactionId) : customer.transactions,
      indirectEntries: (customer.indirectEntries ?? []).filter((entry) => !deletedIndirectIds.has(entry.id) && (!linkedTransactionId || entry.linkedTransactionId !== linkedTransactionId)),
    })));
  };
  const saveLedgerEntry = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = Number(entryDraft.amount);
    if (!account || !Number.isFinite(value) || value <= 0 || !entryDraft.description.trim()) {
      setError('Enter an amount and description for this ledger entry.');
      return;
    }
    onDataChange((current) => ({ ...current, accountEntries: [...current.accountEntries, { id: `account-entry-${Date.now()}`, accountId: account.id, date: entryDraft.date, direction: entryDraft.direction, amount: value, description: entryDraft.description.trim() }] }));
    setEntryDraft({ date: today(), direction: 'credit', amount: '', description: '' });
    setAddingLedgerEntry(false);
    setError('');
    onToast('Passbook entry saved.');
  };
  let runningBalance = account?.openingBalance ?? 0;
  const chronologicalLedger = accountEntries.map((entry) => {
    runningBalance = typeof entry.statementBalance === 'number'
      ? entry.statementBalance
      : runningBalance + (entry.direction === 'credit' ? entry.amount : -entry.amount);
    return { entry, balance: runningBalance };
  });
  const ledger = chronologicalLedger.filter(({ entry }) => isWithinReportDates(entry.date, financialYear, fromDate, toDate)).reverse();
  const passbookStatementRows: StatementRow[] = ledger.map(({ entry }) => ({
    date: formatDate(entry.date),
    party: account?.name || 'Account',
    description: entry.description,
    debit: entry.direction === 'debit' ? entry.amount : undefined,
    credit: entry.direction === 'credit' ? entry.amount : undefined,
  }));
  const passbookDebit = ledger.filter(({ entry }) => entry.direction === 'debit').reduce((sum, { entry }) => sum + entry.amount, 0);
  const passbookCredit = ledger.filter(({ entry }) => entry.direction === 'credit').reduce((sum, { entry }) => sum + entry.amount, 0);
  const passbookClosing = ledger[0]?.balance ?? account?.openingBalance ?? 0;
  const cashBalance = (id: string) => {
    let balance = data.accounts.find((item) => item.id === id)?.openingBalance ?? 0;
    data.accountEntries.filter((entry) => entry.accountId === id).sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id)).forEach((entry) => {
      balance = typeof entry.statementBalance === 'number'
        ? entry.statementBalance
        : balance + (entry.direction === 'credit' ? entry.amount : -entry.amount);
    });
    return balance;
  };
  const changeAccount = (id: string) => {
    const selected = data.accounts.find((item) => item.id === id);
    setAccountId(id);
    if (selected) onPageChange('Bank Accounts', () => {
      setAccountId(null);
      onPageChange('Banking & Accounts', onExitToManage);
    });
  };
  const backToAccounts = () => {
    setAccountId(null);
    onPageChange('Banking & Accounts', onExitToManage);
  };
  const exportLedger = () => downloadCsv(`statement-${account?.id || 'account'}.csv`, ['Date', 'Description', 'Debit', 'Credit', 'Balance'], [...ledger].reverse().map(({ entry, balance }) => [entry.date, entry.description, entry.direction === 'debit' ? formatAmountInput(String(entry.amount)) : '', entry.direction === 'credit' ? formatAmountInput(String(entry.amount)) : '', formatAmountInput(String(balance))]));
  const saveSelfTransfer = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const amount = Number(transferDraft.amount.replace(/,/g, '').trim());
    const from = data.accounts.find((item) => item.id === transferDraft.fromId);
    const to = data.accounts.find((item) => item.id === transferDraft.toId);
    if (!from || !to || from.id === to.id || !transferDraft.date || !Number.isFinite(amount) || amount <= 0) {
      setError('Choose two different accounts and enter a valid date and positive amount.');
      return;
    }
    const id = `self-transfer-${Date.now()}`;
    onDataChange((current) => ({
      ...current,
      accountEntries: [
        ...current.accountEntries,
        { id: `${id}-debit`, accountId: from.id, date: transferDraft.date, direction: 'debit', amount, description: `Self Transfer to ${to.name} · ${id}` },
        { id: `${id}-credit`, accountId: to.id, date: transferDraft.date, direction: 'credit', amount, description: `Self Transfer from ${from.name} · ${id}` },
      ],
    }));
    setSelfTransferOpen(false);
    setTransferDraft({ fromId: '', toId: '', date: today(), amount: '' });
    setError('');
    onToast('Self transfer recorded in both account statements.');
  };
  const importStatementRows = (rows: StatementImportRow[]) => {
    if (!account) return;
    const id = `statement-import-${account.id}-${Date.now()}`;
    const entries = rows.flatMap((row, index) => {
      const common = { date: row.date, description: row.description };
      const imported: AccountLedgerEntry[] = [];
      if (row.debit > 0) imported.push({ id: `${id}-${index}-debit`, accountId: account.id, ...common, statementBalance: row.credit > 0 ? undefined : row.balance, direction: 'debit', amount: row.debit });
      if (row.credit > 0) imported.push({ id: `${id}-${index}-credit`, accountId: account.id, ...common, statementBalance: row.balance, direction: 'credit', amount: row.credit });
      return imported;
    });
    onDataChange((current) => ({ ...current, accountEntries: [...current.accountEntries, ...entries] }));
    setStatementImportOpen(false);
    onToast(`${entries.length} statement entries imported to ${account.name}.`);
  };

  if (account) return <section className="w-full max-w-full overflow-x-hidden px-3 sm:px-6">
    <button onClick={backToAccounts} className="manage-print-hide mb-4 inline-flex items-center gap-2 text-sm font-black text-[#003399]"><ArrowLeft size={17} />All Accounts</button>
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <PageHeading title={`${account.name} Passbook`} text={`${account.kind === 'cash' ? 'Default cash ledger' : account.kind.replace('-', ' ')} · current balance ${formatCurrency(cashBalance(account.id))}`} />
      <div className="manage-print-hide relative flex items-center gap-2">
        <button onClick={() => { setAddingLedgerEntry((current) => !current); setError(''); }} className="inline-flex h-10 items-center gap-2 rounded-xl border-2 border-[#FFD700] bg-[#003399] px-3 text-xs font-black text-white sm:px-4"><Plus size={15} />Add Ledger Entry</button>
        <button type="button" aria-label="Statement actions" aria-expanded={statementMenuOpen} onClick={() => setStatementMenuOpen((open) => !open)} className="rounded-lg p-2 text-slate-700 hover:bg-slate-100"><Menu size={20} /></button>
        {statementMenuOpen && <div role="menu" className="absolute right-0 top-full z-20 mt-2 w-48 rounded-xl bg-white p-2 shadow-xl ring-1 ring-slate-200">
          <button type="button" role="menuitem" title="Import Statement" onClick={() => { setStatementImportOpen(true); setStatementMenuOpen(false); }} className="block w-full rounded-md px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50">Import</button>
          <button type="button" role="menuitem" title="Export Statement" onClick={() => { exportLedger(); setStatementMenuOpen(false); }} className="block w-full rounded-md px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50">Export</button>
          <StatementActions actionStyle="menu" onAction={() => setStatementMenuOpen(false)} title={`${account.name} Passbook`} rows={passbookStatementRows} totals={[{ label: 'Total Debit', value: passbookDebit }, { label: 'Total Credit', value: passbookCredit }, { label: 'Closing Balance', value: passbookClosing }]} />
          <button type="button" role="menuitem" title="Audit" onClick={() => { setAuditOpen(true); setStatementMenuOpen(false); }} className="block w-full rounded-md px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50">Audit</button>
        </div>}
      </div>
    </div>
    {account.kind !== 'cash' && <p className="mb-4 rounded-xl bg-amber-50 p-3 text-xs text-amber-900">{account.kind === 'bank' ? `${account.bankName || account.name} · ${account.branchName || ''} · Account ending ${account.accountNumber?.slice(-6) || '—'}` : account.kind === 'upi' ? `${account.upiApp || 'UPI'} · ${account.upiId || ''}` : `${account.holderName || ''} · Card ending ${account.lastSix || '—'} · Expiry ${account.cardExpiry || '—'}`}</p>}
    {addingLedgerEntry && <form onSubmit={saveLedgerEntry} className="manage-print-hide mb-4 grid gap-3 rounded-2xl border-2 border-[#003399] bg-white p-4 sm:grid-cols-2"><label className="text-xs font-bold text-slate-600">Date<input type="date" required value={entryDraft.date} onChange={(event) => setEntryDraft((current) => ({ ...current, date: event.target.value }))} className="field mt-2" /></label><label className="text-xs font-bold text-slate-600">Direction<select value={entryDraft.direction} onChange={(event) => setEntryDraft((current) => ({ ...current, direction: event.target.value as 'credit' | 'debit' }))} className="field mt-2"><option value="credit">Credit / Incoming</option><option value="debit">Debit / Outgoing</option></select></label><label className="text-xs font-bold text-slate-600">Amount (₹)<input type="text" inputMode="decimal" required value={entryDraft.amount} onChange={(event) => setEntryDraft((current) => ({ ...current, amount: event.target.value }))} onBlur={(event) => { const amount = formatAmountInput(event.currentTarget.value); setEntryDraft((current) => ({ ...current, amount })); }} onKeyDown={(event) => formatAmountOnEnter(event, (amount) => setEntryDraft((current) => ({ ...current, amount })))} className="field mt-2" /></label><label className="text-xs font-bold text-slate-600">Description<input required value={entryDraft.description} onChange={(event) => setEntryDraft((current) => ({ ...current, description: event.target.value }))} className="field mt-2" /></label>{error && <p role="alert" className="text-sm font-bold text-red-600 sm:col-span-2">{error}</p>}<button type="submit" className="h-10 rounded-xl bg-[#003399] text-sm font-black text-white sm:col-span-2">Save Ledger Entry</button></form>}
    <div className="manage-print-hide mb-4 grid gap-3 rounded-2xl border-2 border-[#003399] bg-white p-4 sm:grid-cols-3">
      <label className="text-xs font-bold text-slate-600">Financial Year<select value={financialYear} onChange={(event) => setFinancialYear(event.target.value)} className="field mt-2"><option value="all">All Financial Years</option>{financialYearOptions().map((year) => <option key={year.value} value={year.value}>{year.label}</option>)}</select></label>
      <label className="text-xs font-bold text-slate-600">From Date<input type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} className="field mt-2" /></label>
      <label className="text-xs font-bold text-slate-600">To Date<input type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} className="field mt-2" /></label>
    </div>
    <div className="manage-print-table overflow-x-auto rounded-2xl border-2 border-[#003399] bg-white">
      <table className="w-full min-w-[720px] border-collapse text-left text-xs"><thead className="bg-blue-50 text-[10px] font-black uppercase text-[#003399]"><tr><th className="px-3 py-3">Date</th><th className="px-3 py-3">Description</th><th className="px-3 py-3 text-right">Credit (+)</th><th className="px-3 py-3 text-right">Debit (-)</th><th className="px-3 py-3 text-right">Balance</th></tr></thead><tbody>
      {ledger.map(({ entry, balance }) => <tr key={entry.id} className="border-t border-slate-100"><td className="whitespace-nowrap px-3 py-3">{formatDate(entry.date)}</td><td className="px-3 py-3">{entry.description}</td><td className="px-3 py-3 text-right font-bold text-emerald-700">{entry.direction === 'credit' ? formatCurrency(entry.amount) : '—'}</td><td className="px-3 py-3 text-right font-bold text-red-600">{entry.direction === 'debit' ? formatCurrency(entry.amount) : '—'}</td><td className="px-3 py-3 text-right font-black">{formatCurrency(balance)}</td></tr>)}
      <tr className="border-t-2 border-[#003399] bg-blue-50 font-black text-[#003399]"><td colSpan={4} className="px-3 py-3">Opening Balance</td><td className="px-3 py-3 text-right">{formatCurrency(account.openingBalance ?? 0)}</td></tr>
      </tbody></table>
      {!ledger.length && <p className="py-10 text-center text-sm text-slate-500">No account entries in this date range.</p>}
    </div>
    {statementImportOpen && <StatementImportModal account={account} onClose={() => setStatementImportOpen(false)} onImport={importStatementRows} />}
    {auditOpen && <LedgerAuditModal entries={accountEntries} onClose={() => setAuditOpen(false)} onUpdate={updateAuditEntry} onDelete={deleteAuditEntry} />}
  </section>;

  return <section className="w-full max-w-full overflow-x-hidden px-3 sm:px-6">
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3"><PageHeading title="Banking & Accounts" text="Cash, bank, cards, and UPI accounts with passbook ledgers." /><div className="flex flex-wrap gap-2"><button disabled={data.accounts.length < 2} onClick={() => { setTransferDraft({ fromId: data.accounts[0]?.id || '', toId: data.accounts[1]?.id || '', date: today(), amount: '' }); setSelfTransferOpen(true); setError(''); }} className="inline-flex h-11 items-center gap-2 rounded-xl border-2 border-[#003399] bg-white px-2.5 text-[11px] font-black text-[#003399] disabled:cursor-not-allowed disabled:opacity-50 sm:px-4 sm:text-sm"><ArrowLeftRight size={17} />Self Transfer</button><button onClick={() => { setEditingAccount(null); setKind('bank'); setDraft(emptyAccountDraft()); setAdding(true); setError(''); }} className="inline-flex h-11 items-center gap-2 rounded-xl border-2 border-[#FFD700] bg-[#003399] px-2.5 text-[11px] font-black text-white sm:px-4 sm:text-sm"><Plus size={17} />Add Account</button></div></div>
    <div className="grid gap-3 sm:grid-cols-2">
      {data.accounts.map((item) => <article key={item.id} className="min-w-0 rounded-2xl border-2 border-[#003399] bg-white p-2.5 transition hover:bg-blue-50 sm:p-4"><div className="flex min-w-0 items-center gap-2 sm:gap-3"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-blue-50 text-[#003399] sm:h-11 sm:w-11">{item.kind === 'cash' ? <Banknote /> : item.kind === 'bank' ? <Landmark /> : item.kind === 'upi' ? <Wallet /> : <CreditCard />}</span><button onClick={() => changeAccount(item.id)} className="min-w-0 flex-1 text-left"><span className="block truncate text-[11px] font-black sm:text-sm">{item.name}</span><span className="block truncate text-[10px] capitalize text-slate-500 sm:text-xs">{item.kind.replace('-', ' ')}</span></button><strong className="shrink-0 whitespace-nowrap text-[11px] font-black text-[#003399] sm:text-sm">{formatCurrency(cashBalance(item.id))}</strong><button onClick={() => editAccount(item)} className="shrink-0 rounded-lg border border-[#003399] px-2 py-1.5 text-[10px] font-black text-[#003399] hover:bg-white sm:px-2.5 sm:text-xs">Edit</button></div></article>)}
    </div>
    {adding && <div className="fixed inset-0 z-40 grid place-items-center overflow-x-hidden p-3 sm:p-4"><form onSubmit={saveAccount} className="max-h-[90vh] w-full max-w-full space-y-4 overflow-x-hidden overflow-y-auto rounded-2xl bg-white p-3 shadow-2xl sm:max-w-xl sm:p-5">
      <div className="flex items-center justify-between"><h3 className="text-lg font-black">{editingAccount ? 'Edit Account' : 'Add Account'}</h3><button type="button" onClick={() => { setAdding(false); setEditingAccount(null); }} className="text-sm font-bold text-slate-500">Cancel</button></div>
      {editingAccount?.kind === 'cash' ? <p className="rounded-xl bg-blue-50 p-3 text-sm font-bold text-[#003399]">Default cash account</p> : <label className="block text-xs font-bold text-slate-600">Account type<select value={kind} onChange={(event) => { setKind(event.target.value as AccountKind); setDraft((current) => ({ ...emptyAccountDraft(), openingBalance: current.openingBalance })); setError(''); }} className="mt-2 h-11 w-full rounded-xl border border-slate-200 px-3 text-sm">{accountKinds.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>}
      {editingAccount?.kind === 'cash' ? null : kind === 'bank' ? <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs font-bold text-slate-600 sm:col-span-2">Account Holder Name<input required value={draft.holderName} onChange={(event) => setDraft((current) => ({ ...current, holderName: event.target.value }))} className="field mt-2" /></label>
        <label className="text-xs font-bold text-slate-600 sm:col-span-2">Account Number<input required inputMode="numeric" value={draft.accountNumber} onChange={(event) => setDraft((current) => ({ ...current, accountNumber: event.target.value.replace(/\s/g, '') }))} className="field mt-2" /></label>
        <label className="text-xs font-bold text-slate-600">IFSC Code<input required value={draft.ifsc} onChange={(event) => setDraft((current) => ({ ...current, ifsc: event.target.value.toUpperCase() }))} onBlur={() => { if (draft.ifsc.trim()) void lookupIfsc(); }} className="field mt-2 uppercase" /></label>
        <button type="button" onClick={() => void lookupIfsc()} className="mt-5 h-11 rounded-xl border-2 border-[#003399] text-xs font-black text-[#003399]">Lookup IFSC</button>
        <label className="text-xs font-bold text-slate-600">Bank Name<input value={draft.bankName} onChange={(event) => setDraft((current) => ({ ...current, bankName: event.target.value }))} className="field mt-2" /></label>
        <label className="text-xs font-bold text-slate-600">Area Branch Name / City<input value={draft.branchName} onChange={(event) => setDraft((current) => ({ ...current, branchName: event.target.value }))} className="field mt-2" /></label>
      </div> : kind === 'upi' ? <div className="grid gap-3 sm:grid-cols-2"><label className="text-xs font-bold text-slate-600">UPI App<select value={draft.upiApp} onChange={(event) => setDraft((current) => ({ ...current, upiApp: event.target.value as AccountDraft['upiApp'] }))} className="field mt-2"><option>Google Pay</option><option>PhonePe</option><option>Paytm</option><option>Other UPI</option></select></label><label className="text-xs font-bold text-slate-600">UPI ID<input required value={draft.upiId} onChange={(event) => setDraft((current) => ({ ...current, upiId: event.target.value }))} placeholder="name@bank" className="field mt-2" /></label></div> : <div className="grid gap-3 sm:grid-cols-2"><label className="text-xs font-bold text-slate-600">Bank / Card Name (optional)<input value={draft.name} onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))} placeholder="e.g. SBI" className="field mt-2" /></label><label className="text-xs font-bold text-slate-600">Card Holder Name<input required value={draft.holderName} onChange={(event) => setDraft((current) => ({ ...current, holderName: event.target.value }))} className="field mt-2" /></label><label className="text-xs font-bold text-slate-600 sm:col-span-2">Full 16-Digit Card Number<input required={!editingAccount} inputMode="numeric" autoComplete="cc-number" maxLength={19} value={draft.cardNumber} onChange={(event) => { const digits = event.target.value.replace(/\D/g, '').slice(0, 16); setDraft((current) => ({ ...current, cardNumber: digits.replace(/(\d{4})(?=\d)/g, '$1 ') })); }} placeholder={editingAccount ? `Leave blank to keep card ending ${editingAccount.lastSix || '—'}` : '1234 5678 9012 3456'} className="field mt-2" /></label><label className="text-xs font-bold text-slate-600">Expiry Date (MM/YY)<input required inputMode="numeric" autoComplete="cc-exp" maxLength={5} value={draft.cardExpiry} onChange={(event) => { const digits = event.target.value.replace(/\D/g, '').slice(0, 4); const expiry = digits.length > 2 ? `${digits.slice(0, 2)}/${digits.slice(2)}` : digits; setDraft((current) => ({ ...current, cardExpiry: expiry })); }} placeholder="MM/YY" className="field mt-2" /></label><p className="self-end text-[11px] text-slate-500">For safety, only the last six digits are saved. CVV is not collected.</p></div>}
<label className="block text-xs font-bold text-slate-600">Opening Balance (+ / -)<input type="text" inputMode="decimal" value={draft.openingBalance} onChange={(event) => { const value = event.target.value; setDraft((current) => ({ ...current, openingBalance: value })); }} onBlur={(event) => { const value = event.currentTarget.value; setDraft((current) => ({ ...current, openingBalance: formatAmountInput(value) })); }} onKeyDown={(event) => formatAmountOnEnter(event, (openingBalance) => setDraft((current) => ({ ...current, openingBalance })))} placeholder="+0.00 or -0.00" className="field mt-2" /></label>
      <button type="submit" className="h-11 w-full rounded-xl border-2 border-[#FFD700] bg-[#003399] text-sm font-black text-white">{editingAccount ? 'Save Account Changes' : 'Save Account'}</button>
    </form></div>}
    {selfTransferOpen && <div className="fixed inset-0 z-50 grid place-items-center overflow-x-hidden p-3 sm:p-4"><section className="max-h-[90vh] w-full max-w-full overflow-x-hidden overflow-y-auto rounded-2xl border-2 border-[#FFD700] bg-white p-3 shadow-2xl sm:max-w-md sm:p-5"><div className="mb-4 flex items-center justify-between"><div className="min-w-0"><p className="truncate text-[10px] font-black uppercase tracking-wider text-[#003399]">Move between your accounts</p><h3 className="text-base font-black sm:text-lg">Self Transfer</h3></div><button onClick={() => setSelfTransferOpen(false)} className="shrink-0 text-xs font-bold text-slate-500 sm:text-sm">Cancel</button></div>
      <form onSubmit={saveSelfTransfer} className="space-y-4">
        <label className="block text-xs font-bold text-slate-600">From Account<select required value={transferDraft.fromId} onChange={(event) => { const value = event.target.value; setTransferDraft((current) => ({ ...current, fromId: value, toId: current.toId === value ? '' : current.toId })); }} className="field mt-2">{data.accounts.filter((item) => item.id !== transferDraft.toId).map((item) => <option key={item.id} value={item.id}>{formatAccountDropdownLabel(item)}</option>)}</select></label>
        <label className="block text-xs font-bold text-slate-600">To Account<select required value={transferDraft.toId} onChange={(event) => { const value = event.target.value; setTransferDraft((current) => ({ ...current, toId: value, fromId: current.fromId === value ? '' : current.fromId })); }} className="field mt-2"><option value="">Select destination account</option>{data.accounts.filter((item) => item.id !== transferDraft.fromId).map((item) => <option key={item.id} value={item.id}>{formatAccountDropdownLabel(item)}</option>)}</select></label>
        <label className="block text-xs font-bold text-slate-600">Transfer Date<input type="date" required value={transferDraft.date} onChange={(event) => { const value = event.target.value; setTransferDraft((current) => ({ ...current, date: value })); }} className="field mt-2" /></label>
        <label className="block text-xs font-bold text-slate-600">Amount (₹)<input type="text" inputMode="decimal" required value={transferDraft.amount} onChange={(event) => { const value = event.target.value; setTransferDraft((current) => ({ ...current, amount: value })); }} onBlur={(event) => { const value = event.currentTarget.value; setTransferDraft((current) => ({ ...current, amount: formatAmountInput(value) })); }} placeholder="0.00" className="field mt-2" /></label>
        {error && <p role="alert" className="text-sm font-bold text-red-600">{error}</p>}
        <button type="submit" className="h-11 w-full rounded-xl border-2 border-[#FFD700] bg-[#003399] text-sm font-black text-white">Record Self Transfer</button>
      </form>
    </section></div>}
    <p className="mt-5 text-xs text-slate-500">{customers.length} family accounts available for financial tagging.</p>
  </section>;
}

function LedgerAuditModal({ entries, onClose, onUpdate, onDelete }: {
  entries: AccountLedgerEntry[];
  onClose: () => void;
  onUpdate: (entryId: string, values: Pick<AccountLedgerEntry, 'date' | 'direction' | 'amount' | 'description'>) => void;
  onDelete: (entryId: string) => void;
}) {
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [descriptionFilter, setDescriptionFilter] = useState('');
  const [directionFilter, setDirectionFilter] = useState<'all' | 'debit' | 'credit'>('all');
  const [minimumAmount, setMinimumAmount] = useState('');
  const [maximumAmount, setMaximumAmount] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState({ date: '', direction: 'credit' as 'credit' | 'debit', amount: '', description: '' });
  const [error, setError] = useState('');
  const filteredEntries = useMemo(() => entries.filter((entry) => (
    (!fromDate || entry.date >= fromDate)
    && (!toDate || entry.date <= toDate)
    && entry.description.toLowerCase().includes(descriptionFilter.trim().toLowerCase())
    && (directionFilter === 'all' || entry.direction === directionFilter)
    && (minimumAmount === '' || entry.amount >= Number(minimumAmount.replace(/,/g, '')))
    && (maximumAmount === '' || entry.amount <= Number(maximumAmount.replace(/,/g, '')))
  )).sort((first, second) => second.date.localeCompare(first.date) || second.id.localeCompare(first.id)), [entries, fromDate, toDate, descriptionFilter, directionFilter, minimumAmount, maximumAmount]);
  const beginEdit = (entry: AccountLedgerEntry) => {
    setEditingId(entry.id);
    setDraft({ date: entry.date, direction: entry.direction, amount: String(entry.amount), description: entry.description });
    setError('');
  };
  const saveEdit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const amount = Number(draft.amount.replace(/,/g, '').trim());
    if (!editingId || !draft.date || !draft.description.trim() || !Number.isFinite(amount) || amount <= 0) {
      setError('Enter a date, description, and positive amount.');
      return;
    }
    onUpdate(editingId, { date: draft.date, direction: draft.direction, amount, description: draft.description.trim() });
    setEditingId(null);
    setError('');
  };
  const permanentlyDelete = (entry: AccountLedgerEntry) => {
    if (!window.confirm(`Permanently delete this ${entry.direction} entry of ${formatCurrency(entry.amount)} dated ${formatDate(entry.date)}? This cannot be undone.`)) return;
    onDelete(entry.id);
    if (editingId === entry.id) setEditingId(null);
  };
  return <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/60 p-4">
    <section className="max-h-[92vh] w-full max-w-4xl overflow-auto rounded-2xl border-2 border-[#FFD700] bg-white p-5 shadow-2xl">
      <div className="mb-4 flex items-start justify-between gap-3"><div><p className="text-[10px] font-black uppercase tracking-wider text-[#003399]">Passbook maintenance</p><h3 className="text-lg font-black">Edit / Audit Ledger Entries</h3></div><button onClick={onClose} className="text-sm font-bold text-slate-500">Close</button></div>
      <div className="mb-4 grid gap-3 rounded-xl bg-blue-50 p-3 sm:grid-cols-2 lg:grid-cols-3">
        <label className="text-xs font-bold text-slate-600">From Date<input type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} className="field mt-2" /></label>
        <label className="text-xs font-bold text-slate-600">To Date<input type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} className="field mt-2" /></label>
        <label className="text-xs font-bold text-slate-600">Description<input value={descriptionFilter} onChange={(event) => setDescriptionFilter(event.target.value)} placeholder="Search description" className="field mt-2" /></label>
        <label className="text-xs font-bold text-slate-600">Debit / Credit<select value={directionFilter} onChange={(event) => setDirectionFilter(event.target.value as typeof directionFilter)} className="field mt-2"><option value="all">All</option><option value="debit">Debit</option><option value="credit">Credit</option></select></label>
        <label className="text-xs font-bold text-slate-600">Minimum Amount<input type="number" min="0" step="0.01" value={minimumAmount} onChange={(event) => setMinimumAmount(event.target.value)} className="field mt-2" /></label>
        <label className="text-xs font-bold text-slate-600">Maximum Amount<input type="number" min="0" step="0.01" value={maximumAmount} onChange={(event) => setMaximumAmount(event.target.value)} className="field mt-2" /></label>
      </div>
      <p className="mb-2 text-xs font-semibold text-slate-500">{filteredEntries.length} matching {filteredEntries.length === 1 ? 'entry' : 'entries'}</p>
      <div className="max-h-64 overflow-auto rounded-xl border border-slate-200">
        {filteredEntries.map((entry) => <div key={entry.id} className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-3 last:border-b-0">
          <div className="min-w-0 flex-1"><p className="text-xs font-black text-slate-900">{formatDate(entry.date)} · <span className={entry.direction === 'credit' ? 'text-emerald-700' : 'text-red-600'}>{entry.direction === 'credit' ? 'Credit' : 'Debit'} {formatCurrency(entry.amount)}</span></p><p className="mt-1 break-words text-xs text-slate-600">{entry.description}</p></div>
          <button type="button" onClick={() => beginEdit(entry)} aria-label="Edit ledger entry" title="Edit" className="rounded-lg border border-[#003399] p-2 text-[#003399]"><Pencil size={14} /></button>
          <button type="button" onClick={() => permanentlyDelete(entry)} aria-label="Delete ledger entry" title="Delete" className="rounded-lg border border-red-300 bg-red-50 p-2 text-red-700"><Trash2 size={14} /></button>
        </div>)}
        {!filteredEntries.length && <p className="p-6 text-center text-sm text-slate-500">No ledger entries match these filters.</p>}
      </div>
      {editingId && <form onSubmit={saveEdit} className="mt-4 grid gap-3 rounded-xl border-2 border-[#003399] p-4 sm:grid-cols-2">
        <p className="text-sm font-black text-[#003399] sm:col-span-2">Edit matching ledger entry</p>
        <label className="text-xs font-bold text-slate-600">Date<input required type="date" value={draft.date} onChange={(event) => setDraft((current) => ({ ...current, date: event.target.value }))} className="field mt-2" /></label>
        <label className="text-xs font-bold text-slate-600">Debit / Credit<select value={draft.direction} onChange={(event) => setDraft((current) => ({ ...current, direction: event.target.value as 'debit' | 'credit' }))} className="field mt-2"><option value="debit">Debit</option><option value="credit">Credit</option></select></label>
        <label className="text-xs font-bold text-slate-600">Amount<input required type="number" min="0.01" step="0.01" value={draft.amount} onChange={(event) => setDraft((current) => ({ ...current, amount: event.target.value }))} className="field mt-2" /></label>
        <label className="text-xs font-bold text-slate-600">Description<input required value={draft.description} onChange={(event) => setDraft((current) => ({ ...current, description: event.target.value }))} className="field mt-2" /></label>
        {error && <p role="alert" className="text-sm font-bold text-red-600 sm:col-span-2">{error}</p>}
        <div className="flex gap-2 sm:col-span-2"><button type="submit" className="h-10 rounded-xl bg-[#003399] px-4 text-xs font-black text-white">Save Changes</button><button type="button" onClick={() => { setEditingId(null); setError(''); }} className="h-10 rounded-xl border border-slate-300 px-4 text-xs font-black text-slate-600">Cancel</button></div>
      </form>}
    </section>
  </div>;
}

type StatementImportRow = { date: string; description: string; debit: number; credit: number; balance?: number };

function StatementImportModal({ account, onClose, onImport }: { account: FinancialAccount; onClose: () => void; onImport: (rows: StatementImportRow[]) => void }) {
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState<StatementImportRow[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [passwordFile, setPasswordFile] = useState<File | null>(null);
  const [passwordError, setPasswordError] = useState('');
  const [passwordOpen, setPasswordOpen] = useState(false);
  const parseFile = async (file: File, password?: string) => {
    setBusy(true);
    setError('');
    try {
      const content = await readImportFile(file, password);
      const importedRows = parseStatementRows(content.rows);
      if (!importedRows.length) throw new Error('No statement rows found. Include Date, Description, Debit, Credit, and Balance columns.');
      setRows(importedRows);
      setPasswordOpen(false);
      setPasswordFile(null);
      setPasswordError('');
    } catch (reason) {
      if (reason instanceof ImportPasswordError) {
        setPasswordFile(file);
        setPasswordError(reason.message);
        setPasswordOpen(true);
      } else {
        setError(reason instanceof Error ? reason.message : 'Unable to read this statement file.');
      }
    } finally {
      setBusy(false);
    }
  };
  const handleFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setRows([]);
    setError('');
    void parseFile(file);
    event.target.value = '';
  };
  return <>
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/60 p-4"><section className="w-full max-w-xl rounded-2xl border-2 border-[#FFD700] bg-white p-5 shadow-2xl">
      <div className="flex items-start justify-between gap-3"><div><p className="text-[10px] font-black uppercase tracking-wider text-[#003399]">{account.name}</p><h3 className="text-lg font-black">Import Statement</h3></div><button onClick={onClose} className="text-sm font-bold text-slate-500">Close</button></div>
      <p className="mt-2 text-xs leading-5 text-slate-500">Imports only Date, Description, Debit, Credit, and Balance from PDF, Excel, or CSV statements.</p>
      <label className="mt-4 flex cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-[#003399] px-4 py-5 text-sm font-black text-[#003399] hover:bg-blue-50"><FileUp size={18} />{fileName || 'Choose statement file'}<input type="file" accept=".pdf,.xlsx,.xls,.csv" onChange={handleFile} disabled={busy} className="hidden" /></label>
      {busy && <p className="mt-3 text-xs font-bold text-[#003399]">Reading statement…</p>}
      {error && <p role="alert" className="mt-3 text-xs font-bold text-red-600">{error}</p>}
      {!!rows.length && <div className="mt-4 flex items-center justify-between rounded-xl bg-emerald-50 p-3 text-sm font-bold text-emerald-800"><span>{rows.length} valid statement rows</span><button onClick={() => onImport(rows)} className="rounded-lg border-2 border-[#FFD700] bg-[#003399] px-4 py-2 text-xs font-black text-white">Import Rows</button></div>}
    </section></div>
    {passwordOpen && passwordFile && <FilePasswordModal fileName={passwordFile.name} error={passwordError} onCancel={() => { setPasswordOpen(false); setPasswordFile(null); }} onSubmit={(password) => { setPasswordError(''); void parseFile(passwordFile, password); }} />}
  </>;
}

function parseStatementRows(sourceRows: unknown[][]): StatementImportRow[] {
  const normalize = (value: unknown) => String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const headerIndex = sourceRows.findIndex((row) => {
    const headers = row.map(normalize);
    return headers.some((item) => ['date', 'transactiondate', 'valuedate'].includes(item))
      && headers.some((item) => ['description', 'particulars', 'narration', 'details', 'transactiondetails'].includes(item))
      && headers.some((item) => ['debit', 'withdrawal', 'withdrawals', 'dr'].includes(item))
      && headers.some((item) => ['credit', 'deposit', 'deposits', 'cr'].includes(item));
  });
  if (headerIndex < 0) return [];
  const headers = sourceRows[headerIndex].map(normalize);
  const findColumn = (aliases: string[]) => headers.findIndex((header) => aliases.includes(header));
  const dateColumn = findColumn(['date', 'transactiondate', 'valuedate']);
  const descriptionColumn = findColumn(['description', 'particulars', 'narration', 'details', 'transactiondetails']);
  const debitColumn = findColumn(['debit', 'withdrawal', 'withdrawals', 'dr']);
  const creditColumn = findColumn(['credit', 'deposit', 'deposits', 'cr']);
  const balanceColumn = findColumn(['balance', 'runningbalance', 'closingbalance']);
  return sourceRows.slice(headerIndex + 1).flatMap((row) => {
    const date = normalizeStatementDate(row[dateColumn]);
    const debit = normalizeStatementAmount(row[debitColumn]);
    const credit = normalizeStatementAmount(row[creditColumn]);
    if (!date || (debit <= 0 && credit <= 0)) return [];
    const balance = balanceColumn < 0 || String(row[balanceColumn] ?? '').trim() === '' ? undefined : normalizeStatementAmount(row[balanceColumn], true);
    return [{ date, description: String(row[descriptionColumn] ?? '').trim() || 'Imported statement entry', debit, credit, balance }];
  });
}

function normalizeStatementDate(value: unknown) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
  if (typeof value === 'number' && Number.isFinite(value)) {
    const date = new Date(Date.UTC(1899, 11, 30) + value * 86400000);
    if (!Number.isNaN(date.getTime())) return date.toISOString().slice(0, 10);
  }
  const text = String(value ?? '').trim();
  const iso = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  const indian = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (indian) return `${indian[3]}-${indian[2].padStart(2, '0')}-${indian[1].padStart(2, '0')}`;
  return '';
}

function normalizeStatementAmount(value: unknown, allowNegative = false) {
  const text = String(value ?? '').trim();
  if (!text) return 0;
  const parenthesized = /^\(.*\)$/.test(text);
  const amount = Number(text.replace(/[₹,\s()]/g, '').replace(/[^0-9.+-]/g, ''));
  if (!Number.isFinite(amount)) return 0;
  return allowNegative ? (parenthesized ? -Math.abs(amount) : amount) : Math.abs(amount);
}

function FamilySearchPicker({ label, customers, selectedId, excludeId, onSelect }: {
  label: string;
  customers: Customer[];
  selectedId: string;
  excludeId?: string;
  onSelect: (id: string) => void;
}) {
  const selected = customers.find((customer) => customer.id === selectedId && customer.id !== excludeId);
  const [query, setQuery] = useState(selected ? `${selected.name}${selected.phone ? ` · ${selected.phone}` : ''}` : '');
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (selectedId && selectedId === excludeId) {
      onSelect('');
      setQuery('');
      setOpen(false);
    } else if (selected) {
      setQuery(`${selected.name}${selected.phone ? ` · ${selected.phone}` : ''}`);
    } else if (!selectedId) {
      setQuery('');
    }
  }, [excludeId, selectedId, selected?.id, selected?.name, selected?.phone]);

  const matches = customers
    .filter((customer) => customer.id !== excludeId
      && `${customer.name} ${customer.phone || ''}`.toLowerCase().includes(query.trim().toLowerCase()))
    .slice(0, 8);

  return (
    <label className="relative block text-xs font-bold text-slate-600">
      {label}
      <input
        value={query}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onChange={(event) => {
          setQuery(event.target.value);
          onSelect('');
          setOpen(true);
        }}
        placeholder="Search family account name or mobile"
        className="field mt-2"
        autoComplete="off"
      />
      {open && (
        <div className="absolute z-20 mt-1 max-h-56 w-full overflow-auto rounded-xl border border-slate-200 bg-white p-1 shadow-xl">
          {matches.map((customer) => (
            <button
              key={customer.id}
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                onSelect(customer.id);
                setQuery(`${customer.name}${customer.phone ? ` · ${customer.phone}` : ''}`);
                setOpen(false);
              }}
              className="block w-full rounded-lg px-3 py-2 text-left text-xs font-semibold hover:bg-blue-50"
            >
              {customer.name}{customer.phone ? ` · ${customer.phone}` : ''}
            </button>
          ))}
          {!matches.length && <p className="px-3 py-2 text-xs text-slate-500">No matching family account.</p>}
        </div>
      )}
    </label>
  );
}

type F2FRecord = {
  baseId: string;
  fromId: string;
  fromName: string;
  toId: string;
  toName: string;
  date: string;
  amount: number;
  note: string;
};

function FamilyTransferPage({ customers, onCustomersChange, onToast }: { customers: Customer[]; onCustomersChange: Dispatch<SetStateAction<Customer[]>>; onToast: (message: string) => void }) {
  const familyCustomers = useMemo(() => customers.filter((customer) => !customer.accountHidden), [customers]);
  const [fromId, setFromId] = useState('');
  const [toId, setToId] = useState('');
  const [date, setDate] = useState(today);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [editingBaseId, setEditingBaseId] = useState<string | null>(null);
  const [error, setError] = useState('');

  const f2fRecords = useMemo<F2FRecord[]>(() => {
    const outMap = new Map<string, { customer: Customer; tx: Transaction }>();
    const inMap = new Map<string, { customer: Customer; tx: Transaction }>();

    customers.forEach((customer) => {
      customer.transactions.forEach((tx) => {
        if (tx.category === 'family-transfer-out' && tx.id.endsWith('-out')) {
          outMap.set(tx.id.slice(0, -4), { customer, tx });
        } else if (tx.category === 'family-transfer-in' && tx.id.endsWith('-in')) {
          inMap.set(tx.id.slice(0, -3), { customer, tx });
        }
      });
    });

    const list: F2FRecord[] = [];
    outMap.forEach(({ customer: fromCust, tx: outTx }, baseId) => {
      const inEntry = inMap.get(baseId);
      const toCust = inEntry?.customer;
      const noteParts = outTx.remarks.split(' · ');
      const extractedNote = noteParts.length > 1 ? noteParts.slice(1).join(' · ') : '';
      list.push({
        baseId,
        fromId: fromCust.id,
        fromName: fromCust.name,
        toId: toCust?.id ?? '',
        toName: toCust?.name ?? (outTx.remarks.replace(/^F2F transfer to\s*/i, '').split(' · ')[0] || '—'),
        date: outTx.date,
        amount: outTx.amount,
        note: extractedNote,
      });
    });

    return list.sort((a, b) => b.date.localeCompare(a.date) || b.baseId.localeCompare(a.baseId));
  }, [customers]);

  const resetForm = () => {
    setFromId('');
    setToId('');
    setDate(today());
    setAmount('');
    setNote('');
    setEditingBaseId(null);
    setError('');
  };

  const startEdit = (record: F2FRecord) => {
    setEditingBaseId(record.baseId);
    setFromId(record.fromId);
    setToId(record.toId);
    setDate(record.date);
    setAmount(formatAmountInput(String(record.amount)));
    setNote(record.note);
    setError('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const deleteRecord = (record: F2FRecord) => {
    if (!window.confirm(`Delete F2F transfer of ${formatCurrency(record.amount)} from ${record.fromName} to ${record.toName}?`)) return;
    const outId = `${record.baseId}-out`;
    const inId = `${record.baseId}-in`;
    onCustomersChange((current) => current.map((customer) => ({
      ...customer,
      transactions: customer.transactions.filter((tx) => tx.id !== outId && tx.id !== inId),
    })));
    if (editingBaseId === record.baseId) resetForm();
    onToast('F2F transfer deleted from both family ledgers.');
  };

  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = Number(amount.replace(/,/g, '').trim());
    if (!fromId || !toId || fromId === toId || !Number.isFinite(value) || value <= 0) {
      setError('Choose two different family accounts and enter a positive amount.');
      return;
    }
    const from = familyCustomers.find((customer) => customer.id === fromId);
    const to = familyCustomers.find((customer) => customer.id === toId);
    if (!from || !to) {
      setError('The selected family account no longer exists.');
      return;
    }
    const timestamp = new Date().toISOString();
    const baseId = editingBaseId ?? `f2f-${Date.now()}`;
    const outId = `${baseId}-out`;
    const inId = `${baseId}-in`;
    const fromTransaction: Transaction = {
      id: outId,
      type: 'payout',
      amount: value,
      date,
      remarks: `F2F transfer to ${to.name}${note.trim() ? ` · ${note.trim()}` : ''}`,
      policyNumber: '',
      paymentMethod: 'Family transfer',
      category: 'family-transfer-out',
      createdAt: timestamp,
    };
    const toTransaction: Transaction = {
      id: inId,
      type: 'payin',
      amount: value,
      date,
      remarks: `F2F transfer from ${from.name}${note.trim() ? ` · ${note.trim()}` : ''}`,
      policyNumber: '',
      paymentMethod: 'Family transfer',
      category: 'family-transfer-in',
      createdAt: timestamp,
    };

    onCustomersChange((current) => current.map((customer) => {
      const cleaned = customer.transactions.filter((tx) => tx.id !== outId && tx.id !== inId);
      if (customer.id === fromId) return { ...customer, transactions: [...cleaned, fromTransaction] };
      if (customer.id === toId) return { ...customer, transactions: [...cleaned, toTransaction] };
      return cleaned.length !== customer.transactions.length ? { ...customer, transactions: cleaned } : customer;
    }));

    const wasEditing = Boolean(editingBaseId);
    resetForm();
    onToast(wasEditing ? 'F2F transfer updated in both family ledgers.' : 'Family transfer recorded in both ledgers.');
  };

  return (
    <section className="space-y-6">
      <PageHeading title="F2F Transfer" text="Move a mistakenly recorded amount between family account ledgers." />
      <form onSubmit={save} className="max-w-2xl space-y-4 rounded-2xl border-2 border-[#003399] bg-white p-5">
        <FamilySearchPicker label="From Family" customers={familyCustomers} selectedId={fromId} excludeId={toId} onSelect={setFromId} />
        <FamilySearchPicker label="To Family" customers={familyCustomers} selectedId={toId} excludeId={fromId} onSelect={setToId} />
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="text-xs font-bold text-slate-600">
            Date
            <input required type="date" value={date} onChange={(event) => setDate(event.target.value)} className="field mt-2" />
          </label>
          <label className="text-xs font-bold text-slate-600">
            Amount (₹)
            <input required type="text" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} onBlur={(event) => setAmount(formatAmountInput(event.currentTarget.value))} onKeyDown={(event) => formatAmountOnEnter(event, setAmount)} className="field mt-2" />
          </label>
        </div>
        <label className="block text-xs font-bold text-slate-600">
          Note (optional)
          <input value={note} onChange={(event) => setNote(event.target.value)} className="field mt-2" />
        </label>
        {error && <p role="alert" className="text-sm font-bold text-red-600">{error}</p>}
        <div className="flex gap-2">
          <button type="submit" className="h-12 flex-1 rounded-xl border-2 border-[#FFD700] bg-[#003399] text-sm font-black text-white">
            {editingBaseId ? 'Update Transfer' : 'Transfer Between Families'}
          </button>
          {editingBaseId && (
            <button type="button" onClick={resetForm} className="h-12 rounded-xl border border-slate-300 px-4 text-sm font-bold text-slate-600 hover:bg-slate-50">
              Cancel
            </button>
          )}
        </div>
      </form>

      <div className="overflow-hidden rounded-2xl border-2 border-[#003399] bg-white shadow-sm">
        <div className="border-b border-slate-100 px-4 py-3 sm:px-5">
          <h3 className="text-base font-black text-slate-950">F2F Transfer Statement</h3>
          <p className="mt-0.5 text-xs text-slate-500">{f2fRecords.length} transfer{f2fRecords.length === 1 ? '' : 's'} · swipe left/right to view all columns</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse text-left text-xs">
            <thead className="bg-blue-50 text-[10px] font-black uppercase text-[#003399]">
              <tr>
                <th className="px-3 py-3">From Family</th>
                <th className="px-3 py-3">To Family</th>
                <th className="px-3 py-3">Date</th>
                <th className="px-3 py-3 text-right">Amount</th>
                <th className="px-3 py-3">Note (Optional)</th>
                <th className="px-3 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {f2fRecords.map((record) => (
                <tr key={record.baseId}>
                  <td className="px-3 py-3 font-bold text-slate-900">{record.fromName}</td>
                  <td className="px-3 py-3 font-bold text-slate-900">{record.toName}</td>
                  <td className="whitespace-nowrap px-3 py-3 text-slate-600">{formatDate(record.date)}</td>
                  <td className="whitespace-nowrap px-3 py-3 text-right font-black text-[#003399]">{formatCurrency(record.amount)}</td>
                  <td className="px-3 py-3 text-slate-600">{record.note || '—'}</td>
                  <td className="px-3 py-3">
                    <div className="flex justify-end gap-1">
                      <button type="button" onClick={() => startEdit(record)} aria-label="Edit F2F transfer" title="Edit" className="rounded-md p-1.5 text-[#003399] hover:bg-blue-50"><Pencil size={14} /></button>
                      <button type="button" onClick={() => deleteRecord(record)} aria-label="Delete F2F transfer" title="Delete" className="rounded-md p-1.5 text-red-600 hover:bg-red-50"><Trash2 size={14} /></button>
                    </div>
                  </td>
                </tr>
              ))}
              {!f2fRecords.length && (
                <tr><td colSpan={6} className="px-4 py-8 text-center text-sm text-slate-500">No F2F transfers recorded yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

type PolicyChoice = { customer: Customer; policy: Policy };
const policyKey = (choice: PolicyChoice) => `${choice.customer.id}::${choice.policy.number}`;
const policyLabel = (choice: PolicyChoice) => `${choice.customer.name} · ${choice.policy.number} · ${choice.policy.holderName || choice.customer.name}`;

function PolicySearchPicker({ label, choices, selectedKey, excludeKey, onSelect }: { label: string; choices: PolicyChoice[]; selectedKey: string; excludeKey?: string; onSelect: (key: string) => void }) {
  const selected = choices.find((choice) => policyKey(choice) === selectedKey && policyKey(choice) !== excludeKey);
  const [query, setQuery] = useState(selected ? policyLabel(selected) : '');
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (selectedKey && selectedKey === excludeKey) {
      onSelect('');
      setQuery('');
      setOpen(false);
    }
  }, [excludeKey, onSelect, selectedKey]);
  const matches = choices.filter((choice) => policyKey(choice) !== excludeKey && `${choice.customer.name} ${choice.policy.holderName || ''} ${choice.policy.number}`.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 8);
  return <label className="relative block text-xs font-bold text-slate-600">{label}<input value={query} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)} onChange={(event) => { setQuery(event.target.value); onSelect(''); setOpen(true); }} placeholder="Search policy number or holder name" className="field mt-2" autoComplete="off" />
    {open && query.trim() && <div className="absolute z-20 mt-1 max-h-56 w-full overflow-auto rounded-xl border border-slate-200 bg-white p-1 shadow-xl">{matches.map((choice) => <button key={policyKey(choice)} type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => { onSelect(policyKey(choice)); setQuery(policyLabel(choice)); setOpen(false); }} className="block w-full rounded-lg px-3 py-2 text-left text-xs font-semibold hover:bg-blue-50">{policyLabel(choice)}</button>)}{!matches.length && <p className="px-3 py-2 text-xs text-slate-500">No matching policy.</p>}</div>}
  </label>;
}

function PolicyTransferPage({ customers, onDataChange, onCustomersChange, onToast }: { customers: Customer[]; onDataChange: Dispatch<SetStateAction<ManageData>>; onCustomersChange: Dispatch<SetStateAction<Customer[]>>; onToast: (message: string) => void }) {
  const choices = customers.flatMap((customer) => customer.policies.map((policy) => ({ customer, policy })));
  const [fromKey, setFromKey] = useState('');
  const [toKey, setToKey] = useState('');
  const [date, setDate] = useState(today);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const from = choices.find((choice) => policyKey(choice) === fromKey);
  const to = choices.find((choice) => policyKey(choice) === toKey);
  const payments = from?.customer.transactions.filter((transaction) => transaction.type === 'payout' && !transaction.category && transaction.policyNumber === from.policy.number) ?? [];
  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = Number(amount.replace(/,/g, ''));
    if (!from || !to || fromKey === toKey || !Number.isFinite(value) || value <= 0 || !date) { setError('Choose different source and destination policies, date, and a positive amount.'); return; }
    const matches = payments.filter((transaction) => transaction.date === date && Math.abs(transaction.amount - value) < 0.005);
    if (matches.length !== 1) {
      setError(matches.length ? 'More than one payment matches this date and amount. Update the amount or date to identify one payment.' : 'No recorded LIC Pay-Out matches the selected source policy, date, and amount.');
      return;
    }
    const payment = matches[0];
    const installmentCount = Math.max(1, payment.installments || 1);
    const sourceDate = from.policy.nextDue || from.policy.lpd || from.policy.doc;
    const targetDate = to.policy.nextDue || to.policy.lpd || to.policy.doc;
    if (!sourceDate || !targetDate) { setError('Both policies need a valid FUP / due date before a payment can be transferred.'); return; }
    const previousTargetDate = targetDate;
    const revertedSourceDate = advancePolicyDueDate(sourceDate, from.policy.mode, -installmentCount);
    const updatedTargetDate = advancePolicyDueDate(previousTargetDate, to.policy.mode, installmentCount);
    const movedTransaction: Transaction = {
      ...payment,
      policyNumber: to.policy.number,
      remarks: `${payment.remarks} · P2P transfer from Policy ${from.policy.number}${note.trim() ? ` · ${note.trim()}` : ''}`,
      dueFrom: previousTargetDate,
      dueTo: advancePolicyDueDate(previousTargetDate, to.policy.mode, installmentCount - 1),
      updatedFup: updatedTargetDate,
    };
    const movedDiscounts = (from.customer.indirectEntries ?? []).filter((entry) => entry.linkedTransactionId === payment.id);
    onCustomersChange((current) => current.map((customer) => {
      const policies = customer.policies.map((policy) => {
        if (customer.id === from.customer.id && policy.number === from.policy.number) return { ...policy, nextDue: revertedSourceDate };
        if (customer.id === to.customer.id && policy.number === to.policy.number) return { ...policy, nextDue: updatedTargetDate };
        return policy;
      });
      if (from.customer.id === to.customer.id && customer.id === from.customer.id) {
        return { ...customer, policies, transactions: customer.transactions.map((transaction) => transaction.id === payment.id ? movedTransaction : transaction), indirectEntries: (customer.indirectEntries ?? []).map((entry) => entry.linkedTransactionId === payment.id ? { ...entry, policyNumber: to.policy.number, familyId: to.customer.id } : entry) };
      }
      if (customer.id === from.customer.id) return { ...customer, policies, transactions: customer.transactions.filter((transaction) => transaction.id !== payment.id), indirectEntries: (customer.indirectEntries ?? []).filter((entry) => entry.linkedTransactionId !== payment.id) };
      if (customer.id === to.customer.id) return { ...customer, policies, transactions: [...customer.transactions, movedTransaction], indirectEntries: [...(customer.indirectEntries ?? []), ...movedDiscounts.map((entry) => ({ ...entry, policyNumber: to.policy.number, familyId: to.customer.id }))] };
      return customer;
    }));
    onDataChange((current) => ({ ...current, indirectEntries: current.indirectEntries.map((entry) => entry.linkedTransactionId === payment.id ? { ...entry, policyNumber: to.policy.number, familyId: to.customer.id } : entry) }));
    setAmount('');
    setNote('');
    setError('');
    onToast(`Payment moved to policy ${to.policy.number}; both FUP dates were updated.`);
  };
  return <section><PageHeading title="P2P Transfer" text="Move a mistakenly recorded LIC payment to another policy and adjust both FUP dates." />
    <form onSubmit={save} className="max-w-2xl space-y-4 rounded-2xl border-2 border-[#003399] bg-white p-5">
      <PolicySearchPicker label="From Policy" choices={choices} selectedKey={fromKey} onSelect={setFromKey} />
      <PolicySearchPicker label="To Policy" choices={choices} selectedKey={toKey} excludeKey={fromKey} onSelect={setToKey} />
      <div className="grid gap-4 sm:grid-cols-2"><label className="text-xs font-bold text-slate-600">Date<input required type="date" value={date} onChange={(event) => setDate(event.target.value)} className="field mt-2" /></label><label className="text-xs font-bold text-slate-600">Amount (₹)<input required type="text" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} onBlur={(event) => setAmount(formatAmountInput(event.currentTarget.value))} onKeyDown={(event) => formatAmountOnEnter(event, setAmount)} className="field mt-2" /></label></div>
      <label className="block text-xs font-bold text-slate-600">Note (optional)<input value={note} onChange={(event) => setNote(event.target.value)} className="field mt-2" /></label>
      {error && <p role="alert" className="text-sm font-bold text-red-600">{error}</p>}<button type="submit" className="h-12 w-full rounded-xl border-2 border-[#FFD700] bg-[#003399] text-sm font-black text-white">Transfer Payment &amp; Update FUP</button>
    </form>
  </section>;
}

export function IndirectEntriesPage({ type, customers, data, onCustomersChange, onDataChange, onToast, onPageChange, onExitToManage, initialShowStatement = false, hideStatementCard = false }: {
  type: 'income' | 'expense';
  customers: Customer[];
  data: ManageData;
  onCustomersChange: Dispatch<SetStateAction<Customer[]>>;
  onDataChange: Dispatch<SetStateAction<ManageData>>;
  onToast: (message: string) => void;
  onPageChange: Props['onPageChange'];
  onExitToManage: () => void;
  initialShowStatement?: boolean;
  hideStatementCard?: boolean;
}) {
  const isIncome = type === 'income';
  const categories = isIncome ? data.incomeCategories : data.expenseCategories;
  const [date, setDate] = useState(today);
  const [amount, setAmount] = useState('');
  const [source, setSource] = useState(categories[0] ?? '');
  const [customSource, setCustomSource] = useState('');
  const [addingCategory, setAddingCategory] = useState(false);
  const [accountId, setAccountId] = useState('cash');
  const [tagType, setTagType] = useState<'none' | 'family' | 'policy'>('none');
  const [familyId, setFamilyId] = useState('');
  const [policyNumber, setPolicyNumber] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [showStatement, setShowStatement] = useState(initialShowStatement);
  const [financialYear, setFinancialYear] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const entries = data.indirectEntries.filter((entry) => entry.type === type).sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  const filteredEntries = entries.filter((entry) => isWithinReportDates(entry.date, financialYear, fromDate, toDate));
  const indirectStatementRows: StatementRow[] = filteredEntries.map((entry) => ({
    date: formatDate(entry.date),
    party: `${entry.source}${entry.policyNumber ? ` · Policy ${entry.policyNumber}` : ''}${entry.familyId ? ` · ${customers.find((customer) => customer.id === entry.familyId)?.name || 'Family account'}` : ''}`,
    description: `${entry.type === 'income' ? 'Indirect income' : 'Indirect expense'} · ${entry.source} · ${entry.accountName}${entry.note ? ` · ${entry.note}` : ''}`,
    amount: entry.amount,
    debit: entry.type === 'expense' ? entry.amount : undefined,
    credit: entry.type === 'income' ? entry.amount : undefined,
  }));
  const indirectTotal = filteredEntries.reduce((sum, entry) => sum + entry.amount, 0);
  const selectedFamily = customers.find((customer) => customer.id === familyId);
  const policies = customers.flatMap((customer) => customer.policies.map((policy) => ({ customer, policy })));
  const resetForm = () => {
    setEditingEntryId(null);
    setDate(today());
    setAmount('');
    setSource(categories[0] ?? '');
    setAccountId('cash');
    setTagType('none');
    setFamilyId('');
    setPolicyNumber('');
    setNote('');
    setError('');
  };
  const startEdit = (entry: IndirectEntry) => {
    setEditingEntryId(entry.id);
    setDate(entry.date);
    setAmount(formatAmountInput(String(entry.amount)));
    setSource(entry.source);
    setAccountId(entry.accountId);
    setTagType(entry.tagType);
    setFamilyId(entry.familyId ?? '');
    setPolicyNumber(entry.policyNumber ?? '');
    setNote(entry.note ?? '');
    setError('');
    setShowStatement(false);
    onPageChange(pageTitle, onExitToManage);
  };
  const deleteEntry = (entry: IndirectEntry) => {
    if (!window.confirm('ਕੀ ਤੁਸੀਂ ਇਹ ਐਂਟਰੀ ਪਰਮਾਨੈਂਟ ਡਿਲੀਟ ਕਰਨਾ ਚਾਹੁੰਦੇ ਹੋ?')) return;
    onDataChange((current) => ({
      ...current,
      indirectEntries: current.indirectEntries.filter((item) => item.id !== entry.id),
      accountEntries: current.accountEntries.filter((item) => item.id !== `account-entry-${entry.id}` && (!entry.linkedTransactionId || item.id !== `account-entry-discount-${entry.linkedTransactionId}`)),
    }));
    onCustomersChange((current) => current.map((customer) => ({
      ...customer,
      indirectEntries: (customer.indirectEntries ?? []).filter((item) => item.id !== entry.id),
    })));
    if (editingEntryId === entry.id) resetForm();
    onToast(`${isIncome ? 'Income' : 'Expense'} entry deleted permanently.`);
  };
  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = Number(amount);
    const account = data.accounts.find((item) => item.id === accountId);
    const targetCustomer = tagType === 'family' ? selectedFamily : tagType === 'policy' ? policies.find((item) => item.policy.number === policyNumber && item.customer.id === familyId)?.customer : undefined;
    const targetPolicy = tagType === 'policy' ? targetCustomer?.policies.find((policy) => policy.number === policyNumber) : undefined;
    if (!Number.isFinite(value) || value <= 0 || !source || !account || (tagType !== 'none' && !targetCustomer) || (tagType === 'policy' && !targetPolicy)) {
      setError('Enter a positive amount, choose a payment account, and complete the selected tag.');
      return;
    }
    const existingEntry = editingEntryId ? data.indirectEntries.find((item) => item.id === editingEntryId) : undefined;
    const entry: IndirectEntry = {
      id: existingEntry ? existingEntry.id : `indirect-${Date.now()}`,
      type,
      date,
      amount: value,
      source,
      accountId: account.id,
      accountName: account.name,
      tagType,
      familyId: targetCustomer?.id,
      policyNumber: targetPolicy?.number,
      note: note.trim() || undefined,
      linkedTransactionId: existingEntry?.linkedTransactionId,
    };
    const accountEntry = {
      id: `account-entry-${entry.id}`,
      accountId: account.id,
      date,
      direction: (isIncome ? 'credit' : 'debit') as 'credit' | 'debit',
      amount: value,
      description: `${isIncome ? 'Indirect income' : 'Indirect expense'} · ${source}${targetPolicy ? ` · Policy ${targetPolicy.number}` : targetCustomer ? ` · ${targetCustomer.name}` : ''}`,
    };
    onDataChange((current) => ({
      ...current,
      indirectEntries: existingEntry
        ? current.indirectEntries.map((item) => item.id === existingEntry.id ? entry : item)
        : [...current.indirectEntries, entry],
      accountEntries: [
        ...current.accountEntries.filter((item) => item.id !== `account-entry-${entry.id}`),
        accountEntry,
      ],
    }));
    onCustomersChange((current) => current.map((customer) => {
      const remaining = (customer.indirectEntries ?? []).filter((item) => item.id !== entry.id);
      return customer.id === targetCustomer?.id
        ? { ...customer, indirectEntries: [...remaining, entry] }
        : { ...customer, indirectEntries: remaining };
    }));
    resetForm();
    onToast(`${isIncome ? 'Income' : 'Expense'} ${existingEntry ? 'updated' : 'saved'}${targetCustomer ? ' and synced to the tagged account' : ''}.`);
  };
  const addCategory = () => {
    const value = customSource.trim();
    if (!value) return;
    onDataChange((current) => isIncome
      ? { ...current, incomeCategories: current.incomeCategories.includes(value) ? current.incomeCategories : [...current.incomeCategories, value] }
      : { ...current, expenseCategories: current.expenseCategories.includes(value) ? current.expenseCategories : [...current.expenseCategories, value] });
    setSource(value);
    setCustomSource('');
    setAddingCategory(false);
  };
  const tagName = (entry: IndirectEntry) => entry.tagType === 'policy' ? `Policy ${entry.policyNumber}` : entry.familyId ? customers.find((customer) => customer.id === entry.familyId)?.name || 'Family account' : '—';
  const pageTitle = isIncome ? 'Indirect Income' : 'Indirect Expenses';
  const statementTitle = isIncome ? 'Income Statement' : 'Expense Statement';
  const openStatement = () => {
    setShowStatement(true);
    onPageChange(statementTitle, () => {
      setShowStatement(false);
      onPageChange(pageTitle, onExitToManage);
    });
  };
  const closeStatement = () => {
    setShowStatement(false);
    onPageChange(pageTitle, onExitToManage);
  };
  const exportStatement = () => downloadCsv(`${isIncome ? 'income' : 'expense'}-statement.csv`, ['Date', 'Source / Category', 'Account used', 'Amount (₹)', 'Tagged Family / Policy'], filteredEntries.map((entry) => [entry.date, entry.source, entry.accountName, formatAmountInput(String(entry.amount)), tagName(entry)]));
  if (showStatement) return <section>
    <button onClick={closeStatement} className="manage-print-hide mb-4 inline-flex items-center gap-2 text-sm font-black text-[#003399]"><ArrowLeft size={17} />Back to {pageTitle}</button>
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3"><PageHeading title={statementTitle} text={`Filtered ${isIncome ? 'income' : 'expense'} entries in the order shown below.`} /><div className="manage-print-hide flex flex-wrap gap-2"><button onClick={exportStatement} className="inline-flex h-10 items-center gap-2 rounded-xl border-2 border-[#003399] px-4 text-xs font-black text-[#003399]"><FileDown size={15} />Export CSV</button><StatementActions title={statementTitle} rows={indirectStatementRows} totals={[{ label: isIncome ? 'Total Income' : 'Total Expenses & Discounts', value: indirectTotal }]} /></div></div>
    <div className="manage-print-hide mb-4 grid gap-3 rounded-2xl border-2 border-[#003399] bg-white p-4 sm:grid-cols-3">
      <label className="text-xs font-bold text-slate-600">Financial Year<select value={financialYear} onChange={(event) => setFinancialYear(event.target.value)} className="field mt-2"><option value="all">All Financial Years</option>{financialYearOptions().map((year) => <option key={year.value} value={year.value}>{year.label}</option>)}</select></label>
      <label className="text-xs font-bold text-slate-600">From Date<input type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} className="field mt-2" /></label>
      <label className="text-xs font-bold text-slate-600">To Date<input type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} className="field mt-2" /></label>
    </div>
    <div className="manage-print-table overflow-x-auto rounded-2xl border-2 border-[#003399] bg-white"><table className="w-full min-w-[760px] border-collapse text-left text-xs"><thead className="bg-blue-50 text-[10px] font-black uppercase text-[#003399]"><tr><th className="px-3 py-3">Date</th><th className="px-3 py-3">Source / Category</th><th className="px-3 py-3">Account used</th><th className="px-3 py-3">Tagged Family / Policy</th><th className="px-3 py-3 text-right">Amount (₹)</th><th className="manage-print-hide px-3 py-3 text-right">Actions</th></tr></thead><tbody>
      {filteredEntries.map((entry) => <tr key={entry.id} className="border-t border-slate-100"><td className="whitespace-nowrap px-3 py-3">{formatDate(entry.date)}</td><td className="px-3 py-3">{entry.source}</td><td className="px-3 py-3">{entry.accountName}</td><td className="px-3 py-3">{tagName(entry)}</td><td className="px-3 py-3 text-right font-black text-[#003399]">{formatCurrency(entry.amount)}</td><td className="manage-print-hide whitespace-nowrap px-3 py-3 text-right"><div className="inline-flex items-center gap-1.5"><button type="button" onClick={() => startEdit(entry)} title="Edit entry" className="rounded-lg border border-[#003399] bg-white px-2.5 py-1 text-[11px] font-black text-[#003399] hover:bg-[#003399] hover:text-white">Edit</button><button type="button" onClick={() => deleteEntry(entry)} title="Delete entry" className="rounded-lg border border-red-300 bg-white px-2.5 py-1 text-[11px] font-black text-red-600 hover:bg-red-600 hover:text-white">Delete</button></div></td></tr>)}
      </tbody></table>{!filteredEntries.length && <p className="py-8 text-center text-sm text-slate-500">No entries in this date range.</p>}</div>
  </section>;
  return <section>
    <PageHeading title={pageTitle} text={`Record ${isIncome ? 'income' : 'expenses'} with optional family or policy tagging.`} />
    <form onSubmit={save} className="manage-print-hide mb-6 grid gap-4 rounded-2xl border-2 border-[#003399] bg-white p-5 sm:grid-cols-2">
      <label className="text-xs font-bold text-slate-600">Date<input required type="date" value={date} onChange={(event) => setDate(event.target.value)} className="field mt-2" /></label>
      <label className="text-xs font-bold text-slate-600">Amount (₹)<input required type="text" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} onBlur={(event) => setAmount(formatAmountInput(event.currentTarget.value))} onKeyDown={(event) => formatAmountOnEnter(event, setAmount)} className="field mt-2" /></label>
      <div className="text-xs font-bold text-slate-600">Source / Category<div className="mt-2 flex gap-2"><select value={source} onChange={(event) => { if (event.target.value === '__new') { setAddingCategory(true); return; } setSource(event.target.value); }} className="field flex-1">{categories.map((category) => <option key={category}>{category}</option>)}{!categories.includes(source) && source && <option value={source}>{source}</option>}<option value="__new">+ Add New Source/Category</option></select></div>{addingCategory && <div className="mt-2 flex gap-2"><input autoFocus value={customSource} onChange={(event) => setCustomSource(event.target.value)} placeholder="New category" className="field min-w-0 flex-1" /><button type="button" onClick={addCategory} className="rounded-lg bg-[#003399] px-3 text-xs font-black text-white">Add</button></div>}</div>
      <label className="text-xs font-bold text-slate-600">Payment Account<select value={accountId} onChange={(event) => setAccountId(event.target.value)} className="field mt-2">{data.accounts.map((account) => <option key={account.id} value={account.id}>{formatAccountDropdownLabel(account)}</option>)}</select></label>
      <label className="text-xs font-bold text-slate-600">Tag Account<select value={tagType} onChange={(event) => { setTagType(event.target.value as typeof tagType); setFamilyId(''); setPolicyNumber(''); }} className="field mt-2"><option value="none">None</option><option value="family">Family Account</option><option value="policy">Policy Account</option></select></label>
      {tagType !== 'none' && <label className="text-xs font-bold text-slate-600">{tagType === 'policy' ? 'Family / Policyholder' : 'Family Account'}<select required value={familyId} onChange={(event) => { setFamilyId(event.target.value); setPolicyNumber(''); }} className="field mt-2"><option value="">Select family</option>{customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.name}</option>)}</select></label>}
      {tagType === 'policy' && <label className="text-xs font-bold text-slate-600">Policy Account<select required value={policyNumber} onChange={(event) => setPolicyNumber(event.target.value)} className="field mt-2"><option value="">Select policy</option>{selectedFamily?.policies.map((policy) => <option key={policy.number} value={policy.number}>{policy.number} · {policy.holderName || selectedFamily.name}</option>)}</select></label>}
      <label className="text-xs font-bold text-slate-600 sm:col-span-2">Note (optional)<input value={note} onChange={(event) => setNote(event.target.value)} className="field mt-2" /></label>
      {error && <p role="alert" className="text-sm font-bold text-red-600 sm:col-span-2">{error}</p>}
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <button type="submit" className="h-12 flex-1 rounded-xl border-2 border-[#FFD700] bg-[#003399] text-sm font-black text-white">{editingEntryId ? 'Update' : 'Save'} {isIncome ? 'Income' : 'Expense'}</button>
        {editingEntryId && <button type="button" onClick={resetForm} className="h-12 rounded-xl border-2 border-slate-300 bg-white px-5 text-sm font-black text-slate-700">Cancel Edit</button>}
      </div>
    </form>
    {!hideStatementCard && (
      <div className="rounded-2xl border-2 border-[#003399] bg-white p-5"><div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="text-lg font-black">{isIncome ? 'Income' : 'Expense'} Statement</h3><p className="mt-1 text-sm text-slate-500">{entries.length} recorded entries</p></div><button onClick={openStatement} className="manage-print-hide inline-flex h-11 items-center gap-2 rounded-xl border-2 border-[#003399] px-4 text-xs font-black text-[#003399]"><FileText size={16} />View {isIncome ? 'Income' : 'Expense'} Statement</button></div></div>
    )}
  </section>;
}

type ProfitReport = 'business' | 'indirect-income' | 'indirect-expenses' | 'policy' | 'family';
type ProfitTotals = { label: string; income: number; expense: number };

function ProfitLossPage({ customers, entries, onPageChange, onExitToManage }: { customers: Customer[]; entries: IndirectEntry[]; onPageChange: Props['onPageChange']; onExitToManage: () => void }) {
  const defaultYear = String(Math.max(2022, currentFinancialYearStart()));
  const [periodSelection, setPeriodSelection] = useState(`fy:${defaultYear}`);
  const [from, setFrom] = useState(`${defaultYear}-04-01`);
  const [to, setTo] = useState(`${Number(defaultYear) + 1}-03-31`);
  const [report, setReport] = useState<ProfitReport | null>(null);
  const reportCards: { key: ProfitReport; title: string; description: string; icon: typeof BriefcaseBusiness }[] = [
    { key: 'business', title: 'Total Business Profit & Loss', description: 'Policy receipts and payouts plus indirect income, expenses, and discounts.', icon: BriefcaseBusiness },
    { key: 'indirect-income', title: 'Indirect Income', description: 'Indirect income and its source details.', icon: TrendingUp },
    { key: 'indirect-expenses', title: 'Indirect Expenses & Discount', description: 'Indirect expenses, discounts, and their source details.', icon: TrendingDown },
    { key: 'policy', title: 'Policy-Wise Profit & Loss', description: 'Income, expenses, and discounts grouped by policy.', icon: FileText },
    { key: 'family', title: 'Family-Wise Profit & Loss', description: 'Income and expenses grouped by family account.', icon: UsersRound },
  ];
  const reportTitle = reportCards.find((card) => card.key === report)?.title;
  const filteredEntries = entries.filter((entry) => isWithinReportDates(entry.date, 'all', from, to));
  const filteredTransactions = customers.flatMap((customer) => customer.transactions
    .filter((transaction) => isWithinReportDates(transaction.date, 'all', from, to) && transaction.category !== 'family-transfer-in' && transaction.category !== 'family-transfer-out' && transaction.category !== 'indirect-income' && transaction.category !== 'indirect-expense')
    .map((transaction) => ({ customer, transaction })));
  const income = filteredEntries.filter((entry) => entry.type === 'income').reduce((sum, entry) => sum + entry.amount, 0);
  const expenses = filteredEntries.filter((entry) => entry.type === 'expense').reduce((sum, entry) => sum + entry.amount, 0);
  const payIns = filteredTransactions.filter(({ transaction }) => transaction.type === 'payin').reduce((sum, item) => sum + item.transaction.amount, 0);
  const payOuts = filteredTransactions.filter(({ transaction }) => transaction.type === 'payout').reduce((sum, item) => sum + item.transaction.amount, 0);
  const businessIncome = payIns + income;
  const businessExpenses = payOuts + expenses;
  const byPolicy = new Map<string, ProfitTotals>();
  const byFamily = new Map<string, ProfitTotals>();
  const addTotal = (map: Map<string, ProfitTotals>, key: string, label: string, type: 'income' | 'expense', amount: number) => {
    const total = map.get(key) ?? { label, income: 0, expense: 0 };
    total[type] += amount;
    map.set(key, total);
  };
  filteredTransactions.forEach(({ customer, transaction }) => {
    const type = transaction.type === 'payin' ? 'income' : 'expense';
    const policyLabel = transaction.policyNumber || 'Unspecified policy';
    const policyKeyValue = transaction.policyNumber || `unspecified-${customer.id}`;
    addTotal(byPolicy, policyKeyValue, policyLabel, type, transaction.amount);
    addTotal(byFamily, customer.id, customer.name, type, transaction.amount);
  });
  filteredEntries.forEach((entry) => {
    if (entry.tagType === 'policy') addTotal(byPolicy, entry.policyNumber || 'unspecified', entry.policyNumber || 'Unspecified policy', entry.type, entry.amount);
    if (entry.familyId) {
      const family = customers.find((customer) => customer.id === entry.familyId);
      addTotal(byFamily, entry.familyId, family?.name || 'Family account', entry.type, entry.amount);
    }
  });
  const changeYear = (value: string) => {
    setPeriodSelection(`fy:${value}`);
    setFrom(`${value}-04-01`);
    setTo(`${Number(value) + 1}-03-31`);
  };
  const changePeriod = (value: string) => {
    setPeriodSelection(value);
    if (value.startsWith('fy:')) {
      changeYear(value.slice(3));
      return;
    }
    const now = new Date();
    const todayDate = today();
    if (value === 'this-month') {
      setFrom(`${todayDate.slice(0, 7)}-01`);
      setTo(`${todayDate.slice(0, 7)}-${String(new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()).padStart(2, '0')}`);
    } else if (value === 'six-months') {
      const start = new Date(now);
      start.setMonth(start.getMonth() - 6);
      setFrom(`${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`);
      setTo(todayDate);
    }
  };
  const selectReport = (next: ProfitReport) => {
    const title = reportCards.find((card) => card.key === next)?.title || 'Profit & Loss';
    setReport(next);
    onPageChange(title, () => {
      setReport(null);
      onPageChange('Profit & Loss', onExitToManage);
    });
  };
  const backToReports = () => {
    setReport(null);
    onPageChange('Profit & Loss', onExitToManage);
  };
  const breakdown = (title: string, values: Map<string, ProfitTotals>) => <div className="manage-print-table overflow-x-auto rounded-2xl border-2 border-[#003399] bg-white"><h3 className="bg-blue-50 px-4 py-3 text-sm font-black text-[#003399]">{title}</h3><table className="w-full min-w-[560px] border-collapse text-left text-xs"><thead className="bg-slate-50 text-[10px] font-black uppercase text-slate-500"><tr><th className="px-3 py-2">Account</th><th className="px-3 py-2 text-right">Income</th><th className="px-3 py-2 text-right">Expense</th><th className="px-3 py-2 text-right">Net</th></tr></thead><tbody>{[...values.values()].sort((a, b) => a.label.localeCompare(b.label)).map((total) => <tr key={total.label} className="border-t border-slate-100"><td className="px-3 py-3 font-bold">{total.label}</td><td className="px-3 py-3 text-right text-emerald-700">{formatCurrency(total.income)}</td><td className="px-3 py-3 text-right text-red-600">{formatCurrency(total.expense)}</td><td className="px-3 py-3 text-right font-black">{formatCurrency(total.income - total.expense)}</td></tr>)}</tbody></table>{!values.size && <p className="p-4 text-xs text-slate-500">No tagged entries in this range.</p>}</div>;
  const reportBreakdown = () => {
    if (report === 'policy') return breakdown('Policy-Wise Income, Expense & Net', byPolicy);
    if (report === 'family') return breakdown('Family-Wise Income, Expense & Net', byFamily);
    if (report === 'indirect-income' || report === 'indirect-expenses') {
      const bySource = new Map<string, ProfitTotals>();
      filteredEntries.filter((entry) => report === 'indirect-income' ? entry.type === 'income' : entry.type === 'expense')
        .forEach((entry) => addTotal(bySource, entry.source, entry.source, entry.type, entry.amount));
      return breakdown(report === 'indirect-income' ? 'Indirect Income by Source' : 'Indirect Expenses & Discounts by Category', bySource);
    }
    const businessRows = new Map<string, ProfitTotals>([
      ['payin', { label: 'Policy Receipts (Pay-In)', income: payIns, expense: 0 }],
      ['indirect-income', { label: 'Indirect Income', income, expense: 0 }],
      ['payout', { label: 'LIC Pay-Outs', income: 0, expense: payOuts }],
      ['indirect-expenses', { label: 'Indirect Expenses & Discounts', income: 0, expense: expenses }],
    ]);
    return breakdown('Business Income & Expenses', businessRows);
  };
  if (!report) return <section>
    <PageHeading title="Profit & Loss" text="Choose a report to filter by financial year or period." />
    <div className="grid gap-3 sm:grid-cols-2">{reportCards.map(({ key, title, description, icon: Icon }) => <button key={key} onClick={() => selectReport(key)} className="group flex min-h-32 items-center gap-4 rounded-2xl border-2 border-[#003399] bg-white p-5 text-left shadow-sm transition hover:bg-blue-50"><span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl border-2 border-[#FFD700] bg-[#003399] text-white"><Icon size={21} /></span><span className="min-w-0 flex-1"><span className="block text-sm font-black text-slate-950">{title}</span><span className="mt-1 block text-xs text-slate-500">{description}</span></span><span className="text-xl font-black text-slate-300 group-hover:text-[#003399]">›</span></button>)}</div>
  </section>;
  const selectedReportIsBusiness = report === 'business';
  const groupedTotals = report === 'policy' ? [...byPolicy.values()] : report === 'family' ? [...byFamily.values()] : [];
  const selectedIncome = selectedReportIsBusiness ? businessIncome : report === 'indirect-income' ? income : report === 'indirect-expenses' ? 0 : groupedTotals.reduce((sum, total) => sum + total.income, 0);
  const selectedExpenses = selectedReportIsBusiness ? businessExpenses : report === 'indirect-expenses' ? expenses : report === 'indirect-income' ? 0 : groupedTotals.reduce((sum, total) => sum + total.expense, 0);
  const statementTransactions = report === 'business' || report === 'policy' || report === 'family' ? filteredTransactions : [];
  const statementEntries = report === 'business' ? filteredEntries
    : report === 'indirect-income' ? filteredEntries.filter((entry) => entry.type === 'income')
      : report === 'indirect-expenses' ? filteredEntries.filter((entry) => entry.type === 'expense')
        : report === 'policy' ? filteredEntries.filter((entry) => entry.tagType === 'policy')
          : filteredEntries.filter((entry) => Boolean(entry.familyId));
  const profitStatementRows: StatementRow[] = [
    ...statementTransactions.map(({ customer, transaction }) => ({
      date: transaction.date,
      party: `${customer.name} · Policy ${transaction.policyNumber || '—'}`,
      description: `${transaction.type === 'payin' ? 'Pay-In' : 'Pay-Out'} · ${transaction.remarks}${transaction.paymentMethod ? ` · ${transaction.paymentMethod}` : ''}${transaction.referenceNote ? ` · ${transaction.referenceNote}` : ''}${transaction.transactionId ? ` · Ref ${transaction.transactionId}` : ''}`,
      debit: transaction.type === 'payout' ? transaction.amount : undefined,
      credit: transaction.type === 'payin' ? transaction.amount : undefined,
    })),
    ...statementEntries.map((entry) => ({
      date: entry.date,
      party: `${entry.source}${entry.policyNumber ? ` · Policy ${entry.policyNumber}` : ''}${entry.familyId ? ` · ${customers.find((customer) => customer.id === entry.familyId)?.name || 'Family account'}` : ''}`,
      description: `${entry.type === 'income' ? 'Indirect income' : 'Indirect expense / discount'} · ${entry.source} · ${entry.accountName}${entry.note ? ` · ${entry.note}` : ''}`,
      debit: entry.type === 'expense' ? entry.amount : undefined,
      credit: entry.type === 'income' ? entry.amount : undefined,
    })),
  ].sort((first, second) => first.date.localeCompare(second.date));
  return <section>
    <button onClick={backToReports} className="manage-print-hide mb-4 inline-flex items-center gap-2 text-sm font-black text-[#003399]"><ArrowLeft size={17} />Back to Profit &amp; Loss</button>
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3"><PageHeading title={reportTitle || 'Profit & Loss'} text={`Statement period: ${formatDate(from)} – ${formatDate(to)}`} /><div className="manage-print-hide"><StatementActions title={reportTitle || 'Profit & Loss'} rows={profitStatementRows} totals={[{ label: 'Total Income', value: selectedIncome }, { label: 'Total Expenses / Discounts', value: selectedExpenses }, { label: 'Closing Net Profit / Loss', value: selectedIncome - selectedExpenses }]} /></div></div>
    <div className="manage-print-hide mb-5 grid gap-3 rounded-2xl border-2 border-[#003399] bg-white p-4 sm:grid-cols-3">
      <label className="text-xs font-bold text-slate-600">Select Period<select value={periodSelection} onChange={(event) => changePeriod(event.target.value)} className="field mt-2"><optgroup label="Financial Years">{financialYearOptions().map((year) => <option key={year.value} value={`fy:${year.value}`}>{year.label}</option>)}</optgroup><option value="this-month">This Month</option><option value="six-months">6 Months</option><option value="custom">Custom Range</option></select></label>
      {(periodSelection === 'custom' || !periodSelection.startsWith('fy:')) && <><label className="text-xs font-bold text-slate-600">Start Date<input type="date" value={from} onChange={(event) => { setPeriodSelection('custom'); setFrom(event.target.value); }} className="field mt-2" /></label><label className="text-xs font-bold text-slate-600">End Date<input type="date" value={to} onChange={(event) => { setPeriodSelection('custom'); setTo(event.target.value); }} className="field mt-2" /></label></>}
    </div>
    <div className="mb-5 grid gap-3 sm:grid-cols-3"><SummaryCard title={selectedReportIsBusiness ? 'Total Business Revenue' : report === 'indirect-income' ? 'Total Indirect Income' : 'Total Income'} value={selectedIncome} icon={<TrendingUp size={18} />} color="text-emerald-700" /><SummaryCard title={selectedReportIsBusiness ? 'Total Business Expenses' : report === 'indirect-expenses' ? 'Total Indirect Expenses & Discount' : 'Total Expenses'} value={selectedExpenses} icon={<TrendingDown size={18} />} color="text-red-600" /><SummaryCard title={selectedReportIsBusiness || report === 'indirect-income' || report === 'indirect-expenses' ? 'Net Profit / Loss' : 'Net Total'} value={selectedIncome - selectedExpenses} icon={<BriefcaseBusiness size={18} />} color={selectedIncome >= selectedExpenses ? 'text-emerald-700' : 'text-red-600'} /></div>
    {reportBreakdown()}
  </section>;
}

function SummaryCard({ title, value, icon, color }: { title: string; value: number; icon: ReactNode; color: string }) {
  return <div className="rounded-2xl border-2 border-[#003399] bg-white p-4"><div className="flex items-center justify-between text-xs font-bold text-slate-500">{title}<span className={color}>{icon}</span></div><p className={`mt-2 text-xl font-black ${color}`}>{formatCurrency(value)}</p></div>;
}

function SettingsPage({ customers, data, onDataChange, onCustomersChange, onToast, onLogout, cloudSyncStatus, onForceCloudSync }: { customers: Customer[]; data: ManageData; onDataChange: Dispatch<SetStateAction<ManageData>>; onCustomersChange: Dispatch<SetStateAction<Customer[]>>; onToast: (message: string) => void; onLogout: () => void; cloudSyncStatus: 'syncing' | 'synced' | 'offline'; onForceCloudSync: () => Promise<void> }) {
  const [restoreError, setRestoreError] = useState('');
  const updateSetting = (key: keyof AdvisorSettings, value: string) => onDataChange((current) => ({ ...current, settings: { ...current.settings, [key]: value } }));
  const exportBackup = () => {
    const blob = new Blob([JSON.stringify({ version: 1, customers, manageData: data }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `dg-insurance-backup-${today()}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };
  const restoreBackup = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const parsed: unknown = JSON.parse(await file.text());
      if (!isValidBackup(parsed)) throw new Error('Backup must contain valid customers and Manage data.');
      const restored = normalizeManageData(parsed.manageData, parsed.customers);
      if (!restored) throw new Error('Backup Manage data could not be validated.');
      onCustomersChange(parsed.customers);
      onDataChange(restored);
      setRestoreError('');
      onToast('Backup restored successfully.');
    } catch (error) {
      console.error('Could not restore the selected backup.', error);
      setRestoreError(error instanceof Error ? error.message : 'The selected backup could not be restored.');
    }
  };
  return <section>
    <PageHeading title="Settings" text="Advisor identity, receipt details, and complete JSON data backup." />
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-[#003399] bg-white p-4">
      <div className="flex items-center gap-2">
        <span className={`h-2.5 w-2.5 rounded-full ${cloudSyncStatus === 'synced' ? 'bg-emerald-500' : cloudSyncStatus === 'syncing' ? 'animate-pulse bg-amber-500' : 'bg-slate-400'}`} />
        <span role="status" className={`text-sm font-black ${cloudSyncStatus === 'synced' ? 'text-emerald-700' : cloudSyncStatus === 'offline' ? 'text-slate-600' : 'text-amber-700'}`}>{cloudSyncStatus === 'synced' ? 'Cloud Synced ✓' : cloudSyncStatus === 'syncing' ? 'Syncing...' : 'Offline Mode'}</span>
      </div>
      <button onClick={() => void onForceCloudSync()} className="inline-flex h-10 items-center gap-2 rounded-xl border-2 border-[#FFD700] bg-[#003399] px-4 text-xs font-black text-white hover:bg-[#1E3A8A]"><RefreshCw size={15} />Force Cloud Sync Now</button>
    </div>
    <div className="mb-5 grid gap-4 rounded-2xl border-2 border-[#003399] bg-white p-5 sm:grid-cols-2">
      <label className="text-xs font-bold text-slate-600">Advisor Name<input value={data.settings.advisorName} onChange={(event) => updateSetting('advisorName', event.target.value)} className="field mt-2" /></label>
      <label className="text-xs font-bold text-slate-600">Agent Code<input value={data.settings.agentCode} onChange={(event) => updateSetting('agentCode', event.target.value)} className="field mt-2" /></label>
      <label className="text-xs font-bold text-slate-600">Default Collecting Branch Code<input value={data.settings.defaultCollectingBranchCode} onChange={(event) => updateSetting('defaultCollectingBranchCode', event.target.value)} className="field mt-2" /></label>
      <label className="text-xs font-bold text-slate-600 sm:col-span-2">Receipt Footer Contact Text<textarea value={data.settings.receiptFooterContact} onChange={(event) => updateSetting('receiptFooterContact', event.target.value)} className="mt-2 min-h-20 w-full rounded-xl border border-slate-200 p-3 text-sm" /></label>
    </div>
    <div className="rounded-2xl border-2 border-[#003399] bg-white p-5"><h3 className="font-black">JSON Backup / Restore</h3><p className="mt-1 text-sm text-slate-500">Includes family accounts, policies, transactions, tagged entries, account ledgers, categories, and settings.</p><div className="mt-4 flex flex-wrap gap-3"><button onClick={exportBackup} className="inline-flex h-11 items-center gap-2 rounded-xl border-2 border-[#FFD700] bg-[#003399] px-4 text-sm font-black text-white"><FileDown size={17} />Export JSON Backup</button><label className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-xl border-2 border-[#003399] px-4 text-sm font-black text-[#003399]"><ShieldCheck size={17} />Restore JSON Backup<input type="file" accept=".json,application/json" className="hidden" onChange={(event) => void restoreBackup(event)} /></label></div>{restoreError && <p role="alert" className="mt-3 text-sm font-bold text-red-600">{restoreError}</p>}</div>
    <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-red-200 bg-red-50 p-4"><div><h3 className="text-sm font-black text-red-800">Session access</h3><p className="mt-1 text-xs text-red-700">End today's login session. You will need to log in again.</p></div><button onClick={onLogout} className="inline-flex h-11 items-center gap-2 rounded-xl border border-red-300 bg-white px-4 text-sm font-black text-red-700 hover:bg-red-100"><LockKeyhole size={17} />Logout</button></div>
  </section>;
}