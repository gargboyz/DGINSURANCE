import { useEffect, useMemo, useState, type ChangeEvent, type ReactNode } from 'react';
import {
  ArrowLeft,
  CalendarDays,
  Camera,
  ChevronRight,
  Download,
  Eye,
  FileText,
  Filter,
  MapPin,
  Pencil,
  Phone,
  Plus,
  ReceiptText,
  Search,
  Trash2,
  UploadCloud,
  UsersRound,
  X,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { addMonthsPreservingDay, calculatePolicyDates, type AdvisorSettings, type Customer, type CustomerDocument, type Policy, type TransactionType } from '@/appTypes';
import { PolicyFormPage, PolicyProfileView, type PolicyFamilyFields, type PolicyPageChange } from '@/PolicyProfile';

type UpdateCustomers = (updater: (current: Customer[]) => Customer[]) => void;
type ViewProps = { customers: Customer[]; onUpdate: UpdateCustomers; onToast: (message: string) => void; onOpenCustomer: (id: string) => void; onStartTransaction: (type: TransactionType, customerId?: string, policyNumber?: string) => void; onOpenLedger: (customerId: string) => void; onPageChange?: PolicyPageChange; receiptSettings?: AdvisorSettings };
type PolicyDraft = { number: string; holderName: string; planNumber: string; term: string; ppt: string; doc: string; dom: string; lpd: string; mode: string; basicPremium: string; sumAssured: string; dob: string };
type FamilyForm = { name: string; relation: string; address: string; pinCode: string; phone: string; email: string; policies: PolicyDraft[] };
type PolicyImportRow = { number: string; holderName: string; planNumber: string; doc: string; mode: string; basicPremium: string; dob: string };
type PolicyRecord = { customer: Customer; policy: Policy };

const modes = ['Yearly', 'Half-yearly', 'Quarterly', 'Monthly'];
const modeCodes: Record<string, string> = { Yearly: 'YLY', 'Half-yearly': 'HLY', Quarterly: 'QLY', Monthly: 'MLY' };
const currentDate = () => new Date().toISOString().slice(0, 10);
const formatCurrency = (value: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(value);
const formatShortDate = (value: string) => value ? new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(`${value}T00:00:00`)) : '—';
const addressOf = (customer: Customer) => customer.address || customer.city || 'Address not added';
const initials = (name: string) => name.split(' ').map((part) => part[0]).join('').slice(0, 2).toUpperCase();

function emptyPolicyDraft(holderName = ''): PolicyDraft {
  const doc = currentDate();
  const schedule = calculatePolicyDates(doc, 25, 25, 'Yearly');
  return { number: '', holderName, planNumber: '', term: '25', ppt: '25', doc, dom: schedule.dom, lpd: schedule.lpd, mode: 'Yearly', basicPremium: '', sumAssured: '', dob: '' };
}

function formatDobEntry(value: string) {
  const digits = value.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

function dobFromIso(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value.slice(8, 10)}/${value.slice(5, 7)}/${value.slice(0, 4)}` : '';
}

function dobToIso(value: string) {
  const match = value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!match) return '';
  const [, dayText, monthText, yearText] = match;
  const date = new Date(Number(yearText), Number(monthText) - 1, Number(dayText));
  if (Number(yearText) < 1960 || Number(yearText) > new Date().getFullYear() || date.getFullYear() !== Number(yearText) || date.getMonth() !== Number(monthText) - 1 || date.getDate() !== Number(dayText)) return '';
  return `${yearText}-${monthText}-${dayText}`;
}

function draftFromPolicy(policy: Policy, fallbackHolder: string): PolicyDraft {
  const term = policy.term ?? 25;
  const ppt = policy.ppt ?? 25;
  const mode = policy.mode || 'Yearly';
  const schedule = calculatePolicyDates(policy.doc, term, ppt, mode);
  return { number: policy.number, holderName: policy.holderName || fallbackHolder, planNumber: policy.planNumber || policy.plan.match(/\d{3,}/)?.[0] || '', term: String(term), ppt: String(ppt), doc: policy.doc, dom: policy.dom || schedule.dom, lpd: policy.lpd || schedule.lpd, mode, basicPremium: String(policy.premium || ''), sumAssured: policy.sumAssured ? String(policy.sumAssured) : '', dob: dobFromIso(policy.dob || '') };
}

function policyFromDraft(draft: PolicyDraft): Policy {
  const term = Number(draft.term) || 0;
  const ppt = Number(draft.ppt) || 0;
  const mode = draft.mode || 'Yearly';
  const schedule = calculatePolicyDates(draft.doc, term, ppt, mode);
  return { number: draft.number.trim(), plan: draft.planNumber.trim() ? `Plan ${draft.planNumber.trim()}` : 'LIC Policy', mode, doc: draft.doc, premium: Number(draft.basicPremium) || 0, nextDue: draft.lpd || schedule.lpd, holderName: draft.holderName.trim(), planNumber: draft.planNumber.trim(), term, ppt, dom: draft.dom || schedule.dom, lpd: draft.lpd || schedule.lpd, totalInstallments: schedule.totalInstallments, sumAssured: draft.sumAssured ? Number(draft.sumAssured) : undefined, dob: dobToIso(draft.dob) };
}

function netBalance(customer: Customer) {
  const transactionBalance = customer.transactions.reduce((total, transaction) => total + (transaction.type === 'payin' ? transaction.amount : -transaction.amount), 0);
  const indirectBalance = (customer.indirectEntries ?? []).reduce((total, entry) => total + (entry.type === 'income' ? entry.amount : -entry.amount), 0);
  return transactionBalance + indirectBalance;
}

function updateDraft(draft: PolicyDraft, key: keyof PolicyDraft, value: string): PolicyDraft {
  const next = { ...draft, [key]: value };
  if (key === 'doc' || key === 'term' || key === 'ppt' || key === 'mode') {
    const schedule = calculatePolicyDates(next.doc, Number(next.term) || 0, Number(next.ppt) || 0, next.mode);
    next.dom = schedule.dom;
    next.lpd = schedule.lpd;
  }
  return next;
}

export function FamilyAccountsView({ customers, onUpdate, onToast, onStartTransaction, onOpenLedger, onPageChange, receiptSettings }: ViewProps) {
  const [query, setQuery] = useState('');
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [profileId, setProfileId] = useState<string | null>(null);
  const saveFamilyProfile = (customerId: string, patch: Partial<Customer>) => onUpdate((current) => current.map((customer) => customer.id === customerId ? { ...customer, ...patch } : customer));
  const term = query.trim().toLowerCase();
  const filtered = useMemo(() => customers.filter((customer) => !term || [customer.name, customer.phone, customer.address, customer.pinCode, ...customer.policies.map((policy) => `${policy.number} ${policy.holderName || ''}`)].some((value) => value?.toLowerCase().includes(term))), [customers, term]);

  const saveFamily = (form: FamilyForm, mergeNumbers: string[], existingId?: string) => {
    const targetId = existingId ?? editingCustomer?.id ?? `family-${Date.now()}`;
    const selected = customers.flatMap((customer) => customer.policies.map((policy) => ({ customerId: customer.id, policy }))).filter(({ policy, customerId }) => customerId !== targetId && mergeNumbers.includes(policy.number));
    const addedPolicies = [...form.policies.filter((draft) => draft.number.trim()).map(policyFromDraft), ...selected.map(({ policy }) => policy)].filter((policy, index, all) => all.findIndex((item) => item.number === policy.number) === index);
    const movedNumbers = new Set(selected.map(({ policy }) => policy.number));
    const movedTransactions = customers.flatMap((customer) => customer.transactions.filter((transaction) => movedNumbers.has(transaction.policyNumber)));
    const movedIndirectEntries = customers.flatMap((customer) => (customer.indirectEntries ?? []).filter((entry) => entry.tagType === 'policy' && entry.policyNumber && movedNumbers.has(entry.policyNumber)));
    const previousTarget = customers.find((customer) => customer.id === targetId);
    const targetEntries = [...(previousTarget?.indirectEntries ?? []), ...movedIndirectEntries];
    const target: Customer = { id: targetId, name: form.name.trim(), relation: form.relation.trim(), phone: form.phone.trim(), city: form.address.split(',').pop()?.trim() || form.address.trim() || previousTarget?.city || '', address: form.address.trim(), pinCode: form.pinCode.trim(), email: form.email.trim(), profilePhoto: previousTarget?.profilePhoto, documents: previousTarget?.documents, policies: addedPolicies, transactions: [...(previousTarget?.transactions ?? []), ...movedTransactions], indirectEntries: [...new Map(targetEntries.map((entry) => [entry.id, entry])).values()] };
    onUpdate((current) => {
      const withoutMoved = current.filter((customer) => customer.id !== targetId).map((customer) => ({ ...customer, policies: customer.policies.filter((policy) => !movedNumbers.has(policy.number)), transactions: customer.transactions.filter((transaction) => !movedNumbers.has(transaction.policyNumber)), indirectEntries: (customer.indirectEntries ?? []).filter((entry) => !(entry.tagType === 'policy' && entry.policyNumber && movedNumbers.has(entry.policyNumber))) }));
      return editingCustomer ? [...withoutMoved, target] : [...withoutMoved, target];
    });
    setEditingCustomer(null);
    setIsCreating(false);
    onToast(editingCustomer ? 'Family account updated.' : 'Family account created.');
  };

  const profileCustomer = customers.find((customer) => customer.id === profileId) ?? null;
  useEffect(() => { if (profileId && !customers.some((customer) => customer.id === profileId)) setProfileId(null); }, [customers, profileId]);
  if (profileCustomer) return <FamilyProfilePage customer={profileCustomer} customers={customers} onBack={() => { setProfileId(null); onPageChange?.(null); }} onToast={onToast} onUpdate={onUpdate} onSaveFamily={(form, mergeNumbers) => { saveFamily(form, mergeNumbers, profileCustomer.id); }} onStartTransaction={onStartTransaction} onOpenLedger={onOpenLedger} onPageChange={onPageChange} receiptSettings={receiptSettings} />;
  return <section>
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"><div><p className="mb-1 text-xs font-bold uppercase tracking-[0.18em] text-[#003399]">Family management</p><h2 className="text-2xl font-black tracking-tight text-slate-950 sm:text-3xl">Family Accounts</h2><p className="mt-2 text-sm text-slate-500">Keep shared addresses, policy holders, and family balances together.</p></div><button onClick={() => setIsCreating(true)} className="inline-flex h-12 items-center justify-center gap-2 rounded-2xl border-2 border-[#FFD700] bg-[#003399] px-5 text-sm font-black text-white shadow-[0_0_12px_rgba(250,204,21,0.35)] transition hover:bg-[#1E3A8A]"><Plus size={18} />Create Family Account</button></div>
    <div className="relative mb-6"><Search className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={19} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search main party, policy holder, mobile, or policy number" className="h-14 w-full rounded-2xl border-2 border-[#003399] bg-white pl-12 pr-4 text-sm font-medium shadow-sm outline-none transition placeholder:text-slate-400 focus:ring-4 focus:ring-blue-100" /></div>
    <div className="space-y-4">{filtered.map((customer) => <FamilyCard key={customer.id} customer={customer} onPhoto={(photo) => saveFamilyProfile(customer.id, { profilePhoto: photo })} onOpen={() => { setProfileId(customer.id); onPageChange?.('Family Account', () => { setProfileId(null); onPageChange?.(null); }); }} />)}{!filtered.length && <EmptyState icon={<UsersRound size={28} />} title="No family accounts found" text="Try a different name, phone number, or policy number." />}</div>
    {(isCreating || editingCustomer) && <FamilyAccountModal customers={customers} customer={editingCustomer} onClose={() => { setEditingCustomer(null); setIsCreating(false); }} onSave={saveFamily} />}
  </section>;
}

function Avatar({ customer, size, onPhoto }: { customer: Customer; size: 'sm' | 'lg'; onPhoto?: (photo: string) => void }) {
  const dims = size === 'lg' ? 'h-16 w-16 text-xl' : 'h-14 w-14 text-base';
  return <div className={`relative shrink-0 ${size === 'lg' ? 'h-16 w-16' : 'h-14 w-14'}`}><div className={`${dims} grid place-items-center overflow-hidden rounded-full border-2 border-[#FFD700] bg-blue-50 font-black text-[#003399] shadow-[0_0_12px_rgba(250,204,21,0.35)]`}>{customer.profilePhoto ? <img src={customer.profilePhoto} alt={customer.name} className="h-full w-full object-cover" /> : initials(customer.name)}</div>{onPhoto && <label className="absolute -bottom-1 -right-1 cursor-pointer rounded-full border-2 border-white bg-[#003399] p-1.5 text-white transition hover:bg-[#1E3A8A]" title="Upload profile photo"><Camera size={11} /><input type="file" accept="image/png,image/jpeg" className="hidden" onChange={(event) => { const file = event.target.files?.[0]; if (!file) return; const reader = new FileReader(); reader.onload = () => onPhoto(String(reader.result)); reader.readAsDataURL(file); }} /></label>}</div>;
}

function FamilyCard({ customer, onOpen, onPhoto }: { customer: Customer; onOpen: () => void; onPhoto: (photo: string) => void }) {
  return <article onClick={onOpen} className="cursor-pointer rounded-3xl border-2 border-[#003399] bg-white p-4 shadow-sm transition hover:shadow-md sm:p-5"><div className="flex items-center gap-4"><Avatar customer={customer} size="sm" onPhoto={onPhoto} /><div className="min-w-0 flex-1"><h3 className="truncate text-base font-black text-slate-950">{customer.name}</h3><p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500"><Phone size={12} />{customer.phone || 'No mobile added'}</p><p className="mt-1 flex items-start gap-1.5 text-xs text-slate-500"><MapPin size={12} className="mt-0.5 shrink-0" /><span className="line-clamp-2">{addressOf(customer)}{customer.pinCode ? ` · ${customer.pinCode}` : ''}</span></p></div><ChevronRight size={18} className="shrink-0 text-slate-300" /></div></article>;
}

function FamilyProfilePage({ customer, customers, onBack, onToast, onUpdate, onSaveFamily, onStartTransaction, onOpenLedger, onPageChange, receiptSettings }: { customer: Customer; customers: Customer[]; onBack: () => void; onToast: (message: string) => void; onUpdate: UpdateCustomers; onSaveFamily: (form: FamilyForm, mergeNumbers: string[]) => void; onStartTransaction: (type: TransactionType, customerId?: string, policyNumber?: string) => void; onOpenLedger: (customerId: string) => void; onPageChange?: PolicyPageChange; receiptSettings?: AdvisorSettings }) {
  const [showDocuments, setShowDocuments] = useState(false);
  const [showEdit, setShowEdit] = useState(false);
  const [showAddPolicy, setShowAddPolicy] = useState(false);
  const [showMergePolicies, setShowMergePolicies] = useState(false);
  const [mergeNumbers, setMergeNumbers] = useState<string[]>([]);
  const [openPolicy, setOpenPolicy] = useState<Policy | null>(null);
  const balance = netBalance(customer);
  const selectedRecord = openPolicy ? { customer, policy: customer.policies.find((policy) => policy.number === openPolicy.number) ?? openPolicy } : null;
  const returnToFamily = () => onPageChange?.('Family Account', onBack);
  const openDocuments = () => {
    setShowDocuments(true);
    onPageChange?.('Attach Documents', () => { setShowDocuments(false); returnToFamily(); });
  };
  const openAddPolicy = () => {
    setShowAddPolicy(true);
    onPageChange?.('Add New Policy', () => { setShowAddPolicy(false); returnToFamily(); });
  };
  const availablePolicies = customers.flatMap((source) => source.id === customer.id ? [] : source.policies.map((policy) => ({ source, policy }))).filter(({ policy }) => !customer.policies.some((linked) => linked.number === policy.number));
  const mergeSelectedPolicies = () => {
    const selected = availablePolicies.filter(({ policy }) => mergeNumbers.includes(policy.number));
    if (!selected.length) return;
    const selectedNumbers = new Set(selected.map(({ policy }) => policy.number));
    const movedEntries = customers.flatMap((source) => (source.indirectEntries ?? []).filter((entry) => entry.tagType === 'policy' && entry.policyNumber && selectedNumbers.has(entry.policyNumber)));
    onUpdate((current) => current.map((item) => item.id === customer.id
      ? { ...item, policies: [...item.policies, ...selected.map(({ policy }) => policy)], transactions: [...item.transactions, ...current.flatMap((source) => source.transactions.filter((transaction) => selectedNumbers.has(transaction.policyNumber)))], indirectEntries: [...new Map([...(item.indirectEntries ?? []), ...movedEntries].map((entry) => [entry.id, entry])).values()] }
      : { ...item, policies: item.policies.filter((policy) => !selectedNumbers.has(policy.number)), transactions: item.transactions.filter((transaction) => !selectedNumbers.has(transaction.policyNumber)), indirectEntries: (item.indirectEntries ?? []).filter((entry) => !(entry.tagType === 'policy' && entry.policyNumber && selectedNumbers.has(entry.policyNumber))) }));
    setMergeNumbers([]);
    setShowMergePolicies(false);
    onToast(`${selected.length} ${selected.length === 1 ? 'policy' : 'policies'} linked to this family.`);
  };
  const saveDocument = (document: CustomerDocument) => { onUpdate((current) => current.map((item) => item.id === customer.id ? { ...item, documents: [document, ...(item.documents ?? [])] } : item)); onToast(`${document.label} added to the vault.`); };
  const deleteDocument = (id: string) => { onUpdate((current) => current.map((item) => item.id === customer.id ? { ...item, documents: (item.documents ?? []).filter((document) => document.id !== id) } : item)); onToast('Document deleted.'); };
  if (selectedRecord) return <PolicyProfileView customer={selectedRecord.customer} policy={selectedRecord.policy} customers={customers} onBack={() => { setOpenPolicy(null); returnToFamily(); }} onUpdate={onUpdate} onToast={onToast} onPageChange={onPageChange} onStartTransaction={onStartTransaction} receiptSettings={receiptSettings} />;
  if (showAddPolicy) return <PolicyFormPage customers={customers} family={customer} onCancel={returnToFamily} onSave={(policy) => {
    onUpdate((current) => current.map((item) => item.id === customer.id ? { ...item, policies: [...item.policies.filter((existing) => existing.number !== policy.number), policy] } : item));
    setShowAddPolicy(false);
    returnToFamily();
    onToast('Policy added to the family account.');
  }} />;
  if (showDocuments) return <FamilyDocumentsPage documents={customer.documents ?? []} onBack={() => { setShowDocuments(false); returnToFamily(); }} onSave={saveDocument} onDelete={deleteDocument} />;
  return <section>
    <button onClick={onBack} className="mb-5 inline-flex items-center gap-2 text-sm font-black text-[#003399] hover:underline"><ArrowLeft size={17} />Back to Family Accounts</button>
    <div className="mb-5 rounded-3xl border-2 border-[#FFD700] bg-[#003399] p-4 text-white shadow-[0_0_12px_rgba(250,204,21,0.35)] sm:p-5">
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
        <div className="flex min-w-0 items-center gap-4"><Avatar customer={customer} size="lg" onPhoto={(photo) => { onUpdate((current) => current.map((item) => item.id === customer.id ? { ...item, profilePhoto: photo } : item)); onToast('Profile photo updated.'); }} /><div className="min-w-0"><h2 className="text-xl font-black tracking-tight">{customer.name}</h2><p className="mt-1 flex items-center gap-1.5 text-xs text-blue-100"><Phone size={12} />{customer.phone || 'No mobile added'}</p><p className="mt-1 flex items-start gap-1.5 text-xs leading-5 text-blue-100"><MapPin size={12} className="mt-0.5 shrink-0" /><span>{[customer.relation, customer.address || `Full address not added${customer.city ? ` · City: ${customer.city}` : ''}`, customer.pinCode ? `Pin Code ${customer.pinCode}` : ''].filter(Boolean).join(', ')}</span></p></div></div>
        <div className="rounded-2xl bg-white/10 px-4 py-3 sm:min-w-48 sm:text-right"><p className="text-[10px] font-bold uppercase tracking-wider text-blue-100">Total family net balance</p><p className={`mt-1 text-xl font-black ${balance >= 0 ? 'text-emerald-300' : 'text-red-300'}`}>{balance < 0 ? '-' : ''}{formatCurrency(Math.abs(balance))}</p></div>
      </div>
      <button onClick={() => setShowEdit((open) => !open)} className="mt-4 inline-flex h-10 items-center justify-center gap-2 rounded-xl border-2 border-[#FFD700] bg-white/10 px-5 text-sm font-black text-white transition hover:bg-white/20"><Pencil size={16} />Edit</button>
    </div>
    {showEdit && <div className="mb-5 rounded-3xl border-2 border-[#003399] bg-white shadow-sm sm:p-1"><FamilyAccountModal customers={customers} customer={customer} inline personalOnly onClose={() => setShowEdit(false)} onSave={(form, mergeNumbers) => { onSaveFamily(form, mergeNumbers); setShowEdit(false); }} /></div>}
    <button onClick={openDocuments} className="mb-6 flex w-full items-center gap-3 rounded-2xl border-2 border-[#003399] bg-white px-4 py-3 text-left shadow-sm transition hover:bg-blue-50"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-blue-50 text-[#003399]"><FileText size={19} /></span><span className="min-w-0 flex-1"><span className="block text-sm font-black text-slate-900">Attach Documents</span><span className="mt-0.5 block text-xs text-slate-500">{(customer.documents ?? []).length} attached {(customer.documents ?? []).length === 1 ? 'document' : 'documents'}</span></span><ChevronRight size={18} className="text-slate-400" /></button>
    <div className="mb-5 rounded-3xl border-2 border-[#003399] bg-white p-5 shadow-sm sm:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[0.16em] text-slate-400">Linked policies</p><h3 className="mt-1 text-lg font-extrabold text-slate-950">Family policies</h3></div><span className="rounded-full bg-blue-50 px-3 py-1.5 text-xs font-bold text-[#003399]">{customer.policies.length} policies</span></div>
      <div className="mb-4 flex flex-wrap gap-2"><button onClick={openAddPolicy} className="inline-flex h-10 items-center gap-2 rounded-xl border-2 border-[#FFD700] bg-[#003399] px-4 text-xs font-black text-white hover:bg-blue-800"><Plus size={15} />Add Policy</button><button onClick={() => setShowMergePolicies((open) => !open)} className="inline-flex h-10 items-center gap-2 rounded-xl border-2 border-[#003399] bg-white px-4 text-xs font-black text-[#003399] hover:bg-blue-50"><UsersRound size={15} />Merge Existing Policy</button><button onClick={() => onOpenLedger(customer.id)} className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-xs font-black text-slate-700 hover:bg-slate-50"><ReceiptText size={15} />Open Ledger</button></div>
      {showMergePolicies && <div className="mb-4 rounded-2xl border-2 border-[#003399] bg-blue-50/50 p-4"><div className="max-h-52 space-y-2 overflow-y-auto">{availablePolicies.map(({ source, policy }) => <label key={`${source.id}-${policy.number}`} className="flex cursor-pointer items-center gap-3 rounded-xl bg-white p-3"><input type="checkbox" checked={mergeNumbers.includes(policy.number)} onChange={() => setMergeNumbers((current) => current.includes(policy.number) ? current.filter((number) => number !== policy.number) : [...current, policy.number])} className="h-4 w-4 accent-[#003399]" /><span className="min-w-0"><span className="block text-xs font-black text-slate-900">{policy.number} · {policy.holderName || source.name}</span><span className="block truncate text-[11px] text-slate-500">Currently under {source.name}</span></span></label>)}{!availablePolicies.length && <p className="py-4 text-center text-xs text-slate-500">There are no unlinked policies to merge.</p>}</div><button disabled={!mergeNumbers.length} onClick={mergeSelectedPolicies} className="mt-3 rounded-xl bg-[#003399] px-4 py-2.5 text-xs font-black text-white disabled:opacity-50">Merge selected policies</button></div>}
      <div className="space-y-3">{customer.policies.map((policy) => <button key={policy.number} onClick={() => { setOpenPolicy(policy); onPageChange?.('Policy Profile', () => { setOpenPolicy(null); returnToFamily(); }); }} className="flex w-full items-center justify-between gap-3 rounded-2xl border-2 border-[#003399] bg-white p-4 text-left transition hover:bg-blue-50"><span className="min-w-0"><span className="block font-mono text-sm font-black tracking-wide text-[#003399]">{policy.number}</span><span className="mt-1 block truncate text-xs font-bold text-slate-800">{policy.holderName || customer.name} · {policy.planNumber || policy.plan}</span><span className="mt-1 block text-[11px] text-slate-500">DOB: {policy.dob ? formatShortDate(policy.dob) : 'Not added'}</span></span><span className="text-right"><span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">FUP</span><span className="mt-0.5 block text-xs font-black text-[#003399]">{formatShortDate(policy.nextDue)}</span></span></button>)}{!customer.policies.length && <p className="rounded-xl border border-dashed border-slate-300 px-4 py-5 text-center text-xs text-slate-500">No policies linked yet. Add a new policy or merge an existing one.</p>}</div>
    </div>
  </section>;
}

function FamilyDocumentsPage({ documents, onBack, onSave, onDelete }: { documents: CustomerDocument[]; onBack: () => void; onSave: (document: CustomerDocument) => void; onDelete: (id: string) => void }) {
  const [label, setLabel] = useState('');
  const [file, setFile] = useState<{ name: string; mimeType: string; dataUrl: string } | null>(null);
  const [previewDocument, setPreviewDocument] = useState<CustomerDocument | null>(null);
  const [fileError, setFileError] = useState('');
  const chooseFile = (event: ChangeEvent<HTMLInputElement>) => {
    const chosen = event.target.files?.[0];
    if (!chosen) return;
    if (!['application/pdf', 'image/jpeg', 'image/png'].includes(chosen.type)) {
      setFileError('Choose a PDF, JPG, or PNG file.');
      event.target.value = '';
      return;
    }
    setFileError('');
    const reader = new FileReader();
    reader.onload = () => setFile({ name: chosen.name, mimeType: chosen.type, dataUrl: String(reader.result) });
    reader.onerror = () => setFileError('Unable to read this document. Please try another file.');
    reader.readAsDataURL(chosen);
    event.target.value = '';
  };
  const save = () => {
    if (!label.trim() || !file) return;
    onSave({ id: `doc-${Date.now()}`, label: label.trim(), fileName: file.name, mimeType: file.mimeType, dataUrl: file.dataUrl, createdAt: new Date().toISOString() });
    setLabel('');
    setFile(null);
  };
  return <section>
    <button onClick={onBack} className="manage-print-hide mb-5 inline-flex items-center gap-2 text-sm font-black text-[#003399] hover:underline"><ArrowLeft size={17} />Back to Family Account</button>
    <div className="mb-5 rounded-3xl border-2 border-[#FFD700] bg-[#003399] p-5 text-white"><p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-100">Family documents</p><h2 className="mt-1 text-2xl font-black">Attach Documents</h2></div>
    <div className="mb-5 rounded-3xl border-2 border-[#003399] bg-white p-5 shadow-sm">
      <h3 className="text-base font-black text-slate-950">Add Document</h3>
      <div className="mt-4 grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
        <Field label="Document title / name"><input value={label} onChange={(event) => setLabel(event.target.value)} placeholder="Aadhaar Card, PAN Card, Policy Bond" className="field" /></Field>
        <Field label="PDF or image file"><input type="file" accept="application/pdf,image/jpeg,image/png" onChange={chooseFile} className="field file:mr-3 file:rounded-lg file:border-0 file:bg-blue-50 file:px-3 file:py-2 file:text-xs file:font-bold file:text-[#003399]" /><span className="mt-1 block truncate text-[11px] text-slate-500">{file?.name ?? 'PDF, JPG, or PNG'}</span></Field>
        <button disabled={!label.trim() || !file} onClick={save} className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border-2 border-[#FFD700] bg-[#003399] px-5 text-sm font-black text-white disabled:cursor-not-allowed disabled:opacity-50"><Plus size={16} />Add Document</button>
      </div>
      {fileError && <p role="alert" className="mt-3 text-xs font-bold text-red-600">{fileError}</p>}
    </div>
    <div className="rounded-3xl border-2 border-[#003399] bg-white p-5 shadow-sm">
      <div className="mb-4 flex items-center justify-between gap-3"><h3 className="text-base font-black text-slate-950">Attached documents</h3><span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-bold text-[#003399]">{documents.length}</span></div>
      <div className="divide-y divide-slate-100">{documents.map((document) => <div key={document.id} className="flex flex-col gap-3 py-3 first:pt-0 sm:flex-row sm:items-center"><div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-blue-50 text-[#003399]"><FileText size={18} /></div><div className="min-w-0 flex-1"><p className="truncate text-sm font-black text-slate-900">{document.label}</p><p className="truncate text-xs text-slate-500">{document.fileName}</p></div><div className="grid grid-cols-3 gap-2 sm:flex"><button onClick={() => setPreviewDocument(document)} className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border-2 border-[#003399] px-3 text-xs font-black text-[#003399] hover:bg-blue-50"><Eye size={14} />View</button><a href={document.dataUrl} download={document.fileName || document.label} className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border-2 border-[#003399] px-3 text-xs font-black text-[#003399] hover:bg-blue-50"><Download size={14} />Download</a><button onClick={() => onDelete(document.id)} className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border-2 border-red-500 px-3 text-xs font-black text-red-600 hover:bg-red-50"><Trash2 size={14} />Delete</button></div></div>)}{!documents.length && <p className="py-8 text-center text-sm text-slate-500">No documents saved for this family yet.</p>}</div>
    </div>
    {previewDocument && <ModalShell title={previewDocument.label} eyebrow="Document preview" onClose={() => setPreviewDocument(null)}><div className="max-h-[65vh] overflow-auto rounded-xl bg-slate-100 p-2">{previewDocument.mimeType.startsWith('image/') ? <img src={previewDocument.dataUrl} alt={previewDocument.label} className="mx-auto max-h-[60vh] object-contain" /> : <iframe title={previewDocument.label} src={previewDocument.dataUrl} className="h-[60vh] w-full rounded-lg bg-white" />}</div><div className="mt-4 flex justify-end"><a href={previewDocument.dataUrl} download={previewDocument.fileName || previewDocument.label} className="inline-flex h-10 items-center gap-2 rounded-xl border-2 border-[#003399] px-4 text-sm font-black text-[#003399] hover:bg-blue-50"><Download size={15} />Download</a></div></ModalShell>}
  </section>;
}

function FamilyAccountModal({ customers, customer, onClose, onSave, inline, personalOnly }: { customers: Customer[]; customer: Customer | null; onClose: () => void; onSave: (form: FamilyForm, mergeNumbers: string[]) => void; inline?: boolean; personalOnly?: boolean }) {
  const [form, setForm] = useState<FamilyForm>(() => customer ? { name: customer.name, relation: customer.relation || '', address: customer.address || '', pinCode: customer.pinCode || '', phone: customer.phone, email: customer.email || '', policies: customer.policies.map((policy) => draftFromPolicy(policy, customer.name)) } : { name: '', relation: '', address: '', pinCode: '', phone: '', email: '', policies: [] });
  const [mergeOpen, setMergeOpen] = useState(false);
  const [mergeSearch, setMergeSearch] = useState('');
  const [mergeNumbers, setMergeNumbers] = useState<string[]>([]);
  const available = customers.flatMap((item) => item.policies.map((policy) => ({ customer: item, policy }))).filter(({ customer: item, policy }) => item.id !== customer?.id && (!mergeSearch.trim() || `${item.name} ${policyText(policy)}`.toLowerCase().includes(mergeSearch.trim().toLowerCase())));
  const update = (key: keyof Omit<FamilyForm, 'policies'>, value: string) => setForm((current) => ({ ...current, [key]: value }));
  const updatePolicy = (index: number, key: keyof PolicyDraft, value: string) => setForm((current) => ({ ...current, policies: current.policies.map((policy, itemIndex) => itemIndex === index ? updateDraft(policy, key, value) : policy) }));
  const personalFields = <section><SectionHeading number="01" title="Family profile details" text="Enter the complete postal address, including village or mohalla, post office, district, and pin code." /><div className="grid gap-4 sm:grid-cols-2"><Field label="Main party name"><input value={form.name} onChange={(event) => update('name', event.target.value)} placeholder="Head of family" className="field" /></Field><Field label="Relation"><select value={form.relation} onChange={(event) => update('relation', event.target.value)} className="field"><option value="">Select relation (optional)</option><option value="S/O">S/o</option><option value="W/O">W/o</option><option value="D/O">D/o</option></select></Field><Field label="Mobile number"><input value={form.phone} onChange={(event) => update('phone', event.target.value)} placeholder="+91 98765 43210" className="field" /></Field><Field label="Pin code"><input value={form.pinCode} onChange={(event) => update('pinCode', event.target.value)} placeholder="143001" className="field" /></Field><Field label="Full address (village / mohalla, P.O., district)" wide><textarea value={form.address} onChange={(event) => update('address', event.target.value)} placeholder="Village / Mohalla, Post Office, District" className="min-h-24 w-full resize-y rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm outline-none focus:border-[#003399] focus:ring-4 focus:ring-blue-100" /></Field><Field label="Email ID (optional)" wide><input type="email" value={form.email} onChange={(event) => update('email', event.target.value)} placeholder="family@example.com" className="field" /></Field></div></section>;
  const policyFields = <section><SectionHeading number="02" title="Link / add policies" text="Merge existing policies or add new policy details under this family." /><button onClick={() => setMergeOpen((open) => !open)} className="mb-4 inline-flex items-center gap-2 rounded-xl border-2 border-[#003399] px-4 py-2.5 text-sm font-black text-[#003399] transition hover:bg-blue-50"><UsersRound size={17} />Merge Existing Policies {mergeNumbers.length ? `(${mergeNumbers.length})` : ''}</button>{mergeOpen && <div className="mb-5 rounded-2xl border-2 border-[#003399] bg-blue-50/50 p-4"><div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} /><input value={mergeSearch} onChange={(event) => setMergeSearch(event.target.value)} placeholder="Search available policies" className="h-11 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-3 text-sm outline-none focus:border-[#003399]" /></div><div className="mt-3 max-h-48 space-y-2 overflow-y-auto">{available.map(({ customer: source, policy }) => <label key={policy.number} className="flex cursor-pointer items-center gap-3 rounded-xl bg-white p-3"><input type="checkbox" checked={mergeNumbers.includes(policy.number)} onChange={() => setMergeNumbers((current) => current.includes(policy.number) ? current.filter((number) => number !== policy.number) : [...current, policy.number])} className="h-4 w-4 accent-[#003399]" /><span className="min-w-0"><span className="block text-xs font-black text-slate-900">{policy.number} · {policy.holderName || source.name}</span><span className="block truncate text-[11px] text-slate-500">Currently under {source.name}</span></span></label>)}{!available.length && <p className="py-4 text-center text-xs text-slate-500">No available policies match this search.</p>}</div></div>}<div className="space-y-4">{form.policies.map((policy, index) => <PolicyEditor key={`${policy.number}-${index}`} index={index} policy={policy} onChange={updatePolicy} onRemove={() => setForm((current) => ({ ...current, policies: current.policies.filter((_, itemIndex) => itemIndex !== index) }))} />)}</div><button onClick={() => setForm((current) => ({ ...current, policies: [...current.policies, emptyPolicyDraft(form.name)] }))} className="mt-4 inline-flex items-center gap-2 text-sm font-black text-[#003399] hover:underline"><Plus size={16} />Add More Policy</button></section>;
  const body = <><div className="space-y-6">{personalFields}{!personalOnly && policyFields}</div><div className="mt-7 flex flex-col-reverse gap-3 border-t border-slate-200 pt-5 sm:flex-row sm:justify-end"><button onClick={onClose} className="rounded-xl px-5 py-3 text-sm font-bold text-slate-500 hover:bg-slate-100">Cancel</button><button disabled={!form.name.trim() || !form.phone.trim()} onClick={() => onSave(form, personalOnly ? [] : mergeNumbers)} className="rounded-xl bg-[#003399] px-5 py-3 text-sm font-black text-white transition enabled:hover:bg-[#1E3A8A] disabled:cursor-not-allowed disabled:opacity-50">{personalOnly ? 'Save Profile' : form.policies.length ? 'Save Policy & Family Account' : 'Save Family Account'}</button></div></>;
  if (inline) return body;
  return <ModalShell title={customer ? 'Edit Family Account' : 'Create Family Account'} eyebrow="Family account" onClose={onClose} wide>{body}</ModalShell>;
}

export function PolicyListView({ customers, onUpdate, onToast, onStartTransaction, onPageChange, receiptSettings }: ViewProps) {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  const [mode, setMode] = useState('all');
  const [plan, setPlan] = useState('all');
  const [dateType, setDateType] = useState('fup');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [isAdding, setIsAdding] = useState(false);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const allPolicies = useMemo(() => customers.flatMap((customer) => customer.policies.map((policy) => ({ customer, policy }))), [customers]);
  const plans = useMemo(() => [...new Set(allPolicies.map(({ policy }) => policy.planNumber || policy.plan))].filter(Boolean).sort(), [allPolicies]);
  const inforceCount = allPolicies.filter(({ policy }) => !policyIsLapsed(policy)).length;
  const lapsedCount = allPolicies.length - inforceCount;
  const selectedRecord = selectedKey ? allPolicies.find(({ policy }) => policy.number === selectedKey) ?? null : null;
  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return allPolicies.filter(({ customer, policy }) => {
      const holder = policy.holderName || customer.name;
      const matchesText = !term || `${policy.number} ${holder} ${customer.name}`.toLowerCase().includes(term);
      const matchesStatus = status === 'all' || (status === 'lapsed' ? policyIsLapsed(policy) : !policyIsLapsed(policy));
      const matchesMode = mode === 'all' || modeCodes[policy.mode] === mode;
      const matchesPlan = plan === 'all' || (policy.planNumber || policy.plan) === plan;
      const dateValue = dateType === 'doc' ? policy.doc : dateType === 'maturity' ? policy.dom : dateType === 'custom' ? policy.customDate : (policy.nextDue || policy.lpd);
      const matchesFrom = !fromDate || Boolean(dateValue && dateValue >= fromDate);
      const matchesTo = !toDate || Boolean(dateValue && dateValue <= toDate);
      return matchesText && matchesStatus && matchesMode && matchesPlan && matchesFrom && matchesTo;
    });
  }, [allPolicies, dateType, fromDate, mode, plan, query, status, toDate]);

  const closeAdd = () => {
    setIsAdding(false);
    onPageChange?.(null);
  };
  const openAdd = () => {
    setIsAdding(true);
    onPageChange?.('Add New Policy', closeAdd);
  };
  const openProfile = (record: PolicyRecord) => {
    setSelectedKey(record.policy.number);
    onPageChange?.('Policy Profile', () => {
      setSelectedKey(null);
      onPageChange?.(null);
    });
  };
  const saveNewPolicy = (policy: Policy, familyFields: PolicyFamilyFields) => {
    onUpdate((current) => {
      if (familyFields.customerId) {
        return current.map((customer) => customer.id === familyFields.customerId
          ? { ...customer, policies: [...customer.policies.filter((item) => item.number !== policy.number), policy] }
          : customer);
      }
      const name = familyFields.name || policy.holderName || 'Policyholder';
      return [...current, {
        id: `family-${Date.now()}-${policy.number}`,
        name,
        phone: familyFields.phone,
        city: familyFields.address.split(',').pop()?.trim() || '',
        address: familyFields.address,
        pinCode: familyFields.pinCode,
        email: familyFields.email,
        policies: [policy],
        transactions: [],
      }];
    });
    closeAdd();
    onToast('Policy added to the master list.');
  };
  const importPolicies = (rows: PolicyImportRow[]) => {
    let imported = 0;
    onUpdate((current) => {
      const next = current.map((customer) => ({ ...customer, policies: [...customer.policies] }));
      rows.forEach((row) => {
        if (!row.number || !row.holderName) return;
        const existing = next.find((customer) => customer.name.trim().toLowerCase() === row.holderName.trim().toLowerCase());
        const importedPolicy = policyFromDraft({
          ...emptyPolicyDraft(row.holderName),
          number: row.number,
          holderName: row.holderName,
          planNumber: row.planNumber,
          doc: row.doc,
          dom: '',
          lpd: '',
          mode: modes.includes(row.mode) ? row.mode : 'Yearly',
          basicPremium: row.basicPremium,
          dob: dobFromIso(row.dob),
        });
        if (existing) existing.policies = [...existing.policies.filter((item) => item.number !== importedPolicy.number), importedPolicy];
        else next.push({ id: `family-${Date.now()}-${row.number}`, name: row.holderName, phone: '', city: '', address: '', pinCode: '', email: '', policies: [importedPolicy], transactions: [] });
        imported += 1;
      });
      return next;
    });
    setIsImportOpen(false);
    onToast(`${imported} ${imported === 1 ? 'policy' : 'policies'} imported.`);
  };

  if (selectedRecord) return <PolicyProfileView customer={selectedRecord.customer} policy={selectedRecord.policy} customers={customers} onBack={() => { setSelectedKey(null); onPageChange?.(null); }} onUpdate={onUpdate} onToast={onToast} onPageChange={onPageChange} onStartTransaction={onStartTransaction} receiptSettings={receiptSettings} />;
  if (isAdding) return <PolicyFormPage customers={customers} onCancel={closeAdd} onSave={saveNewPolicy} />;

  return <section>
    <div className="mb-5 flex items-center justify-between gap-3"><div><p className="mb-1 text-xs font-bold uppercase tracking-[0.18em] text-[#003399]">Master register</p><h2 className="text-2xl font-black tracking-tight text-slate-950 sm:text-3xl">Master Policy List</h2></div><button onClick={() => setIsImportOpen(true)} className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl border-2 border-[#003399] bg-white px-4 text-xs font-black text-[#003399] transition hover:bg-blue-50"><UploadCloud size={16} />Bulk Import</button></div>
    <div className="mb-5 rounded-2xl border-2 border-[#003399] bg-white p-4 shadow-sm">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <SummaryCount label="Total Policies" value={allPolicies.length} />
        <SummaryCount label="Inforce" value={inforceCount} color="text-emerald-700" />
        <SummaryCount label="Lapsed" value={lapsedCount} color="text-red-600" />
        <button onClick={() => setIsSearchOpen((open) => !open)} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-slate-200 px-3 text-xs font-black text-[#003399] hover:bg-blue-50"><Search size={16} />Search</button>
        <button onClick={() => setIsFilterOpen((open) => !open)} aria-expanded={isFilterOpen} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-slate-200 px-3 text-xs font-black text-[#003399] hover:bg-blue-50"><Filter size={16} />Filter</button>
      </div>
      {isSearchOpen && <div className="relative mt-4"><Search className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} /><input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search policy number, holder, or family" className="h-12 w-full rounded-xl border border-slate-200 bg-white pl-11 pr-4 text-sm outline-none focus:border-[#003399] focus:ring-4 focus:ring-blue-100" /></div>}
      {isFilterOpen && <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <FilterSelect label="Status" value={status} onChange={setStatus} options={ [['all', 'All'], ['inforce', 'Inforce'], ['lapsed', 'Lapsed']] } />
          <FilterSelect label="Mode" value={mode} onChange={setMode} options={ [['all', 'All'], ...modes.map((item) => [modeCodes[item], modeCodes[item]])] } />
          <FilterSelect label="Plan / Table" value={plan} onChange={setPlan} options={ [['all', 'All Plans'], ...plans.map((item) => [item, item])] } />
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <FilterSelect label="Date Range Type" value={dateType} onChange={setDateType} options={ [['doc', 'DOC'], ['fup', 'Next Due (FUP)'], ['maturity', 'Maturity'], ['custom', 'Custom Date']] } />
          <label className="block text-xs font-bold text-slate-500">From Date<input type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} className="field mt-2" /></label>
          <label className="block text-xs font-bold text-slate-500">To Date<input type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} className="field mt-2" /></label>
        </div>
      </div>}
    </div>
    <p className="mb-3 text-sm font-bold text-slate-500">{filtered.length} matching {filtered.length === 1 ? 'policy' : 'policies'}</p>
    <div className="space-y-3">{filtered.map((record) => <PolicyCard key={`${record.customer.id}-${record.policy.number}`} record={record} onOpen={() => openProfile(record)} />)}{!filtered.length && <EmptyState icon={<FileText size={28} />} title="No policies match these filters" text="Try changing the search or filters, or add a new policy." />}</div>
    <button onClick={openAdd} aria-label="Add New Policy" title="Add New Policy" className="fixed bottom-24 right-5 z-20 grid h-14 w-14 place-items-center rounded-full border-2 border-[#FFD700] bg-[#003399] text-white shadow-[0_0_16px_rgba(250,204,21,0.5)] transition hover:scale-105 hover:bg-[#1E3A8A] sm:right-8"><Plus size={27} /></button>
    {isImportOpen && <PolicyImportModal onClose={() => setIsImportOpen(false)} onImport={importPolicies} />}
  </section>;
}

function policyIsLapsed(policy: Policy) {
  const due = policy.nextDue || policy.lpd || policy.doc;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) return false;
  return currentDate() > addMonthsPreservingDay(due, 6);
}

function PolicyCard({ record, onOpen }: { record: PolicyRecord; onOpen: () => void }) {
  const { customer, policy } = record;
  const lapsed = policyIsLapsed(policy);
  return <button onClick={onOpen} className="flex w-full items-center justify-between gap-4 rounded-2xl border-2 border-[#003399] bg-white p-4 text-left shadow-sm transition hover:bg-blue-50 hover:shadow-md sm:p-5">
    <span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="font-mono text-sm font-black tracking-wide text-[#003399]">{policy.number}</span><span className={`text-xs font-black ${lapsed ? 'text-red-600' : 'text-emerald-700'}`}>({lapsed ? 'Lapsed' : 'Inforce'})</span></span><span className="mt-2 block truncate text-sm font-bold text-slate-900">{policy.holderName || customer.name}</span></span>
    <span className="shrink-0 text-right"><span className="block text-lg font-black text-slate-950 sm:text-xl">{formatCurrency(policy.premium)}</span><span className="mt-1 block text-[11px] font-semibold text-slate-500">{modeCodes[policy.mode] || policy.mode || '—'} · FUP {formatShortDate(policy.nextDue || policy.lpd || '')}</span></span>
  </button>;
}

function PolicyImportModal({ onClose, onImport }: { onClose: () => void; onImport: (rows: PolicyImportRow[]) => void }) {
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState<PolicyImportRow[]>([]);
  const [error, setError] = useState('');
  const handleFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setError('');
    setRows([]);
    try {
      const buffer = await file.arrayBuffer();
      const extension = file.name.split('.').pop()?.toLowerCase();
      const parsed = extension === 'pdf'
        ? await parsePdf(buffer)
        : extension === 'txt'
          ? parseDelimitedText(new TextDecoder().decode(buffer))
          : parseWorkbook(buffer);
      setRows(parsed);
      if (!parsed.length) setError('No policy rows were found. Use headings for Policy Number and Policy Holder Name; DOB is optional.');
    } catch (reason) {
      console.error('Policy import failed.', reason);
      setError(reason instanceof Error ? `Unable to read this file: ${reason.message}` : 'Unable to read this file. Check its format and try again.');
    }
  };
  return <ModalShell title="Bulk Import Policies" eyebrow="Preview before adding" onClose={onClose} wide>
    <div className="rounded-2xl bg-blue-50 p-4 text-sm text-[#003399]"><p className="font-black">CSV, Excel (.xlsx / .xls), TXT, and PDF policy lists</p><p className="mt-1 text-xs leading-5 text-blue-800/70">The first row should contain column headings. DOB is optional and remains blank when absent. Review the preview before importing into the master list.</p></div>
    <label className="mt-5 flex cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[#003399] bg-white px-4 py-6 text-sm font-black text-[#003399] transition hover:bg-blue-50"><UploadCloud size={20} />{fileName || 'Choose import file'}<input type="file" accept=".csv,.xlsx,.xls,.txt,.pdf" onChange={handleFile} className="hidden" /></label>
    {error && <p role="alert" className="mt-3 text-xs font-bold text-red-600">{error}</p>}
    {rows.length > 0 && <div className="mt-5 overflow-x-auto rounded-2xl border-2 border-[#003399] bg-white"><table className="w-full min-w-[700px] text-left text-xs"><thead className="bg-blue-50 text-[#003399]"><tr><th className="px-3 py-3 font-black">Policy number</th><th className="px-3 py-3 font-black">Holder</th><th className="px-3 py-3 font-black">DOB</th><th className="px-3 py-3 font-black">Plan</th><th className="px-3 py-3 font-black">DOC</th><th className="px-3 py-3 font-black">Mode</th><th className="px-3 py-3 font-black">Premium</th></tr></thead><tbody className="divide-y divide-slate-100">{rows.slice(0, 10).map((row) => <tr key={`${row.number}-${row.holderName}`}><td className="px-3 py-3 font-mono font-bold">{row.number}</td><td className="px-3 py-3 font-bold">{row.holderName}</td><td className="px-3 py-3">{row.dob ? formatShortDate(row.dob) : '—'}</td><td className="px-3 py-3">{row.planNumber || '—'}</td><td className="px-3 py-3">{row.doc || '—'}</td><td className="px-3 py-3">{row.mode}</td><td className="px-3 py-3">{row.basicPremium || '—'}</td></tr>)}</tbody></table>{rows.length > 10 && <p className="px-3 py-3 text-xs text-slate-500">Showing first 10 of {rows.length} rows.</p>}</div>}
    <ModalActions onClose={onClose} primary={`Import ${rows.length || ''} Policies`} onPrimary={() => onImport(rows)} disabled={!rows.length} />
  </ModalShell>;
}

function parseWorkbook(buffer: ArrayBuffer): PolicyImportRow[] { const workbook = XLSX.read(buffer, { type: 'array', cellDates: true }); const sheetName = workbook.SheetNames[0]; const sheet = sheetName ? workbook.Sheets[sheetName] : undefined; if (!sheet) throw new Error('The workbook contains no sheets.'); const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' }); return rows.map(toImportRow).filter((row) => row.number || row.holderName); }
function parseDelimitedText(text: string): PolicyImportRow[] { const lines = text.replace(/\r/g, '').split('\n').map((line) => line.trim()).filter(Boolean); if (!lines.length) return []; const delimiter = lines[0].includes('\t') ? '\t' : ','; const headers = lines[0].split(delimiter).map(normalizeHeader); return lines.slice(1).map((line) => { const values = line.split(delimiter); const record: Record<string, unknown> = {}; headers.forEach((header, index) => { record[header] = values[index]?.trim() || ''; }); return toImportRow(record); }).filter((row) => row.number || row.holderName); }
function normalizeHeader(value: string) { return value.toLowerCase().replace(/[^a-z0-9]/g, ''); }
function normalizeImportDate(value: unknown) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
  if (typeof value === 'number') {
    const parts = XLSX.SSF.parse_date_code(value);
    return parts ? `${parts.y}-${String(parts.m).padStart(2, '0')}-${String(parts.d).padStart(2, '0')}` : '';
  }
  const date = String(value ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(date)) return date;
  const localized = date.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (localized) return `${localized[3]}-${localized[2].padStart(2, '0')}-${localized[1].padStart(2, '0')}`;
  return '';
}
function toImportRow(record: Record<string, unknown>): PolicyImportRow {
  const entries = Object.entries(record);
  const valueFor = (keys: string[]) => {
    const normalizedKeys = keys.map(normalizeHeader);
    return entries.find(([key, value]) => normalizedKeys.includes(normalizeHeader(key)) && value !== undefined && value !== null && String(value).trim())?.[1];
  };
  const text = (keys: string[]) => String(valueFor(keys) ?? '').trim();
  const modeValue = text(['mode', 'paymentmode']).toUpperCase();
  const mode = ({ MLY: 'Monthly', QLY: 'Quarterly', HLY: 'Half-yearly', YLY: 'Yearly' } as Record<string, string>)[modeValue] || text(['mode', 'paymentmode']) || 'Yearly';
  return {
    number: text(['policynumber', 'policy', 'number']),
    holderName: text(['policyholdername', 'holdername', 'policyholder', 'name']),
    planNumber: text(['plannumber', 'plan']),
    doc: normalizeImportDate(valueFor(['doc', 'startdate', 'dateofcommencement'])),
    mode,
    basicPremium: text(['basicpremium', 'premium', 'basicpremiumamount']),
    dob: normalizeImportDate(valueFor(['dob', 'dateofbirth', 'birthdate'])),
  };
}
async function parsePdf(buffer: ArrayBuffer): Promise<PolicyImportRow[]> {
  const [pdfjs, workerAsset] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = workerAsset.default;
  const document = await pdfjs.getDocument({ data: new Uint8Array(buffer) }).promise;
  const lines: { y: number; x: number; text: string }[] = [];
  for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
    const page = await document.getPage(pageNumber);
    const content = await page.getTextContent();
    content.items.forEach((item) => {
      if (!('str' in item) || !('transform' in item) || !item.str.trim()) return;
      lines.push({ y: Math.round(item.transform[5] / 3) * 3, x: item.transform[4], text: item.str.trim() });
    });
  }
  const grouped = new Map<number, { x: number; text: string }[]>();
  lines.forEach(({ y, x, text }) => grouped.set(y, [...(grouped.get(y) ?? []), { x, text }]));
  const text = [...grouped.entries()]
    .sort(([firstY], [secondY]) => secondY - firstY)
    .map(([, items]) => items.sort((first, second) => first.x - second.x).map(({ text: itemText }) => itemText).join('\t'))
    .join('\n');
  return parseDelimitedText(text);
}

function PolicyEditor({ index, policy, onChange, onRemove }: { index: number; policy: PolicyDraft; onChange: (index: number, key: keyof PolicyDraft, value: string) => void; onRemove?: () => void }) {
  return <div className="rounded-2xl border-2 border-[#003399] bg-slate-50 p-4"><div className="mb-4 flex items-center justify-between"><div><p className="text-xs font-black uppercase tracking-wider text-[#003399]">Policy {index + 1}</p><p className="mt-1 text-xs text-slate-500">Calculated fields remain manually editable.</p></div>{onRemove && <button onClick={onRemove} className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600" aria-label="Remove policy"><X size={17} /></button>}</div><div className="grid gap-4 sm:grid-cols-2"><Field label="Policy number"><input value={policy.number} onChange={(event) => onChange(index, 'number', event.target.value)} placeholder="9-digit policy number" className="field" /></Field><Field label="Policy holder name"><input value={policy.holderName} onChange={(event) => onChange(index, 'holderName', event.target.value)} placeholder="Specific person's name" className="field" /></Field><Field label="Date of Birth (DOB)"><span className="flex h-12 overflow-hidden rounded-xl border border-slate-200 bg-white focus-within:border-[#003399]"><input inputMode="numeric" placeholder="DD/MM/YYYY" value={policy.dob} onChange={(event) => onChange(index, 'dob', formatDobEntry(event.target.value))} className="min-w-0 flex-1 px-3 text-sm outline-none" /><span className="relative grid w-12 place-items-center border-l border-slate-200 text-[#003399]"><CalendarDays size={18} /><input type="date" aria-label="Choose date of birth" min="1960-01-01" max={`${new Date().getFullYear()}-12-31`} value={dobToIso(policy.dob)} onChange={(event) => onChange(index, 'dob', dobFromIso(event.target.value))} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" /></span></span></Field><Field label="Plan number"><input value={policy.planNumber} onChange={(event) => onChange(index, 'planNumber', event.target.value)} placeholder="915" className="field" /></Field><Field label="Payment mode"><select value={policy.mode} onChange={(event) => onChange(index, 'mode', event.target.value)} className="field">{modes.map((mode) => <option key={mode}>{mode}</option>)}</select></Field><Field label="Policy term (years)"><input type="number" min="1" value={policy.term} onChange={(event) => onChange(index, 'term', event.target.value)} className="field" /></Field><Field label="PPT (years)"><input type="number" min="1" value={policy.ppt} onChange={(event) => onChange(index, 'ppt', event.target.value)} className="field" /></Field><Field label="DOC"><input type="date" value={policy.doc} onChange={(event) => onChange(index, 'doc', event.target.value)} className="field" /></Field><Field label="Total installments"><input value={String(calculatePolicyDates(policy.doc, Number(policy.term) || 0, Number(policy.ppt) || 0, policy.mode).totalInstallments)} readOnly className="field bg-slate-100" /></Field><Field label="DOM (editable)"><input type="date" value={policy.dom} onChange={(event) => onChange(index, 'dom', event.target.value)} className="field" /></Field><Field label="LPD (editable)"><input type="date" value={policy.lpd} onChange={(event) => onChange(index, 'lpd', event.target.value)} className="field" /></Field><Field label="Basic premium (₹)"><input type="number" min="0" value={policy.basicPremium} onChange={(event) => onChange(index, 'basicPremium', event.target.value)} placeholder="0" className="field" /></Field><Field label="Total basic premium"><input value={formatCurrency((Number(policy.basicPremium) || 0) * calculatePolicyDates(policy.doc, Number(policy.term) || 0, Number(policy.ppt) || 0, policy.mode).totalInstallments)} readOnly className="field bg-slate-100 font-black" /></Field><Field label="Sum assured (₹)"><input type="number" min="0" value={policy.sumAssured} onChange={(event) => onChange(index, 'sumAssured', event.target.value)} placeholder="Optional" className="field" /></Field></div></div>;
}

function PolicyText(policy: Policy) { return `${policy.number} ${policy.holderName || ''} ${policy.planNumber || policy.plan}`; }
function policyText(policy: Policy) { return PolicyText(policy); }

function ModalShell({ title, eyebrow, onClose, wide, children }: { title: string; eyebrow: string; onClose: () => void; wide?: boolean; children: ReactNode }) { return <div className="fixed inset-0 z-40 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-sm sm:items-center sm:p-4"><div className={`max-h-[94vh] w-full overflow-y-auto rounded-t-3xl border-2 border-[#003399] bg-slate-50 shadow-2xl sm:rounded-3xl ${wide ? 'max-w-4xl' : 'max-w-2xl'}`}><div className="sticky top-0 z-10 flex items-center justify-between border-b-2 border-[#003399] bg-white px-5 py-4 sm:px-7"><div><p className="text-[10px] font-black uppercase tracking-[0.2em] text-[#003399]">{eyebrow}</p><h2 className="mt-1 text-lg font-black text-slate-950">{title}</h2></div><button onClick={onClose} className="rounded-full p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-900" aria-label="Close"><X size={20} /></button></div><div className="p-5 sm:p-7">{children}</div></div></div>; }
function ModalActions({ onClose, onPrimary, primary, disabled, onBack }: { onClose: () => void; onPrimary: () => void; primary: string; disabled?: boolean; onBack?: () => void }) { return <div className="mt-7 flex flex-col-reverse gap-3 border-t border-slate-200 pt-5 sm:flex-row sm:justify-end"><button onClick={onClose} className="rounded-xl px-5 py-3 text-sm font-bold text-slate-500 hover:bg-slate-100">Cancel</button>{onBack && <button onClick={onBack} className="rounded-xl px-5 py-3 text-sm font-bold text-[#003399] hover:bg-blue-50">Back</button>}<button disabled={disabled} onClick={onPrimary} className="rounded-xl bg-[#003399] px-5 py-3 text-sm font-black text-white transition enabled:hover:bg-[#1E3A8A] disabled:cursor-not-allowed disabled:opacity-50">{primary}</button></div>; }
function SectionHeading({ number, title, text }: { number: string; title: string; text: string }) { return <div className="mb-5 flex gap-3"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#003399] text-xs font-black text-white">{number}</span><div><h3 className="text-base font-black text-slate-950">{title}</h3><p className="mt-1 text-xs leading-5 text-slate-500">{text}</p></div></div>; }
function Field({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) { return <label className={`block text-xs font-bold text-slate-500 ${wide ? 'sm:col-span-2' : ''}`}>{label}<span className="mt-2 block">{children}</span></label>; }
function FilterSelect({ label, value, onChange, options }: { label: string; value: string; onChange: (value: string) => void; options: string[][] }) { return <label className="text-xs font-bold text-slate-500">{label}<select value={value} onChange={(event) => onChange(event.target.value)} className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-900 outline-none focus:border-[#003399]">{options.map(([optionValue, optionLabel]) => <option key={optionValue} value={optionValue}>{optionLabel}</option>)}</select></label>; }
function SummaryCount({ label, value, color = 'text-slate-950' }: { label: string; value: number; color?: string }) { return <div className="flex min-h-12 flex-col justify-center rounded-xl bg-slate-50 px-3 py-2"><span className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{label}</span><strong className={`mt-0.5 text-lg font-black leading-none ${color}`}>{value}</strong></div>; }
function EmptyState({ icon, title, text }: { icon: ReactNode; title: string; text: string }) { return <div className="rounded-3xl border-2 border-[#003399] bg-white p-10 text-center shadow-sm"><div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-blue-50 text-[#003399]">{icon}</div><h3 className="mt-5 text-lg font-black text-slate-950">{title}</h3><p className="mt-2 text-sm text-slate-500">{text}</p></div>; }
