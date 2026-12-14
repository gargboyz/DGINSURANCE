import { useMemo, useState, type ChangeEvent, type Dispatch, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type SetStateAction } from 'react';
import {
  ArrowLeftRight,
  Banknote,
  BriefcaseBusiness,
  CreditCard,
  FileDown,
  FileText,
  Landmark,
  LockKeyhole,
  Plus,
  Printer,
  RefreshCw,
  Settings,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  advancePolicyDueDate,
  type AdvisorSettings,
  type Customer,
  type IndirectEntry,
  type Policy,
  type Transaction,
} from '@/appTypes';
import { LICReceiptModal } from '@/LICReceiptModal';
import { isRecord, isValidBackup, normalizeManageData, type AccountKind, type FinancialAccount, type ManageData } from '@/manageData';
import { formatAmountInput, formatCurrency } from '@/lib/money';

const today = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};
const formatDate = (value: string) => value ? new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(`${value}T00:00:00`)) : '—';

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
  onExit: () => void;
  cloudSyncStatus: 'syncing' | 'synced' | 'offline';
  onForceCloudSync: () => Promise<void>;
};

type ManagePage = 'home' | 'receipts' | 'banking' | 'f2f' | 'p2p' | 'expenses' | 'income' | 'profit' | 'settings';

const pageTitles: Record<Exclude<ManagePage, 'home'>, string> = {
  receipts: 'Receipt Printing',
  banking: 'Banking & Accounts',
  f2f: 'F2F Transfer',
  p2p: 'P2P Transfer',
  expenses: 'Indirect Expenses',
  income: 'Indirect Income',
  profit: 'Profit & Loss',
  settings: 'Settings',
};

const cards: { page: Exclude<ManagePage, 'home'>; icon: typeof Printer; description: string }[] = [
  { page: 'receipts', icon: Printer, description: 'Find and print LIC Pay-Out receipts' },
  { page: 'banking', icon: Landmark, description: 'Manage cash, bank, cards, and UPI ledgers' },
  { page: 'f2f', icon: ArrowLeftRight, description: 'Correct a transfer between family ledgers' },
  { page: 'p2p', icon: FileText, description: 'Move a LIC payment to the correct policy' },
  { page: 'expenses', icon: TrendingDown, description: 'Record and review indirect expenses' },
  { page: 'income', icon: TrendingUp, description: 'Record and review indirect income' },
  { page: 'profit', icon: BriefcaseBusiness, description: 'Review financial-year income and expenses' },
  { page: 'settings', icon: Settings, description: 'Advisor details and data backup' },
];

export function ManageTab({ customers, onCustomersChange, data, onDataChange, onToast, onPageChange, onExit, cloudSyncStatus, onForceCloudSync }: Props) {
  const [page, setPage] = useState<ManagePage>('home');
  const navigate = (next: Exclude<ManagePage, 'home'>) => {
    setPage(next);
    onPageChange(pageTitles[next], () => {
      setPage('home');
      onPageChange(null);
    });
  };
  const exit = () => {
    if (window.confirm('Close this active session? Your saved data will remain available when you reopen the app.')) onExit();
  };

  if (page === 'receipts') return <ReceiptsPage customers={customers} settings={data.settings} />;
  if (page === 'banking') return <BankingPage customers={customers} data={data} onDataChange={onDataChange} onToast={onToast} />;
  if (page === 'f2f') return <FamilyTransferPage customers={customers} onCustomersChange={onCustomersChange} onToast={onToast} />;
  if (page === 'p2p') return <PolicyTransferPage customers={customers} onCustomersChange={onCustomersChange} onToast={onToast} />;
  if (page === 'expenses' || page === 'income') return <IndirectEntriesPage type={page === 'income' ? 'income' : 'expense'} customers={customers} data={data} onCustomersChange={onCustomersChange} onDataChange={onDataChange} onToast={onToast} />;
  if (page === 'profit') return <ProfitLossPage customers={customers} entries={data.indirectEntries} />;
  if (page === 'settings') return <SettingsPage customers={customers} data={data} onDataChange={onDataChange} onCustomersChange={onCustomersChange} onToast={onToast} cloudSyncStatus={cloudSyncStatus} onForceCloudSync={onForceCloudSync} />;

  return <section className="space-y-5">
    <div><p className="text-xs font-black uppercase tracking-[0.18em] text-[#003399]">Business tools</p><h2 className="mt-1 text-2xl font-black text-slate-950">Manage</h2></div>
    <div className="grid gap-3 sm:grid-cols-2">
      {cards.map(({ page: destination, icon: Icon, description }) => <button key={destination} onClick={() => navigate(destination)} className="group flex min-h-24 items-center gap-4 rounded-2xl border-2 border-[#003399] bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:bg-blue-50 hover:shadow-md"><span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl border-2 border-[#FFD700] bg-[#003399] text-white"><Icon size={21} /></span><span className="min-w-0 flex-1"><span className="block text-sm font-black text-slate-950">{pageTitles[destination]}</span><span className="mt-1 block text-xs text-slate-500">{description}</span></span><span className="text-xl font-black text-slate-300 group-hover:text-[#003399]">›</span></button>)}
    </div>
    <button onClick={exit} className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl border-2 border-red-300 bg-red-50 px-5 text-sm font-black text-red-700 transition hover:bg-red-100"><LockKeyhole size={18} />Close / Exit App</button>
  </section>;
}

function PageHeading({ title, text }: { title: string; text?: string }) {
  return <div className="mb-5"><h2 className="text-2xl font-black text-slate-950">{title}</h2>{text && <p className="mt-1 text-sm text-slate-500">{text}</p>}</div>;
}

function ReceiptsPage({ customers, settings }: { customers: Customer[]; settings: AdvisorSettings }) {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<{ customer: Customer; transaction: Transaction } | null>(null);
  const records = useMemo(() => customers.flatMap((customer) => customer.transactions
    .filter((transaction) => transaction.type === 'payout' && !transaction.category)
    .map((transaction) => ({ customer, transaction })))
    .filter(({ customer, transaction }) => `${customer.name} ${customer.policies.find((policy) => policy.number === transaction.policyNumber)?.holderName ?? ''} ${transaction.policyNumber} ${transaction.date} ${transaction.transactionId ?? ''}`.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((first, second) => second.transaction.date.localeCompare(first.transaction.date)), [customers, query]);
  const selectedPolicy = selected ? selected.customer.policies.find((policy) => policy.number === selected.transaction.policyNumber) ?? {
    number: selected.transaction.policyNumber, plan: 'LIC Policy', mode: '', doc: '', premium: selected.transaction.premiumAmount ?? 0, nextDue: '',
  } : null;
  return <section>
    <PageHeading title="Receipt Printing" text="Recorded LIC Pay-Out transactions and their printable receipts." />
    <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search policy, policyholder, date, or transaction ID" className="mb-4 h-12 w-full rounded-xl border-2 border-[#003399] bg-white px-4 text-sm outline-none focus:ring-4 focus:ring-blue-100" />
    <div className="divide-y divide-slate-100 rounded-2xl border-2 border-[#003399] bg-white px-4">
      {records.map(({ customer, transaction }) => <article key={`${customer.id}-${transaction.id}`} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div><p className="text-sm font-black text-slate-900">Policy {transaction.policyNumber} · {customer.policies.find((policy) => policy.number === transaction.policyNumber)?.holderName || customer.name}</p><p className="mt-1 text-xs text-slate-500">{formatDate(transaction.date)} · Transaction ID: {transaction.transactionId || '—'}</p></div>
        <div className="flex items-center justify-between gap-4"><strong className="text-base font-black text-[#003399]">{formatCurrency(transaction.amount)}</strong><button onClick={() => setSelected({ customer, transaction })} className="rounded-xl border-2 border-[#FFD700] bg-[#003399] px-4 py-2.5 text-xs font-black text-white">View / Print Receipt</button></div>
      </article>)}
      {!records.length && <p className="py-10 text-center text-sm text-slate-500">No LIC Pay-Out receipts match this search.</p>}
    </div>
    {selected && selectedPolicy && <LICReceiptModal customer={selected.customer} policy={selectedPolicy} transaction={selected.transaction} onClose={() => setSelected(null)} settings={settings} />}
  </section>;
}

const accountKinds: { value: AccountKind; label: string }[] = [
  { value: 'bank', label: 'Bank Account' },
  { value: 'credit-card', label: 'Credit Card' },
  { value: 'debit-card', label: 'Debit Card' },
  { value: 'upi', label: 'UPI ID' },
];

type AccountDraft = { name: string; holderName: string; accountNumber: string; ifsc: string; bankName: string; branchName: string; upiId: string };
const emptyAccountDraft = (): AccountDraft => ({ name: '', holderName: '', accountNumber: '', ifsc: '', bankName: '', branchName: '', upiId: '' });

function BankingPage({ customers, data, onDataChange, onToast }: { customers: Customer[]; data: ManageData; onDataChange: Dispatch<SetStateAction<ManageData>>; onToast: (message: string) => void }) {
  const [accountId, setAccountId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [kind, setKind] = useState<AccountKind>('bank');
  const [draft, setDraft] = useState<AccountDraft>(emptyAccountDraft);
  const [addingLedgerEntry, setAddingLedgerEntry] = useState(false);
  const [entryDraft, setEntryDraft] = useState({ date: today(), direction: 'credit' as 'credit' | 'debit', amount: '', description: '' });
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
    const name = kind === 'bank' ? `${draft.bankName.trim() || 'Bank'} · ${draft.holderName.trim()}` : kind === 'upi' ? draft.upiId.trim() : draft.name.trim();
    if (!name || (kind === 'bank' && (!draft.holderName.trim() || !draft.accountNumber.trim() || !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(draft.ifsc.trim()) || !draft.bankName.trim() || !draft.branchName.trim())) || (kind === 'upi' && !draft.upiId.trim())) {
      setError('Complete the required account details, including a valid IFSC and bank / branch names.');
      return;
    }
    const nextAccount: FinancialAccount = {
      id: `account-${Date.now()}`, kind, name,
      holderName: draft.holderName.trim() || undefined,
      accountNumber: draft.accountNumber.trim() || undefined,
      ifsc: draft.ifsc.trim().toUpperCase() || undefined,
      bankName: draft.bankName.trim() || undefined,
      branchName: draft.branchName.trim() || undefined,
      upiId: kind === 'upi' ? draft.upiId.trim() : undefined,
    };
    onDataChange((current) => ({ ...current, accounts: [...current.accounts, nextAccount] }));
    setAdding(false);
    setDraft(emptyAccountDraft());
    setError('');
    onToast('Account added.');
  };
  const accountEntries = data.accountEntries.filter((entry) => entry.accountId === account?.id).sort((a, b) => a.date.localeCompare(b.date));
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
  let runningBalance = 0;
  const ledger = accountEntries.map((entry) => {
    runningBalance += entry.direction === 'credit' ? entry.amount : -entry.amount;
    return { entry, balance: runningBalance };
  }).reverse();
  const cashBalance = (id: string) => data.accountEntries.filter((entry) => entry.accountId === id).reduce((sum, entry) => sum + (entry.direction === 'credit' ? entry.amount : -entry.amount), 0);

  if (account) return <section>
    <button onClick={() => setAccountId(null)} className="mb-4 inline-flex items-center gap-2 text-sm font-black text-[#003399]"><ArrowLeftRight size={17} />All Accounts</button>
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3"><PageHeading title={`${account.name} Passbook`} text={`${account.kind === 'cash' ? 'Default cash ledger' : account.kind.replace('-', ' ')} · running balance ${formatCurrency(cashBalance(account.id))}`} /><button onClick={() => { setAddingLedgerEntry((current) => !current); setError(''); }} className="inline-flex h-10 items-center gap-2 rounded-xl border-2 border-[#FFD700] bg-[#003399] px-4 text-xs font-black text-white"><Plus size={15} />Add Ledger Entry</button></div>
    {account.kind !== 'cash' && <p className="mb-4 rounded-xl bg-amber-50 p-3 text-xs text-amber-900">{account.bankName ? `${account.bankName} · ${account.branchName || ''}` : account.upiId || (account.accountNumber ? `Account ending ${account.accountNumber.slice(-4)}` : '')}</p>}
    {addingLedgerEntry && <form onSubmit={saveLedgerEntry} className="mb-4 grid gap-3 rounded-2xl border-2 border-[#003399] bg-white p-4 sm:grid-cols-2"><label className="text-xs font-bold text-slate-600">Date<input type="date" required value={entryDraft.date} onChange={(event) => setEntryDraft((current) => ({ ...current, date: event.target.value }))} className="field mt-2" /></label><label className="text-xs font-bold text-slate-600">Direction<select value={entryDraft.direction} onChange={(event) => setEntryDraft((current) => ({ ...current, direction: event.target.value as 'credit' | 'debit' }))} className="field mt-2"><option value="credit">Credit / Incoming</option><option value="debit">Debit / Outgoing</option></select></label><label className="text-xs font-bold text-slate-600">Amount (₹)<input type="text" inputMode="decimal" required value={entryDraft.amount} onChange={(event) => setEntryDraft((current) => ({ ...current, amount: event.target.value }))} onBlur={(event) => { const amount = formatAmountInput(event.currentTarget.value); setEntryDraft((current) => ({ ...current, amount })); }} onKeyDown={(event) => formatAmountOnEnter(event, (amount) => setEntryDraft((current) => ({ ...current, amount })))} className="field mt-2" /></label><label className="text-xs font-bold text-slate-600">Description<input required value={entryDraft.description} onChange={(event) => setEntryDraft((current) => ({ ...current, description: event.target.value }))} className="field mt-2" /></label>{error && <p role="alert" className="text-sm font-bold text-red-600 sm:col-span-2">{error}</p>}<button type="submit" className="h-10 rounded-xl bg-[#003399] text-sm font-black text-white sm:col-span-2">Save Ledger Entry</button></form>}
    <div className="overflow-hidden rounded-2xl border-2 border-[#003399] bg-white">
      <div className="grid grid-cols-[1fr_80px_80px_100px] gap-2 bg-blue-50 px-3 py-3 text-[10px] font-black uppercase text-[#003399] sm:grid-cols-[1fr_120px_120px_130px]"><span>Date / Description</span><span className="text-right">Credit</span><span className="text-right">Debit</span><span className="text-right">Balance</span></div>
      {ledger.map(({ entry, balance }) => <div key={entry.id} className="grid grid-cols-[1fr_80px_80px_100px] gap-2 border-t border-slate-100 px-3 py-3 text-xs sm:grid-cols-[1fr_120px_120px_130px]"><span>{formatDate(entry.date)}<span className="mt-1 block text-slate-500">{entry.description}</span></span><span className="text-right font-bold text-emerald-700">{entry.direction === 'credit' ? formatCurrency(entry.amount) : '—'}</span><span className="text-right font-bold text-red-600">{entry.direction === 'debit' ? formatCurrency(entry.amount) : '—'}</span><span className="text-right font-black">{formatCurrency(balance)}</span></div>)}
      {!ledger.length && <p className="py-10 text-center text-sm text-slate-500">No account entries yet.</p>}
    </div>
  </section>;

  return <section>
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3"><PageHeading title="Banking & Accounts" text="Cash, bank, cards, and UPI accounts with passbook ledgers." /><button onClick={() => { setAdding(true); setError(''); }} className="inline-flex h-11 items-center gap-2 rounded-xl border-2 border-[#FFD700] bg-[#003399] px-4 text-sm font-black text-white"><Plus size={17} />Add Account</button></div>
    <div className="grid gap-3 sm:grid-cols-2">
      {data.accounts.map((item) => <button key={item.id} onClick={() => setAccountId(item.id)} className="rounded-2xl border-2 border-[#003399] bg-white p-4 text-left transition hover:bg-blue-50"><span className="flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-xl bg-blue-50 text-[#003399]">{item.kind === 'cash' ? <Banknote /> : item.kind === 'bank' ? <Landmark /> : item.kind === 'upi' ? <Wallet /> : <CreditCard />}</span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-black">{item.name}</span><span className="block text-xs capitalize text-slate-500">{item.kind.replace('-', ' ')}</span></span><strong className="text-sm font-black text-[#003399]">{formatCurrency(cashBalance(item.id))}</strong></span></button>)}
    </div>
    {adding && <div className="fixed inset-0 z-40 grid place-items-center bg-slate-950/50 p-4"><form onSubmit={saveAccount} className="max-h-[90vh] w-full max-w-xl space-y-4 overflow-auto rounded-2xl bg-white p-5 shadow-2xl">
      <div className="flex items-center justify-between"><h3 className="text-lg font-black">Add Account</h3><button type="button" onClick={() => setAdding(false)} className="text-sm font-bold text-slate-500">Cancel</button></div>
      <label className="block text-xs font-bold text-slate-600">Account type<select value={kind} onChange={(event) => { setKind(event.target.value as AccountKind); setDraft(emptyAccountDraft()); setError(''); }} className="mt-2 h-11 w-full rounded-xl border border-slate-200 px-3 text-sm">{accountKinds.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
      {kind === 'bank' ? <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs font-bold text-slate-600 sm:col-span-2">Account Holder Name<input required value={draft.holderName} onChange={(event) => setDraft((current) => ({ ...current, holderName: event.target.value }))} className="field mt-2" /></label>
        <label className="text-xs font-bold text-slate-600 sm:col-span-2">Account Number<input required inputMode="numeric" value={draft.accountNumber} onChange={(event) => setDraft((current) => ({ ...current, accountNumber: event.target.value.replace(/\s/g, '') }))} className="field mt-2" /></label>
        <label className="text-xs font-bold text-slate-600">IFSC Code<input required value={draft.ifsc} onChange={(event) => setDraft((current) => ({ ...current, ifsc: event.target.value.toUpperCase() }))} onBlur={() => { if (draft.ifsc.trim()) void lookupIfsc(); }} className="field mt-2 uppercase" /></label>
        <button type="button" onClick={() => void lookupIfsc()} className="mt-5 h-11 rounded-xl border-2 border-[#003399] text-xs font-black text-[#003399]">Lookup IFSC</button>
        <label className="text-xs font-bold text-slate-600">Bank Name<input value={draft.bankName} onChange={(event) => setDraft((current) => ({ ...current, bankName: event.target.value }))} className="field mt-2" /></label>
        <label className="text-xs font-bold text-slate-600">Area Branch Name / City<input value={draft.branchName} onChange={(event) => setDraft((current) => ({ ...current, branchName: event.target.value }))} className="field mt-2" /></label>
      </div> : kind === 'upi' ? <label className="block text-xs font-bold text-slate-600">UPI ID<input required value={draft.upiId} onChange={(event) => setDraft((current) => ({ ...current, upiId: event.target.value }))} placeholder="name@bank" className="field mt-2" /></label> : <div className="grid gap-3 sm:grid-cols-2"><label className="text-xs font-bold text-slate-600">Card name / label<input required value={draft.name} onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))} className="field mt-2" /></label><label className="text-xs font-bold text-slate-600">Cardholder name<input value={draft.holderName} onChange={(event) => setDraft((current) => ({ ...current, holderName: event.target.value }))} className="field mt-2" /></label><label className="text-xs font-bold text-slate-600 sm:col-span-2">Last four digits (optional)<input inputMode="numeric" maxLength={4} value={draft.accountNumber} onChange={(event) => setDraft((current) => ({ ...current, accountNumber: event.target.value.replace(/\D/g, '').slice(0, 4) }))} className="field mt-2" /></label></div>}
      {lookupStatus && <p className="text-xs font-semibold text-slate-600">{lookupStatus}</p>}{error && <p role="alert" className="text-sm font-bold text-red-600">{error}</p>}
      <button type="submit" className="h-11 w-full rounded-xl border-2 border-[#FFD700] bg-[#003399] text-sm font-black text-white">Save Account</button>
    </form></div>}
    <p className="mt-5 text-xs text-slate-500">{customers.length} family accounts available for financial tagging.</p>
  </section>;
}

function FamilyTransferPage({ customers, onCustomersChange, onToast }: { customers: Customer[]; onCustomersChange: Dispatch<SetStateAction<Customer[]>>; onToast: (message: string) => void }) {
  const [fromId, setFromId] = useState('');
  const [toId, setToId] = useState('');
  const [date, setDate] = useState(today);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = Number(amount);
    if (!fromId || !toId || fromId === toId || !Number.isFinite(value) || value <= 0) { setError('Choose two different family accounts and enter a positive amount.'); return; }
    const from = customers.find((customer) => customer.id === fromId);
    const to = customers.find((customer) => customer.id === toId);
    if (!from || !to) { setError('The selected family account no longer exists.'); return; }
    const timestamp = new Date().toISOString();
    const baseId = `f2f-${Date.now()}`;
    const fromTransaction: Transaction = { id: `${baseId}-out`, type: 'payout', amount: value, date, remarks: `F2F transfer to ${to.name}${note.trim() ? ` · ${note.trim()}` : ''}`, policyNumber: '', paymentMethod: 'Family transfer', category: 'family-transfer-out', createdAt: timestamp };
    const toTransaction: Transaction = { id: `${baseId}-in`, type: 'payin', amount: value, date, remarks: `F2F transfer from ${from.name}${note.trim() ? ` · ${note.trim()}` : ''}`, policyNumber: '', paymentMethod: 'Family transfer', category: 'family-transfer-in', createdAt: timestamp };
    onCustomersChange((current) => current.map((customer) => customer.id === fromId ? { ...customer, transactions: [...customer.transactions, fromTransaction] } : customer.id === toId ? { ...customer, transactions: [...customer.transactions, toTransaction] } : customer));
    setAmount('');
    setNote('');
    setError('');
    onToast('Family transfer recorded in both ledgers.');
  };
  return <section><PageHeading title="F2F Transfer" text="Move a mistakenly recorded amount between family account ledgers." />
    <form onSubmit={save} className="max-w-2xl space-y-4 rounded-2xl border-2 border-[#003399] bg-white p-5">
      <label className="block text-xs font-bold text-slate-600">From Family<select required value={fromId} onChange={(event) => setFromId(event.target.value)} className="field mt-2"><option value="">Select source family</option>{customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.name}</option>)}</select></label>
      <label className="block text-xs font-bold text-slate-600">To Family<select required value={toId} onChange={(event) => setToId(event.target.value)} className="field mt-2"><option value="">Select destination family</option>{customers.filter((customer) => customer.id !== fromId).map((customer) => <option key={customer.id} value={customer.id}>{customer.name}</option>)}</select></label>
      <div className="grid gap-4 sm:grid-cols-2"><label className="text-xs font-bold text-slate-600">Date<input required type="date" value={date} onChange={(event) => setDate(event.target.value)} className="field mt-2" /></label><label className="text-xs font-bold text-slate-600">Amount (₹)<input required type="text" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} onBlur={(event) => setAmount(formatAmountInput(event.currentTarget.value))} onKeyDown={(event) => formatAmountOnEnter(event, setAmount)} className="field mt-2" /></label></div>
      <label className="block text-xs font-bold text-slate-600">Note (optional)<input value={note} onChange={(event) => setNote(event.target.value)} className="field mt-2" /></label>
      {error && <p role="alert" className="text-sm font-bold text-red-600">{error}</p>}<button type="submit" className="h-12 w-full rounded-xl border-2 border-[#FFD700] bg-[#003399] text-sm font-black text-white">Transfer Between Families</button>
    </form>
  </section>;
}

type PolicyChoice = { customer: Customer; policy: Policy };
const policyKey = (choice: PolicyChoice) => `${choice.customer.id}::${choice.policy.number}`;
const policyLabel = (choice: PolicyChoice) => `${choice.customer.name} · ${choice.policy.number} · ${choice.policy.holderName || choice.customer.name}`;

function PolicyTransferPage({ customers, onCustomersChange, onToast }: { customers: Customer[]; onCustomersChange: Dispatch<SetStateAction<Customer[]>>; onToast: (message: string) => void }) {
  const choices = customers.flatMap((customer) => customer.policies.map((policy) => ({ customer, policy })));
  const [fromKey, setFromKey] = useState('');
  const [toKey, setToKey] = useState('');
  const [transactionId, setTransactionId] = useState('');
  const [error, setError] = useState('');
  const from = choices.find((choice) => policyKey(choice) === fromKey);
  const to = choices.find((choice) => policyKey(choice) === toKey);
  const payments = from?.customer.transactions.filter((transaction) => transaction.type === 'payout' && !transaction.category && transaction.policyNumber === from.policy.number) ?? [];
  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const payment = payments.find((transaction) => transaction.id === transactionId);
    if (!from || !to || fromKey === toKey || !payment) { setError('Choose different source and destination policies and a recorded LIC Pay-Out.'); return; }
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
      remarks: `${payment.remarks} · P2P transfer from Policy ${from.policy.number}`,
      dueFrom: previousTargetDate,
      dueTo: advancePolicyDueDate(previousTargetDate, to.policy.mode, installmentCount - 1),
      updatedFup: updatedTargetDate,
    };
    onCustomersChange((current) => current.map((customer) => {
      const policies = customer.policies.map((policy) => {
        if (customer.id === from.customer.id && policy.number === from.policy.number) return { ...policy, nextDue: revertedSourceDate };
        if (customer.id === to.customer.id && policy.number === to.policy.number) return { ...policy, nextDue: updatedTargetDate };
        return policy;
      });
      if (from.customer.id === to.customer.id && customer.id === from.customer.id) {
        return { ...customer, policies, transactions: customer.transactions.map((transaction) => transaction.id === payment.id ? movedTransaction : transaction) };
      }
      if (customer.id === from.customer.id) return { ...customer, policies, transactions: customer.transactions.filter((transaction) => transaction.id !== payment.id) };
      if (customer.id === to.customer.id) return { ...customer, policies, transactions: [...customer.transactions, movedTransaction] };
      return customer;
    }));
    setTransactionId('');
    setError('');
    onToast(`Payment moved to policy ${to.policy.number}; both FUP dates were updated.`);
  };
  return <section><PageHeading title="P2P Transfer" text="Move a mistakenly recorded LIC payment to another policy and adjust both FUP dates." />
    <form onSubmit={save} className="max-w-2xl space-y-4 rounded-2xl border-2 border-[#003399] bg-white p-5">
      <label className="block text-xs font-bold text-slate-600">From Policy<select required value={fromKey} onChange={(event) => { setFromKey(event.target.value); setTransactionId(''); }} className="field mt-2"><option value="">Select source policy</option>{choices.map((choice) => <option key={policyKey(choice)} value={policyKey(choice)}>{policyLabel(choice)}</option>)}</select></label>
      <label className="block text-xs font-bold text-slate-600">LIC Pay-Out to move<select required value={transactionId} onChange={(event) => setTransactionId(event.target.value)} className="field mt-2"><option value="">Select recorded payment</option>{payments.map((payment) => <option key={payment.id} value={payment.id}>{formatDate(payment.date)} · {formatCurrency(payment.amount)} · {payment.transactionId || payment.id}</option>)}</select></label>
      <label className="block text-xs font-bold text-slate-600">To Policy<select required value={toKey} onChange={(event) => setToKey(event.target.value)} className="field mt-2"><option value="">Select destination policy</option>{choices.filter((choice) => policyKey(choice) !== fromKey).map((choice) => <option key={policyKey(choice)} value={policyKey(choice)}>{policyLabel(choice)}</option>)}</select></label>
      {error && <p role="alert" className="text-sm font-bold text-red-600">{error}</p>}<button type="submit" className="h-12 w-full rounded-xl border-2 border-[#FFD700] bg-[#003399] text-sm font-black text-white">Transfer Payment &amp; Update FUP</button>
    </form>
  </section>;
}

function IndirectEntriesPage({ type, customers, data, onCustomersChange, onDataChange, onToast }: { type: 'income' | 'expense'; customers: Customer[]; data: ManageData; onCustomersChange: Dispatch<SetStateAction<Customer[]>>; onDataChange: Dispatch<SetStateAction<ManageData>>; onToast: (message: string) => void }) {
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
  const entries = data.indirectEntries.filter((entry) => entry.type === type).sort((a, b) => b.date.localeCompare(a.date));
  const selectedFamily = customers.find((customer) => customer.id === familyId);
  const policies = customers.flatMap((customer) => customer.policies.map((policy) => ({ customer, policy })));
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
    const entry: IndirectEntry = {
      id: `indirect-${Date.now()}`,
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
    };
    onDataChange((current) => ({
      ...current,
      indirectEntries: [...current.indirectEntries, entry],
      accountEntries: [...current.accountEntries, { id: `account-entry-${entry.id}`, accountId: account.id, date, direction: isIncome ? 'credit' : 'debit', amount: value, description: `${isIncome ? 'Indirect income' : 'Indirect expense'} · ${source}${targetPolicy ? ` · Policy ${targetPolicy.number}` : targetCustomer ? ` · ${targetCustomer.name}` : ''}` }],
    }));
    if (targetCustomer) onCustomersChange((current) => current.map((customer) => customer.id === targetCustomer.id ? { ...customer, indirectEntries: [...(customer.indirectEntries ?? []), entry] } : customer));
    setAmount('');
    setNote('');
    setError('');
    onToast(`${isIncome ? 'Income' : 'Expense'} saved${targetCustomer ? ' and synced to the tagged account' : ''}.`);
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
  return <section>
    <PageHeading title={isIncome ? 'Indirect Income' : 'Indirect Expenses'} text={`Record and review ${isIncome ? 'income' : 'expenses'} with optional family or policy tagging.`} />
    <form onSubmit={save} className="manage-print-hide mb-6 grid gap-4 rounded-2xl border-2 border-[#003399] bg-white p-5 sm:grid-cols-2">
      <label className="text-xs font-bold text-slate-600">Date<input required type="date" value={date} onChange={(event) => setDate(event.target.value)} className="field mt-2" /></label>
      <label className="text-xs font-bold text-slate-600">Amount (₹)<input required type="text" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} onBlur={(event) => setAmount(formatAmountInput(event.currentTarget.value))} onKeyDown={(event) => formatAmountOnEnter(event, setAmount)} className="field mt-2" /></label>
      <div className="text-xs font-bold text-slate-600">Source / Category<div className="mt-2 flex gap-2"><select value={source} onChange={(event) => { if (event.target.value === '__new') { setAddingCategory(true); return; } setSource(event.target.value); }} className="field flex-1">{categories.map((category) => <option key={category}>{category}</option>)}<option value="__new">+ Add New Source/Category</option></select></div>{addingCategory && <div className="mt-2 flex gap-2"><input autoFocus value={customSource} onChange={(event) => setCustomSource(event.target.value)} placeholder="New category" className="field min-w-0 flex-1" /><button type="button" onClick={addCategory} className="rounded-lg bg-[#003399] px-3 text-xs font-black text-white">Add</button></div>}</div>
      <label className="text-xs font-bold text-slate-600">Payment Account<select value={accountId} onChange={(event) => setAccountId(event.target.value)} className="field mt-2">{data.accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></label>
      <label className="text-xs font-bold text-slate-600">Tag Account<select value={tagType} onChange={(event) => { setTagType(event.target.value as typeof tagType); setFamilyId(''); setPolicyNumber(''); }} className="field mt-2"><option value="none">None</option><option value="family">Family Account</option><option value="policy">Policy Account</option></select></label>
      {tagType !== 'none' && <label className="text-xs font-bold text-slate-600">{tagType === 'policy' ? 'Family / Policyholder' : 'Family Account'}<select required value={familyId} onChange={(event) => { setFamilyId(event.target.value); setPolicyNumber(''); }} className="field mt-2"><option value="">Select family</option>{customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.name}</option>)}</select></label>}
      {tagType === 'policy' && <label className="text-xs font-bold text-slate-600">Policy Account<select required value={policyNumber} onChange={(event) => setPolicyNumber(event.target.value)} className="field mt-2"><option value="">Select policy</option>{selectedFamily?.policies.map((policy) => <option key={policy.number} value={policy.number}>{policy.number} · {policy.holderName || selectedFamily.name}</option>)}</select></label>}
      <label className="text-xs font-bold text-slate-600 sm:col-span-2">Note (optional)<input value={note} onChange={(event) => setNote(event.target.value)} className="field mt-2" /></label>
      {error && <p role="alert" className="text-sm font-bold text-red-600 sm:col-span-2">{error}</p>}
      <button type="submit" className="h-12 rounded-xl border-2 border-[#FFD700] bg-[#003399] text-sm font-black text-white sm:col-span-2">Save {isIncome ? 'Income' : 'Expense'}</button>
    </form>
    <div className="mb-3 flex items-center justify-between"><h3 className="text-lg font-black">{isIncome ? 'Income' : 'Expense'} Statement</h3><button onClick={() => window.print()} className="manage-print-hide inline-flex items-center gap-2 rounded-xl border-2 border-[#003399] px-4 py-2 text-xs font-black text-[#003399]"><Printer size={15} />Print Statement</button></div>
    <div className="overflow-hidden rounded-2xl border-2 border-[#003399] bg-white">
      <div className="grid grid-cols-[1fr_1fr_90px] gap-2 bg-blue-50 px-3 py-3 text-[10px] font-black uppercase text-[#003399] sm:grid-cols-[120px_1fr_1fr_1fr_120px]"><span>Date</span><span>Source / Category</span><span className="hidden sm:block">Account used</span><span className="hidden sm:block">Tagged</span><span className="text-right">Amount (₹)</span></div>
      {entries.map((entry) => <div key={entry.id} className="grid grid-cols-[1fr_1fr_90px] gap-2 border-t border-slate-100 px-3 py-3 text-xs sm:grid-cols-[120px_1fr_1fr_1fr_120px]"><span>{formatDate(entry.date)}</span><span>{entry.source}<span className="mt-1 block text-[10px] text-slate-500 sm:hidden">{entry.accountName} · {tagName(entry)}</span></span><span className="hidden sm:block">{entry.accountName}</span><span className="hidden sm:block">{tagName(entry)}</span><strong className="text-right text-[#003399]">{formatCurrency(entry.amount)}</strong></div>)}
      {!entries.length && <p className="py-8 text-center text-sm text-slate-500">No entries recorded yet.</p>}
    </div>
  </section>;
}

function ProfitLossPage({ customers, entries }: { customers: Customer[]; entries: IndirectEntry[] }) {
  const current = new Date();
  const fyStart = current.getMonth() >= 3 ? current.getFullYear() : current.getFullYear() - 1;
  const [financialYear, setFinancialYear] = useState(String(Math.max(2022, fyStart)));
  const selectedStart = Number(financialYear);
  const [from, setFrom] = useState(`${financialYear}-04-01`);
  const [to, setTo] = useState(`${selectedStart + 1}-03-31`);
  const years = Array.from({ length: Math.max(5, fyStart - 2022 + 2) }, (_, index) => 2022 + index);
  const filtered = entries.filter((entry) => entry.date >= from && entry.date <= to);
  const income = filtered.filter((entry) => entry.type === 'income').reduce((sum, entry) => sum + entry.amount, 0);
  const expenses = filtered.filter((entry) => entry.type === 'expense').reduce((sum, entry) => sum + entry.amount, 0);
  const byPolicy = new Map<string, { income: number; expense: number }>();
  const byFamily = new Map<string, { income: number; expense: number }>();
  filtered.forEach((entry) => {
    const value = entry.type === 'income' ? entry.amount : -entry.amount;
    if (entry.tagType === 'policy') {
      const key = entry.policyNumber || 'Unspecified policy';
      const currentValue = byPolicy.get(key) ?? { income: 0, expense: 0 };
      if (entry.type === 'income') currentValue.income += value; else currentValue.expense += Math.abs(value);
      byPolicy.set(key, currentValue);
    }
    if (entry.familyId) {
      const familyName = customers.find((customer) => customer.id === entry.familyId)?.name || 'Family account';
      const currentValue = byFamily.get(familyName) ?? { income: 0, expense: 0 };
      if (entry.type === 'income') currentValue.income += value; else currentValue.expense += Math.abs(value);
      byFamily.set(familyName, currentValue);
    }
  });
  const changeYear = (value: string) => {
    setFinancialYear(value);
    setFrom(`${value}-04-01`);
    setTo(`${Number(value) + 1}-03-31`);
  };
  const breakdown = (title: string, values: Map<string, { income: number; expense: number }>) => <div className="overflow-hidden rounded-2xl border-2 border-[#003399] bg-white"><h3 className="bg-blue-50 px-4 py-3 text-sm font-black text-[#003399]">{title}</h3><div className="grid grid-cols-[1fr_100px_100px_100px] gap-2 bg-slate-50 px-3 py-2 text-[10px] font-black uppercase text-slate-500"><span>Account</span><span className="text-right">Income</span><span className="text-right">Expense</span><span className="text-right">Net</span></div>{[...values].map(([label, total]) => <div key={label} className="grid grid-cols-[1fr_100px_100px_100px] gap-2 border-t border-slate-100 px-3 py-3 text-xs"><span className="font-bold">{label}</span><span className="text-right text-emerald-700">{formatCurrency(total.income)}</span><span className="text-right text-red-600">{formatCurrency(total.expense)}</span><strong className="text-right">{formatCurrency(total.income - total.expense)}</strong></div>)}{!values.size && <p className="p-4 text-xs text-slate-500">No tagged entries in this range.</p>}</div>;
  return <section>
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3"><PageHeading title="Profit & Loss" text="Indirect income and expense summaries by date, policy, and family." /><button onClick={() => window.print()} className="manage-print-hide inline-flex h-10 items-center gap-2 rounded-xl border-2 border-[#003399] px-4 text-xs font-black text-[#003399]"><Printer size={15} />Print P&amp;L</button></div>
    <div className="manage-print-hide mb-5 grid gap-3 rounded-2xl border-2 border-[#003399] bg-white p-4 sm:grid-cols-3">
      <label className="text-xs font-bold text-slate-600">Financial Year<select value={financialYear} onChange={(event) => changeYear(event.target.value)} className="field mt-2">{years.map((year) => <option key={year} value={year}>FY {year}-{String(year + 1).slice(-2)}</option>)}</select></label>
      <label className="text-xs font-bold text-slate-600">From Date<input type="date" value={from} onChange={(event) => setFrom(event.target.value)} className="field mt-2" /></label>
      <label className="text-xs font-bold text-slate-600">To Date<input type="date" value={to} onChange={(event) => setTo(event.target.value)} className="field mt-2" /></label>
    </div>
    <div className="mb-5 grid gap-3 sm:grid-cols-3"><SummaryCard title="Total Indirect Income" value={income} icon={<TrendingUp size={18} />} color="text-emerald-700" /><SummaryCard title="Total Indirect Expenses" value={expenses} icon={<TrendingDown size={18} />} color="text-red-600" /><SummaryCard title="Net Profit / Loss" value={income - expenses} icon={<BriefcaseBusiness size={18} />} color={income >= expenses ? 'text-emerald-700' : 'text-red-600'} /></div>
    <div className="grid gap-4">{breakdown('Policy-Wise P&L', byPolicy)}{breakdown('Party / Family-Wise P&L', byFamily)}</div>
  </section>;
}

function SummaryCard({ title, value, icon, color }: { title: string; value: number; icon: ReactNode; color: string }) {
  return <div className="rounded-2xl border-2 border-[#003399] bg-white p-4"><div className="flex items-center justify-between text-xs font-bold text-slate-500">{title}<span className={color}>{icon}</span></div><p className={`mt-2 text-xl font-black ${color}`}>{formatCurrency(value)}</p></div>;
}

function SettingsPage({ customers, data, onDataChange, onCustomersChange, onToast, cloudSyncStatus, onForceCloudSync }: { customers: Customer[]; data: ManageData; onDataChange: Dispatch<SetStateAction<ManageData>>; onCustomersChange: Dispatch<SetStateAction<Customer[]>>; onToast: (message: string) => void; cloudSyncStatus: 'syncing' | 'synced' | 'offline'; onForceCloudSync: () => Promise<void> }) {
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
  </section>;
}

export function ReopenAppScreen({ onReopen }: { onReopen: () => void }) {
  return <main className="grid min-h-screen place-items-center bg-[#003399] p-6 text-white"><section className="w-full max-w-md rounded-3xl border-2 border-[#FFD700] bg-white p-8 text-center text-slate-900 shadow-2xl"><span className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-blue-50 text-[#003399]"><LockKeyhole size={30} /></span><h1 className="mt-5 text-2xl font-black">App Session Closed</h1><p className="mt-2 text-sm text-slate-500">Your data remains saved on this device.</p><button onClick={onReopen} className="mt-6 inline-flex h-12 items-center justify-center gap-2 rounded-xl border-2 border-[#FFD700] bg-[#003399] px-6 text-sm font-black text-white"><Plus size={17} />Re-open App</button></section></main>;
}
