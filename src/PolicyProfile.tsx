import { useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { ArrowUpFromLine, CalendarDays, ChevronDown, ChevronUp, Pencil, ReceiptText, Save, Trash2 } from 'lucide-react';
import { addMonthsPreservingDay, advancePolicyDueDate, calculatePolicyDates, type AdvisorSettings, type Customer, type Policy, type Transaction, type TransactionType } from '@/appTypes';
import { LICReceiptModal } from '@/LICReceiptModal';
import { formatAmountInput, formatCurrency } from '@/lib/money';

export type PolicyPageChange = (title: string | null, onBack?: () => void) => void;
export type PolicyFamilyFields = { customerId: string; name: string; phone: string; address: string; pinCode: string; email: string };

type PolicyFormProps = {
  customers: Customer[];
  policy?: Policy;
  family?: Customer;
  directEntry?: boolean;
  onCancel: () => void;
  onSave: (policy: Policy, family: PolicyFamilyFields) => void;
};

const modes = ['Monthly', 'Quarterly', 'Half-yearly', 'Yearly'];
const modeCodes: Record<string, string> = { Monthly: 'MLY', Quarterly: 'QLY', 'Half-yearly': 'HLY', Yearly: 'YLY' };
const currency = formatCurrency;
const displayDate = (value?: string) => value && /^\d{4}-\d{2}-\d{2}$/.test(value)
  ? new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(`${value}T00:00:00`))
  : '—';
const isoToDob = (value?: string) => value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value.slice(8, 10)}/${value.slice(5, 7)}/${value.slice(0, 4)}` : '';

function dobInput(value: string) {
  const digits = value.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

function parseDob(value: string) {
  const match = value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!match) return '';
  const [, dayText, monthText, yearText] = match;
  const day = Number(dayText);
  const month = Number(monthText);
  const year = Number(yearText);
  const date = new Date(year, month - 1, day);
  if (year < 1960 || year > new Date().getFullYear() || date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return '';
  return `${yearText}-${monthText}-${dayText}`;
}

function policyStatusDate(policy: Policy) {
  return policy.nextDue || policy.lpd || policy.doc;
}

function isLapsed(policy: Policy) {
  const due = policyStatusDate(policy);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) return false;
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return today > addMonthsPreservingDay(due, 6);
}

function initialValues(policy?: Policy) {
  const doc = policy?.doc || '';
  const term = policy?.term ?? 25;
  const ppt = policy?.ppt ?? 25;
  const mode = policy?.mode || 'Yearly';
  return {
    number: policy?.number || '',
    holderName: policy?.holderName || '',
    planNumber: policy?.planNumber || policy?.plan.match(/\d{3,}/)?.[0] || '',
    term: String(term),
    ppt: String(ppt),
    doc,
    nextDue: policy?.nextDue || policy?.lpd || '',
    maturity: policy?.dom || '',
    mode,
    premium: policy ? formatAmountInput(String(policy.premium)) : '',
    sumAssured: policy?.sumAssured ? formatAmountInput(String(policy.sumAssured)) : '',
    servicingBranchCode: policy?.servicingBranchCode || '',
    dob: isoToDob(policy?.dob),
    mobile: policy?.mobile || '',
    address: policy?.address || '',
    email: policy?.email || '',
    customDate: policy?.customDate || '',
  };
}

export function PolicyFormPage({ customers, policy, family, directEntry = false, onCancel, onSave }: PolicyFormProps) {
  const [values, setValues] = useState(() => {
    const initial = initialValues(policy);
    return directEntry && !initial.servicingBranchCode ? { ...initial, servicingBranchCode: '172' } : initial;
  });
  const [familyId, setFamilyId] = useState(family?.id || '');
  const [familyName, setFamilyName] = useState(family?.name || '');
  const [familyPhone, setFamilyPhone] = useState(family?.phone || '');
  const [familyAddress, setFamilyAddress] = useState(family?.address || '');
  const [familyPinCode, setFamilyPinCode] = useState(family?.pinCode || '');
  const [familyEmail, setFamilyEmail] = useState(family?.email || '');
  const [formError, setFormError] = useState('');
  const currentYear = new Date().getFullYear();
  const commitAmount = (key: 'premium' | 'sumAssured', value: string) => update(key, formatAmountInput(value));
  const formatOnEnter = (key: 'premium' | 'sumAssured') => (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return;
    commitAmount(key, event.currentTarget.value);
    event.currentTarget.blur();
  };
  const update = (key: keyof ReturnType<typeof initialValues>, value: string) => setValues((current) => {
    const next = { ...current, [key]: value };
    if (key === 'doc' || key === 'term' || key === 'ppt' || key === 'mode') {
      const dates = calculatePolicyDates(next.doc, Number(next.term) || 0, Number(next.ppt) || 0, next.mode);
      next.nextDue = dates.lpd;
      next.maturity = dates.dom;
    }
    return next;
  });

  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!values.number.trim() || !values.holderName.trim()) {
      setFormError('Policy number and policyholder name are required.');
      return;
    }
    if (values.dob && !parseDob(values.dob)) {
      setFormError('Enter a valid DOB in DD/MM/YYYY format.');
      return;
    }
    const premium = Number(values.premium || 0);
    const sumAssured = values.sumAssured ? Number(values.sumAssured) : undefined;
    if (!Number.isFinite(premium) || premium < 0 || (sumAssured !== undefined && (!Number.isFinite(sumAssured) || sumAssured < 0))) {
      setFormError('Premium and sum assured must be non-negative amounts.');
      return;
    }
    setFormError('');
    const term = Number(values.term) || 0;
    const ppt = Number(values.ppt) || 0;
    const policyRecord: Policy = {
      ...(policy ?? { number: '', plan: 'LIC Policy', mode: 'Yearly', doc: '', premium: 0, nextDue: '' }),
      number: values.number.trim(),
      holderName: values.holderName.trim(),
      planNumber: values.planNumber.trim(),
      plan: values.planNumber.trim() ? `Plan ${values.planNumber.trim()}` : (policy?.plan || 'LIC Policy'),
      mode: values.mode,
      doc: values.doc,
      premium,
      nextDue: values.nextDue,
      term,
      ppt,
      dom: values.maturity,
      lpd: values.nextDue,
      totalInstallments: Math.max(0, ppt * ({ Monthly: 12, Quarterly: 4, 'Half-yearly': 2, Yearly: 1 }[values.mode] || 1)),
      sumAssured,
      servicingBranchCode: values.servicingBranchCode.trim(),
      dob: values.dob ? parseDob(values.dob) : '',
      mobile: values.mobile.trim(),
      address: values.address.trim(),
      email: values.email.trim(),
      customDate: values.customDate,
    };
    onSave(policyRecord, { customerId: familyId, name: familyName.trim(), phone: familyPhone.trim(), address: familyAddress.trim(), pinCode: familyPinCode.trim(), email: familyEmail.trim() });
  };

  const selectFamily = (id: string) => {
    setFamilyId(id);
    const selected = customers.find((item) => item.id === id);
    if (!selected) return;
    setFamilyName(selected.name);
    setFamilyPhone(selected.phone);
    setFamilyAddress(selected.address || '');
    setFamilyPinCode(selected.pinCode || '');
    setFamilyEmail(selected.email || '');
    setValues((current) => ({ ...current, holderName: current.holderName || selected.name, mobile: current.mobile || selected.phone, address: current.address || selected.address || '', email: current.email || selected.email || '' }));
  };

  return <section className="mx-auto max-w-4xl">
    <div className="mb-5 rounded-3xl border-2 border-[#003399] bg-white p-5 shadow-sm sm:p-7">
      <p className="text-xs font-black uppercase tracking-[0.18em] text-[#003399]">{policy ? 'Update policy details' : 'Create a policy record'}</p>
      <h2 className="mt-1 text-xl font-black text-slate-950">{policy ? 'Edit Policy' : 'Add New Policy'}</h2>
      <form onSubmit={save} className="mt-5 space-y-6">
        {!family && !directEntry && <section className="grid gap-4 rounded-2xl bg-blue-50 p-4 sm:grid-cols-2">
          <label className="block text-xs font-bold text-slate-600 sm:col-span-2">Family account<select value={familyId} onChange={(event) => selectFamily(event.target.value)} className="field mt-2"><option value="">Create a new family account</option>{customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.name} · {customer.phone || 'No mobile'}</option>)}</select></label>
          {!familyId && <>
            <label className="block text-xs font-bold text-slate-600">Family / main party name<input value={familyName} onChange={(event) => setFamilyName(event.target.value)} className="field mt-2" /></label>
            <label className="block text-xs font-bold text-slate-600">Family mobile<input value={familyPhone} onChange={(event) => setFamilyPhone(event.target.value)} className="field mt-2" /></label>
            <label className="block text-xs font-bold text-slate-600 sm:col-span-2">Family address<textarea value={familyAddress} onChange={(event) => setFamilyAddress(event.target.value)} className="mt-2 min-h-20 w-full rounded-xl border border-slate-200 p-3 text-sm" /></label>
            <label className="block text-xs font-bold text-slate-600">Pin code<input value={familyPinCode} onChange={(event) => setFamilyPinCode(event.target.value)} className="field mt-2" /></label>
            <label className="block text-xs font-bold text-slate-600">Family email<input type="email" value={familyEmail} onChange={(event) => setFamilyEmail(event.target.value)} className="field mt-2" /></label>
          </>}
        </section>}

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-xs font-bold text-slate-600">Policy number<input required readOnly={Boolean(policy)} value={values.number} onChange={(event) => update('number', event.target.value)} className={`field mt-2 ${policy ? 'bg-slate-100' : ''}`} /></label>
          <label className="block text-xs font-bold text-slate-600">Policyholder name<input required value={values.holderName} onChange={(event) => update('holderName', event.target.value)} className="field mt-2" /></label>
          <label className="block text-xs font-bold text-slate-600">Date of Birth (DOB)<span className="mt-2 flex h-12 overflow-hidden rounded-xl border border-slate-200 bg-white focus-within:border-[#003399]"><input inputMode="numeric" placeholder="DD/MM/YYYY" value={values.dob} onChange={(event) => update('dob', dobInput(event.target.value))} className="min-w-0 flex-1 px-3 text-sm outline-none" /><span className="relative grid w-12 place-items-center border-l border-slate-200 text-[#003399]"><CalendarDays size={18} /><input type="date" aria-label="Choose date of birth" min="1960-01-01" max={`${currentYear}-12-31`} value={parseDob(values.dob)} onChange={(event) => update('dob', isoToDob(event.target.value))} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" /></span></span></label>
          <label className="block text-xs font-bold text-slate-600">Mobile Number<input value={values.mobile} onChange={(event) => update('mobile', event.target.value)} className="field mt-2" /></label>
          {!directEntry && <label className="block text-xs font-bold text-slate-600">Email<input type="email" value={values.email} onChange={(event) => update('email', event.target.value)} className="field mt-2" /></label>}
          {!directEntry && <label className="block text-xs font-bold text-slate-600 sm:col-span-2">Address<textarea value={values.address} onChange={(event) => update('address', event.target.value)} className="mt-2 min-h-20 w-full rounded-xl border border-slate-200 p-3 text-sm" /></label>}
          <label className="block text-xs font-bold text-slate-600">Plan Number<input value={values.planNumber} onChange={(event) => update('planNumber', event.target.value)} className="field mt-2" /></label>
          <label className="block text-xs font-bold text-slate-600">Term (years)<input type="number" min="0" value={values.term} onChange={(event) => update('term', event.target.value)} className="field mt-2" /></label>
          <label className="block text-xs font-bold text-slate-600">PPT (years)<input type="number" min="0" value={values.ppt} onChange={(event) => update('ppt', event.target.value)} className="field mt-2" /></label>
          <label className="block text-xs font-bold text-slate-600">DOC<input type="date" value={values.doc} onChange={(event) => update('doc', event.target.value)} className="field mt-2" /></label>
          <label className="block text-xs font-bold text-slate-600">Mode<select value={values.mode} onChange={(event) => update('mode', event.target.value)} className="field mt-2">{modes.map((mode) => <option key={mode} value={mode}>{modeCodes[mode]} ({mode})</option>)}</select></label>
          <label className="block text-xs font-bold text-slate-600">Next Due (FUP)<input type="date" value={values.nextDue} onChange={(event) => update('nextDue', event.target.value)} className="field mt-2" /></label>
          {!directEntry && <label className="block text-xs font-bold text-slate-600">Maturity date<input type="date" value={values.maturity} onChange={(event) => update('maturity', event.target.value)} className="field mt-2" /></label>}
          {!directEntry && <label className="block text-xs font-bold text-slate-600">Custom date<input type="date" value={values.customDate} onChange={(event) => update('customDate', event.target.value)} className="field mt-2" /></label>}
          <label className="block text-xs font-bold text-slate-600">Basic Premium (₹)<input type="text" inputMode="decimal" value={values.premium} onChange={(event) => update('premium', event.target.value)} onBlur={(event) => commitAmount('premium', event.currentTarget.value)} onKeyDown={formatOnEnter('premium')} className="field mt-2" /></label>
          <label className="block text-xs font-bold text-slate-600">Branch Code<input value={values.servicingBranchCode} onChange={(event) => update('servicingBranchCode', event.target.value)} className="field mt-2" /></label>
          {!directEntry && <label className="block text-xs font-bold text-slate-600">Sum assured (₹)<input type="text" inputMode="decimal" value={values.sumAssured} onChange={(event) => update('sumAssured', event.target.value)} onBlur={(event) => commitAmount('sumAssured', event.currentTarget.value)} onKeyDown={formatOnEnter('sumAssured')} className="field mt-2" /></label>}
        </div>
        {formError && <p role="alert" className="text-sm font-bold text-red-600">{formError}</p>}
        <div className="flex flex-col-reverse gap-3 border-t border-slate-200 pt-5 sm:flex-row sm:justify-end">
          <button type="button" onClick={onCancel} className="rounded-xl px-5 py-3 text-sm font-bold text-slate-500 hover:bg-slate-100">Cancel</button>
          <button type="submit" className="inline-flex items-center justify-center gap-2 rounded-xl border-2 border-[#FFD700] bg-[#003399] px-6 py-3 text-sm font-black text-white shadow-[0_0_12px_rgba(250,204,21,0.35)] hover:bg-[#1E3A8A]"><Save size={17} />Save Policy</button>
        </div>
      </form>
    </div>
  </section>;
}

type PolicyProfileProps = {
  customer: Customer;
  policy: Policy;
  customers: Customer[];
  onBack: () => void;
  onUpdate: (updater: (customers: Customer[]) => Customer[]) => void;
  onToast: (message: string) => void;
  onPageChange?: PolicyPageChange;
  onStartTransaction?: (type: TransactionType, customerId?: string, policyNumber?: string) => void;
  receiptSettings?: AdvisorSettings;
};

export function PolicyProfileView({ customer, policy, customers, onBack, onUpdate, onToast, onPageChange, onStartTransaction, receiptSettings }: PolicyProfileProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [showInstallments, setShowInstallments] = useState(false);
  const [receiptTransaction, setReceiptTransaction] = useState<Transaction | null>(null);
  const policyTransactions = customer.transactions.filter((transaction) => transaction.policyNumber === policy.number);
  const paidTransactions = policyTransactions.filter((transaction) => transaction.type === 'payout').sort((first, second) => first.date.localeCompare(second.date));
  const paidTotal = paidTransactions.reduce((sum, transaction) => sum + transaction.amount, 0);
  const paidCount = paidTransactions.reduce((sum, transaction) => sum + Math.max(1, transaction.installments || 1), 0);
  const totalInstallments = Math.max(0, policy.totalInstallments ?? (policy.ppt || 0) * ({ Monthly: 12, Quarterly: 4, 'Half-yearly': 2, Yearly: 1 }[policy.mode] || 1));
  const schedule = Array.from({ length: Math.min(totalInstallments, 600) }, (_, index) => {
    let remaining = index;
    let transaction: Transaction | undefined;
    for (const item of paidTransactions) {
      const count = Math.max(1, item.installments || 1);
      if (remaining < count) {
        transaction = item;
        break;
      }
      remaining -= count;
    }
    const dueDate = policy.doc ? advancePolicyDueDate(policy.doc, policy.mode, index) : '';
    return { number: index + 1, transaction, dueDate };
  });
  const indirectEntries = (customer.indirectEntries ?? []).filter((entry) => entry.tagType === 'policy' && entry.policyNumber === policy.number);
  const legacyIndirectEntries = policyTransactions.filter((transaction) => transaction.category?.startsWith('indirect-') || /indirect\s+(income|expense)/i.test(`${transaction.remarks} ${transaction.referenceNote || ''} ${transaction.receiptType || ''}`));
  const formatMode = `${modeCodes[policy.mode] || policy.mode || '—'}`;
  const lapsed = isLapsed(policy);
  const backFromEdit = () => {
    setIsEditing(false);
    onPageChange?.('Policy Profile', onBack);
  };
  const savePolicy = (updatedPolicy: Policy) => {
    onUpdate((current) => current.map((item) => item.id === customer.id
      ? { ...item, policies: item.policies.map((existing) => existing.number === policy.number ? updatedPolicy : existing) }
      : item));
    setIsEditing(false);
    onToast('Policy updated.');
    onPageChange?.('Policy Profile', onBack);
  };
  const deletePolicy = () => {
    if (!window.confirm(`Delete policy ${policy.number}? Its linked transactions will also be removed.`)) return;
    onUpdate((current) => current.map((item) => item.id === customer.id
      ? { ...item, policies: item.policies.filter((existing) => existing.number !== policy.number), transactions: item.transactions.filter((transaction) => transaction.policyNumber !== policy.number) }
      : item));
    onToast('Policy deleted.');
    onBack();
  };

  if (isEditing) return <PolicyFormPage customers={customers} policy={policy} family={customer} onCancel={backFromEdit} onSave={(updatedPolicy) => savePolicy(updatedPolicy)} />;

  return <section className="space-y-5">
    <div className="rounded-3xl border-2 border-[#003399] bg-white p-5 shadow-sm sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div><p className="text-xs font-black uppercase tracking-[0.18em] text-[#003399]">Policyholder</p><h2 className="mt-1 text-2xl font-black text-slate-950">{policy.holderName || customer.name}</h2><p className="mt-2 flex flex-wrap items-center gap-2 font-mono text-sm font-bold text-[#003399]">Policy No. {policy.number}<span className={`rounded-full px-2.5 py-1 font-sans text-[10px] ${lapsed ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-700'}`}>{lapsed ? 'Lapsed' : 'Inforce'}</span></p></div>
        <div className="flex flex-wrap gap-2">
          {onStartTransaction && <button onClick={() => onStartTransaction('payout', customer.id, policy.number)} className="inline-flex items-center gap-2 rounded-xl border-2 border-[#FFD700] bg-[#003399] px-4 py-2.5 text-xs font-black text-white"><ArrowUpFromLine size={15} />Record Pay-Out</button>}
          <button onClick={() => { setIsEditing(true); onPageChange?.('Edit Policy', backFromEdit); }} className="inline-flex items-center gap-2 rounded-xl border-2 border-[#003399] bg-white px-4 py-2.5 text-xs font-black text-[#003399]"><Pencil size={15} />Edit</button>
          <button onClick={deletePolicy} className="inline-flex items-center gap-2 rounded-xl border-2 border-red-200 bg-red-50 px-4 py-2.5 text-xs font-black text-red-700"><Trash2 size={15} />Delete</button>
        </div>
      </div>
      <div className="mt-6 grid grid-cols-2 gap-4 border-t border-slate-100 pt-5 text-xs sm:grid-cols-3 lg:grid-cols-4">
        <Detail label="Date of Birth (DOB)" value={displayDate(policy.dob)} />
        <Detail label="Mobile" value={policy.mobile || customer.phone || '—'} />
        <Detail label="Address" value={policy.address || customer.address || customer.city || '—'} />
        <Detail label="Email" value={policy.email || customer.email || '—'} />
        <Detail label="Plan / Table · Term" value={`${policy.planNumber || policy.plan || '—'} · ${policy.term || '—'} yrs`} />
        <Detail label="DOC" value={displayDate(policy.doc)} />
        <Detail label="FUP (Next Due)" value={displayDate(policy.nextDue || policy.lpd)} />
        <Detail label="Maturity Date" value={displayDate(policy.dom)} />
        <Detail label="Branch Code" value={policy.servicingBranchCode || '—'} />
        <Detail label="Mode" value={formatMode} />
        <Detail label="Premium" value={currency(policy.premium)} />
        <Detail label="PPT (Term)" value={`${policy.ppt ?? '—'} yrs`} />
      </div>
    </div>

    <div className="overflow-hidden rounded-3xl border-2 border-[#003399] bg-white shadow-sm">
      <button onClick={() => setShowInstallments((open) => !open)} aria-expanded={showInstallments} className="flex w-full flex-wrap items-center justify-between gap-3 bg-blue-50 px-5 py-4 text-left sm:px-6">
        <span><span className="block text-xs font-black uppercase tracking-wider text-[#003399]">Installment Summary</span><span className="mt-1 block text-xs text-slate-600">{paidCount} of {totalInstallments} installments paid · {formatMode} · PPT {policy.ppt ?? '—'} yrs</span></span>
        <span className="flex items-center gap-3"><strong className="text-base font-black text-[#003399]">{currency(paidTotal)}</strong>{showInstallments ? <ChevronUp size={18} /> : <ChevronDown size={18} />}</span>
      </button>
      {showInstallments && <div className="divide-y divide-slate-100 px-5 sm:px-6">
        {schedule.map(({ number, transaction, dueDate }) => <div key={number} className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div><p className="text-sm font-bold text-slate-900">Installment {number}</p><p className="mt-1 text-xs text-slate-500">{transaction ? `Paid ${displayDate(transaction.date)}` : `Due ${displayDate(dueDate)}`} · {currency(transaction?.premiumAmount ?? policy.premium)}</p></div>
          {transaction ? <button onClick={() => setReceiptTransaction(transaction)} className="inline-flex items-center gap-1.5 rounded-lg border-2 border-[#FFD700] bg-[#003399] px-3 py-2 text-xs font-black text-white"><ReceiptText size={14} />Paid Up · View Receipt</button> : <span className="rounded-full bg-amber-50 px-3 py-1 text-[10px] font-black text-amber-800">Due</span>}
        </div>)}
        {!totalInstallments && <p className="py-6 text-center text-sm text-slate-500">PPT and payment mode are needed to calculate the installment schedule.</p>}
      </div>}
    </div>

    <section className="rounded-3xl border-2 border-[#003399] bg-white p-5 shadow-sm sm:p-6">
      <p className="text-xs font-black uppercase tracking-[0.16em] text-[#003399]">Manage entries</p>
      <h3 className="mt-1 text-lg font-black text-slate-950">Indirect Income / Expenses</h3>
      <div className="mt-3 divide-y divide-slate-100">{indirectEntries.map((entry) => <div key={entry.id} className="flex items-center justify-between gap-3 py-3"><div><p className="text-sm font-bold text-slate-900">Indirect {entry.type === 'income' ? 'Income' : 'Expense'} · {entry.source}</p><p className="text-xs text-slate-500">{displayDate(entry.date)} · {entry.accountName}{entry.note ? ` · ${entry.note}` : ''}</p></div><strong className={`text-sm font-black ${entry.type === 'income' ? 'text-emerald-700' : 'text-red-600'}`}>{currency(entry.amount)}</strong></div>)}{legacyIndirectEntries.map((transaction) => <div key={transaction.id} className="flex items-center justify-between gap-3 py-3"><div><p className="text-sm font-bold text-slate-900">{transaction.category === 'indirect-income' ? 'Indirect Income' : transaction.category === 'indirect-expense' ? 'Indirect Expense' : transaction.remarks}</p><p className="text-xs text-slate-500">{displayDate(transaction.date)} · {transaction.remarks}</p></div><strong className="text-sm font-black text-[#003399]">{currency(transaction.amount)}</strong></div>)}{!indirectEntries.length && !legacyIndirectEntries.length && <p className="py-4 text-sm text-slate-500">No indirect income or expense entries are tagged to this policy.</p>}</div>
    </section>
    {receiptTransaction && <LICReceiptModal customer={customer} policy={policy} transaction={receiptTransaction} onClose={() => setReceiptTransaction(null)} settings={receiptSettings} />}
  </section>;
}

function Detail({ label, value }: { label: string; value: string }) {
  return <div className="min-w-0"><p className="text-slate-400">{label}</p><p className="mt-1 break-words font-bold text-slate-800">{value}</p></div>;
}
