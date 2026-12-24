import { useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { ArrowLeft, ArrowUpFromLine, CalendarDays, ChevronRight, Pencil, Printer, Save, Trash2 } from 'lucide-react';
import { addMonthsPreservingDay, advancePolicyDueDate, calculatePolicyDates, normalizeRelation, type Customer, type IndirectEntry, type Policy, type Transaction, type TransactionType } from '@/appTypes';
import { formatAmountInput, formatCurrency } from '@/lib/money';
import { StatementActions, type StatementRow } from '@/lib/StatementActions';
import { LICReceiptModal } from '@/LICReceiptModal';
import { formatAccountDropdownLabel, type ManageData } from '@/manageData';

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
  if (policy.status === 'Lapsed') return true;
  const due = policyStatusDate(policy);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) return false;
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return today > addMonthsPreservingDay(due, 6);
}

function initialValues(policy?: Policy, familyRelation?: string) {
  const doc = policy?.doc || '';
  const term = policy?.term ?? 25;
  const ppt = policy?.ppt ?? 25;
  const mode = policy?.mode || 'Yearly';
  return {
    number: policy?.number || '',
    holderName: policy?.holderName || '',
    relation: normalizeRelation(policy?.relation ?? familyRelation),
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
    const initial = initialValues(policy, family?.relation);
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
      relation: policy ? values.relation : undefined,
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
          {policy && <label className="block text-xs font-bold text-slate-600">Relation<select value={values.relation} onChange={(event) => update('relation', event.target.value)} className="field mt-2"><option value="">Select Relation</option><option value="W/O">W/O</option><option value="S/O">S/O</option><option value="D/O">D/O</option><option value="C/O">C/O</option></select></label>}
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
  manageData: ManageData;
  onBack: () => void;
  onUpdate: (updater: (customers: Customer[]) => Customer[]) => void;
  onManageDataUpdate: (updater: (data: ManageData) => ManageData) => void;
  onToast: (message: string) => void;
  onPageChange?: PolicyPageChange;
  onStartTransaction?: (type: TransactionType, customerId?: string, policyNumber?: string) => void;
};

const normalizedModes: Record<string, string> = { Monthly: 'Monthly', MLY: 'Monthly', Quarterly: 'Quarterly', QLY: 'Quarterly', 'Half-yearly': 'Half-yearly', HLY: 'Half-yearly', Yearly: 'Yearly', YLY: 'Yearly' };
const installmentsPerYear: Record<string, number> = { Monthly: 12, Quarterly: 4, 'Half-yearly': 2, Yearly: 1 };
const isIsoDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(new Date(`${value}T00:00:00`).getTime());
const todayIso = () => {
  const today = new Date();
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
};

type ScheduledInstallment = { number: number; dueDate: string; paid: boolean; transaction?: Transaction };
type PolicyStatementEntry = { id: string; date: string; type: 'income' | 'expense'; category: string; amount: number; account: string; note: string; indirectEntry?: IndirectEntry; legacyTransaction?: Transaction };

export function PolicyProfileView({ customer, policy, customers, manageData, onBack, onUpdate, onManageDataUpdate, onToast, onPageChange, onStartTransaction }: PolicyProfileProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [profilePage, setProfilePage] = useState<'installments' | 'indirect' | null>(null);
  const [receiptTransaction, setReceiptTransaction] = useState<Transaction | null>(null);
  const isLockedImport = manageData.importedPolicyBatches.some((batch) => batch.locked && batch.policyNumbers.includes(policy.number));
  const policyAddress = [policy.address?.trim() || customer.address, customer.district, customer.state, customer.pinCode, customer.country]
    .map((value) => value?.trim())
    .filter(Boolean)
    .join(', ');
  const policyTransactions = customer.transactions.filter((transaction) => transaction.policyNumber === policy.number);
  const paidTransactions = policyTransactions.filter((transaction) => transaction.type === 'payout').sort((first, second) => first.date.localeCompare(second.date));
  const scheduleMode = normalizedModes[policy.mode] || '';
  const pptYears = typeof policy.ppt === 'number' && Number.isFinite(policy.ppt) ? Math.max(0, Math.floor(policy.ppt)) : 0;
  const totalInstallments = pptYears * (installmentsPerYear[scheduleMode] ?? 0);
  const fupDate = policy.nextDue || policy.lpd || '';
  const validFup = isIsoDate(fupDate);
  const schedule = isIsoDate(policy.doc) ? Array.from({ length: totalInstallments }, (_, index) => {
    let remaining = index;
    let transaction: Transaction | undefined;
    for (const item of paidTransactions) {
      const count = Math.max(1, Math.floor(item.installments || 1));
      if (remaining < count) {
        transaction = item;
        break;
      }
      remaining -= count;
    }
    const dueDate = advancePolicyDueDate(policy.doc, scheduleMode, index);
    return { number: index + 1, transaction, dueDate, paid: validFup && dueDate < fupDate };
  }) : [];
  const paidCount = schedule.filter((installment) => installment.paid).length;
  const pendingCount = totalInstallments - paidCount;
  const indirectEntries = [...new Map([
    ...manageData.indirectEntries,
    ...(customer.indirectEntries ?? []),
  ].filter((entry) => entry.tagType === 'policy' && entry.policyNumber === policy.number).map((entry) => [entry.id, entry])).values()];
  const linkedTransactionIds = new Set(indirectEntries.map((entry) => entry.linkedTransactionId).filter((id): id is string => Boolean(id)));
  const legacyIndirectEntries = policyTransactions.filter((transaction) => !linkedTransactionIds.has(transaction.id) && (transaction.category?.startsWith('indirect-') || /indirect\s+(income|expense)/i.test(`${transaction.remarks} ${transaction.referenceNote || ''} ${transaction.receiptType || ''}`)));
  const statementEntries: PolicyStatementEntry[] = [
    ...indirectEntries.map((entry) => ({ id: entry.id, date: entry.date, type: entry.type, category: entry.source, amount: entry.amount, account: entry.accountName, note: entry.note || '', indirectEntry: entry })),
    ...legacyIndirectEntries.map((transaction) => ({
      id: transaction.id,
      date: transaction.date,
      type: transaction.category === 'indirect-income' || /indirect\s+income/i.test(`${transaction.remarks} ${transaction.referenceNote || ''} ${transaction.receiptType || ''}`) ? 'income' as const : 'expense' as const,
      category: transaction.remarks,
      amount: transaction.amount,
      account: transaction.paymentMethod || '—',
      note: transaction.referenceNote || '',
      legacyTransaction: transaction,
    })),
  ].sort((first, second) => first.date.localeCompare(second.date) || first.id.localeCompare(second.id));
  const indirectIncome = statementEntries.filter((entry) => entry.type === 'income').reduce((total, entry) => total + entry.amount, 0);
  const indirectExpenses = statementEntries.filter((entry) => entry.type === 'expense').reduce((total, entry) => total + entry.amount, 0);
  const indirectNet = indirectIncome - indirectExpenses;
  const formatMode = `${modeCodes[policy.mode] || policy.mode || '—'}`;
  const lapsed = isLapsed(policy);
  const backToProfile = () => {
    setProfilePage(null);
    onPageChange?.('Policy Profile', onBack);
  };
  const openInstallmentPage = () => {
    setProfilePage('installments');
    onPageChange?.('Installment Summary', backToProfile);
  };
  const openIndirectPage = () => {
    setProfilePage('indirect');
    onPageChange?.('Policy Indirect Income & Expenses', backToProfile);
  };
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
    if (isLockedImport) {
      onToast('This policy belongs to a locked import list. Delete it only directly from the Supabase Dashboard.');
      return;
    }
    if (!window.confirm(`Delete policy ${policy.number}? Its linked transactions will also be removed.`)) return;
    const transactionIds = new Set(policyTransactions.map((transaction) => transaction.id));
    const linkedEntries = [...manageData.indirectEntries, ...(customer.indirectEntries ?? [])].filter((entry) => entry.policyNumber === policy.number
      || Boolean(entry.linkedTransactionId && transactionIds.has(entry.linkedTransactionId)));
    const linkedEntryIds = new Set(linkedEntries.map((entry) => entry.id));
    const linkedLedgerIds = new Set([
      ...[...transactionIds].map((id) => `account-entry-${id}`),
      ...[...linkedEntryIds].map((id) => `account-entry-${id}`),
      ...[...transactionIds].map((id) => `legacy-${customer.id}-${id}`),
    ]);
    onUpdate((current) => current.map((item) => item.id === customer.id
      ? { ...item, policies: item.policies.filter((existing) => existing.number !== policy.number), transactions: item.transactions.filter((transaction) => !transactionIds.has(transaction.id)), indirectEntries: (item.indirectEntries ?? []).filter((entry) => !linkedEntryIds.has(entry.id)) }
      : item));
    onManageDataUpdate((current) => ({
      ...current,
      indirectEntries: current.indirectEntries.filter((entry) => !linkedEntryIds.has(entry.id)),
      accountEntries: current.accountEntries.filter((entry) => !linkedLedgerIds.has(entry.id)),
    }));
    onToast('Policy deleted.');
    onBack();
  };

  if (isEditing) return <PolicyFormPage customers={customers} policy={policy} family={customer} onCancel={backFromEdit} onSave={(updatedPolicy) => savePolicy(updatedPolicy)} />;
  if (profilePage === 'installments') return <>
    <InstallmentSummaryPage customer={customer} policy={policy} schedule={schedule} totalInstallments={totalInstallments} paidCount={paidCount} pendingCount={pendingCount} mode={formatMode} onBack={backToProfile} onRecordPayment={() => onStartTransaction?.('payout', customer.id, policy.number)} onPrintInstallment={(installment) => setReceiptTransaction(installment.transaction ?? {
      id: `scheduled-installment-${policy.number}-${installment.number}`,
      type: 'payout',
      amount: policy.premium,
      date: installment.dueDate,
      remarks: 'FUP-derived installment summary',
      description: 'Payment details not recorded; installment shown as paid based on current FUP.',
      policyNumber: policy.number,
      receiptType: 'Renewal Premium',
      installments: 1,
      premiumAmount: policy.premium,
      paymentMethod: 'Payment details not recorded',
      dueFrom: installment.dueDate,
      dueTo: installment.dueDate,
      updatedFup: installment.dueDate,
    })} onUpdate={onUpdate} onManageDataUpdate={onManageDataUpdate} onToast={onToast} />
    {receiptTransaction && <LICReceiptModal customers={[customer]} customer={customer} policy={policy} transaction={receiptTransaction} onClose={() => setReceiptTransaction(null)} settings={manageData.settings} />}
  </>;
  if (profilePage === 'indirect') return <PolicyIndirectPage customer={customer} policy={policy} entries={statementEntries} income={indirectIncome} expenses={indirectExpenses} net={indirectNet} manageData={manageData} onBack={backToProfile} onUpdate={onUpdate} onManageDataUpdate={onManageDataUpdate} onToast={onToast} />;

  return <section className="space-y-5">
    <div className="rounded-3xl border-2 border-[#003399] bg-white p-5 shadow-sm sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div><p className="text-xs font-black uppercase tracking-[0.18em] text-[#003399]">Policyholder</p><h2 className="mt-1 text-2xl font-black text-slate-950">{policy.holderName || customer.name}</h2><p className="mt-2 flex flex-wrap items-center gap-2 font-mono text-sm font-bold text-[#003399]">Policy No. {policy.number}<span className={`rounded-full px-2.5 py-1 font-sans text-[10px] ${lapsed ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-700'}`}>{lapsed ? 'Lapsed' : 'Inforce'}</span></p></div>
        <div className="flex flex-wrap gap-2">
          {onStartTransaction && <button onClick={() => onStartTransaction('payout', customer.id, policy.number)} className="inline-flex items-center gap-2 rounded-xl border-2 border-[#FFD700] bg-[#003399] px-4 py-2.5 text-xs font-black text-white"><ArrowUpFromLine size={15} />Record Pay-Out</button>}
          <button onClick={() => { setIsEditing(true); onPageChange?.('Edit Policy', backFromEdit); }} className="inline-flex items-center gap-2 rounded-xl border-2 border-[#003399] bg-white px-4 py-2.5 text-xs font-black text-[#003399]"><Pencil size={15} />Edit</button>
          <button onClick={deletePolicy} disabled={isLockedImport} title={isLockedImport ? 'Locked — delete only from the Supabase Dashboard' : 'Delete policy'} className="inline-flex items-center gap-2 rounded-xl border-2 border-red-200 bg-red-50 px-4 py-2.5 text-xs font-black text-red-700 disabled:cursor-not-allowed disabled:opacity-50"><Trash2 size={15} />{isLockedImport ? 'Locked Policy' : 'Delete Policy'}</button>
        </div>
      </div>
      <div className="mt-6 grid grid-cols-2 gap-4 border-t border-slate-100 pt-5 text-xs sm:grid-cols-3 lg:grid-cols-4">
        <Detail label="Date of Birth (DOB)" value={displayDate(policy.dob)} />
        <Detail label="Mobile" value={policy.mobile || customer.phone || '—'} />
        <Detail label="Address" value={policyAddress || '—'} />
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

    <div className="grid gap-4 lg:grid-cols-2">
      <button onClick={openInstallmentPage} className="rounded-3xl border-2 border-[#003399] bg-white p-5 text-left shadow-sm transition hover:bg-blue-50 sm:p-6">
        <span className="flex items-center justify-between gap-3"><span className="text-lg font-black text-slate-950">Installment Summary</span><ChevronRight size={20} className="text-[#003399]" /></span>
        <span className="mt-4 grid grid-cols-3 gap-2">
          <SummaryBadge label="Total Installments" value={totalInstallments} />
          <SummaryBadge label="Paid Count" value={paidCount} color="text-emerald-700" />
          <SummaryBadge label="Pending Count" value={pendingCount} color="text-amber-700" />
        </span>
        <span className="mt-3 block text-xs font-semibold text-slate-500">{formatMode} · PPT {pptYears} years</span>
      </button>
      <button onClick={openIndirectPage} className="rounded-3xl border-2 border-[#003399] bg-white p-5 text-left shadow-sm transition hover:bg-blue-50 sm:p-6">
        <span className="flex items-center justify-between gap-3"><span className="text-lg font-black text-slate-950">Policy Indirect Income &amp; Expenses</span><ChevronRight size={20} className="shrink-0 text-[#003399]" /></span>
        <span className="mt-4 grid grid-cols-3 gap-2">
          <SummaryBadge label="Income" value={currency(indirectIncome)} color="text-emerald-700" />
          <SummaryBadge label="Expenses" value={currency(indirectExpenses)} color="text-red-600" />
          <SummaryBadge label="Net P/L" value={currency(indirectNet)} color={indirectNet >= 0 ? 'text-emerald-700' : 'text-red-600'} />
        </span>
        <span className="mt-3 block text-xs font-semibold text-slate-500">{statementEntries.length} tagged entries</span>
      </button>
    </div>
  </section>;
}

function InstallmentSummaryPage({ customer, policy, schedule, totalInstallments, paidCount, pendingCount, mode, onBack, onRecordPayment, onPrintInstallment, onUpdate, onManageDataUpdate, onToast }: { customer: Customer; policy: Policy; schedule: ScheduledInstallment[]; totalInstallments: number; paidCount: number; pendingCount: number; mode: string; onBack: () => void; onRecordPayment: () => void; onPrintInstallment: (installment: ScheduledInstallment) => void; onUpdate: PolicyProfileProps['onUpdate']; onManageDataUpdate: PolicyProfileProps['onManageDataUpdate']; onToast: (message: string) => void }) {
  const today = todayIso();
  const hasDoc = isIsoDate(policy.doc);
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [draft, setDraft] = useState({ amount: '', date: '', lateFee: '', transactionId: '' });
  const startEdit = (transaction: Transaction) => {
    setEditing(transaction);
    setDraft({ amount: formatAmountInput(String(transaction.amount)), date: transaction.date, lateFee: formatAmountInput(String(transaction.lateFee ?? 0)), transactionId: transaction.transactionId || '' });
  };
  const saveEdit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editing) return;
    const amount = Number(draft.amount.replace(/,/g, ''));
    const lateFee = Number(draft.lateFee.replace(/,/g, ''));
    if (!draft.date || !Number.isFinite(amount) || amount <= 0 || !Number.isFinite(lateFee) || lateFee < 0) {
      onToast('Enter a valid payment amount, date, and non-negative late fee.');
      return;
    }
    const updated = { ...editing, amount, date: draft.date, lateFee, transactionId: draft.transactionId.trim() || undefined };
    onUpdate((current) => current.map((item) => item.id === customer.id ? { ...item, transactions: item.transactions.map((transaction) => transaction.id === editing.id ? updated : transaction) } : item));
    onManageDataUpdate((current) => ({
      ...current,
      accountEntries: current.accountEntries.map((entry) => entry.id === `account-entry-${editing.id}` || entry.id === `legacy-${customer.id}-${editing.id}`
        ? { ...entry, date: updated.date, amount: updated.amount }
        : entry),
    }));
    setEditing(null);
    onToast('Installment transaction updated and account balances recalculated.');
  };
  return <section className="space-y-5">
    <PolicySubPageHeading title="Installment Summary" customer={customer} policy={policy} onBack={onBack} />
    <div className="grid gap-3 sm:grid-cols-3">
      <SummaryBadge label="Total Installments" value={totalInstallments} />
      <SummaryBadge label="Paid Count" value={paidCount} color="text-emerald-700" />
      <SummaryBadge label="Pending Count" value={pendingCount} color="text-amber-700" />
    </div>
    {!hasDoc && <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm font-bold text-amber-800">A valid DOC is required to generate dated installments for this policy.</p>}
    {hasDoc && !totalInstallments && <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm font-bold text-amber-800">Add a valid PPT and mode to generate the installment schedule.</p>}
    {hasDoc && totalInstallments > 0 && !isIsoDate(policy.nextDue || policy.lpd || '') && <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm font-bold text-amber-800">A valid FUP date is required to identify paid installments; rows are classified by their due dates.</p>}
    {schedule.length > 0 && <div className="overflow-hidden rounded-3xl border-2 border-[#003399] bg-white shadow-sm">
      <div className="grid grid-cols-[1fr_auto] gap-3 bg-blue-50 px-4 py-3 text-xs font-black uppercase tracking-wide text-[#003399] sm:grid-cols-[1.2fr_1fr_1fr_auto]"><span>Installment / Due date</span><span className="hidden sm:block">Premium</span><span className="hidden sm:block">Status</span><span>Action</span></div>
      <div className="divide-y divide-slate-100">{schedule.map((installment) => {
        const status = installment.paid ? 'PAID' : installment.dueDate < today ? 'Overdue / Lapsed' : 'Upcoming';
        const statusClass = installment.paid ? 'bg-emerald-50 text-emerald-700' : installment.dueDate < today ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-800';
        return <div key={installment.number} className="grid grid-cols-[1fr_auto] items-center gap-3 px-4 py-3 sm:grid-cols-[1.2fr_1fr_1fr_auto]">
          <span><span className="block text-sm font-black text-slate-900">Installment {installment.number}</span><span className="mt-1 block text-xs text-slate-500">Due {displayDate(installment.dueDate)} · {mode}</span><span className="mt-1 block text-xs font-bold text-slate-700 sm:hidden">{currency(installment.transaction?.premiumAmount ?? policy.premium)}</span></span>
          <strong className="hidden text-sm font-black text-slate-900 sm:block">{currency(installment.transaction?.premiumAmount ?? policy.premium)}</strong>
          <span className={`hidden w-fit rounded-full px-3 py-1 text-[10px] font-black sm:inline-flex ${statusClass}`}>{status}</span>
          {installment.paid
            ? <span className="flex flex-col items-end gap-1"><button type="button" onClick={() => onPrintInstallment(installment)} className="inline-flex h-9 items-center gap-2 rounded-lg border-2 border-[#003399] px-3 text-xs font-black text-[#003399] hover:bg-blue-50"><Printer size={14} />View Receipt</button>{installment.transaction && <button type="button" onClick={() => startEdit(installment.transaction!)} aria-label={`Edit installment ${installment.number}`} title="Edit" className="rounded-md p-1.5 text-[#003399] hover:bg-blue-50"><Pencil size={14} /></button>}</span>
            : <span className="flex flex-col items-end gap-2 sm:flex-row sm:items-center"><span className={`w-fit rounded-full px-3 py-1 text-[10px] font-black sm:hidden ${statusClass}`}>{status}</span><button onClick={onRecordPayment} className="rounded-lg border-2 border-[#003399] px-3 py-2 text-xs font-black text-[#003399] hover:bg-blue-50">Record Payment</button></span>}
        </div>;
      })}</div>
    </div>}
    {!paidCount && !pendingCount && <p className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">No installments are available for this policy.</p>}
    {editing && <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/60 p-4"><form onSubmit={saveEdit} className="w-full max-w-md space-y-4 rounded-2xl border-2 border-[#FFD700] bg-white p-5 shadow-2xl">
      <div className="flex items-start justify-between gap-3"><div><p className="text-[10px] font-black uppercase tracking-wider text-[#003399]">Policy {policy.number}</p><h3 className="text-lg font-black">Edit Installment</h3></div><button type="button" onClick={() => setEditing(null)} className="rounded-lg px-3 py-1 text-sm font-bold text-slate-500">Close</button></div>
      <label className="block text-xs font-bold text-slate-600">Amount Paid<input required type="text" inputMode="decimal" value={draft.amount} onChange={(event) => setDraft((current) => ({ ...current, amount: event.target.value }))} onBlur={(event) => setDraft((current) => ({ ...current, amount: formatAmountInput(event.currentTarget.value) }))} className="field mt-2" /></label>
      <label className="block text-xs font-bold text-slate-600">Date<input required type="date" value={draft.date} onChange={(event) => setDraft((current) => ({ ...current, date: event.target.value }))} className="field mt-2" /></label>
      <label className="block text-xs font-bold text-slate-600">Late Fee / Extra Charges<input required type="text" inputMode="decimal" value={draft.lateFee} onChange={(event) => setDraft((current) => ({ ...current, lateFee: event.target.value }))} onBlur={(event) => setDraft((current) => ({ ...current, lateFee: formatAmountInput(event.currentTarget.value) }))} className="field mt-2" /></label>
      <label className="block text-xs font-bold text-slate-600">Transaction Mode / ID<input value={draft.transactionId} onChange={(event) => setDraft((current) => ({ ...current, transactionId: event.target.value }))} className="field mt-2" /></label>
      <button type="submit" className="h-11 w-full rounded-xl bg-[#003399] text-sm font-black text-white">Save Changes</button>
    </form></div>}
  </section>;
}

function PolicyIndirectPage({ customer, policy, entries, income, expenses, net, manageData, onBack, onUpdate, onManageDataUpdate, onToast }: { customer: Customer; policy: Policy; entries: PolicyStatementEntry[]; income: number; expenses: number; net: number; manageData: ManageData; onBack: () => void; onUpdate: PolicyProfileProps['onUpdate']; onManageDataUpdate: PolicyProfileProps['onManageDataUpdate']; onToast: (message: string) => void }) {
  const [type, setType] = useState<'income' | 'expense'>('income');
  const [date, setDate] = useState(todayIso);
  const [category, setCategory] = useState('Service Charge');
  const [amount, setAmount] = useState('');
  const [accountId, setAccountId] = useState(manageData.accounts[0]?.id ?? 'cash');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<{ entry: IndirectEntry; legacyTransaction?: Transaction } | null>(null);
  const policyStatementRows: StatementRow[] = entries.map((entry) => ({
    date: displayDate(entry.date),
    party: `${customer.name} · Policy ${policy.number}`,
    description: `Indirect ${entry.type === 'income' ? 'income' : 'expense / discount'} · ${entry.category} · ${entry.account}${entry.note ? ` · ${entry.note}` : ''}`,
    amount: entry.amount,
    debit: entry.type === 'expense' ? entry.amount : undefined,
    credit: entry.type === 'income' ? entry.amount : undefined,
  }));

  const resetForm = () => {
    setEditing(null);
    setType('income');
    setDate(todayIso());
    setCategory('Service Charge');
    setAmount('');
    setAccountId(manageData.accounts[0]?.id ?? 'cash');
    setNote('');
    setError('');
  };
  const startEdit = (statementEntry: PolicyStatementEntry) => {
    const transaction = statementEntry.legacyTransaction;
    const entry = statementEntry.indirectEntry ?? (transaction ? {
      id: transaction.id,
      type: statementEntry.type,
      date: statementEntry.date,
      amount: statementEntry.amount,
      source: statementEntry.category,
      accountId: transaction.paymentAccountId || manageData.accounts.find((item) => item.name === transaction.paymentMethod)?.id || manageData.accounts[0]?.id || 'cash',
      accountName: manageData.accounts.find((item) => item.id === transaction.paymentAccountId)?.name || transaction.paymentMethod || 'Cash',
      tagType: 'policy' as const,
      familyId: customer.id,
      policyNumber: policy.number,
      linkedTransactionId: transaction.id,
      note: statementEntry.note || undefined,
    } : undefined);
    if (!entry) return;
    setEditing({ entry, legacyTransaction: transaction });
    setType(entry.type);
    setDate(entry.date);
    setCategory(entry.source);
    setAmount(formatAmountInput(String(entry.amount)));
    setAccountId(entry.accountId);
    setNote(entry.note || '');
    setError('');
  };
  const deleteEntry = (statementEntry: PolicyStatementEntry) => {
    if (!window.confirm(`Delete this policy ${statementEntry.type} entry?`)) return;
    const accountIdToRecalculate = statementEntry.indirectEntry?.accountId || statementEntry.legacyTransaction?.paymentAccountId;
    onManageDataUpdate((current) => ({
      ...current,
      indirectEntries: current.indirectEntries.filter((entry) => entry.id !== statementEntry.id),
      accountEntries: current.accountEntries
        .filter((entry) => entry.id !== `account-entry-${statementEntry.id}`)
        .map((entry) => entry.accountId === accountIdToRecalculate ? { ...entry, statementBalance: undefined } : entry),
    }));
    onUpdate((current) => current.map((item) => item.id === customer.id ? {
      ...item,
      indirectEntries: (item.indirectEntries ?? []).filter((entry) => entry.id !== statementEntry.id),
      transactions: statementEntry.legacyTransaction
        ? item.transactions.filter((transaction) => transaction.id !== statementEntry.legacyTransaction?.id)
        : item.transactions,
    } : item));
    onToast('Policy indirect entry deleted and account balances recalculated.');
  };
  const saveEntry = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = Number(amount.replace(/,/g, ''));
    const account = manageData.accounts.find((item) => item.id === accountId);
    if (!date || !category.trim() || !Number.isFinite(value) || value <= 0 || !account) {
      setError('Enter a date, category, positive amount, and payment account.');
      return;
    }
    const id = editing?.entry.id ?? `policy-indirect-${Date.now()}`;
    const entry: IndirectEntry = {
      ...editing?.entry,
      id,
      type,
      date,
      amount: value,
      source: category.trim(),
      accountId: account.id,
      accountName: account.name,
      tagType: 'policy',
      familyId: customer.id,
      policyNumber: policy.number,
      note: note.trim() || undefined,
    };
    const accountIdsToRecalculate = new Set(editing ? [editing.entry.accountId, account.id] : [account.id]);
    const ledgerEntry = {
      id: `account-entry-${id}`,
      accountId: account.id,
      date,
      direction: type === 'income' ? 'credit' as const : 'debit' as const,
      amount: value,
      description: `Indirect ${type} · ${entry.source} · Policy ${policy.number}`,
    };
    onManageDataUpdate((current) => ({
      ...current,
      indirectEntries: [...current.indirectEntries.filter((item) => item.id !== entry.id), entry],
      accountEntries: [
        ...current.accountEntries.filter((item) => item.id !== ledgerEntry.id)
          .map((item) => accountIdsToRecalculate.has(item.accountId) ? { ...item, statementBalance: undefined } : item),
        ledgerEntry,
      ],
    }));
    onUpdate((current) => current.map((item) => item.id === customer.id
      ? {
          ...item,
          indirectEntries: [...(item.indirectEntries ?? []).filter((existing) => existing.id !== entry.id), entry],
          transactions: editing?.legacyTransaction
            ? item.transactions.map((transaction) => transaction.id === editing.legacyTransaction?.id
              ? { ...transaction, date, amount: value, type: type === 'income' ? 'payin' as const : 'payout' as const, paymentAccountId: account.id, paymentAccountName: account.name, category: type === 'income' ? 'indirect-income' as const : 'indirect-expense' as const, remarks: `Indirect ${type} · ${entry.source} · Policy ${policy.number}`, description: `Indirect ${type} · ${entry.source} · Policy ${policy.number}`, referenceNote: entry.note }
              : transaction)
            : item.transactions,
        }
      : item));
    const wasEditing = Boolean(editing);
    setEditing(null);
    setAmount('');
    setNote('');
    setError('');
    onToast(wasEditing ? 'Policy indirect entry updated and account balances recalculated.' : `Policy indirect ${type} saved to Manage and the account ledger.`);
  };

  return <section className="space-y-5">
    <PolicySubPageHeading title="Policy Indirect Income & Expenses" customer={customer} policy={policy} onBack={onBack} />
    <div className="grid gap-3 sm:grid-cols-3">
      <SummaryBadge label="Indirect Income" value={currency(income)} color="text-emerald-700" />
      <SummaryBadge label="Indirect Expenses" value={currency(expenses)} color="text-red-600" />
      <SummaryBadge label="Net Profit / Loss" value={currency(net)} color={net >= 0 ? 'text-emerald-700' : 'text-red-600'} />
    </div>
    <section className="manage-print-hide rounded-3xl border-2 border-[#003399] bg-white p-5 shadow-sm sm:p-6">
      <h3 className="mb-4 text-lg font-black text-slate-950">{editing ? 'Edit Policy Entry' : 'Add Policy Entry'}</h3>
      <form onSubmit={saveEntry} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <label className="block text-xs font-bold text-slate-600">Entry Type<select value={type} onChange={(event) => { const next = event.target.value as 'income' | 'expense'; setType(next); setCategory(next === 'income' ? 'Service Charge' : 'Documentation cost'); }} className="field mt-2"><option value="income">Indirect Income</option><option value="expense">Indirect Expense</option></select></label>
        <label className="block text-xs font-bold text-slate-600">Date<input type="date" required value={date} onChange={(event) => setDate(event.target.value)} className="field mt-2" /></label>
        <label className="block text-xs font-bold text-slate-600">Category<input required value={category} onChange={(event) => setCategory(event.target.value)} placeholder="Late fee, service charge, medical fee..." className="field mt-2" /></label>
        <label className="block text-xs font-bold text-slate-600">Amount (₹)<input required type="text" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} onBlur={(event) => setAmount(formatAmountInput(event.currentTarget.value))} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); setAmount(formatAmountInput(event.currentTarget.value)); } }} placeholder="0.00" className="field mt-2" /></label>
        <label className="block text-xs font-bold text-slate-600">Payment Account<select value={accountId} onChange={(event) => setAccountId(event.target.value)} className="field mt-2">{manageData.accounts.map((account) => <option key={account.id} value={account.id}>{formatAccountDropdownLabel(account)}</option>)}</select></label>
        <label className="block text-xs font-bold text-slate-600">Note (optional)<input value={note} onChange={(event) => setNote(event.target.value)} placeholder="Additional details" className="field mt-2" /></label>
        {error && <p role="alert" className="text-sm font-bold text-red-600 sm:col-span-2 lg:col-span-3">{error}</p>}
        <div className="flex gap-2 sm:col-span-2 lg:col-span-3"><button type="submit" className="inline-flex h-11 items-center gap-2 rounded-xl border-2 border-[#FFD700] bg-[#003399] px-5 text-sm font-black text-white shadow-[0_0_12px_rgba(250,204,21,0.25)] hover:bg-[#1E3A8A]"><Save size={16} />{editing ? 'Save Changes' : 'Save Entry'}</button>{editing && <button type="button" onClick={resetForm} className="h-11 rounded-xl border border-slate-300 px-4 text-sm font-bold text-slate-600">Cancel Edit</button>}</div>
      </form>
    </section>
    <section className="overflow-hidden rounded-3xl border-2 border-[#003399] bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-4 sm:px-5">
        <div><h3 className="text-lg font-black text-slate-950">Policy Income &amp; Expense Statement</h3><p className="mt-1 text-xs text-slate-500">{entries.length} entries · chronological</p></div>
        <div className="manage-print-hide"><StatementActions title={`Policy Ledger · ${policy.number}`} rows={policyStatementRows} totals={[{ label: 'Total Income', value: income }, { label: 'Total Expenses / Discounts', value: expenses }, { label: 'Closing Net Profit / Loss', value: net }]} /></div>
      </div>
      <div className="manage-print-table overflow-x-auto"><table className="w-full min-w-[700px] text-left text-xs">
        <thead className="bg-blue-50 text-[#003399]"><tr><th className="px-4 py-3 font-black">Date</th><th className="px-4 py-3 font-black">Type</th><th className="px-4 py-3 font-black">Category / Note</th><th className="px-4 py-3 font-black">Payment Account</th><th className="px-4 py-3 text-right font-black">Amount (₹)</th><th className="px-4 py-3 text-right font-black">Actions</th></tr></thead>
        <tbody className="divide-y divide-slate-100">{entries.map((entry) => <tr key={entry.id}><td className="px-4 py-3">{displayDate(entry.date)}</td><td className={`px-4 py-3 font-black ${entry.type === 'income' ? 'text-emerald-700' : 'text-red-600'}`}>Indirect {entry.type === 'income' ? 'Income' : 'Expense'}</td><td className="px-4 py-3"><span className="font-bold text-slate-900">{entry.category}</span>{entry.note && <span className="mt-1 block text-slate-500">{entry.note}</span>}</td><td className="px-4 py-3">{entry.account}</td><td className="px-4 py-3 text-right font-black">{currency(entry.amount)}</td><td className="px-4 py-3"><span className="flex justify-end gap-1"><button type="button" onClick={() => startEdit(entry)} aria-label={`Edit indirect ${entry.type}`} title="Edit" className="rounded-md p-1.5 text-[#003399] hover:bg-blue-50"><Pencil size={14} /></button><button type="button" onClick={() => deleteEntry(entry)} aria-label={`Delete indirect ${entry.type}`} title="Delete" className="rounded-md p-1.5 text-red-600 hover:bg-red-50"><Trash2 size={14} /></button></span></td></tr>)}
          {!entries.length && <tr><td colSpan={6} className="px-4 py-8 text-center text-sm text-slate-500">No indirect income or expense entries are tagged to this policy.</td></tr>}
        </tbody>
      </table></div>
    </section>
  </section>;
}

function PolicySubPageHeading({ title, customer, policy, onBack }: { title: string; customer: Customer; policy: Policy; onBack: () => void }) {
  return <section>
    <button onClick={onBack} className="manage-print-hide mb-4 inline-flex items-center gap-2 text-sm font-black text-[#003399] hover:underline"><ArrowLeft size={17} />Back to Policy Profile</button>
    <div className="mb-5 rounded-3xl border-2 border-[#FFD700] bg-[#003399] p-5 text-white shadow-[0_0_12px_rgba(250,204,21,0.25)]">
      <p className="text-xs font-black uppercase tracking-[0.16em] text-blue-100">{title}</p>
      <h2 className="mt-1 text-xl font-black">{policy.holderName || customer.name}</h2>
      <p className="mt-1 font-mono text-sm font-bold">Policy No. {policy.number}</p>
    </div>
  </section>;
}

function SummaryBadge({ label, value, color = 'text-slate-950' }: { label: string; value: string | number; color?: string }) {
  return <span className="flex min-h-16 flex-col justify-center rounded-xl bg-slate-50 px-3 py-2"><span className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{label}</span><strong className={`mt-1 break-words text-sm font-black ${color}`}>{value}</strong></span>;
}

function Detail({ label, value }: { label: string; value: string }) {
  return <div className="min-w-0"><p className="text-slate-400">{label}</p><p className="mt-1 break-words font-bold text-slate-800">{value}</p></div>;
}
