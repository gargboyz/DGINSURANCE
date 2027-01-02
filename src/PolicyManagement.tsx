import { useEffect, useMemo, useState, type ChangeEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import {
  ArrowLeft,
  CalendarDays,
  Camera,
  ChevronDown,
  ChevronRight,
  Contact,
  Download,
  Eye,
  FileText,
  Filter,
  MapPin,
  MessageCircle,
  Paperclip,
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
import { Capacitor } from '@capacitor/core';
import { Contacts } from '@capacitor/contacts';
import {
  buildPolicyWhatsAppUrl,
  buildWhatsAppQueue,
  downloadContactsVcf,
  type WhatsAppPolicyInput,
} from './policyWhatsApp';
import { addMonthsPreservingDay, advancePolicyDueDate, calculatePolicyDates, type Customer, type CustomerDocument, type Policy, type TransactionType } from '@/appTypes';
import { formatAmountInput, formatCurrency } from '@/lib/money';
import { ImportPasswordError, readImportFile } from '@/lib/importFiles';
import { FilePasswordModal } from '@/lib/FilePasswordModal';
import { isRecord, type ImportedPolicyBatch, type ManageData } from '@/manageData';
import { PolicyFormPage, PolicyProfileView, type PaidInstallmentEdit, type PolicyFamilyFields, type PolicyPageChange } from '@/PolicyProfile';

type UpdateCustomers = (updater: (current: Customer[]) => Customer[]) => void;
type UpdateManageData = (updater: (current: ManageData) => ManageData) => void;
type ViewProps = { customers: Customer[]; onUpdate: UpdateCustomers; manageData: ManageData; onManageDataUpdate: UpdateManageData; onToast: (message: string) => void; onOpenCustomer: (id: string) => void; onStartTransaction: (type: TransactionType, customerId?: string, policyNumber?: string) => void; onEditPaidInstallment: (customer: Customer, policy: Policy, installment: PaidInstallmentEdit) => void; onOpenLedger: (customerId: string) => void; onPageChange?: PolicyPageChange };
type PolicyDraft = { number: string; holderName: string; planNumber: string; term: string; ppt: string; doc: string; dom: string; lpd: string; mode: string; basicPremium: string; sumAssured: string; dob: string };
type FamilyForm = { name: string; relation: string; address: string; district: string; state: string; tehsil: string; pinCode: string; country: string; phone: string; email: string; dob: string; openingBalance: string; policies: PolicyDraft[] };
type FamilyImportRow = { name: string; phone: string; address: string; district: string; state: string; pinCode: string; country: string; dob: string };
type FamilyImportBatch = { rows: FamilyImportRow[]; skippedCloth: number; skippedInvalid: number };
type PolicyImportRow = { number: string; holderName: string; sumAssured?: string; planNumber: string; term: string; ppt: string; doc: string; nextDue: string; mode: string; basicPremium: string; dob: string; mobile: string; branchCode: string };
type PolicyImportBatch = { rows: PolicyImportRow[]; invalidRows: string[]; branchCode: string };
type PolicyImportSummary = { added: number; updated: { number: string; holderName: string }[]; invalidRows: string[] };
type PolicyRecord = { customer: Customer; policy: Policy };
const policySelectionKey = ({ customer, policy }: PolicyRecord) => `${customer.id}:${policy.number}`;
type LapsedImportRow = { number: string; holderName: string; planNumber: string; term: string; ppt: string; doc: string; dob: string; mode: string; nextDue: string; basicPremium: string; mobile: string };
type LapsedImportBatch = { rows: LapsedImportRow[]; skippedCount: number };
type MasterPolicyStatus = 'all' | 'inforce' | 'lapsed';
type FamilyAccountSort = 'default' | 'ascending' | 'descending';

const modes = ['Yearly', 'Half-yearly', 'Quarterly', 'Monthly'];
const modeCodes: Record<string, string> = { Yearly: 'YLY', 'Half-yearly': 'HLY', Quarterly: 'QLY', Monthly: 'MLY' };
const importModeNames: Record<string, string> = { YLY: 'Yearly', HLY: 'Half-yearly', QLY: 'Quarterly', MLY: 'Monthly' };
const MASTER_POLICY_STATUS_DEFAULT_KEY = 'dg-insurance-master-policy-status-default';
const FAMILY_ACCOUNT_SORT_KEY = 'dg-insurance-family-account-sort';
const masterPolicyStatusOptions: { value: MasterPolicyStatus; label: string }[] = [
  { value: 'inforce', label: 'In-Force' },
  { value: 'lapsed', label: 'Lapsed' },
  { value: 'all', label: 'All' },
];
function readMasterPolicyStatusDefault(): MasterPolicyStatus {
  try {
    const saved = localStorage.getItem(MASTER_POLICY_STATUS_DEFAULT_KEY);
    if (saved === 'inforce' || saved === 'lapsed' || saved === 'all') return saved;
  } catch (error) {
    console.error('Unable to load the Master Policy List status default.', error);
  }
  return 'inforce';
}
function readFamilyAccountSortDefault(): FamilyAccountSort {
  try {
    const saved = localStorage.getItem(FAMILY_ACCOUNT_SORT_KEY);
    if (saved === 'default' || saved === 'ascending' || saved === 'descending') return saved;
  } catch (error) {
    console.error('Unable to load the Family Accounts sort preference.', error);
  }
  return 'default';
}
type PostOffice = { name: string; district: string; state: string; pinCode: string; block: string };
type BrowserContact = { name?: string[]; tel?: string[] };
type BrowserContactPicker = { select: (properties: string[], options?: { multiple?: boolean }) => Promise<BrowserContact[]> };
const punjabDistricts = ['Amritsar', 'Barnala', 'Bathinda', 'Faridkot', 'Fatehgarh Sahib', 'Fazilka', 'Ferozepur', 'Gurdaspur', 'Hoshiarpur', 'Jalandhar', 'Kapurthala', 'Ludhiana', 'Malerkotla', 'Mansa', 'Moga', 'Pathankot', 'Patiala', 'Rupnagar', 'S.A.S. Nagar', 'Sangrur', 'Shaheed Bhagat Singh Nagar', 'Sri Muktsar Sahib', 'Tarn Taran'];
const indiaStates = ['Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal', 'Andaman and Nicobar Islands', 'Chandigarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Jammu and Kashmir', 'Ladakh', 'Lakshadweep', 'Puducherry'];
const punjabPostOffices: PostOffice[] = [
  { name: 'Sangrur', district: 'Sangrur', state: 'Punjab', pinCode: '148001', block: 'Sangrur' },
  { name: 'Longowal', district: 'Sangrur', state: 'Punjab', pinCode: '148106', block: 'Sangrur' },
  { name: 'Dhuri', district: 'Sangrur', state: 'Punjab', pinCode: '148024', block: 'Dhuri' },
  { name: 'Sunam', district: 'Sangrur', state: 'Punjab', pinCode: '148028', block: 'Sunam' },
  { name: 'Bhawanigarh', district: 'Sangrur', state: 'Punjab', pinCode: '148026', block: 'Bhawanigarh' },
  { name: 'Lehragaga', district: 'Sangrur', state: 'Punjab', pinCode: '148031', block: 'Lehragaga' },
  { name: 'Malerkotla', district: 'Malerkotla', state: 'Punjab', pinCode: '148023', block: 'Malerkotla' },
  { name: 'Barnala', district: 'Barnala', state: 'Punjab', pinCode: '148101', block: 'Barnala' },
  { name: 'Patiala', district: 'Patiala', state: 'Punjab', pinCode: '147001', block: 'Patiala' },
  { name: 'Nabha', district: 'Patiala', state: 'Punjab', pinCode: '147201', block: 'Nabha' },
  { name: 'Samana', district: 'Patiala', state: 'Punjab', pinCode: '147101', block: 'Samana' },
  { name: 'Rajpura', district: 'Patiala', state: 'Punjab', pinCode: '140401', block: 'Rajpura' },
  { name: 'Ludhiana', district: 'Ludhiana', state: 'Punjab', pinCode: '141001', block: 'Ludhiana' },
  { name: 'Moga', district: 'Moga', state: 'Punjab', pinCode: '142001', block: 'Moga' },
  { name: 'Jalandhar', district: 'Jalandhar', state: 'Punjab', pinCode: '144001', block: 'Jalandhar' },
  { name: 'Amritsar', district: 'Amritsar', state: 'Punjab', pinCode: '143001', block: 'Amritsar' },
  { name: 'Bathinda', district: 'Bathinda', state: 'Punjab', pinCode: '151001', block: 'Bathinda' },
  { name: 'Faridkot', district: 'Faridkot', state: 'Punjab', pinCode: '151203', block: 'Faridkot' },
  { name: 'Ferozepur', district: 'Ferozepur', state: 'Punjab', pinCode: '152001', block: 'Ferozepur' },
  { name: 'Hoshiarpur', district: 'Hoshiarpur', state: 'Punjab', pinCode: '146001', block: 'Hoshiarpur' },
  { name: 'Kapurthala', district: 'Kapurthala', state: 'Punjab', pinCode: '144601', block: 'Kapurthala' },
  { name: 'Pathankot', district: 'Pathankot', state: 'Punjab', pinCode: '145001', block: 'Pathankot' },
  { name: 'Rupnagar', district: 'Rupnagar', state: 'Punjab', pinCode: '140001', block: 'Rupnagar' },
  { name: 'Mohali', district: 'S.A.S. Nagar', state: 'Punjab', pinCode: '160055', block: 'Mohali' },
  { name: 'Tarn Taran', district: 'Tarn Taran', state: 'Punjab', pinCode: '143401', block: 'Tarn Taran' },
  { name: 'Fazilka', district: 'Fazilka', state: 'Punjab', pinCode: '152123', block: 'Fazilka' },
  { name: 'Sri Muktsar Sahib', district: 'Sri Muktsar Sahib', state: 'Punjab', pinCode: '152026', block: 'Sri Muktsar Sahib' },
  { name: 'Gurdaspur', district: 'Gurdaspur', state: 'Punjab', pinCode: '143521', block: 'Gurdaspur' },
];
const currentDate = () => new Date().toISOString().slice(0, 10);
const formatShortDate = (value: string) => value ? new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(`${value}T00:00:00`)) : '—';
const isLockedImportedPolicy = (manageData: ManageData, policyNumber: string) => manageData.importedPolicyBatches.some((batch) => batch.locked && batch.policyNumbers.includes(policyNumber));
const initials = (name: string) => name.split(' ').map((part) => part[0]).join('').slice(0, 2).toUpperCase();

function parsePostOfficeResponse(payload: unknown): PostOffice[] {
  if (!Array.isArray(payload)) return [];
  return payload.flatMap((result) => {
    if (!isRecord(result) || !Array.isArray(result.PostOffice)) return [];
    return result.PostOffice.flatMap((office) => {
      if (!isRecord(office) || typeof office.Name !== 'string' || typeof office.District !== 'string' || typeof office.State !== 'string' || typeof office.Pincode !== 'string') return [];
      return [{
        name: office.Name,
        district: office.District,
        state: office.State,
        pinCode: office.Pincode,
        block: typeof office.Block === 'string' ? office.Block : '',
      }];
    });
  });
}

function postOfficeOptionValue(office: PostOffice) {
  return `${office.name} · ${office.pinCode}`;
}

function normalizeIndianContactMobile(value: string) {
  const digits = value.replace(/\D/g, '');
  const mobile = digits.length === 12 && digits.startsWith('91') ? digits.slice(2)
    : digits.length === 11 && digits.startsWith('0') ? digits.slice(1)
      : digits;
  return /^[6-9]\d{9}$/.test(mobile) ? mobile : '';
}

function isContactPickerCancellation(reason: unknown) {
  return reason instanceof DOMException && reason.name === 'AbortError'
    || isRecord(reason) && reason.code === 'OS-PLUG-CONT-0006';
}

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
  return { number: policy.number, holderName: policy.holderName || fallbackHolder, planNumber: policy.planNumber || policy.plan.match(/\d{3,}/)?.[0] || '', term: String(term), ppt: String(ppt), doc: policy.doc, dom: policy.dom || schedule.dom, lpd: policy.lpd || schedule.lpd, mode, basicPremium: policy.premium ? formatAmountInput(String(policy.premium)) : '', sumAssured: policy.sumAssured ? formatAmountInput(String(policy.sumAssured)) : '', dob: dobFromIso(policy.dob || '') };
}

function policyFromDraft(draft: PolicyDraft, existing?: Policy): Policy {
  const term = Number(draft.term) || 0;
  const ppt = Number(draft.ppt) || 0;
  const mode = draft.mode || 'Yearly';
  const schedule = calculatePolicyDates(draft.doc, term, ppt, mode);
  return { ...existing, number: draft.number.trim(), plan: draft.planNumber.trim() ? `Plan ${draft.planNumber.trim()}` : 'LIC Policy', mode, doc: draft.doc, premium: Number(draft.basicPremium) || 0, nextDue: draft.lpd || schedule.lpd, holderName: draft.holderName.trim(), planNumber: draft.planNumber.trim(), term, ppt, dom: draft.dom || schedule.dom, lpd: draft.lpd || schedule.lpd, totalInstallments: schedule.totalInstallments, sumAssured: draft.sumAssured ? Number(draft.sumAssured) : undefined, dob: dobToIso(draft.dob) };
}

function netBalance(customer: Customer) {
  const transactionBalance = customer.transactions.filter((transaction) => transaction.category !== 'customer-self-paid').reduce((total, transaction) => total + (transaction.type === 'payin' ? transaction.amount : -transaction.amount), 0);
 const indirectBalance = (customer.indirectEntries ?? []).reduce((total, entry) => total + (entry.type === 'income' || entry.source.toLowerCase().includes('discount') ? entry.amount : -entry.amount), 0);
  return (customer.openingBalance ?? 0) + transactionBalance + indirectBalance;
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

export function FamilyAccountsView({ customers, onUpdate, manageData, onManageDataUpdate, onToast, onStartTransaction, onEditPaidInstallment, onOpenLedger, onPageChange }: ViewProps) {
  const [query, setQuery] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [profileId, setProfileId] = useState<string | null>(null);
  const [selectAccounts, setSelectAccounts] = useState(false);
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>([]);
  const [accountMenu, setAccountMenu] = useState<'select' | 'sort' | null>(null);
  const [accountSort, setAccountSort] = useState<FamilyAccountSort>(readFamilyAccountSortDefault);
  const [familyImportOpen, setFamilyImportOpen] = useState(false);
  const [familyImportBatch, setFamilyImportBatch] = useState<FamilyImportBatch | null>(null);
  const [familyImportFileName, setFamilyImportFileName] = useState('');
  const [familyImportError, setFamilyImportError] = useState('');
  const [familyImportBusy, setFamilyImportBusy] = useState(false);
  const [familyPasswordFile, setFamilyPasswordFile] = useState<File | null>(null);
  const [familyPasswordError, setFamilyPasswordError] = useState('');
  const [familyPasswordOpen, setFamilyPasswordOpen] = useState(false);
  const term = query.trim().toLowerCase();
  const accountCustomers = useMemo(() => customers.filter((customer) => !customer.accountHidden), [customers]);
  const filtered = useMemo(() => {
    const matches = accountCustomers.filter((customer) => !term || [customer.name, customer.phone, customer.address, customer.city, customer.tehsil, customer.district, customer.state, customer.pinCode, ...customer.policies.map((policy) => `${policy.number} ${policy.holderName || ''}`)].some((value) => value?.toLowerCase().includes(term)));
    if (accountSort === 'default') return matches;
    return [...matches].sort((first, second) => {
      const order = first.name.localeCompare(second.name, undefined, { sensitivity: 'base' });
      return accountSort === 'ascending' ? order : -order;
    });
  }, [accountCustomers, accountSort, term]);
  const changeAccountSort = (sort: FamilyAccountSort) => {
    setAccountSort(sort);
    setAccountMenu(null);
    try {
      localStorage.setItem(FAMILY_ACCOUNT_SORT_KEY, sort);
    } catch (error) {
      console.error('Unable to save the Family Accounts sort preference.', error);
      onToast('Unable to save the Family Accounts sort preference on this device.');
    }
  };

  const saveFamily = (form: FamilyForm, mergeNumbers: string[], existingId?: string) => {
    const targetId = existingId ?? `family-${Date.now()}`;
    const selected = customers.flatMap((customer) => customer.policies.map((policy) => ({ customerId: customer.id, policy }))).filter(({ policy, customerId }) => customerId !== targetId && mergeNumbers.includes(policy.number));
    const previousTarget = customers.find((customer) => customer.id === targetId);
    const addedPolicies = [...(existingId
      ? previousTarget?.policies ?? []
      : form.policies.filter((draft) => draft.number.trim()).map((draft) => policyFromDraft(draft))), ...selected.map(({ policy }) => policy)].filter((policy, index, all) => all.findIndex((item) => item.number === policy.number) === index);
    const target: Customer = { id: targetId, name: form.name.trim(), relation: form.relation.trim(), phone: form.phone.trim(), city: form.tehsil.trim() || form.district.trim() || form.address.split(',').pop()?.trim() || form.address.trim() || previousTarget?.city || '', address: form.address.trim(), district: form.district.trim(), state: form.state.trim(), tehsil: form.tehsil.trim(), pinCode: form.pinCode.trim(), country: form.country.trim(), email: form.email.trim(), dob: form.dob, accountHidden: previousTarget?.accountHidden, openingBalance: Number(form.openingBalance.replace(/,/g, '').trim() || 0), profilePhoto: previousTarget?.profilePhoto, documents: previousTarget?.documents, policies: addedPolicies, transactions: previousTarget?.transactions ?? [], indirectEntries: previousTarget?.indirectEntries ?? [] };
    onUpdate((current) => [...current.filter((customer) => customer.id !== targetId), target]);
    setIsCreating(false);
    onToast(existingId ? 'Family account updated.' : 'Family account created.');
  };

  const parseFamilyFile = async (file: File, password?: string) => {
    setFamilyImportBusy(true);
    setFamilyImportError('');
    setFamilyImportBatch(null);
    setFamilyImportFileName(file.name);
    setFamilyImportOpen(true);
    try {
      const contents = await readImportFile(file, password);
      const batch = parseFamilyImportRows(contents.rows);
      setFamilyImportBatch(batch);
      if (!batch.rows.length) setFamilyImportError('No eligible family accounts were found. Check the required column headers and remove Cloth entries.');
      setFamilyPasswordOpen(false);
      setFamilyPasswordFile(null);
      setFamilyPasswordError('');
    } catch (reason) {
      if (reason instanceof ImportPasswordError) {
        setFamilyPasswordFile(file);
        setFamilyPasswordError(reason.message);
        setFamilyPasswordOpen(true);
      } else setFamilyImportError(reason instanceof Error ? reason.message : 'Unable to read this family-account file.');
    } finally {
      setFamilyImportBusy(false);
    }
  };
  const importFamilyAccounts = (selectedRows?: typeof familyImportBatch extends null ? never : NonNullable<typeof familyImportBatch>['rows']) => {
    const rowsToImport = selectedRows ?? familyImportBatch?.rows ?? [];
    if (!rowsToImport.length) return;
    const result = mergeFamilyImportRows(customers, rowsToImport);
    onUpdate((current) => mergeFamilyImportRows(current, rowsToImport).customers);
    onToast(`${result.added} family account${result.added === 1 ? '' : 's'} added; ${result.updated} updated; ${familyImportBatch?.skippedCloth ?? 0} Cloth rows excluded.`);
    setFamilyImportOpen(false);
    setFamilyImportBatch(null);
  };
  const deleteSelectedAccounts = () => {
    const selected = new Set(selectedAccountIds.filter((id) => filtered.some((customer) => customer.id === id)));
    if (!selected.size || !window.confirm(`Remove ${selected.size} selected family account${selected.size === 1 ? '' : 's'}? Linked policies will remain unchanged in the Policy List.`)) return;
    // Hide the customer record rather than removing its nested policies from the shared store.
    onUpdate((current) => current.map((customer) => selected.has(customer.id) ? { ...customer, accountHidden: true } : customer));
    setSelectedAccountIds([]);
    setSelectAccounts(false);
    onToast(`${selected.size} family account${selected.size === 1 ? '' : 's'} removed. Linked policies remain unchanged in the Policy List.`);
  };

  const profileCustomer = accountCustomers.find((customer) => customer.id === profileId) ?? null;
  const deleteAccount = (customer: Customer, selectedPolicyNumbers: string[]) => {
    const lockedNumbers = new Set(selectedPolicyNumbers.filter((number) => isLockedImportedPolicy(manageData, number)));
    const policyNumbers = new Set(selectedPolicyNumbers.filter((number) => !lockedNumbers.has(number)));
    if (selectedPolicyNumbers.length && !policyNumbers.size) {
      onToast('Locked imported policies cannot be deleted inside the app. Delete them only directly from the Supabase Dashboard.');
      return;
    }
    if (!policyNumbers.size) {
      onUpdate((current) => current.map((item) => item.id === customer.id ? { ...item, accountHidden: true } : item));
      onToast(`Account ${customer.name} was removed. Its policies remain in the Policy List.`);
    } else {
      const deleteCustomer = customer.policies.length > 0 && customer.policies.every((policy) => policyNumbers.has(policy.number));
      const transactionsToRemove = customer.transactions.filter((transaction) => deleteCustomer || policyNumbers.has(transaction.policyNumber));
      const transactionIds = new Set(transactionsToRemove.map((transaction) => transaction.id));
      const allEntries = [...manageData.indirectEntries, ...(customer.indirectEntries ?? [])];
      const entriesToRemove = allEntries.filter((entry) => deleteCustomer && entry.familyId === customer.id
        || Boolean(entry.policyNumber && policyNumbers.has(entry.policyNumber))
        || Boolean(entry.linkedTransactionId && transactionIds.has(entry.linkedTransactionId)));
      const entryIds = new Set(entriesToRemove.map((entry) => entry.id));
      const ledgerIds = new Set([
        ...[...transactionIds].map((id) => `account-entry-${id}`),
        ...[...entryIds].map((id) => `account-entry-${id}`),
        ...[...transactionIds].map((id) => `legacy-${customer.id}-${id}`),
      ]);
      const remainingPolicies = customer.policies.filter((policy) => !policyNumbers.has(policy.number));
      onUpdate((current) => current.flatMap((item) => {
        if (item.id !== customer.id) return [item];
        if (!remainingPolicies.length) return [];
        return [{
          ...item,
          accountHidden: true,
          policies: item.policies.filter((policy) => !policyNumbers.has(policy.number)),
          transactions: item.transactions.filter((transaction) => !transactionIds.has(transaction.id)),
          indirectEntries: (item.indirectEntries ?? []).filter((entry) => !entryIds.has(entry.id)),
        }];
      }));
      onManageDataUpdate((current) => ({
        ...current,
        indirectEntries: current.indirectEntries.filter((entry) => !entryIds.has(entry.id)),
        accountEntries: current.accountEntries.filter((entry) => !ledgerIds.has(entry.id) && !(deleteCustomer && entry.id.startsWith(`legacy-${customer.id}-`))),
      }));
      onToast(deleteCustomer
        ? `Account ${customer.name} and its linked policies were deleted.`
        : lockedNumbers.size
          ? `Account ${customer.name} was removed; locked imported policies were preserved in the Policy List.`
          : `Account ${customer.name} was removed; unselected policies remain in the Policy List.`);
    }
    setProfileId(null);
    onPageChange?.(null);
  };
  useEffect(() => { if (profileId && !accountCustomers.some((customer) => customer.id === profileId)) setProfileId(null); }, [accountCustomers, profileId]);
  if (profileCustomer) return <FamilyProfilePage customer={profileCustomer} customers={customers} manageData={manageData} onManageDataUpdate={onManageDataUpdate} onBack={() => { setProfileId(null); onPageChange?.(null); }} onToast={onToast} onUpdate={onUpdate} onSaveFamily={(form, mergeNumbers) => { saveFamily(form, mergeNumbers, profileCustomer.id); }} onDeleteAccount={deleteAccount} onStartTransaction={onStartTransaction} onEditPaidInstallment={onEditPaidInstallment} onOpenLedger={onOpenLedger} onPageChange={onPageChange} />;
  return <section>
    <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <p className="mb-1 text-sm font-black uppercase tracking-[0.14em] text-[#003399]">Family Management</p>
      <div className="flex flex-col items-start gap-2 sm:items-end">
        <span className="rounded-full border border-[#FFD700] bg-yellow-50 px-4 py-2 text-center text-sm font-black text-[#003399]">Total Accounts: {accountCustomers.length}</span>
        <div className="w-full sm:w-auto">
          <div className="grid w-full grid-cols-3 gap-1.5 sm:w-auto">
            <button type="button" onClick={() => setIsCreating(true)} className="inline-flex h-10 w-full min-w-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border-2 border-[#FFD700] bg-[#003399] px-2 py-2 text-[11px] font-medium text-white shadow-[0_0_12px_rgba(250,204,21,0.35)] transition hover:bg-[#1E3A8A] sm:text-xs"><Plus size={14} className="shrink-0" /><span className="truncate">Create Family</span></button>
            <label className="inline-flex h-10 w-full min-w-0 flex-1 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border-2 border-[#003399] bg-white px-2 py-2 text-[11px] font-medium text-[#003399] transition hover:bg-blue-50 sm:text-xs"><UploadCloud size={14} className="shrink-0" /><span className="truncate">Import F/A</span><input type="file" accept=".pdf,.xlsx,.xls,.csv" className="hidden" onChange={(event) => { const file = event.target.files?.[0]; if (file) void parseFamilyFile(file); event.target.value = ''; }} /></label>
            <div className="relative min-w-0">
              <button type="button" aria-haspopup="menu" aria-expanded={accountMenu === 'select'} onClick={() => setAccountMenu((menu) => menu === 'select' ? null : 'select')} className="inline-flex h-10 w-full min-w-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border-2 border-[#003399] bg-white px-2 py-2 text-[11px] font-medium text-[#003399] transition hover:bg-blue-50 sm:text-xs"><span className="truncate">Select Accounts</span><ChevronDown size={13} className="shrink-0" /></button>
            {accountMenu === 'select' && <div role="menu" className="absolute right-0 z-20 mt-2 w-44 overflow-hidden rounded-xl border border-slate-200 bg-white p-1 shadow-lg">
              <button type="button" role="menuitem" onClick={() => { setSelectAccounts(true); setSelectedAccountIds(filtered.map((customer) => customer.id)); setAccountMenu(null); }} className="block w-full rounded-lg px-3 py-2.5 text-left text-xs font-bold text-slate-700 hover:bg-blue-50">All Accounts</button>
              <button type="button" role="menuitem" onClick={() => { setSelectAccounts(true); setSelectedAccountIds([]); setAccountMenu(null); }} className="block w-full rounded-lg px-3 py-2.5 text-left text-xs font-bold text-slate-700 hover:bg-blue-50">One by One</button>
            </div>}
            </div>
          </div>
          {selectAccounts && <button type="button" onClick={deleteSelectedAccounts} disabled={!selectedAccountIds.length} className="mt-1 inline-flex h-10 items-center gap-2 rounded-xl border-2 border-red-600 bg-red-600 px-3 text-xs font-black text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"><Trash2 size={15} />Delete Selected ({selectedAccountIds.length})</button>}
        </div>
      </div>
    </div>
    <div className="mb-4 flex items-center gap-2">
      <div className="relative min-w-0 flex-1">
        <Search className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={19} />
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search main party, policy holder, mobile, or policy number" className="h-12 w-full rounded-2xl border-2 border-[#003399] bg-white pl-12 pr-4 text-sm font-medium shadow-sm outline-none transition placeholder:text-slate-400 focus:ring-4 focus:ring-blue-100" />
      </div>
      <div className="relative shrink-0">
        <button type="button" aria-label="Sort family accounts" aria-haspopup="menu" aria-expanded={accountMenu === 'sort'} onClick={() => setAccountMenu((menu) => menu === 'sort' ? null : 'sort')} className="inline-flex h-12 w-12 items-center justify-center rounded-xl border-2 border-[#003399] bg-white text-[#003399] shadow-sm transition hover:bg-blue-50"><Filter size={19} /></button>
        {accountMenu === 'sort' && <div role="menu" className="absolute right-0 z-20 mt-2 w-48 overflow-hidden rounded-xl border border-slate-200 bg-white p-1 shadow-lg">
          {([['default', 'Default'], ['ascending', 'A to Z'], ['descending', 'Z to A']] as const).map(([value, label]) => <button key={value} type="button" role="menuitemradio" aria-checked={accountSort === value} onClick={() => changeAccountSort(value)} className={`block w-full rounded-lg px-3 py-2.5 text-left text-xs font-bold hover:bg-blue-50 ${accountSort === value ? 'text-[#003399]' : 'text-slate-700'}`}>{label}</button>)}
        </div>}
      </div>
    </div>
    <div className="space-y-2">{filtered.map((customer) => <FamilyCard key={customer.id} customer={customer} selectMode={selectAccounts} selected={selectedAccountIds.includes(customer.id)} onSelect={() => setSelectedAccountIds((current) => current.includes(customer.id) ? current.filter((id) => id !== customer.id) : [...current, customer.id])} onOpen={() => { setProfileId(customer.id); onPageChange?.('Family Account', () => { setProfileId(null); onPageChange?.(null); }); }} />)}{!filtered.length && <EmptyState icon={<UsersRound size={28} />} title="No family accounts found" text="Try a different name, phone number, or policy number." />}</div>
    {isCreating && <FamilyAccountModal customers={customers} customer={null} onClose={() => setIsCreating(false)} onSave={saveFamily} />}
    {familyImportOpen && <FamilyImportPreviewModal fileName={familyImportFileName} batch={familyImportBatch} error={familyImportError} busy={familyImportBusy} onClose={() => { setFamilyImportOpen(false); setFamilyImportBatch(null); setFamilyImportError(''); }} onImport={importFamilyAccounts} />}
    {familyPasswordOpen && familyPasswordFile && <FilePasswordModal fileName={familyPasswordFile.name} error={familyPasswordError} onCancel={() => { setFamilyPasswordOpen(false); setFamilyPasswordFile(null); }} onSubmit={(password) => { setFamilyPasswordError(''); void parseFamilyFile(familyPasswordFile, password); }} />}
  </section>;
}

function Avatar({ customer, size, onPhoto }: { customer: Customer; size: 'sm' | 'lg'; onPhoto?: (photo: string) => void }) {
  const dims = size === 'lg' ? 'h-16 w-16 text-xl' : 'h-10 w-10 text-sm';
  return <div className={`relative shrink-0 ${size === 'lg' ? 'h-16 w-16' : 'h-10 w-10'}`}><div className={`${dims} grid place-items-center overflow-hidden rounded-full border-2 border-[#FFD700] bg-blue-50 font-black text-[#003399] shadow-[0_0_12px_rgba(250,204,21,0.35)]`}>{customer.profilePhoto ? <img src={customer.profilePhoto} alt={customer.name} className="h-full w-full object-cover" /> : initials(customer.name)}</div>{onPhoto && <label className="absolute -bottom-1 -right-1 cursor-pointer rounded-full border-2 border-white bg-[#003399] p-1 text-white transition hover:bg-[#1E3A8A]" title="Upload profile photo"><Camera size={10} /><input type="file" accept="image/png,image/jpeg" className="hidden" onChange={(event) => { const file = event.target.files?.[0]; if (!file) return; const reader = new FileReader(); reader.onload = () => onPhoto(String(reader.result)); reader.readAsDataURL(file); }} /></label>}</div>;
}

function FamilyCard({ customer, onOpen, selectMode, selected, onSelect }: { customer: Customer; onOpen: () => void; selectMode: boolean; selected: boolean; onSelect: () => void }) {
  const [addressExpanded, setAddressExpanded] = useState(false);
  const address = [customer.address, customer.district, customer.state, customer.pinCode, customer.country]
    .map((value) => value?.trim())
    .filter(Boolean)
    .join(', ');
  return <article className="flex items-start gap-2 rounded-2xl border-2 border-[#003399] bg-white p-2.5 shadow-sm transition hover:shadow-md sm:p-3">
    {selectMode && <input type="checkbox" aria-label={`Select family account ${customer.name}`} checked={selected} onChange={onSelect} className="mt-3 h-4 w-4 shrink-0 accent-[#003399]" />}
    <div className="min-w-0 flex-1">
      <button onClick={onOpen} className="flex w-full items-center gap-2.5 text-left"><Avatar customer={customer} size="sm" /><span className="flex min-w-0 flex-1 items-center gap-2.5"><span className="min-w-0 flex-1"><span className="block truncate text-sm font-black text-slate-950">{customer.name}</span><span className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500"><Phone size={11} />{customer.phone || 'No mobile added'}</span></span><ChevronRight size={16} className="shrink-0 text-slate-300" /></span></button>
      <div className="mt-1 flex min-w-0 items-center gap-1.5 pl-[50px] text-[11px] text-slate-500"><MapPin size={11} className="shrink-0" /><span className="min-w-0 flex-1 truncate">{address || 'Address not added'}</span>{address && <button type="button" aria-expanded={addressExpanded} onClick={() => setAddressExpanded((expanded) => !expanded)} className="shrink-0 font-black text-[#003399] hover:underline">{addressExpanded ? 'Less' : 'More'}</button>}</div>
      {addressExpanded && <p className="mt-1 pl-[50px] text-[11px] leading-5 text-slate-600">{address}</p>}
    </div>
  </article>;
}

function FamilyImportPreviewModal({ fileName, batch, error, busy, onClose, onImport }: { fileName: string; batch: FamilyImportBatch | null; error: string; busy: boolean; onClose: () => void; onImport: (selectedRows: FamilyImportBatch['rows']) => void }) {
  const [selectedIndexes, setSelectedIndexes] = useState<number[]>([]);

  useEffect(() => {
    if (!batch?.rows.length) {
      setSelectedIndexes([]);
      return;
    }
    setSelectedIndexes(batch.rows.map((_, index) => index));
  }, [batch]);

  const allSelected = Boolean(batch?.rows.length) && selectedIndexes.length === batch?.rows.length;
  const toggleAll = () => {
    if (!batch?.rows.length) return;
    setSelectedIndexes(allSelected ? [] : batch.rows.map((_, index) => index));
  };
  const toggleRow = (index: number) => {
    setSelectedIndexes((current) => current.includes(index) ? current.filter((item) => item !== index) : [...current, index]);
  };
  const selectedRows = batch ? batch.rows.filter((_, index) => selectedIndexes.includes(index)) : [];

  return <ModalShell title="Import Family Accounts" eyebrow="Review before importing" onClose={onClose} wide>
    <div className="rounded-2xl bg-blue-50 p-4 text-sm text-[#003399]"><p className="font-black">{fileName || 'Family account file'}</p><p className="mt-1 text-xs leading-5 text-blue-800/70">Only Name, Phone / Phone Number / Mobile Number / Mobile, Billing Address 1/2, District / City, State, Pincode, Country, and optional DOB columns are read. District, State, Pincode, and Country support Billing-prefixed or unprefixed headers; other columns are ignored.</p></div>
    {busy && <p className="mt-4 text-sm font-bold text-[#003399]">Reading file…</p>}
    {error && <p role="alert" className="mt-4 text-sm font-bold text-red-600">{error}</p>}
    {batch && <div className="mt-4 grid gap-3 sm:grid-cols-3"><SummaryCount label={`Accounts selected (of ${batch.rows.length})`} value={selectedRows.length} color="text-emerald-700" /><SummaryCount label="Cloth rows excluded" value={batch.skippedCloth} color="text-amber-700" /><SummaryCount label="Rows without a name" value={batch.skippedInvalid} color="text-slate-600" /></div>}
    {!!batch?.rows.length && <div className="mt-4 max-h-72 overflow-auto rounded-xl border border-slate-200">
      <table className="w-full min-w-[950px] text-left text-xs">
        <thead className="sticky top-0 z-10 bg-blue-50 text-[#003399]">
          <tr>
            <th className="w-10 px-3 py-2">
              <input type="checkbox" aria-label="Select all accounts" checked={allSelected} onChange={toggleAll} className="h-4 w-4 cursor-pointer accent-[#003399]" />
            </th>
            {['Main Party Name', 'Phone Number', 'DOB', 'Full Address', 'District', 'State', 'Pincode', 'Country'].map((label) => <th key={label} className="px-3 py-2 font-black">{label}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {batch.rows.map((row, index) => {
            const isSelected = selectedIndexes.includes(index);
            return <tr key={`${row.name}-${row.phone}-${index}`} onClick={() => toggleRow(index)} className={`cursor-pointer transition ${isSelected ? 'bg-blue-50/40' : 'hover:bg-slate-50'}`}>
              <td className="px-3 py-2" onClick={(event) => event.stopPropagation()}>
                <input type="checkbox" aria-label={`Select ${row.name}`} checked={isSelected} onChange={() => toggleRow(index)} className="h-4 w-4 cursor-pointer accent-[#003399]" />
              </td>
              <td className="px-3 py-2 font-bold">{row.name}</td>
              <td className="px-3 py-2">{row.phone || '—'}</td>
              <td className="px-3 py-2">{row.dob ? formatShortDate(row.dob) : '—'}</td>
              <td className="px-3 py-2">{row.address || '—'}</td>
              <td className="px-3 py-2">{row.district || '—'}</td>
              <td className="px-3 py-2">{row.state || '—'}</td>
              <td className="px-3 py-2">{row.pinCode || '—'}</td>
              <td className="px-3 py-2">{row.country || '—'}</td>
            </tr>;
          })}
        </tbody>
      </table>
    </div>}
    <ModalActions onClose={onClose} onPrimary={() => onImport(selectedRows)} primary={`Import ${selectedRows.length} Selected`} disabled={busy || !selectedRows.length} />
  </ModalShell>;
}
function FamilyProfilePage({ customer, customers, manageData, onManageDataUpdate, onBack, onToast, onUpdate, onSaveFamily, onDeleteAccount, onStartTransaction, onEditPaidInstallment, onOpenLedger, onPageChange }: { customer: Customer; customers: Customer[]; manageData: ManageData; onManageDataUpdate: UpdateManageData; onBack: () => void; onToast: (message: string) => void; onUpdate: UpdateCustomers; onSaveFamily: (form: FamilyForm, mergeNumbers: string[]) => void; onDeleteAccount: (customer: Customer, policyNumbers: string[]) => void; onStartTransaction: (type: TransactionType, customerId?: string, policyNumber?: string) => void; onEditPaidInstallment: ViewProps['onEditPaidInstallment']; onOpenLedger: (customerId: string) => void; onPageChange?: PolicyPageChange }) {
  const [showDocuments, setShowDocuments] = useState(false);
  const [showEdit, setShowEdit] = useState(false);
  const [mergeSearch, setMergeSearch] = useState('');
  const [showDeleteAccount, setShowDeleteAccount] = useState(false);
  const [deleteMode, setDeleteMode] = useState<'account-only' | 'account-and-policies'>('account-only');
  const [deletePolicyNumbers, setDeletePolicyNumbers] = useState<string[]>([]);
  const [showAddPolicy, setShowAddPolicy] = useState(false);
  const [showMergePolicies, setShowMergePolicies] = useState(false);
  const [mergeNumbers, setMergeNumbers] = useState<string[]>([]);
  const [openPolicy, setOpenPolicy] = useState<Policy | null>(null);
  const balance = netBalance(customer);
  const profileAddress = [customer.address, customer.district, customer.state, customer.pinCode, customer.country]
    .map((value) => value?.trim())
    .filter(Boolean)
    .join(', ') || 'Full address not added';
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
  const policyCountMap = new Map<string, number>();
  customers.forEach((source) => {
    source.policies.forEach((policy) => {
      policyCountMap.set(policy.number, (policyCountMap.get(policy.number) ?? 0) + 1);
    });
  });

  const seenAvailable = new Set<string>();
  const availablePolicies = customers
    .flatMap((source) => source.id === customer.id ? [] : source.policies.map((policy) => ({ source, policy })))
    .filter(({ policy }) => {
      if (customer.policies.some((linked) => linked.number === policy.number)) return false;
      if ((policyCountMap.get(policy.number) ?? 0) > 1) return false;
      if (seenAvailable.has(policy.number)) return false;
      seenAvailable.add(policy.number);
      return true;
    });
  const filteredAvailablePolicies = availablePolicies.filter(({ source, policy }) => !mergeSearch.trim()
    || `${policy.number} ${policy.holderName || source.name} ${source.name}`.toLowerCase().includes(mergeSearch.trim().toLowerCase()));
  const mergeSelectedPolicies = () => {
    const selected = availablePolicies.filter(({ policy }) => mergeNumbers.includes(policy.number));
    if (!selected.length) return;
    onUpdate((current) => current.map((item) => item.id === customer.id
      ? { ...item, policies: [...item.policies, ...selected.map(({ policy }) => policy)] }
      : item));
    setMergeNumbers([]);
    setShowMergePolicies(false);
    onToast(`${selected.length} ${selected.length === 1 ? 'policy' : 'policies'} linked to this family. They remain in the main Policy List.`);
  };
  const saveDocument = (document: CustomerDocument) => { onUpdate((current) => current.map((item) => item.id === customer.id ? { ...item, documents: [document, ...(item.documents ?? [])] } : item)); onToast(`${document.label} added to the vault.`); };
  const deleteDocument = (id: string) => { onUpdate((current) => current.map((item) => item.id === customer.id ? { ...item, documents: (item.documents ?? []).filter((document) => document.id !== id) } : item)); onToast('Document deleted.'); };
  const openDeleteAccount = () => {
    setDeleteMode('account-only');
    setDeletePolicyNumbers(customer.policies.map((policy) => policy.number));
    setShowDeleteAccount(true);
  };
  const confirmDeleteAccount = () => {
    onDeleteAccount(customer, deleteMode === 'account-and-policies' ? deletePolicyNumbers : []);
    setShowDeleteAccount(false);
  };
  if (selectedRecord) return <PolicyProfileView customer={selectedRecord.customer} policy={selectedRecord.policy} customers={customers} manageData={manageData} onManageDataUpdate={onManageDataUpdate} onBack={() => { setOpenPolicy(null); returnToFamily(); }} onUpdate={onUpdate} onToast={onToast} onPageChange={onPageChange} onStartTransaction={onStartTransaction} onEditPaidInstallment={onEditPaidInstallment} />;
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
        <div className="flex min-w-0 items-center gap-4"><Avatar customer={customer} size="lg" onPhoto={(photo) => { onUpdate((current) => current.map((item) => item.id === customer.id ? { ...item, profilePhoto: photo } : item)); onToast('Profile photo updated.'); }} /><div className="min-w-0"><div className="flex items-center gap-2"><h2 className="text-xl font-black tracking-tight">{customer.name}</h2><button aria-label="Attach document" title="Attach document" onClick={openDocuments} className="rounded-lg p-1.5 text-white hover:bg-white/15"><Paperclip size={16} /></button></div><p className="mt-1 flex items-center gap-1.5 text-xs text-blue-100"><Phone size={12} /><span>{customer.phone || 'No mobile added'}</span></p><p className="mt-1 flex items-start gap-1.5 text-xs leading-5 text-blue-100"><MapPin size={12} className="mt-0.5 shrink-0" /><span>{profileAddress}</span></p></div></div>
        <div className="rounded-2xl bg-white/10 px-4 py-3 sm:min-w-48 sm:text-right"><p className="text-[10px] font-bold uppercase tracking-wider text-blue-100">Total family net balance</p><p className={`mt-1 text-xl font-black ${balance >= 0 ? 'text-emerald-300' : 'text-red-300'}`}>{balance < 0 ? '-' : ''}{formatCurrency(Math.abs(balance))}</p></div>
      </div>
      <p className="mt-2 text-xs text-blue-100">Date of Birth: {customer.dob ? formatShortDate(customer.dob) : 'Not added'}</p>
      <div className="mt-4 flex flex-wrap gap-2"><button onClick={() => onOpenLedger(customer.id)} className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border-2 border-[#FFD700] bg-white/10 px-4 text-sm font-black text-white transition hover:bg-white/20"><ReceiptText size={16} />Open Ledger</button><button onClick={() => setShowEdit((open) => !open)} className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border-2 border-[#FFD700] bg-white/10 px-4 text-sm font-black text-white transition hover:bg-white/20"><Pencil size={16} />Edit Profile</button></div>
    </div>
    {showEdit && <div className="mb-5 rounded-3xl border-2 border-[#003399] bg-white shadow-sm sm:p-1"><FamilyAccountModal customers={customers} customer={customer} inline personalOnly onClose={() => setShowEdit(false)} onSave={(form, mergeNumbers) => { onSaveFamily(form, mergeNumbers); setShowEdit(false); }} /></div>}
    {/* Transaction Type Card (Pay-In / Pay-Out directly on Family Profile) */}
    <div className="mb-5 rounded-3xl border-2 border-[#003399] bg-white p-4 shadow-sm sm:p-5">
      <div className="mb-3">
        <p className="text-xs font-black uppercase tracking-[0.16em] text-[#003399]">Transaction Type</p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => onStartTransaction('payin', customer.id, customer.policies[0]?.number)}
          className="inline-flex h-12 items-center justify-center gap-2 rounded-2xl border-2 border-[#FFD700] bg-[#003399] px-5 text-sm font-black text-white shadow-[0_0_12px_rgba(250,204,21,0.35)] transition hover:bg-[#1E3A8A]"
        >
          Pay-In
        </button>
        <button
          type="button"
          onClick={() => onStartTransaction('payout', customer.id, customer.policies[0]?.number)}
          className="inline-flex h-12 items-center justify-center gap-2 rounded-2xl border-2 border-[#003399] bg-white px-5 text-sm font-black text-[#003399] transition hover:bg-blue-50"
        >
          Pay-Out
        </button>
      </div>
    </div>
    <div className="mb-5 rounded-3xl border-2 border-[#003399] bg-white p-5 shadow-sm sm:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h3 className="text-lg font-extrabold text-slate-950">Family Policies</h3></div><span className="rounded-full bg-blue-50 px-3 py-1.5 text-xs font-bold text-[#003399]">{customer.policies.length} policies</span></div>
      <div className="mb-4 flex flex-wrap gap-2"><button onClick={() => setShowMergePolicies((open) => !open)} className="inline-flex h-10 items-center gap-2 rounded-xl border-2 border-[#FFD700] bg-[#003399] px-4 text-xs font-black text-white hover:bg-blue-800"><UsersRound size={15} />Link Policy</button></div>
      {showMergePolicies && <div className="mb-4 rounded-2xl border-2 border-[#003399] bg-blue-50/50 p-4"><div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} /><input value={mergeSearch} onChange={(event) => setMergeSearch(event.target.value)} placeholder="Search by policy number or policyholder" aria-label="Search policies to link" className="h-11 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-3 text-sm outline-none focus:border-[#003399]" /></div><div className="mt-3 max-h-52 space-y-2 overflow-y-auto">{filteredAvailablePolicies.map(({ source, policy }) => <label key={`${source.id}-${policy.number}`} className="flex cursor-pointer items-center gap-3 rounded-xl bg-white p-3"><input type="checkbox" checked={mergeNumbers.includes(policy.number)} onChange={() => setMergeNumbers((current) => current.includes(policy.number) ? current.filter((number) => number !== policy.number) : [...current, policy.number])} className="h-4 w-4 accent-[#003399]" /><span className="min-w-0"><span className="block text-xs font-black text-slate-900">{policy.number} · {policy.holderName || source.name}</span><span className="block truncate text-[11px] text-slate-500">Currently under {source.name}</span></span></label>)}{!availablePolicies.length && <p className="py-4 text-center text-xs text-slate-500">There are no unlinked policies.</p>}{availablePolicies.length > 0 && !filteredAvailablePolicies.length && <p className="py-4 text-center text-xs text-slate-500">No policies match your search.</p>}</div><button disabled={!mergeNumbers.length} onClick={mergeSelectedPolicies} className="mt-3 rounded-xl bg-[#003399] px-4 py-2.5 text-xs font-black text-white disabled:opacity-50">Add selected policies</button></div>}
      <div className="space-y-3">{customer.policies.map((policy) => <button key={policy.number} onClick={() => { setOpenPolicy(policy); onPageChange?.('Policy Profile', () => { setOpenPolicy(null); returnToFamily(); }); }} className="flex w-full items-center justify-between gap-3 rounded-2xl border-2 border-[#003399] bg-white p-4 text-left transition hover:bg-blue-50"><span className="min-w-0"><span className="block font-mono text-sm font-black tracking-wide text-[#003399]">{policy.number}</span><span className="mt-1 block truncate text-xs font-bold text-slate-800">{policy.holderName || customer.name} · {policy.planNumber || policy.plan}</span><span className="mt-1 block text-[11px] text-slate-500">DOB: {policy.dob ? formatShortDate(policy.dob) : 'Not added'}</span></span><span className="text-right"><span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">FUP</span><span className="mt-0.5 block text-xs font-black text-[#003399]">{formatShortDate(policy.nextDue)}</span></span></button>)}{!customer.policies.length && <p className="rounded-xl border border-dashed border-slate-300 px-4 py-5 text-center text-xs text-slate-500">No policies linked yet. Add a new policy or merge an existing one.</p>}</div>
    </div>
    <div className="flex justify-end"><button onClick={openDeleteAccount} className="inline-flex h-11 items-center gap-2 rounded-xl border-2 border-red-200 bg-red-50 px-5 text-sm font-black text-red-700 transition hover:bg-red-100"><Trash2 size={16} />Delete Account</button></div>
    {showDeleteAccount && <ModalShell title="Delete Account" eyebrow="Choose what to remove" onClose={() => setShowDeleteAccount(false)}>
      <div className="space-y-3">
        <label className="flex cursor-pointer items-start gap-3 rounded-xl border-2 border-[#003399] bg-white p-4">
          <input type="radio" name="delete-account-mode" checked={deleteMode === 'account-only'} onChange={() => setDeleteMode('account-only')} className="mt-1 h-4 w-4 accent-[#003399]" />
          <span><span className="block text-sm font-black text-[#003399]">Delete Only Account</span><span className="mt-1 block text-xs leading-5 text-slate-600">Remove this account from Accounts while keeping all linked policies and records in Policy List.</span></span>
        </label>
        <label className="flex cursor-pointer items-start gap-3 rounded-xl border-2 border-[#FFD700] bg-blue-50/40 p-4">
          <input type="radio" name="delete-account-mode" checked={deleteMode === 'account-and-policies'} onChange={() => setDeleteMode('account-and-policies')} className="mt-1 h-4 w-4 accent-[#003399]" />
          <span><span className="block text-sm font-black text-[#003399]">Delete Account + Linked Policies</span><span className="mt-1 block text-xs leading-5 text-slate-600">Choose individual policies to delete. Any unchecked policies remain in Policy List.</span></span>
        </label>
      </div>
      {deleteMode === 'account-and-policies' && <div className="mt-4 max-h-60 space-y-2 overflow-y-auto rounded-xl border border-slate-200 p-3">
        {customer.policies.map((policy) => <label key={policy.number} className="flex cursor-pointer items-center gap-3 rounded-lg bg-slate-50 p-3">
          <input type="checkbox" checked={deletePolicyNumbers.includes(policy.number)} onChange={() => setDeletePolicyNumbers((current) => current.includes(policy.number) ? current.filter((number) => number !== policy.number) : [...current, policy.number])} className="h-4 w-4 accent-[#003399]" />
          <span className="min-w-0"><span className="block font-mono text-xs font-black text-[#003399]">{policy.number}</span><span className="mt-0.5 block truncate text-xs text-slate-600">{policy.holderName || customer.name} · {policy.planNumber || policy.plan}</span></span>
        </label>)}
        {!customer.policies.length && <p className="py-3 text-center text-xs text-slate-500">This account has no linked policies.</p>}
      </div>}
      <div className="mt-6 flex flex-col-reverse gap-3 border-t border-slate-200 pt-5 sm:flex-row sm:justify-end">
        <button onClick={() => setShowDeleteAccount(false)} className="rounded-xl px-5 py-3 text-sm font-bold text-slate-500 hover:bg-slate-100">Cancel</button>
        <button onClick={confirmDeleteAccount} className="rounded-xl border-2 border-red-700 bg-red-700 px-5 py-3 text-sm font-black text-white hover:bg-red-800">{deleteMode === 'account-only' ? 'Delete Only Account' : 'Delete Account + Linked Policies'}</button>
      </div>
    </ModalShell>}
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
  const [form, setForm] = useState<FamilyForm>(() => customer ? { name: customer.name, relation: customer.relation || '', address: customer.address || '', district: customer.district || '', state: customer.state || '', tehsil: customer.tehsil || customer.city || '', pinCode: customer.pinCode || '', country: customer.country || 'India', phone: customer.phone, email: customer.email || '', dob: customer.dob || '', openingBalance: formatAmountInput(String(customer.openingBalance ?? 0)), policies: customer.policies.map((policy) => draftFromPolicy(policy, customer.name)) } : { name: '', relation: '', address: '', district: '', state: '', tehsil: '', pinCode: '', country: 'India', phone: '', email: '', dob: '', openingBalance: '0.00', policies: [] });
  const [mergeOpen, setMergeOpen] = useState(false);
  const [mergeSearch, setMergeSearch] = useState('');
  const [mergeNumbers, setMergeNumbers] = useState<string[]>([]);
  const [amountError, setAmountError] = useState('');
  const [contactError, setContactError] = useState('');
  const [pinCodeError, setPinCodeError] = useState('');

  // ਲਿੰਕ ਹੋ ਚੁੱਕੀਆਂ ਪਾਲਿਸੀਆਂ ਨੂੰ ਲੌਕ ਕਰੋ ਅਤੇ ਡਬਲ ਹੋਣ ਤੋਂ ਰੋਕੋ
  const policyCountMap = new Map<string, number>();
  customers.forEach((source) => {
    source.policies.forEach((policy) => {
      policyCountMap.set(policy.number, (policyCountMap.get(policy.number) ?? 0) + 1);
    });
  });

  const seenAvailable = new Set<string>();
  const available = customers
    .flatMap((item) => item.id === customer?.id ? [] : item.policies.map((policy) => ({ customer: item, policy })))
    .filter(({ customer: item, policy }) => {
      if (customer?.policies.some((linked) => linked.number === policy.number)) return false;
      if ((policyCountMap.get(policy.number) ?? 0) > 1) return false;
      if (seenAvailable.has(policy.number)) return false;
      if (mergeSearch.trim() && !`${item.name} ${policyText(policy)}`.toLowerCase().includes(mergeSearch.trim().toLowerCase())) return false;
      seenAvailable.add(policy.number);
      return true;
    });

  const update = (key: keyof Omit<FamilyForm, 'policies'>, value: string) => {
    setForm((current) => {
      const next = { ...current, [key]: value };
      if (key === 'state') Object.assign(next, { district: '' });
      return next;
    });
  };
  const updatePolicy = (index: number, key: keyof PolicyDraft, value: string) => {
    setAmountError('');
    setForm((current) => ({ ...current, policies: current.policies.map((policy, itemIndex) => itemIndex === index ? updateDraft(policy, key, value) : policy) }));
  };
  const pickPhoneContact = async () => {
    setContactError('');
    try {
      let candidateNumbers: string[] = [];
      let pickedName = '';
      if (Capacitor.isNativePlatform()) {
        const picked = await Contacts.pickContactField({ field: 'phone' });
        candidateNumbers = [picked.value];
        pickedName = picked.displayName || '';
      } else {
        const picker = (navigator as Navigator & { contacts?: BrowserContactPicker }).contacts;
        if (!picker?.select) {
          setContactError('Contact picking is not available in this browser. Enter the mobile number manually.');
          return;
        }
        const picked = await picker.select(['name', 'tel'], { multiple: false });
        candidateNumbers = picked.flatMap((contact) => contact.tel ?? []);
        pickedName = picked[0]?.name?.[0] || '';
      }
      const phone = candidateNumbers.map(normalizeIndianContactMobile).find(Boolean);
      if (!phone) {
        setContactError('The selected contact does not have a valid 10-digit Indian mobile number.');
        return;
      }
      setForm((current) => ({ ...current, phone, name: current.name.trim() ? current.name : pickedName.trim() || current.name }));
    } catch (reason) {
      if (isContactPickerCancellation(reason)) return;
      setContactError(reason instanceof Error ? `Unable to open contacts: ${reason.message}` : 'Unable to open contacts. Enter the mobile number manually.');
    }
  };
  const changePinCode = (value: string) => {
    const pinCode = value.replace(/\D/g, '').slice(0, 6);
    setForm((current) => ({ ...current, pinCode }));
    setPinCodeError('');
  };
  const save = () => {
    if (!form.name.trim() || (!personalOnly && !form.phone.trim())) return;
    const invalidAmount = !personalOnly && form.policies.some((policy) => [policy.basicPremium, policy.sumAssured].some((value) => value.trim() && (!Number.isFinite(Number(value)) || Number(value) < 0)));
    const openingBalance = Number(form.openingBalance.replace(/,/g, '').trim() || 0);
    if (!Number.isFinite(openingBalance)) {
      setAmountError('Enter a valid signed opening balance.');
      return;
    }
    if (invalidAmount) {
      setAmountError('Premium and sum assured must be non-negative amounts.');
      return;
    }
    setAmountError('');
    onSave(form, mergeNumbers);
  };
  const mergePicker = <>
    <button type="button" onClick={() => setMergeOpen((open) => !open)} className="mb-4 inline-flex items-center gap-2 rounded-xl border-2 border-[#003399] bg-white px-4 py-2.5 text-sm font-black text-[#003399] transition hover:bg-blue-50"><UsersRound size={17} />Link Policy {mergeNumbers.length ? `(${mergeNumbers.length})` : ''}</button>
    {mergeOpen && <div className="mb-5 rounded-2xl border-2 border-[#003399] bg-blue-50/50 p-4">
      <div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} /><input value={mergeSearch} onChange={(event) => setMergeSearch(event.target.value)} placeholder="Search by policy number or customer name" aria-label="Search available policies to merge" className="h-11 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-3 text-sm outline-none focus:border-[#003399]" /></div>
      <div className="mt-3 max-h-48 space-y-2 overflow-y-auto">{available.map(({ customer: source, policy }) => <label key={`${source.id}-${policy.number}`} className="flex cursor-pointer items-center gap-3 rounded-xl bg-white p-3"><input type="checkbox" checked={mergeNumbers.includes(policy.number)} onChange={() => setMergeNumbers((current) => current.includes(policy.number) ? current.filter((number) => number !== policy.number) : [...current, policy.number])} className="h-4 w-4 accent-[#003399]" /><span className="min-w-0"><span className="block text-xs font-black text-slate-900">{policy.number} · {policy.holderName || source.name}</span><span className="block truncate text-[11px] text-slate-500">Currently under: {source.name}</span></span></label>)}{!available.length && <p className="py-4 text-center text-xs text-slate-500">No available policies match this search.</p>}</div>
    </div>}
  </>;
  const profileIsValid = Boolean(form.name.trim()) && (personalOnly || Boolean(form.phone.trim()));
  const personalFields = <section>
    <div className="mb-4 flex items-start justify-between gap-3">
      <div className="min-w-0 flex-1">
        <SectionHeading number="01" title="Family profile details" text="Enter the family address and postal details manually." />
      </div>
      <button
        type="button"
        disabled={!profileIsValid}
        onClick={save}
        className="mt-1 inline-flex h-10 shrink-0 items-center justify-center rounded-xl border-2 border-[#FFD700] bg-[#003399] px-4 text-xs font-black text-white transition enabled:hover:bg-[#1E3A8A] disabled:cursor-not-allowed disabled:opacity-50"
      >
        {personalOnly ? 'Save Profile' : 'Save'}
      </button>
    </div>
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Main Party Name"><input value={form.name} onChange={(event) => update('name', event.target.value)} placeholder="Head of family" className="field" /></Field>
      <Field label="Date of Birth (DOB)"><input type="date" value={form.dob} onChange={(event) => update('dob', event.target.value)} className="field" /></Field>
      <label className="block text-xs font-bold text-slate-500">Mobile Number
        <span className="mt-2 flex h-12 overflow-hidden rounded-xl border border-slate-200 bg-white focus-within:border-[#003399] focus-within:ring-4 focus-within:ring-blue-100">
          <input value={form.phone} onChange={(event) => update('phone', event.target.value)} placeholder="+91 98765 43210" className="min-w-0 flex-1 px-3 text-sm text-slate-900 outline-none" />
          <button type="button" onClick={() => void pickPhoneContact()} aria-label="Choose mobile number from contacts" title="Choose from contacts" className="grid w-12 shrink-0 place-items-center border-l border-slate-200 text-[#003399] transition hover:bg-blue-50"><Contact size={19} /></button>
        </span>
        {contactError && <span role="alert" className="mt-1 block text-[11px] font-semibold text-red-600">{contactError}</span>}
      </label>
      <Field label="Full Address" wide><textarea value={form.address} onChange={(event) => update('address', event.target.value)} placeholder="House, street, village / mohalla" className="min-h-24 w-full resize-y rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm outline-none focus:border-[#003399] focus:ring-4 focus:ring-blue-100" /></Field>
      <div className="grid gap-4 sm:col-span-2 sm:grid-cols-2 lg:grid-cols-4">
        <label className="block text-xs font-bold text-slate-500">State
          <input list="india-state-options" value={form.state} onChange={(event) => update('state', event.target.value)} placeholder="Choose or enter State / UT" className="field mt-2" />
          <datalist id="india-state-options">{indiaStates.map((state) => <option key={state} value={state} />)}</datalist>
        </label>
        <label className="block text-xs font-bold text-slate-500">District
          <input value={form.district} onChange={(event) => update('district', event.target.value)} placeholder="District" className="field mt-2" />
        </label>
        <label className="block text-xs font-bold text-slate-500">Pincode
          <input value={form.pinCode} onChange={(event) => changePinCode(event.target.value)} inputMode="numeric" maxLength={6} placeholder="6-digit PIN" className="field mt-2" />
          {pinCodeError && <span role="status" className="mt-1 block text-[11px] font-semibold text-slate-500">{pinCodeError}</span>}
        </label>
        <Field label="Country"><input value={form.country} onChange={(event) => update('country', event.target.value)} placeholder="India" className="field" /></Field>
      </div>
      {!personalOnly && <Field label="Email ID (Optional)"><input type="email" value={form.email} onChange={(event) => update('email', event.target.value)} placeholder="family@example.com" className="field" /></Field>}
      <Field label="Opening Balance (+ / -)"><input type="text" inputMode="decimal" value={form.openingBalance} onChange={(event) => update('openingBalance', event.target.value)} onBlur={(event) => update('openingBalance', formatAmountInput(event.currentTarget.value))} placeholder="+0.00 / -0.00" className="field" /></Field>
    </div>
  </section>;
  const policyFields = <section>
    <SectionHeading number="02" title="Link existing policies" text="Select unlinked policies from Policy List to attach under this family." />
    {mergePicker}
    {form.policies.length > 0 && <div className="space-y-4">{form.policies.map((policy, index) => <PolicyEditor key={`${policy.number}-${index}`} index={index} policy={policy} onChange={updatePolicy} onRemove={() => setForm((current) => ({ ...current, policies: current.policies.filter((_, itemIndex) => itemIndex !== index) }))} />)}</div>}
  </section>;
  const body = <><div className="space-y-6">{personalFields}{!personalOnly && policyFields}</div>{amountError && <p role="alert" className="mt-4 text-sm font-bold text-red-600">{amountError}</p>}<div className="mt-7 flex flex-col-reverse gap-3 border-t border-slate-200 pt-5 sm:flex-row sm:justify-end"><button type="button" onClick={onClose} className="rounded-xl px-5 py-3 text-sm font-bold text-slate-500 hover:bg-slate-100">Cancel</button><button type="button" disabled={!profileIsValid} onClick={save} className="rounded-xl bg-[#003399] px-5 py-3 text-sm font-black text-white transition enabled:hover:bg-[#1E3A8A] disabled:cursor-not-allowed disabled:opacity-50">{personalOnly ? 'Save Profile' : (form.policies.length || mergeNumbers.length) ? 'Save Policy & Family Account' : 'Save Family Account'}</button></div></>;
  if (inline) return body;
  return <ModalShell title={customer ? 'Edit Family Account' : 'Create Family Account'} eyebrow="Family account" onClose={onClose} wide>{body}</ModalShell>;
}

export function PolicyListView({ customers, onUpdate, manageData, onManageDataUpdate, onToast, onStartTransaction, onEditPaidInstallment, onPageChange }: ViewProps) {
  const [query, setQuery] = useState('');
  const [defaultStatus, setDefaultStatus] = useState<MasterPolicyStatus>(readMasterPolicyStatusDefault);
  const [status, setStatus] = useState<MasterPolicyStatus>(() => defaultStatus);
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
  const [isLapsedView, setIsLapsedView] = useState(false);
  const [selectedLapsedKey, setSelectedLapsedKey] = useState<string | null>(null);
  const [isLapsedImportOpen, setIsLapsedImportOpen] = useState(false);
  const [lapsedQuery, setLapsedQuery] = useState('');
  const [policyMenuOpen, setPolicyMenuOpen] = useState(false);
  const [waPageOpen, setWaPageOpen] = useState(false);
  const [waMode, setWaMode] = useState<'queue' | 'bulk' | 'search'>('queue');
  const [waSentPolicies, setWaSentPolicies] = useState<string[]>([]);
  const [selectPolicies, setSelectPolicies] = useState(false);
  const [selectedPolicyKeys, setSelectedPolicyKeys] = useState<string[]>([]);
  const allPolicies = useMemo(() => {
    const records = customers.flatMap((customer) => customer.policies.map((policy) => ({ customer, policy })));
    const byNumber = new Map<string, PolicyRecord>();
    records.forEach((record) => {
      const current = byNumber.get(record.policy.number);
      const isVisibleFamily = !record.customer.accountHidden;
      const currentIsVisibleFamily = current ? !current.customer.accountHidden : false;
      if (!current || (!currentIsVisibleFamily && isVisibleFamily)) {
        byNumber.set(record.policy.number, record);
      }
    });
    return [...byNumber.values()];
  }, [customers]);
  const plans = useMemo(() => [...new Set(allPolicies.map(({ policy }) => policy.planNumber || policy.plan))].filter(Boolean).sort(), [allPolicies]);
  const inforceCount = allPolicies.filter(({ policy }) => !policyIsLapsed(policy)).length;
  const lapsedCount = allPolicies.length - inforceCount;
  const selectedRecord = selectedKey ? allPolicies.find(({ policy }) => policy.number === selectedKey) ?? null : null;
  const lapsedRecords = allPolicies.filter(({ policy }) => policyIsLapsed(policy));
  const lapsedTerm = lapsedQuery.trim().toLowerCase();
  const filteredLapsedRecords = useMemo(() => lapsedRecords.filter(({ customer, policy }) => !lapsedTerm
    || `${policy.number} ${policy.holderName || customer.name}`.toLowerCase().includes(lapsedTerm)), [lapsedRecords, lapsedTerm]);
  const selectedLapsedRecord = selectedLapsedKey ? lapsedRecords.find(({ customer, policy }) => `${customer.id}:${policy.number}` === selectedLapsedKey) ?? null : null;
  useEffect(() => {
    if (selectedLapsedKey && !selectedLapsedRecord) {
      setSelectedLapsedKey(null);
      setIsLapsedView(false);
      setStatus('all');
      onPageChange?.(null);
    }
  }, [onPageChange, selectedLapsedKey, selectedLapsedRecord]);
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

  const beginPolicySelection = (records: PolicyRecord[], selectAll: boolean) => {
    setSelectPolicies(true);
    setSelectedPolicyKeys(selectAll ? records.map(policySelectionKey) : []);
    setPolicyMenuOpen(false);
  };
  const togglePolicySelection = (record: PolicyRecord) => {
    const key = policySelectionKey(record);
    setSelectedPolicyKeys((current) => current.includes(key) ? current.filter((item) => item !== key) : [...current, key]);
  };
  const deleteSelectedPolicies = (visibleRecords: PolicyRecord[]) => {
    const selected = visibleRecords.filter((record) => selectedPolicyKeys.includes(policySelectionKey(record)));
    if (!selected.length) {
      onToast('Select at least one policy to delete.');
      return;
    }
    const locked = selected.filter(({ policy }) => isLockedImportedPolicy(manageData, policy.number));
    const deletable = selected.filter(({ policy }) => !isLockedImportedPolicy(manageData, policy.number));
    if (!deletable.length) {
      onToast('Locked imported policies cannot be deleted inside the app. Delete them only directly from the Supabase Dashboard.');
      return;
    }
    const lockedNotice = locked.length ? ` ${locked.length} locked imported ${locked.length === 1 ? 'policy will' : 'policies will'} be preserved.` : '';
    if (!window.confirm(`Delete ${deletable.length} selected ${deletable.length === 1 ? 'policy' : 'policies'}?${lockedNotice}`)) return;

    const deletedTransactions = customers.flatMap((customer) => customer.transactions.filter((transaction) => deletable.some((record) => record.customer.id === customer.id && record.policy.number === transaction.policyNumber)));
    const transactionIds = new Set(deletedTransactions.map((transaction) => transaction.id));
    const policyNumbers = new Set(deletable.map(({ policy }) => policy.number));
    const removedEntries = [...manageData.indirectEntries, ...customers.flatMap((customer) => customer.indirectEntries ?? [])]
      .filter((entry) => Boolean(entry.policyNumber && policyNumbers.has(entry.policyNumber))
        || Boolean(entry.linkedTransactionId && transactionIds.has(entry.linkedTransactionId)));
    const entryIds = new Set(removedEntries.map((entry) => entry.id));
    const ledgerIds = new Set([
      ...[...transactionIds].map((id) => `account-entry-${id}`),
      ...[...entryIds].map((id) => `account-entry-${id}`),
      ...deletedTransactions.map((transaction) => {
        const owner = customers.find((customer) => customer.transactions.some((item) => item.id === transaction.id));
        return owner ? `legacy-${owner.id}-${transaction.id}` : '';
      }),
    ]);

    onUpdate((current) => current.map((customer) => {
      const removedNumbers = new Set(deletable.filter((record) => record.customer.id === customer.id).map(({ policy }) => policy.number));
      if (!removedNumbers.size) return customer;
      return {
        ...customer,
        policies: customer.policies.filter((policy) => !removedNumbers.has(policy.number)),
        transactions: customer.transactions.filter((transaction) => !removedNumbers.has(transaction.policyNumber)),
        indirectEntries: (customer.indirectEntries ?? []).filter((entry) => !entryIds.has(entry.id)),
      };
    }));
    onManageDataUpdate((current) => ({
      ...current,
      indirectEntries: current.indirectEntries.filter((entry) => !entryIds.has(entry.id)),
      accountEntries: current.accountEntries.filter((entry) => !ledgerIds.has(entry.id)),
    }));
    setSelectedPolicyKeys([]);
    setSelectPolicies(false);
    onToast(`Deleted ${deletable.length} selected ${deletable.length === 1 ? 'policy' : 'policies'}.${locked.length ? ` ${locked.length} locked imported ${locked.length === 1 ? 'policy was' : 'policies were'} preserved.` : ''}`);
  };

  const saveStatusDefault = (value: MasterPolicyStatus) => {
    try {
      localStorage.setItem(MASTER_POLICY_STATUS_DEFAULT_KEY, value);
      setDefaultStatus(value);
      setStatus(value);
      onToast(`Master Policy List default set to ${masterPolicyStatusOptions.find((option) => option.value === value)?.label}.`);
    } catch (error) {
      console.error('Unable to save the Master Policy List status default.', error);
      onToast('The status default could not be saved. Check local storage permissions.');
    }
  };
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
  const openLapsedPolicies = () => {
    setSelectPolicies(false);
    setSelectedPolicyKeys([]);
    setPolicyMenuOpen(false);
    setIsLapsedView(true);
    onPageChange?.('Lapsed Policies', () => {
      setIsLapsedView(false);
      setSelectedLapsedKey(null);
      setSelectPolicies(false);
      setSelectedPolicyKeys([]);
      onPageChange?.(null);
    });
  };
  const importLapsedPolicies = (rows: LapsedImportRow[]) => {
    const now = Date.now();
    const uniqueRows = [...new Map(rows.map((row) => [row.number, row])).values()];
    const previousPolicies: ImportedPolicyBatch['previousPolicies'] = uniqueRows.flatMap((row) => {
      const existing = allPolicies.find(({ policy }) => policy.number === row.number);
      return existing ? [{ customerId: existing.customer.id, policy: existing.policy }] : [];
    });
    const currentNumbers = new Set(allPolicies.map(({ policy }) => policy.number));
    const added = uniqueRows.filter((row) => !currentNumbers.has(row.number)).length;
    const updated = uniqueRows.length - added;
    onUpdate((current) => {
      const next = current.map((customer) => ({ ...customer, policies: [...customer.policies] }));
      uniqueRows.forEach((row, index) => {
        const existingCustomer = next.find((customer) => customer.policies.some((policy) => policy.number === row.number));
        const existingPolicy = existingCustomer?.policies.find((policy) => policy.number === row.number);
        const mode = importModeNames[row.mode] || (modes.includes(row.mode) ? row.mode : '');
        const premium = Number(row.basicPremium.replace(/,/g, ''));
        const term = Number(row.term) || existingPolicy?.term || 25;
        const ppt = Number(row.ppt) || existingPolicy?.ppt || term;
        const doc = row.doc || existingPolicy?.doc || '';
        const policy: Policy = {
          ...(existingPolicy ?? { number: row.number, plan: 'LIC Policy', mode: 'Yearly', doc: '', premium: 0, nextDue: '' }),
          number: row.number,
          holderName: row.holderName || existingPolicy?.holderName,
          planNumber: row.planNumber || existingPolicy?.planNumber || '',
          plan: row.planNumber ? `Plan ${row.planNumber}` : existingPolicy?.plan || 'LIC Policy',
          term,
          ppt,
          doc,
          mode: mode || existingPolicy?.mode || 'Yearly',
          nextDue: row.nextDue || existingPolicy?.nextDue || '',
          lpd: row.nextDue || existingPolicy?.lpd || '',
          premium: row.basicPremium.trim() && Number.isFinite(premium) ? premium : existingPolicy?.premium ?? 0,
          dob: row.dob || existingPolicy?.dob || '',
          mobile: row.mobile || existingPolicy?.mobile || '',
          status: 'Lapsed',
        };
        if (existingPolicy && existingCustomer) {
          existingCustomer.policies = existingCustomer.policies.map((item) => item.number === row.number ? policy : item);
          return;
        }
        next.push({
          id: `family-lapsed-${now}-${index}-${row.number}`,
          name: row.holderName,
          phone: row.mobile,
          city: '',
          address: '',
          pinCode: '',
          email: '',
          accountHidden: true,
          openingBalance: 0,
          policies: [policy],
          transactions: [],
        });
      });
      return next;
    });
    onManageDataUpdate((current) => ({
      ...current,
      importedPolicyBatches: [...current.importedPolicyBatches, {
        id: `lapsed-import-${now}`,
        kind: 'lapsed',
        label: 'Lapsed Import',
        importedAt: new Date(now).toISOString(),
        policyNumbers: uniqueRows.map((row) => row.number),
        previousPolicies,
        locked: false,
      }],
    }));
    setIsLapsedImportOpen(false);
    onToast(`Lapsed list import complete: ${added} added, ${updated} updated.`);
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
        phone: policy.mobile || familyFields.phone,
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

  const importPolicies = async (
    batch: PolicyImportBatch,
    reportProgress: (current: number, total: number) => void,
    selectedFields?: string[],
  ): Promise<PolicyImportSummary> => {
    const fields = selectedFields?.length ? new Set(selectedFields) : null;
    const isOnlyNewMode = Boolean(fields && fields.has('onlyNew'));
    const isColumnOnlyMode = Boolean(fields && !fields.has('all') && !isOnlyNewMode);
    const shouldUpdate = (field: string) => !fields || fields.has('all') || fields.has(field);
    const invalidRows = [...batch.invalidRows];
    const rowsByNumber = new Map<string, { row: PolicyImportRow; index: number }>();
    batch.rows.forEach((row, index) => {
      const number = row.number.trim();
      const holderName = row.holderName.trim();
      if (!number || !holderName) {
        invalidRows.push(`Import row ${index + 1}: ${!number ? 'missing policy number' : 'missing policyholder name'}.`);
        return;
      }
      rowsByNumber.set(number, { row: { ...row, number, holderName }, index });
    });

    const importRows = [...rowsByNumber.values()].sort((first, second) => first.index - second.index);
    const existingByNumber = new Map<string, { customerId: string; policy: Policy }>();
    allPolicies.forEach(({ customer, policy }) => {
      const number = policy.number.trim();
      if (number && !existingByNumber.has(number)) existingByNumber.set(number, { customerId: customer.id, policy });
    });

    const updates = isOnlyNewMode ? [] : importRows.filter(({ row }) => existingByNumber.has(row.number));
    const additions = isColumnOnlyMode ? [] : importRows.filter(({ row }) => !existingByNumber.has(row.number));

    const total = batch.rows.length + batch.invalidRows.length;
    const chunkSize = 25;
    let processed = 0;
    const importedAt = new Date().toISOString();

    for (let start = 0; start < batch.rows.length; start += chunkSize) {
      const end = Math.min(start + chunkSize, batch.rows.length);
      const chunk = importRows.filter(({ index }) => index >= start && index < end);
      if (chunk.length) {
        const updatesByCustomer = new Map<string, Map<string, PolicyImportRow>>();
        chunk.forEach(({ row }) => {
          const existing = existingByNumber.get(row.number);
          if (!existing || isOnlyNewMode) return;
          const customerUpdates = updatesByCustomer.get(existing.customerId) ?? new Map<string, PolicyImportRow>();
          customerUpdates.set(row.number, row);
          updatesByCustomer.set(existing.customerId, customerUpdates);
        });
        const newRows = isColumnOnlyMode ? [] : chunk.filter(({ row }) => !existingByNumber.has(row.number));

        onUpdate((current) => {
          const next = current.map((customer) => {
            const customerUpdates = updatesByCustomer.get(customer.id);
            if (!customerUpdates) return customer;
            return {
              ...customer,
              policies: customer.policies.map((policy) => {
                const row = customerUpdates.get(policy.number.trim());
                if (!row) return policy;

                const nextPolicy: Policy = { ...policy };
                if (shouldUpdate('all')) {
                  const full = createImportedMasterPolicy(row, batch.branchCode, policy);
                  return {
                    ...full,
                    ...(row.sumAssured ? { sumAssured: Number(row.sumAssured) || policy.sumAssured } : {}),
                  };
                }
                if (shouldUpdate('sumAssured') && row.sumAssured) {
                  nextPolicy.sumAssured = Number(row.sumAssured) || policy.sumAssured;
                }
                if (shouldUpdate('holderName') && row.holderName) nextPolicy.holderName = row.holderName;
                if (shouldUpdate('planNumber') && row.planNumber) {
                  nextPolicy.plan = `Plan ${row.planNumber}`;
                  nextPolicy.planNumber = row.planNumber;
                  if (row.term) nextPolicy.term = Number(row.term) || policy.term;
                  if (row.ppt) nextPolicy.ppt = Number(row.ppt) || policy.ppt;
                }
                if (shouldUpdate('doc') && row.doc) nextPolicy.doc = row.doc;
                if (shouldUpdate('nextDue') && row.nextDue) nextPolicy.nextDue = row.nextDue;
                if (shouldUpdate('mode') && row.mode) nextPolicy.mode = importModeNames[row.mode] || row.mode;
                if (shouldUpdate('basicPremium') && row.basicPremium) {
                  nextPolicy.premium = Number(row.basicPremium) || policy.premium;
                }
                if (shouldUpdate('dob') && row.dob) nextPolicy.dob = row.dob;
                return nextPolicy;
              }),
            };
          });

          newRows.forEach(({ row, index }) => {
            const importedPolicy = createImportedMasterPolicy(row, batch.branchCode);
            if (row.sumAssured) {
              importedPolicy.sumAssured = Number(row.sumAssured) || undefined;
            }
            next.push({
              id: `family-import-${Date.now()}-${index}-${importedPolicy.number}`,
              name: row.holderName || 'Policyholder',
              phone: row.mobile || '',
              city: '',
              address: '',
              pinCode: '',
              email: '',
              accountHidden: true,
              policies: [importedPolicy],
              transactions: [],
            });
          });
          return next;
        });
      }
      processed = end;
      reportProgress(processed, total);
      await new Promise((resolve) => window.setTimeout(resolve, 16));
    }

    if (batch.invalidRows.length) {
      processed += batch.invalidRows.length;
      reportProgress(processed, total);
    }
    if (importRows.length) {
      const previousPolicies = updates.flatMap(({ row }) => {
        const existing = existingByNumber.get(row.number);
        return existing ? [{ customerId: existing.customerId, policy: existing.policy }] : [];
      });
      onManageDataUpdate((current) => ({
        ...current,
        importedPolicyBatches: [...current.importedPolicyBatches, {
          id: `master-import-${Date.now()}`,
          kind: 'master',
          label: isColumnOnlyMode ? 'Selective Column Update' : 'Active / Master Import',
          importedAt,
          policyNumbers: (isColumnOnlyMode ? updates : importRows).map(({ row }) => row.number),
          previousPolicies,
          locked: false,
        }],
      }));
    }
    return {
      added: additions.length,
      updated: updates.map(({ row }) => ({ number: row.number, holderName: row.holderName })),
      invalidRows,
    };
  };

  if (selectedLapsedRecord) return <LapsedPolicyDetailPage customers={customers} customer={selectedLapsedRecord.customer} policy={selectedLapsedRecord.policy} manageData={manageData} onManageDataUpdate={onManageDataUpdate} onBack={() => { setSelectedLapsedKey(null); onPageChange?.('Lapsed Policies', () => { setIsLapsedView(false); onPageChange?.(null); }); }} onUpdate={onUpdate} onToast={onToast} onStartTransaction={onStartTransaction} onPageChange={onPageChange} />;
  if (isLapsedView) return <section>
    <button onClick={() => { setIsLapsedView(false); setSelectPolicies(false); setSelectedPolicyKeys([]); setPolicyMenuOpen(false); onPageChange?.(null); }} className="mb-4 inline-flex items-center gap-2 text-sm font-black text-[#003399] hover:underline"><ArrowLeft size={17} />Back to Policy List</button>
    <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><p className="mb-1 text-xs font-bold uppercase tracking-[0.18em] text-red-600">Policy recovery</p><h2 className="text-2xl font-black tracking-tight text-slate-950">Lapsed Policies</h2><p className="mt-1 text-sm text-slate-500">{filteredLapsedRecords.length} of {lapsedRecords.length} lapsed policies</p></div>    <div className="flex w-full flex-col items-stretch gap-2 sm:w-auto sm:items-end"><button onClick={() => setIsLapsedImportOpen(true)} className="inline-flex h-10 items-center justify-center gap-2 self-end rounded-xl border-2 border-[#FFD700] bg-[#003399] px-4 text-xs font-black text-white"><UploadCloud size={15} />Import Lapsed List</button><PolicySelectionMenu open={policyMenuOpen} onToggle={() => setPolicyMenuOpen((open) => !open)} onAll={() => beginPolicySelection(filteredLapsedRecords, true)} onOneByOne={() => beginPolicySelection(filteredLapsedRecords, false)} /><SelectionDeleteButton visible={selectPolicies} count={selectedPolicyKeys.length} onDelete={() => deleteSelectedPolicies(lapsedRecords)} /></div></div>
    <div className="mb-4 relative"><Search className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} /><input value={lapsedQuery} onChange={(event) => setLapsedQuery(event.target.value)} placeholder="Search policy number or customer name" aria-label="Search lapsed policies" className="h-12 w-full min-w-0 rounded-xl border border-slate-200 bg-white pl-11 pr-4 text-sm outline-none focus:border-[#003399] focus:ring-4 focus:ring-blue-100" /></div>
    <div className="space-y-3">{filteredLapsedRecords.map((record) => <PolicyCard key={`${record.customer.id}-${record.policy.number}`} record={record} selectMode={selectPolicies} selected={selectedPolicyKeys.includes(policySelectionKey(record))} onSelect={() => togglePolicySelection(record)} onOpen={() => { setSelectedLapsedKey(`${record.customer.id}:${record.policy.number}`); onPageChange?.('Lapsed Policy Details', () => { setSelectedLapsedKey(null); onPageChange?.('Lapsed Policies', () => { setIsLapsedView(false); onPageChange?.(null); }); }); }} />)}{!filteredLapsedRecords.length && <EmptyState icon={<FileText size={28} />} title={lapsedRecords.length ? 'No lapsed policies match your search' : 'No lapsed policies found'} text={lapsedRecords.length ? 'Try another policy number or customer name.' : 'Import a lapsed list or check policy FUP dates.'} />}</div>
    {isLapsedImportOpen && <LapsedPolicyImportModal onClose={() => setIsLapsedImportOpen(false)} onImport={importLapsedPolicies} />}
  </section>;
  if (selectedRecord) return <PolicyProfileView customer={selectedRecord.customer} policy={selectedRecord.policy} customers={customers} manageData={manageData} onManageDataUpdate={onManageDataUpdate} onBack={() => { setSelectedKey(null); onPageChange?.(null); }} onUpdate={onUpdate} onToast={onToast} onPageChange={onPageChange} onStartTransaction={onStartTransaction} onEditPaidInstallment={onEditPaidInstallment} />;
  if (isAdding) return <PolicyFormPage customers={customers} directEntry onCancel={closeAdd} onSave={saveNewPolicy} />;

 return <section>
    <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p className="mb-1 text-xs font-bold uppercase tracking-[0.18em] text-[#003399]">Master register</p>
        <h2 className="text-2xl font-black tracking-tight text-slate-950 sm:text-3xl">Master Policy List</h2>
      </div>
      <div className="grid w-full grid-cols-2 gap-1.5 sm:w-auto sm:grid-cols-4">
        <button type="button" onClick={openLapsedPolicies} className="inline-flex h-10 min-w-0 items-center justify-center gap-1 whitespace-nowrap rounded-xl border-2 border-[#FFD700] bg-[#003399] px-2 text-[10px] font-medium text-white transition hover:bg-[#1E3A8A] sm:text-xs"><FileText size={13} className="shrink-0" /><span className="truncate">Lapsed Policies</span></button>
        <button type="button" onClick={() => setIsImportOpen(true)} className="inline-flex h-10 min-w-0 items-center justify-center gap-1 whitespace-nowrap rounded-xl border-2 border-[#003399] bg-white px-2 text-[10px] font-medium text-[#003399] transition hover:bg-blue-50 sm:text-xs"><UploadCloud size={13} className="shrink-0" /><span className="truncate">Bulk Import</span></button>
        <PolicySelectionMenu open={policyMenuOpen} onToggle={() => setPolicyMenuOpen((open) => !open)} onAll={() => beginPolicySelection(filtered, true)} onOneByOne={() => beginPolicySelection(filtered, false)} />
        <button
          type="button"
          onClick={() => {
            setPolicyMenuOpen(false);
            setWaMode('queue');
            setWaPageOpen(true);
          }}
          className="inline-flex h-10 w-full min-w-0 items-center justify-center gap-1 whitespace-nowrap rounded-xl border-2 border-emerald-600 bg-emerald-600 px-2.5 py-2 text-[10px] font-black text-white transition hover:bg-emerald-700 sm:text-xs"
        >
          <MessageCircle size={13} className="shrink-0" />
          <span className="truncate">Bulk WhatsApp</span>
        </button>
      </div>
    </div>

    <SelectionDeleteButton visible={selectPolicies} count={selectedPolicyKeys.length} onDelete={() => deleteSelectedPolicies(allPolicies)} />
    <div className="mb-3 rounded-2xl border-2 border-[#003399] bg-white p-3 shadow-sm sm:p-4">
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <SummaryCount label="Total Policies" value={allPolicies.length} />
        <SummaryCount label="Inforce" value={inforceCount} color="text-emerald-700" />
        <SummaryCount label="Lapsed" value={lapsedCount} color="text-red-600" />
      </div>
    </div>

    <div className="relative mb-5 flex items-center gap-2">
      <div className="relative min-w-0 flex-1">
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search policy number, holder, or family"
          className="h-12 w-full rounded-xl border-2 border-[#003399] bg-white pl-4 pr-11 text-sm font-medium outline-none transition placeholder:text-slate-400 focus:ring-4 focus:ring-blue-100"
        />
        <Search className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-[#003399]" size={19} />
      </div>

      <button
        type="button"
        onClick={() => setIsFilterOpen((open) => !open)}
        aria-label="Filter policies"
        aria-expanded={isFilterOpen}
        className={`inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border-2 transition ${isFilterOpen ? 'border-[#FFD700] bg-[#003399] text-white' : 'border-[#003399] bg-white text-[#003399] hover:bg-blue-50'}`}
      >
        <Filter size={19} />
      </button>

      {isFilterOpen && (
        <div className="absolute right-0 top-[calc(100%+8px)] z-30 w-full max-w-sm space-y-3 rounded-2xl border-2 border-[#003399] bg-white p-4 shadow-xl">
          <div className="text-xs font-bold text-slate-500">
            <span>Status</span>
            <div className="mt-2 space-y-1.5">
              {masterPolicyStatusOptions.map(({ value, label }) => {
                const isSelected = status === value;
                const isDefault = defaultStatus === value;
                return (
                  <div key={value} className={`flex items-center gap-2 rounded-xl border p-1.5 ${isSelected ? 'border-[#003399] bg-blue-50' : 'border-slate-200'}`}>
                    <button
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => setStatus(value)}
                      className={`min-w-0 flex-1 rounded-lg px-3 py-1.5 text-left text-xs font-bold transition ${isSelected ? 'text-[#003399]' : 'text-slate-700 hover:bg-slate-50'}`}
                    >
                      {label}
                    </button>
                    {isSelected && (
                      isDefault ? (
                        <span className="shrink-0 rounded-lg bg-emerald-100 px-2.5 py-1 text-[10px] font-black text-emerald-700">Default</span>
                      ) : (
                        <button
                          type="button"
                          aria-label={`Set ${label} as default status`}
                          onClick={() => saveStatusDefault(value)}
                          className="shrink-0 rounded-lg bg-yellow-400 px-2.5 py-1 text-[10px] font-black text-slate-900 transition hover:bg-yellow-300"
                        >
                          Set Default
                        </button>
                      )
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 border-t border-slate-100 pt-3">
            <FilterSelect label="Mode" value={mode} onChange={setMode} options={[['all', 'All'], ...modes.map((item) => [modeCodes[item], modeCodes[item]])]} />
            <FilterSelect label="Plan / Table" value={plan} onChange={setPlan} options={[['all', 'All Plans'], ...plans.map((item) => [item, item])]} />
          </div>

          <div className="space-y-3 border-t border-slate-100 pt-3">
            <FilterSelect label="Date Range Type" value={dateType} onChange={setDateType} options={[['doc', 'DOC'], ['fup', 'Next Due (FUP)'], ['maturity', 'Maturity'], ['custom', 'Custom Date']]} />
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-xs font-bold text-slate-500">From Date<input type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} className="field mt-1.5" /></label>
              <label className="block text-xs font-bold text-slate-500">To Date<input type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} className="field mt-1.5" /></label>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsFilterOpen(false)}
            className="h-10 w-full rounded-xl bg-[#003399] text-xs font-black text-white hover:bg-[#1E3A8A]"
          >
            Apply / Close
          </button>
        </div>
      )}
    </div>
    <p className="mb-3 text-sm font-bold text-slate-500">{filtered.length} matching {filtered.length === 1 ? 'policy' : 'policies'}</p>
    <div className="space-y-3">{filtered.map((record) => <PolicyCard key={`${record.customer.id}-${record.policy.number}`} record={record} selectMode={selectPolicies} selected={selectedPolicyKeys.includes(policySelectionKey(record))} onSelect={() => togglePolicySelection(record)} onOpen={() => openProfile(record)} />)}{!filtered.length && <EmptyState icon={<FileText size={28} />} title="No policies match these filters" text="Try changing the search or filters, or add a new policy." />}</div>
    <button onClick={openAdd} aria-label="Add New Policy" title="Add New Policy" className="fixed bottom-24 right-5 z-20 grid h-14 w-14 place-items-center rounded-full border-2 border-[#FFD700] bg-[#003399] text-white shadow-[0_0_16px_rgba(250,204,21,0.5)] transition hover:scale-105 hover:bg-[#1E3A8A] sm:right-8"><Plus size={27} /></button>
{isImportOpen && <PolicyImportModal onClose={() => setIsImportOpen(false)} onImport={importPolicies} />}
    <BulkWhatsAppPage
      open={waPageOpen}
      onClose={() => setWaPageOpen(false)}
      mode={waMode}
      onModeChange={setWaMode}
      records={allPolicies}
      sentPolicies={waSentPolicies}
      onMarkSent={(policyNumber) =>
        setWaSentPolicies((prev) =>
          prev.includes(policyNumber) ? prev : [...prev, policyNumber]
        )
      }
      onSaveMobile={(customerId, policyNumber, phone) => {
        onUpdate((current) =>
          current.map((item) =>
            item.id === customerId
              ? {
                  ...item,
                  phone,
                  policies: item.policies.map((p) =>
                    p.number === policyNumber ? { ...p, mobile: phone } : p
                  ),
                }
              : item
          )
        );
        onToast('Mobile number saved.');
      }}
    />
  </section>;
}

function policyIsLapsed(policy: Policy) {
  if (policy.status === 'Lapsed') return true;
  const due = policy.nextDue || policy.lpd || policy.doc;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) return false;
  return currentDate() > addMonthsPreservingDay(due, 6);
}

function createImportedMasterPolicy(row: PolicyImportRow, branchCode: string, existing?: Policy): Policy {
  const mode = importModeNames[row.mode] || (modes.includes(row.mode) ? row.mode : existing?.mode || 'Yearly');
  const term = Number(row.term) || existing?.term || 25;
  const ppt = Number(row.ppt) || existing?.ppt || term;
  const doc = row.doc || existing?.doc || '';
  const schedule = calculatePolicyDates(doc, term, ppt, mode);
  const importedPremium = row.basicPremium.trim() ? Number(row.basicPremium.replace(/,/g, '')) : Number.NaN;

  const alignFupWithDocDay = (docDate?: string, fupDate?: string): string => {
    if (!docDate || !fupDate) return fupDate || '';
    const docParts = docDate.split('-').map(Number);
    const fupParts = fupDate.split('-').map(Number);
    if (docParts.length !== 3 || fupParts.length !== 3) return fupDate;
    const day = docParts[2];
    const year = fupParts[0];
    const month = fupParts[1];
    if (!day || !year || !month) return fupDate;
    const maxDay = new Date(year, month, 0).getDate();
    const safeDay = Math.min(day, maxDay);
    return `${year}-${String(month).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
  };

  const rawNextDue = row.nextDue || existing?.nextDue || schedule.lpd;
  const nextDue = alignFupWithDocDay(doc, rawNextDue);

  return {
    ...existing,
    number: row.number,
    holderName: row.holderName || existing?.holderName,
    planNumber: row.planNumber || existing?.planNumber || '',
    plan: row.planNumber ? `Plan ${row.planNumber}` : existing?.plan || 'LIC Policy',
    mode,
    doc,
    premium: Number.isFinite(importedPremium) ? importedPremium : existing?.premium ?? 0,
    nextDue,
    lpd: nextDue,
    dom: existing?.dom || schedule.dom,
    term,
    ppt,
    totalInstallments: schedule.totalInstallments,
    dob: row.dob || existing?.dob || '',
    mobile: existing?.mobile || row.mobile || '',
    servicingBranchCode: row.branchCode || branchCode || existing?.servicingBranchCode,
    status: 'Inforce',
  };
}

function PolicySelectionMenu({ open, onToggle, onAll, onOneByOne }: { open: boolean; onToggle: () => void; onAll: () => void; onOneByOne: () => void }) {
  return <div className="relative min-w-0">
    <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={onToggle} className="inline-flex h-10 w-full min-w-0 items-center justify-center gap-1 whitespace-nowrap rounded-xl border-2 border-[#003399] bg-white px-2 py-2 text-[10px] font-medium text-[#003399] transition hover:bg-blue-50 sm:text-xs"><span className="truncate">Select Policies</span><ChevronDown size={13} className="shrink-0" /></button>
    {open && <div role="menu" className="absolute right-0 z-20 mt-2 w-44 overflow-hidden rounded-xl border border-slate-200 bg-white p-1 shadow-lg">
      <button type="button" role="menuitem" onClick={onAll} className="block w-full rounded-lg px-3 py-2.5 text-left text-xs font-bold text-slate-700 hover:bg-blue-50">All Policies</button>
      <button type="button" role="menuitem" onClick={onOneByOne} className="block w-full rounded-lg px-3 py-2.5 text-left text-xs font-bold text-slate-700 hover:bg-blue-50">One by One</button>
    </div>}
  </div>;
}

function SelectionDeleteButton({ visible, count, onDelete }: { visible: boolean; count: number; onDelete: () => void }) {
  if (!visible) return null;
  return <button type="button" onClick={onDelete} disabled={!count} className="mt-1 inline-flex h-10 items-center gap-2 rounded-xl border-2 border-red-600 bg-red-600 px-3 text-xs font-black text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"><Trash2 size={15} />Delete Selected ({count})</button>;
}

function BulkWhatsAppPage({
  open,
  onClose,
  mode,
  onModeChange,
  records,
  sentPolicies,
  onMarkSent,
  onSaveMobile,
}: {
  open: boolean;
  onClose: () => void;
  mode: 'queue' | 'bulk' | 'search';
  onModeChange: (mode: 'queue' | 'bulk' | 'search') => void;
  records: PolicyRecord[];
  sentPolicies: string[];
  onMarkSent: (policyNumber: string) => void;
  onSaveMobile: (customerId: string, policyNumber: string, phone: string) => void;
}) {
  const [searchText, setSearchText] = useState('');
  const [filterOpen, setFilterOpen] = useState(false);
  const [dateFilter, setDateFilter] = useState<'all' | 'last' | 'this' | 'next' | 'custom'>('all');
  const [mobileFilter, setMobileFilter] = useState<'all' | 'with' | 'without'>('all');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [addingTarget, setAddingTarget] = useState<{ customerId: string; policyNumber: string; holderName: string } | null>(null);
  const [newMobile, setNewMobile] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'inforce' | 'grace' | 'lapsed'>('all');
 
  if (!open) return null;

  const now = new Date();
  const formatYmd = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  let rangeStart = '';
  let rangeEnd = '';
  if (dateFilter === 'last') {
    rangeStart = formatYmd(new Date(now.getFullYear(), now.getMonth() - 1, 1));
    rangeEnd = formatYmd(new Date(now.getFullYear(), now.getMonth(), 0));
  } else if (dateFilter === 'this') {
    rangeStart = formatYmd(new Date(now.getFullYear(), now.getMonth(), 1));
    rangeEnd = formatYmd(new Date(now.getFullYear(), now.getMonth() + 1, 0));
  } else if (dateFilter === 'next') {
    rangeStart = formatYmd(new Date(now.getFullYear(), now.getMonth() + 1, 1));
    rangeEnd = formatYmd(new Date(now.getFullYear(), now.getMonth() + 2, 0));
  } else if (dateFilter === 'custom') {
    rangeStart = customFrom;
    rangeEnd = customTo;
  }

  const q = searchText.trim().toLowerCase();
  const visibleRecords = records.filter(({ customer, policy }) => {
    const rawPhone = (policy.mobile || customer.phone || '').replace(/\D/g, '');
    const hasPhone = rawPhone.length >= 10;

    if (mode === 'queue' && !hasPhone) return false;
    if (mode === 'search') {
      if (mobileFilter === 'with' && !hasPhone) return false;
      if (mobileFilter === 'without' && hasPhone) return false;
      if (q) {
        const holder = (policy.holderName || customer.name || '').toLowerCase();
        const num = (policy.number || '').toLowerCase();
        if (!holder.includes(q) && !num.includes(q)) return false;
      }
    }

   if (dateFilter !== 'all') {
      const fup = policy.nextDue || policy.lpd || '';
      if (!fup) return false;
      if (rangeStart && fup < rangeStart) return false;
      if (rangeEnd && fup > rangeEnd) return false;
    }

    // Policy Status Filter (Inforce / Grace / Lapsed)
    if (statusFilter !== 'all') {
      const fupStr = policy.nextDue || policy.lpd || '';
      const isMarkedLapsed = policyIsLapsed(policy);
      const graceDays = policy.mode === 'Monthly' ? 15 : 30;

      let diffDays: number | null = null;
      if (fupStr) {
        const fupDate = new Date(`${fupStr}T00:00:00`);
        const todayDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        diffDays = Math.floor((todayDate.getTime() - fupDate.getTime()) / (1000 * 60 * 60 * 24));
      }

      const inGrace = !isMarkedLapsed && diffDays !== null && diffDays > 0 && diffDays <= graceDays;
      const isLapsedNow = isMarkedLapsed || (diffDays !== null && diffDays > graceDays);
      const isInforceNow = !isLapsedNow && !inGrace;

      if (statusFilter === 'inforce' && !isInforceNow) return false;
      if (statusFilter === 'grace' && !inGrace) return false;
      if (statusFilter === 'lapsed' && !isLapsedNow) return false;
    }

    return true;
  });

  const itemsWithPhone = visibleRecords
    .map(({ customer, policy }) => ({
      phone: policy.mobile || customer.phone || '',
      policy,
    }))
    .filter((item) => item.phone.replace(/\D/g, '').length >= 10);

  const handleSaveMobile = () => {
    const digits = newMobile.replace(/\D/g, '').slice(-10);
    if (digits.length < 10 || !addingTarget) return;
    onSaveMobile(addingTarget.customerId, addingTarget.policyNumber, digits);
    setAddingTarget(null);
    setNewMobile('');
  };

  return (
    <div className="fixed inset-x-0 top-0 bottom-16 z-40 flex flex-col bg-slate-50">
      {/* Header */}
      <div className="border-b-2 border-[#FFD700] bg-[#003399] px-4 py-3 text-white shadow-md sm:px-6">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3">
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.18em] text-[#FFD700]">
              DGINSURANCE · WhatsApp
            </p>
            <h2 className="mt-0.5 text-lg font-black sm:text-xl">
              Send WhatsApp Messages ({visibleRecords.length})
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border-2 border-[#FFD700] bg-white/10 px-3.5 text-xs font-black text-white transition hover:bg-white/20"
          >
            <ArrowLeft size={15} />
            Back
          </button>
        </div>

        {/* Mode Dropdown / Search Box + Filter Icon */}
        <div className="mx-auto mt-3 flex max-w-4xl items-center gap-2">
          {mode === 'search' ? (
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#003399]" size={16} />
              <input
                type="text"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Search by policy number or name..."
                className="h-11 w-full rounded-xl border-2 border-[#FFD700] bg-white pl-9 pr-16 text-sm font-bold text-slate-900 outline-none placeholder:text-slate-400"
              />
              <button
                type="button"
                onClick={() => {
                  setSearchText('');
                  onModeChange('queue');
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg bg-slate-100 px-2 py-1 text-[10px] font-black text-[#003399] hover:bg-slate-200"
              >
                Close
              </button>
            </div>
          ) : (
            <select
              value={mode}
              onChange={(e) => onModeChange(e.target.value as 'queue' | 'bulk' | 'search')}
              className="h-11 flex-1 rounded-xl border-2 border-[#FFD700] bg-white px-3 text-sm font-black text-[#003399] outline-none sm:max-w-xs"
            >
              <option value="queue">One by One</option>
              <option value="bulk">Download Contacts (.vcf)</option>
              <option value="search">Search</option>
            </select>
          )}

          <button
            type="button"
            onClick={() => setFilterOpen((v) => !v)}
            aria-label="Filter by date"
            className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border-2 transition ${
              filterOpen || dateFilter !== 'all' || mobileFilter !== 'all'
                ? 'border-[#FFD700] bg-[#FFD700] text-[#003399]'
                : 'border-[#FFD700] bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            <Filter size={18} />
          </button>
        </div>

        {filterOpen && (
          <div className="mx-auto mt-2.5 max-w-4xl rounded-2xl border-2 border-[#FFD700] bg-white p-3 text-slate-900 shadow-lg">
            <p className="text-[11px] font-black uppercase tracking-wide text-[#003399]">Date Filter (FUP)</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {(
                [
                  ['all', 'All Dates'],
                  ['last', 'Last Month'],
                  ['this', 'This Month'],
                  ['next', 'Next Month'],
                  ['custom', 'Custom Date'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setDateFilter(key)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-black transition ${
                    dateFilter === key
                      ? 'bg-[#003399] text-white'
                      : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-blue-50'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {dateFilter === 'custom' && (
              <div className="mt-2.5 grid grid-cols-2 gap-2">
                <label className="block text-[10px] font-bold text-slate-500">
                  From Date
                  <input
                    type="date"
                    value={customFrom}
                    onChange={(e) => setCustomFrom(e.target.value)}
                    className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-2 text-xs font-bold text-slate-900"
                  />
                </label>
                <label className="block text-[10px] font-bold text-slate-500">
                  To Date
                  <input
                    type="date"
                    value={customTo}
                    onChange={(e) => setCustomTo(e.target.value)}
                    className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-2 text-xs font-bold text-slate-900"
                  />
                </label>
              </div>
            )}

            {/* Policy Status Filter Buttons */}
            <div className="mt-3 border-t border-slate-100 pt-2.5">
              <p className="text-[11px] font-black uppercase tracking-wide text-[#003399]">
                Policy Status
              </p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {(
                  [
                    ['all', 'All'],
                    ['inforce', 'Inforce'],
                    ['grace', 'Grace Period'],
                    ['lapsed', 'Lapsed'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setStatusFilter(key)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-black transition ${
                      statusFilter === key
                        ? key === 'lapsed'
                          ? 'bg-red-600 text-white'
                          : key === 'grace'
                          ? 'bg-amber-500 text-white'
                          : key === 'inforce'
                          ? 'bg-emerald-600 text-white'
                          : 'bg-[#003399] text-white'
                        : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-blue-50'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {mode === 'search' && (
              <div className="mt-3 border-t border-slate-100 pt-2.5">
                <p className="text-[11px] font-black uppercase tracking-wide text-[#003399]">Mobile Number</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {(
                    [
                      ['all', 'All'],
                      ['with', 'With Mobile'],
                      ['without', 'Without Mobile'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setMobileFilter(key)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-black transition ${
                        mobileFilter === key
                          ? 'bg-emerald-600 text-white'
                          : 'border border-slate-200 bg-slate-50 text-slate-700'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto px-4 py-4 pb-8 sm:px-6">
        <div className="mx-auto max-w-4xl">
          {mode === 'bulk' ? (
            <div className="rounded-2xl border-2 border-[#003399] bg-white p-6 text-center shadow-sm">
              <div className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-2xl bg-emerald-100 text-emerald-700">
                <MessageCircle size={28} />
              </div>
              <h3 className="text-lg font-black text-slate-950">Download Contacts (.vcf)</h3>
              <p className="mx-auto mt-1.5 max-w-md text-xs font-semibold leading-5 text-slate-600">
                ਫਿਲਟਰ ਕੀਤੀਆਂ ਹੋਈਆਂ <strong>{itemsWithPhone.length}</strong> ਪਾਲਿਸੀਆਂ (ਜਿਨ੍ਹਾਂ ਦੇ ਮੋਬਾਈਲ ਨੰਬਰ ਐਡ ਹਨ) ਦੀ .vcf ਫ਼ੋਨਬੁੱਕ ਫਾਈਲ ਡਾਊਨਲੋਡ ਕਰੋ।
              </p>
              <button
                type="button"
                disabled={!itemsWithPhone.length}
                onClick={() => downloadContactsVcf(itemsWithPhone, 'LIC_WhatsApp_Contacts.vcf')}
                className="mt-5 inline-flex h-11 items-center gap-2 rounded-xl border-2 border-emerald-600 bg-emerald-600 px-6 text-sm font-black text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Download Contacts (.vcf)
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {visibleRecords.length === 0 ? (
                <div className="rounded-2xl border-2 border-dashed border-slate-300 bg-white p-8 text-center">
                  <p className="text-sm font-black text-slate-700">
                    ਇਸ ਫਿਲਟਰ ਜਾਂ ਸਰਚ ਨਾਲ ਕੋਈ ਪਾਲਿਸੀ ਨਹੀਂ ਮਿਲੀ।
                  </p>
                </div>
              ) : (
                visibleRecords.map(({ customer, policy }) => {
                  const mobile = policy.mobile || customer.phone || '';
                  const digits = mobile.replace(/\D/g, '');
                  const hasPhone = digits.length >= 10;
                  const waUrl = hasPhone ? buildPolicyWhatsAppUrl(mobile, policy) : '';
                  const isSent = sentPolicies.includes(policy.number);
                  const lapsed = policyIsLapsed(policy);

                  return (
                    <div
                      key={`${customer.id}-${policy.number}`}
                      className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 bg-white p-4 shadow-sm transition ${
                        isSent ? 'border-emerald-300 bg-emerald-50/40' : 'border-[#003399]'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-black text-[#003399]">
                            {policy.number}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-black ${
                              lapsed ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700'
                            }`}
                          >
                            {lapsed ? 'Lapsed' : 'Inforce'}
                          </span>
                          {isSent && (
                            <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-black text-white">
                              Sent ✓
                            </span>
                          )}
                        </div>
                        <p className="mt-1 truncate text-sm font-black text-slate-900">
                          {policy.holderName || customer.name}
                        </p>
                        <p className="mt-0.5 text-xs font-bold text-slate-600">
                          {hasPhone ? `+91 ${digits.slice(-10)}` : 'No mobile'} · {modeCodes[policy.mode] || policy.mode} · FUP {formatShortDate(policy.nextDue || policy.lpd || '')}
                        </p>
                      </div>

                      {hasPhone && waUrl ? (
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noreferrer"
                          onClick={() => onMarkSent(policy.number)}
                          className={`inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-4 text-xs font-black text-white transition ${
                            isSent ? 'bg-emerald-700 hover:bg-emerald-800' : 'bg-emerald-600 hover:bg-emerald-700'
                          }`}
                        >
                          <MessageCircle size={15} />
                          {isSent ? 'Send Again' : 'Send'}
                        </a>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setAddingTarget({
                              customerId: customer.id,
                              policyNumber: policy.number,
                              holderName: policy.holderName || customer.name,
                            });
                            setNewMobile('');
                          }}
                          className="inline-flex h-9 shrink-0 items-center gap-1 rounded-xl border-2 border-[#003399] bg-blue-50 px-3 text-xs font-black text-[#003399] hover:bg-blue-100"
                        >
                          <Plus size={14} />
                          Add Number
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>

      {/* Add Mobile Number Popup */}
      {addingTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-2xl border-2 border-[#FFD700] bg-white p-5 shadow-2xl">
            <h3 className="text-base font-black text-[#003399]">Add Mobile Number</h3>
            <p className="mt-1 text-xs font-bold text-slate-600">
              {addingTarget.holderName} · <span className="font-mono">{addingTarget.policyNumber}</span>
            </p>
            <input
              type="tel"
              maxLength={10}
              value={newMobile}
              onChange={(e) => setNewMobile(e.target.value.replace(/\D/g, '').slice(0, 10))}
              placeholder="10 digit mobile number"
              autoFocus
              className="mt-3 h-11 w-full rounded-xl border-2 border-[#003399] px-3 text-sm font-bold text-slate-900 outline-none focus:ring-4 focus:ring-blue-100"
            />
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={handleSaveMobile}
                disabled={newMobile.replace(/\D/g, '').length < 10}
                className="flex-1 rounded-xl bg-[#003399] py-2.5 text-xs font-black text-white hover:bg-[#1E3A8A] disabled:opacity-40"
              >
                Save
              </button>
              <button
                type="button"
                onClick={() => setAddingTarget(null)}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function PolicyCard({ record, onOpen, selectMode = false, selected = false, onSelect }: { record: PolicyRecord; onOpen: () => void; selectMode?: boolean; selected?: boolean; onSelect?: () => void }) {
  const { customer, policy } = record;
  const lapsed = policyIsLapsed(policy);
  const mobile = policy.mobile || customer.phone || '';
  const dob = policy.dob || customer.dob || '';
  return <article className="overflow-hidden rounded-2xl border-2 border-[#003399] bg-white shadow-sm transition hover:shadow-md">
    <div className="flex items-stretch">
    {selectMode && <label className="flex cursor-pointer items-center pl-4 sm:pl-5" aria-label={`Select policy ${policy.number}`}><input type="checkbox" checked={selected} onChange={onSelect} className="h-4 w-4 accent-[#003399]" /></label>}
    <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-center justify-between gap-4 p-4 text-left transition hover:bg-blue-50 sm:p-5">
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-mono text-sm font-black tracking-wide text-[#003399]">{policy.number}</span>
          <span className={`text-xs font-black ${lapsed ? 'text-red-600' : 'text-emerald-700'}`}>({lapsed ? 'Lapsed' : 'Inforce'})</span>
        </span>
        <span className="mt-2 block truncate text-sm font-bold text-slate-900">{policy.holderName || customer.name}</span>
        {dob && <span className="mt-0.5 block text-[11px] font-semibold text-slate-500">DOB: {formatShortDate(dob)}</span>}
      </span>
      <span className="shrink-0 text-right"><span className="block text-lg font-black text-slate-950 sm:text-xl">{formatCurrency(policy.premium)}</span><span className="mt-1 block text-[11px] font-semibold text-slate-500">{modeCodes[policy.mode] || policy.mode || '—'} · FUP {formatShortDate(policy.nextDue || policy.lpd || '')}</span></span>
    </button>
    </div>
{mobile && <div className="border-t border-blue-100 bg-blue-50/50 px-4 py-3 sm:px-5"><MobileContactActions mobile={mobile} policy={policy} /></div>}  </article>;
}

function LapsedPolicyDetailPage({ customers, customer, policy, manageData, onManageDataUpdate, onBack, onUpdate, onToast, onStartTransaction, onPageChange }: { customers: Customer[]; customer: Customer; policy: Policy; manageData: ManageData; onManageDataUpdate: UpdateManageData; onBack: () => void; onUpdate: UpdateCustomers; onToast: (message: string) => void; onStartTransaction: ViewProps['onStartTransaction']; onPageChange?: PolicyPageChange }) {
  const [isEditing, setIsEditing] = useState(false);
  const calculation = calculateLapsedRevival(policy);
  const isLockedImport = isLockedImportedPolicy(manageData, policy.number);
  const mode = modeCodes[policy.mode] || policy.mode || '—';
  const mobile = policy.mobile || customer.phone || '';
  const backFromEdit = () => {
    setIsEditing(false);
    onPageChange?.('Lapsed Policy Details', onBack);
  };
  const deletePolicy = () => {
    if (isLockedImport) {
      onToast('This policy belongs to a locked import list. Delete it only directly from the Supabase Dashboard.');
      return;
    }
    if (!window.confirm('Are you sure you want to delete this lapsed policy?')) return;
    const policyTransactions = customer.transactions.filter((transaction) => transaction.policyNumber === policy.number);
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
    onToast('Lapsed policy deleted.');
    onBack();
  };
  if (isEditing) return <PolicyFormPage customers={customers} policy={policy} family={customer} onCancel={backFromEdit} onSave={(updatedPolicy) => {
    onUpdate((current) => current.map((item) => item.id === customer.id
      ? { ...item, policies: item.policies.map((existing) => existing.number === policy.number ? updatedPolicy : existing) }
      : item));
    setIsEditing(false);
    onToast('Policy updated.');
    onPageChange?.('Lapsed Policy Details', onBack);
  }} />;
  return <section className="space-y-5">
    <button onClick={onBack} className="inline-flex items-center gap-2 text-sm font-black text-[#003399] hover:underline"><ArrowLeft size={17} />Back to Lapsed Policies</button>
    <div className="rounded-3xl border-2 border-[#FFD700] bg-[#003399] p-5 text-white shadow-[0_0_12px_rgba(250,204,21,0.3)]">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div><p className="text-xs font-black uppercase tracking-[0.18em] text-blue-100">Lapsed Policy Details</p><h2 className="mt-1 text-2xl font-black">{policy.holderName || customer.name}</h2><p className="mt-1 font-mono text-sm font-bold">Policy No. {policy.number}</p></div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => { setIsEditing(true); onPageChange?.('Edit Policy', backFromEdit); }} className="inline-flex h-10 items-center gap-2 rounded-xl border-2 border-[#FFD700] bg-white/10 px-4 text-xs font-black text-white hover:bg-white/20"><Pencil size={14} />Edit Policy</button>
          <button onClick={() => onStartTransaction('payout', customer.id, policy.number)} className="inline-flex h-10 items-center gap-2 rounded-xl border-2 border-[#FFD700] bg-[#FFD700] px-4 text-xs font-black text-[#003399] hover:bg-yellow-300"><ReceiptText size={14} />Revival / Pay-Out</button>
          <button onClick={deletePolicy} disabled={isLockedImport} title={isLockedImport ? 'Locked — delete only from the Supabase Dashboard' : 'Delete policy'} className="inline-flex h-10 items-center px-2 text-xs font-black text-red-200 underline decoration-red-300 underline-offset-4 hover:text-white disabled:cursor-not-allowed disabled:opacity-50">{isLockedImport ? 'Locked' : 'Delete'}</button>
        </div>
      </div>
    </div>
    <section className="rounded-3xl border-2 border-[#003399] bg-white p-5 shadow-sm sm:p-6">
      <h3 className="mb-4 text-lg font-black text-slate-950">Policy Information</h3>
      <div className="grid grid-cols-2 gap-4 text-xs sm:grid-cols-3 lg:grid-cols-4">
        <PolicyDetailField label="Policyholder" value={policy.holderName || customer.name} />
        <PolicyDetailField label="Policy Number" value={policy.number} />
        <PolicyDetailField label="DOC" value={formatShortDate(policy.doc)} />
        <PolicyDetailField label="Plan / Term" value={`${policy.planNumber || policy.plan || '—'} / ${policy.term ?? '—'} years`} />
        <PolicyDetailField label="Mode" value={mode} />
        <PolicyDetailField label="FUP (Stopped)" value={formatShortDate(policy.nextDue || policy.lpd || '')} />
        <PolicyDetailField label="Basic Premium" value={formatCurrency(policy.premium)} />
      </div>
    <div className="mt-4 border-t border-slate-100 pt-4"><MobileContactActions mobile={mobile} policy={policy} /></div>    </section>
    <section className="rounded-3xl border-2 border-[#FFD700] bg-white p-5 shadow-sm sm:p-6">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-black uppercase tracking-[0.16em] text-red-600">Revival estimate</p><h3 className="mt-1 text-lg font-black text-slate-950">Lapsed &amp; Revival Calculation</h3></div><span className="rounded-full bg-amber-50 px-3 py-1.5 text-xs font-black text-amber-800">Simple interest · 1% monthly</span></div>
      {!calculation.valid && <p className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm font-bold text-amber-900">A valid DOC, FUP, PPT, and payment mode are required to calculate missed premiums.</p>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <RevivalMetric label="Stopped FUP through today" value={`${formatShortDate(calculation.fup)} → ${formatShortDate(calculation.today)}`} />
        <RevivalMetric label="Missed Installments Count" value={calculation.missedCount} />
        <RevivalMetric label="Elapsed Months" value={calculation.elapsedMonths} />
        <RevivalMetric label="Total Base Installments Amount (Without Interest)" value={formatCurrency(calculation.baseAmount)} />
        <RevivalMetric label="Estimated Interest at 1% per month (₹1 per ₹100)" value={formatCurrency(calculation.interest)} />
        <div className="rounded-2xl border-2 border-[#003399] bg-blue-50 p-4"><p className="text-[10px] font-black uppercase tracking-wide text-[#003399]">Grand Total Payable Amount (With 1% Monthly Interest)</p><p className="mt-2 text-xl font-black text-[#003399]">{formatCurrency(calculation.totalAmount)}</p></div>
      </div>
      <p className="mt-4 text-[11px] leading-5 text-slate-500">Estimate uses simple interest: each missed installment accrues 1% of its basic premium for each completed month since its due date. This is an estimate, not an official LIC revival quote.</p>
    </section>
  </section>;
}

function PolicyDetailField({ label, value }: { label: string; value: string }) {
  return <div className="min-w-0"><p className="text-slate-400">{label}</p><p className="mt-1 break-words font-bold text-slate-800">{value}</p></div>;
}

function MobileContactActions({ mobile, policy }: { mobile: string; policy?: WhatsAppPolicyInput }) {
  const normalizedMobile = normalizeIndianMobile(mobile);
  const whatsappUrl =
    (policy ? buildPolicyWhatsAppUrl(normalizedMobile || mobile, policy) : null) ||
    (normalizedMobile ? `https://wa.me/91${normalizedMobile}` : '');

  return <div className="flex flex-wrap items-center justify-between gap-3">
    <p className="text-xs font-bold text-slate-700"><span className="mr-2 text-[10px] font-black uppercase tracking-wide text-[#003399]">Mobile Number</span>{mobile || 'Not available'}</p>
    {normalizedMobile && <div className="flex flex-wrap gap-2">
      <a href={`tel:+91${normalizedMobile}`} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#003399] bg-white px-3 text-xs font-black text-[#003399] hover:bg-blue-50"><Phone size={14} />Call</a>
      <a href={whatsappUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#FFD700] bg-[#003399] px-3 text-xs font-black text-white hover:bg-[#1E3A8A]"><MessageCircle size={14} />WhatsApp</a>
    </div>}
  </div>;
}

function normalizeIndianMobile(value: string) {
  const digits = value.replace(/\D/g, '');
  const mobile = digits.length === 12 && digits.startsWith('91') ? digits.slice(2)
    : digits.length === 11 && digits.startsWith('0') ? digits.slice(1)
      : digits;
  return /^[6-9]\d{9}$/.test(mobile) ? mobile : '';
}

function RevivalMetric({ label, value }: { label: string; value: string | number }) {
  return <div className="rounded-2xl bg-slate-50 p-4"><p className="text-[10px] font-black uppercase tracking-wide text-slate-500">{label}</p><p className="mt-2 break-words text-base font-black text-slate-900">{value}</p></div>;
}

function calculateLapsedRevival(policy: Policy) {
  const today = currentDate();
  const fup = policy.nextDue || policy.lpd || '';
  const normalizedMode = importModeNames[policy.mode] || policy.mode;
  const interval = ({ Monthly: 1, Quarterly: 3, 'Half-yearly': 6, Yearly: 12 } as Record<string, number>)[normalizedMode] || 0;
  const ppt = typeof policy.ppt === 'number' && Number.isFinite(policy.ppt) ? policy.ppt : policy.term ?? 0;
  const pptYears = Math.max(0, Math.floor(ppt));
  const totalInstallments = interval && pptYears ? Math.min(1200, pptYears * (12 / interval)) : 0;
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(policy.doc) && /^\d{4}-\d{2}-\d{2}$/.test(fup) && interval > 0 && totalInstallments > 0;
  const completedMonths = (from: string, to: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || from >= to) return 0;
    const start = new Date(`${from}T00:00:00`);
    const end = new Date(`${to}T00:00:00`);
    let months = (end.getFullYear() - start.getFullYear()) * 12 + end.getMonth() - start.getMonth();
    if (end.getDate() < start.getDate()) months -= 1;
    return Math.max(0, months);
  };
  const missed = valid
    ? Array.from({ length: totalInstallments }, (_, index) => advancePolicyDueDate(policy.doc, normalizedMode, index))
      .filter((dueDate) => dueDate >= fup && dueDate <= today)
    : [];
  const premium = Number.isFinite(policy.premium) && policy.premium > 0 ? policy.premium : 0;
  const baseAmount = missed.length * premium;
  const interest = missed.reduce((total, dueDate) => total + premium * 0.01 * completedMonths(dueDate, today), 0);
  return {
    valid,
    today,
    fup,
    missedCount: missed.length,
    elapsedMonths: valid ? completedMonths(fup, today) : 0,
    baseAmount: Math.round(baseAmount * 100) / 100,
    interest: Math.round(interest * 100) / 100,
    totalAmount: Math.round((baseAmount + interest) * 100) / 100,
  };
}

function LapsedPolicyImportModal({ onClose, onImport }: { onClose: () => void; onImport: (rows: LapsedImportRow[]) => void }) {
  const [fileName, setFileName] = useState('');
  const [batch, setBatch] = useState<LapsedImportBatch | null>(null);
  const [selectedRows, setSelectedRows] = useState<number[]>([]);
  const [rowsPerPage, setRowsPerPage] = useState<'10' | '25'>('10');
  const [currentPage, setCurrentPage] = useState(1);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [passwordFile, setPasswordFile] = useState<File | null>(null);
  const [passwordError, setPasswordError] = useState('');
  const [passwordOpen, setPasswordOpen] = useState(false);
  const rows = batch?.rows ?? [];
  const pageSize = Number(rowsPerPage);
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const pageStart = (currentPage - 1) * pageSize;
  const pageRows = rows.slice(pageStart, pageStart + pageSize).map((row, offset) => ({ row, index: pageStart + offset }));
  const allSelected = rows.length > 0 && selectedRows.length === rows.length;
  useEffect(() => {
    setCurrentPage((page) => Math.min(page, pageCount));
  }, [pageCount]);
  const parseFile = async (file: File, password?: string) => {
    setBusy(true);
    setError('');
    try {
      const content = await readImportFile(file, password);
      const parsedRaw = parseLapsedImportRows(content.rows, content.text);
      const alignFupWithDocDay = (doc?: string, fup?: string) => {
        if (!doc || !fup) return fup || '';
        const docParts = doc.split('-').map(Number);
        const fupParts = fup.split('-').map(Number);
        if (docParts.length !== 3 || fupParts.length !== 3) return fup;
        const day = docParts[2];
        const year = fupParts[0];
        const month = fupParts[1];
        if (!day || !year || !month) return fup;
        const maxDay = new Date(year, month, 0).getDate();
        const safeDay = Math.min(day, maxDay);
        return `${year}-${String(month).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
      };
      const parsed = {
        ...parsedRaw,
        rows: parsedRaw.rows.map((row) => ({
          ...row,
          nextDue: alignFupWithDocDay(row.doc, row.nextDue),
        })),
      };
      setBatch(parsed);
      setSelectedRows(parsed.rows.map((_, index) => index));
      setCurrentPage(1);
      if (!parsed.rows.length) setError('No valid lapsed policies were found. Policy numbers must contain 8 to 10 digits and each row must include a customer name.');
      setPasswordOpen(false);
      setPasswordFile(null);
      setPasswordError('');
    } catch (reason) {
      if (reason instanceof ImportPasswordError) {
        setPasswordFile(file);
        setPasswordError(reason.message);
        setPasswordOpen(true);
      } else setError(reason instanceof Error ? reason.message : 'Unable to read this lapsed list.');
    } finally {
      setBusy(false);
    }
  };
  const handleFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setBatch(null);
    setSelectedRows([]);
    setCurrentPage(1);
    setError('');
    void parseFile(file);
    event.target.value = '';
  };
  return <>
    <ModalShell title="Import Lapsed List" eyebrow="Preview before adding" onClose={onClose} wide>
      <div className="rounded-2xl bg-blue-50 p-4 text-sm text-[#003399]"><p className="font-black">PDF, Excel (.xlsx / .xls), and CSV lapsed policy lists</p><p className="mt-1 text-xs leading-5 text-blue-800/70">Policy No., Name, Mobile, DOB, Plan / Table, Term, PPT, DOC, Frequency / Mode, FUP, and Basic Premium are imported when present. Password-protected files will prompt for their password.</p></div>
      <label className={`mt-4 flex cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[#003399] bg-white px-4 py-5 text-sm font-black text-[#003399] transition hover:bg-blue-50 ${busy ? 'pointer-events-none opacity-60' : ''}`}><UploadCloud size={18} />{fileName || 'Choose lapsed-list file'}<input type="file" accept=".pdf,.xlsx,.xls,.csv" onChange={handleFile} disabled={busy} className="hidden" /></label>
      {busy && <p className="mt-3 text-xs font-bold text-[#003399]">Reading lapsed list…</p>}
      {error && <p role="alert" className="mt-3 text-xs font-bold text-red-600">{error}</p>}
      {batch && <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <SummaryCount label="Parsed Valid Policies" value={rows.length} color="text-emerald-700" />
        <SummaryCount label="Skipped Header / Invalid Lines" value={batch.skippedCount} color="text-amber-700" />
        <SummaryCount label="Selected to Import" value={selectedRows.length} color="text-[#003399]" />
      </div>}
      {!!rows.length && <>
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-xs font-bold text-slate-600">Rows per page<select value={rowsPerPage} onChange={(event) => { setRowsPerPage(event.target.value as '10' | '25'); setCurrentPage(1); }} disabled={busy} className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-xs font-bold text-slate-800"><option value="10">10</option><option value="25">25</option></select></label>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setCurrentPage((page) => Math.max(1, page - 1))} disabled={busy || currentPage <= 1} className="inline-flex h-9 items-center gap-1 rounded-lg border border-[#003399] px-3 text-xs font-black text-[#003399] enabled:hover:bg-blue-50 disabled:opacity-40"><ArrowLeft size={14} />Previous</button>
            <span className="min-w-20 text-center text-xs font-bold text-slate-600">Page {currentPage} of {pageCount}</span>
            <button type="button" onClick={() => setCurrentPage((page) => Math.min(pageCount, page + 1))} disabled={busy || currentPage >= pageCount} className="inline-flex h-9 items-center gap-1 rounded-lg border border-[#003399] px-3 text-xs font-black text-[#003399] enabled:hover:bg-blue-50 disabled:opacity-40">Next<ChevronRight size={14} /></button>
          </div>
        </div>
        <div className="mt-3 max-w-full overflow-x-auto rounded-2xl border-2 border-[#003399] bg-white"><table className="w-full min-w-[940px] text-left text-xs"><thead className="bg-blue-50 text-[#003399]"><tr>
          <th className="px-3 py-3 font-black"><label className="flex items-center gap-2"><input type="checkbox" checked={allSelected} onChange={() => setSelectedRows(allSelected ? [] : rows.map((_, index) => index))} disabled={busy} className="h-4 w-4 accent-[#003399]" />{allSelected ? 'Deselect All' : 'Select All'}</label></th>
          {['Policy No.', 'Name', 'Mobile', 'DOB', 'DOC', 'Plan / Term', 'PPT', 'Frequency / Mode', 'FUP', 'Basic Premium'].map((label) => <th key={label} className="px-3 py-3 font-black">{label}</th>)}
        </tr></thead><tbody className="divide-y divide-slate-100">{pageRows.map(({ row, index }) => <tr key={`${row.number}-${index}`}>
          <td className="px-3 py-3"><input type="checkbox" aria-label={`Select policy ${row.number}`} checked={selectedRows.includes(index)} onChange={() => setSelectedRows((current) => current.includes(index) ? current.filter((selected) => selected !== index) : [...current, index])} disabled={busy} className="h-4 w-4 accent-[#003399]" /></td>
          <td className="px-3 py-3 font-mono font-bold">{row.number}</td><td className="px-3 py-3 font-bold">{row.holderName}</td><td className="px-3 py-3">{row.mobile || '—'}</td><td className="px-3 py-3">{row.dob ? formatShortDate(row.dob) : '—'}</td><td className="px-3 py-3">{row.doc ? formatShortDate(row.doc) : '—'}</td><td className="px-3 py-3">{row.planNumber || '—'} / {row.term || '—'}</td><td className="px-3 py-3">{row.ppt || '—'}</td><td className="px-3 py-3">{row.mode}</td><td className="px-3 py-3">{row.nextDue ? formatShortDate(row.nextDue) : '—'}</td><td className="px-3 py-3">{row.basicPremium || '—'}</td>
        </tr>)}</tbody></table></div>
        <p className="mt-2 text-right text-xs text-slate-500">Showing {pageStart + 1}–{Math.min(pageStart + pageRows.length, rows.length)} of {rows.length} valid rows</p>
      </>}
      <ModalActions onClose={onClose} onPrimary={() => onImport(rows.filter((_, index) => selectedRows.includes(index)))} primary={`Import ${selectedRows.length} Lapsed Policies`} disabled={busy || selectedRows.length === 0} />
    </ModalShell>
    {passwordOpen && passwordFile && <FilePasswordModal fileName={passwordFile.name} error={passwordError} onCancel={() => { setPasswordOpen(false); setPasswordFile(null); }} onSubmit={(password) => { setPasswordError(''); void parseFile(passwordFile, password); }} />}
  </>;
}

function parseLapsedImportRows(sourceRows: unknown[][], sourceText: string): LapsedImportBatch {
  const normalize = (value: unknown) => normalizeHeader(String(value ?? ''));
  const headerIndex = sourceRows.findIndex((row) => row.some((value) => ['policyno', 'policynumber', 'policy'].includes(normalize(value)))
    && row.some((value) => ['name', 'customer', 'customername', 'nameofassured', 'assuredname', 'holdername', 'policyholder', 'policyholdername'].includes(normalize(value))));
  if (headerIndex >= 0) {
    const headers = sourceRows[headerIndex].map((value) => String(value ?? '').trim());
    const records = sourceRows.slice(headerIndex + 1);
    const rows: LapsedImportRow[] = [];
    let skippedCount = sourceRows.slice(0, headerIndex).filter((row) => row.some((value) => String(value ?? '').trim())).length + 1;
    records.forEach((values) => {
      if (!values.some((value) => String(value ?? '').trim())) return;
      if (isRepeatedLapsedHeader(values)) {
        skippedCount += 1;
        return;
      }
      const record = Object.fromEntries(headers.map((header, index) => [header, values[index] ?? '']));
      const row = toImportRow(record);
      const number = row.number.trim();
      const holderName = row.holderName.trim();
      if (!/^\d{8,10}$/.test(number) || !holderName) {
        skippedCount += 1;
        return;
      }
      rows.push({
        number,
        holderName,
        planNumber: row.planNumber,
        term: row.term,
        ppt: row.ppt,
        doc: row.doc,
        dob: row.dob,
        mode: row.mode,
        nextDue: row.nextDue,
        basicPremium: row.basicPremium,
        mobile: extractLapsedMobile(record, number),
      });
    });
    return { rows, skippedCount };
  }
  const dueList = parseLicDueListText(sourceText);
  const rows = dueList.rows.filter((row) => /^\d{8,10}$/.test(row.number) && row.holderName.trim()).map((row) => ({
    number: row.number.trim(),
    holderName: row.holderName.trim(),
    planNumber: row.planNumber,
    term: row.term,
    ppt: row.ppt,
    doc: row.doc,
    dob: row.dob,
    mode: row.mode,
    nextDue: row.nextDue,
    basicPremium: row.basicPremium,
    mobile: row.mobile,
  }));
  const nonEmptyLines = sourceRows.filter((row) => row.some((value) => String(value ?? '').trim())).length;
  return { rows, skippedCount: Math.max(0, nonEmptyLines - rows.length) };
}

function isRepeatedLapsedHeader(values: unknown[]) {
  const normalized = values.map((value) => normalizeHeader(String(value ?? '')));
  return normalized.some((value) => ['policyno', 'policynumber', 'policy'].includes(value))
    && normalized.some((value) => ['name', 'customer', 'customername', 'nameofassured', 'assuredname', 'holdername', 'policyholder', 'policyholdername'].includes(value));
}

function PolicyImportModal({
  onClose,
  onImport,
}: {
  onClose: () => void;
  onImport: (
    batch: PolicyImportBatch,
    reportProgress: (current: number, total: number) => void,
    selectedFields?: string[],
  ) => Promise<PolicyImportSummary>;
}) {
  const [fileName, setFileName] = useState('');
  const [batch, setBatch] = useState<PolicyImportBatch | null>(null);
  const [error, setError] = useState('');
  const [phase, setPhase] = useState<'idle' | 'parsing' | 'importing'>('idle');
  const [progress, setProgress] = useState(0);
  const [progressCount, setProgressCount] = useState(0);
  const [progressTotal, setProgressTotal] = useState(0);
  const [summary, setSummary] = useState<PolicyImportSummary | null>(null);
  const [rowsPerPage, setRowsPerPage] = useState<'10' | '25' | '50' | 'all'>('10');
  const [currentPage, setCurrentPage] = useState(1);
  const [selectedRows, setSelectedRows] = useState<number[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [columnMenuOpen, setColumnMenuOpen] = useState(false);
  const [selectedFields, setSelectedFields] = useState<string[]>(['sumAssured']);

  const fieldOptions = [
    { key: 'sumAssured', label: 'SUM ASSURED' },
    { key: 'holderName', label: 'Name of Assured' },
    { key: 'dob', label: 'DOB' },
    { key: 'planNumber', label: 'Plan / Term' },
    { key: 'doc', label: 'DOC' },
    { key: 'mode', label: 'Mode' },
    { key: 'nextDue', label: 'FUP' },
    { key: 'basicPremium', label: 'InstPrem' },
  ];

  const indexedRows = useMemo(
    () => (batch?.rows ?? []).map((row, index) => ({ row, index })),
    [batch?.rows],
  );
  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return indexedRows;
    return indexedRows.filter(
      ({ row }) =>
        row.number.toLowerCase().includes(q) ||
        row.holderName.toLowerCase().includes(q),
    );
  }, [indexedRows, searchQuery]);

  const pageSize = rowsPerPage === 'all' ? Math.max(filteredRows.length, 1) : Number(rowsPerPage);
  const pageCount = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const pageStart = (currentPage - 1) * pageSize;
  const pageRows = filteredRows.slice(pageStart, pageStart + pageSize);
  const pageIndices = pageRows.map(({ index }) => index);
  const isPageSelected = pageIndices.length > 0 && pageIndices.every((index) => selectedRows.includes(index));

  useEffect(() => {
    setCurrentPage((page) => Math.min(page, pageCount));
  }, [pageCount]);

  const handleFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setBatch(null);
    setSelectedRows([]);
    setSearchQuery('');
    setCurrentPage(1);
    setError('');
    setSummary(null);
    setModeMenuOpen(false);
    setColumnMenuOpen(false);
    setProgress(4);
    setPhase('parsing');
    try {
      await new Promise((resolve) => window.setTimeout(resolve, 0));
      const buffer = await file.arrayBuffer();
      const extension = file.name.split('.').pop()?.toLowerCase();
      const parsed = extension === 'pdf'
        ? await parsePdf(buffer, (current, total) => setProgress(4 + Math.round(current / total * 56)))
        : extension === 'txt' || extension === 'csv'
          ? parseDelimitedText(new TextDecoder().decode(buffer))
          : parseWorkbook(buffer);
      setBatch(parsed);
      setProgress(0);
      if (!parsed.rows.length && !parsed.invalidRows.length) {
        setError('No policy rows were found. Include Policy Number and Name of Assured; other fields are optional.');
      }
    } catch (reason) {
      console.error('Policy import failed.', reason);
      setError(reason instanceof Error ? `Unable to read this file: ${reason.message}` : 'Unable to read this file. Check its format and try again.');
    } finally {
      setPhase('idle');
      event.target.value = '';
    }
  };

  const toggleField = (key: string) => {
    setSelectedFields((current) =>
      current.includes(key) ? current.filter((item) => item !== key) : [...current, key],
    );
  };

  const startImport = async (onlyIndices?: number[], customFields?: string[]) => {
    if (!batch) return;
    const targetBatch = onlyIndices?.length
      ? { ...batch, rows: batch.rows.filter((_, index) => onlyIndices.includes(index)), invalidRows: [] }
      : batch;
    if (!targetBatch.rows.length) return;
    const fieldsToUpdate = customFields ?? ['all'];
    if (!fieldsToUpdate.length) {
      setError('Please tick at least one column in By Column Select.');
      return;
    }
    setError('');
    setModeMenuOpen(false);
    setColumnMenuOpen(false);
    setPhase('importing');
    setProgress(0);
    setProgressCount(0);
    setProgressTotal(targetBatch.rows.length + targetBatch.invalidRows.length);
    try {
      setSummary(
        await onImport(
          targetBatch,
          (current, total) => {
            setProgressCount(current);
            setProgressTotal(total);
            setProgress(total ? Math.min(100, Math.round(current / total * 100)) : 100);
          },
          fieldsToUpdate,
        ),
      );
      setSelectedRows([]);
    } catch (reason) {
      console.error('Policy batch import failed.', reason);
      setError(reason instanceof Error ? `Unable to import policies: ${reason.message}` : 'Unable to import policies. Please try again.');
    } finally {
      setPhase('idle');
    }
  };

  const total = (batch?.rows.length ?? 0) + (batch?.invalidRows.length ?? 0);
  const busy = phase !== 'idle';
  const togglePageSelection = () => setSelectedRows((current) => {
    if (isPageSelected) return current.filter((index) => !pageIndices.includes(index));
    return [...new Set([...current, ...pageIndices])];
  });
  const removeSelectedRows = () => {
    if (!batch || !selectedRows.length) return;
    const selected = new Set(selectedRows);
    const rows = batch.rows.filter((_, index) => !selected.has(index));
    setBatch({ ...batch, rows });
    setSelectedRows([]);
    setModeMenuOpen(false);
  };

  return <ModalShell title={summary ? 'Import Summary' : 'Bulk Import Policies'} eyebrow={summary ? 'Completed' : 'Preview before adding'} onClose={onClose} wide>
    {summary ? <>
      <div className="grid gap-3 sm:grid-cols-3">
        <SummaryCount label="New Policies Added" value={summary.added} color="text-emerald-700" />
        <SummaryCount label="Existing Policies Updated" value={summary.updated.length} color="text-[#003399]" />
        <SummaryCount label="Failed / Invalid Rows" value={summary.invalidRows.length} color="text-red-600" />
      </div>
      {!!summary.updated.length && <details className="mt-4 rounded-2xl border-2 border-[#003399] bg-white p-4"><summary className="cursor-pointer text-sm font-black text-[#003399]">Existing Policies Updated ({summary.updated.length})</summary><div className="mt-3 max-h-48 divide-y divide-slate-100 overflow-y-auto">{summary.updated.map((policy, index) => <p key={`${policy.number}-${index}`} className="py-2 text-xs"><span className="font-mono font-black">{policy.number}</span><span className="text-slate-600"> · {policy.holderName}</span></p>)}</div></details>}
      {summary.invalidRows.length > 0 && <details className="mt-3 rounded-2xl border border-red-200 bg-red-50 p-4"><summary className="cursor-pointer text-sm font-black text-red-700">Invalid rows ({summary.invalidRows.length})</summary><div className="mt-3 max-h-40 space-y-2 overflow-y-auto">{summary.invalidRows.map((row, index) => <p key={`${row}-${index}`} className="text-xs text-red-700">{row}</p>)}</div></details>}
      <div className="mt-6 flex justify-end"><button onClick={onClose} className="rounded-xl border-2 border-[#FFD700] bg-[#003399] px-6 py-3 text-sm font-black text-white hover:bg-[#1E3A8A]">Done</button></div>
    </> : <>
      <div className="rounded-2xl bg-blue-50 p-4 text-sm text-[#003399]"><p className="font-black">CSV, Excel (.xlsx / .xls), TXT, and PDF policy lists</p><p className="mt-1 text-xs leading-5 text-blue-800/70">Policy No. and Name of Assured are required. SUM ASSURED, DOB, Plan / Term, DOC, Mode, FUP, and InstPrem are optional.</p></div>
      <label className={`mt-5 flex cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[#003399] bg-white px-4 py-6 text-sm font-black text-[#003399] transition hover:bg-blue-50 ${busy ? 'pointer-events-none opacity-60' : ''}`}><UploadCloud size={20} />{fileName || 'Choose import file'}<input type="file" accept=".csv,.xlsx,.xls,.txt,.pdf" onChange={handleFile} disabled={busy} className="hidden" /></label>
      {phase === 'parsing' && <ImportProgress progress={progress} label="Reading import file..." />}
      {phase === 'importing' && <ImportProgress progress={progress} label={`Importing policies... ${progressCount} / ${progressTotal}`} />}
      {error && <p role="alert" className="mt-3 text-xs font-bold text-red-600">{error}</p>}
      {batch && <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs font-bold text-slate-600">
        <span>{batch.rows.length} valid policy rows{selectedRows.length ? ` · ${selectedRows.length} selected` : ''}{batch.invalidRows.length ? ` · ${batch.invalidRows.length} invalid rows` : ''}{batch.branchCode ? ` · Branch Code ${batch.branchCode}` : ''}</span>

        {!!batch.rows.length && (
          <div className="relative">
            <button
              type="button"
              onClick={() => setModeMenuOpen((open) => !open)}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border-2 border-[#003399] bg-white px-3.5 text-xs font-black text-[#003399] transition hover:bg-blue-50"
            >
             Select Mode
              <ChevronDown size={14} />
            </button>

            {modeMenuOpen && (
              <div className="absolute right-0 top-[calc(100%+6px)] z-[999] w-64 rounded-2xl border-2 border-[#003399] bg-white p-1.5 shadow-xl">
                <button
                  type="button"
                  onClick={() => void startImport(selectedRows.length ? selectedRows : undefined, ['all'])}
                  disabled={busy || !selectedRows.length}
                  className="block w-full rounded-xl px-3 py-2.5 text-left text-xs font-bold text-slate-800 hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Import Selected ({selectedRows.length})
                </button>
                <button
                  type="button"
                  onClick={() => void startImport(selectedRows.length ? selectedRows : undefined, ['all', 'onlyNew'])}
                  disabled={busy}
                  className="block w-full rounded-xl px-3 py-2.5 text-left text-xs font-bold text-emerald-700 hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {selectedRows.length ? `Add New Only (${selectedRows.length})` : 'Add New Only'}
                </button>
                <button
                  type="button"
                  onClick={removeSelectedRows}
                  disabled={busy || !selectedRows.length}
                  className="block w-full rounded-xl px-3 py-2.5 text-left text-xs font-bold text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Remove Selected ({selectedRows.length})
                </button>
                <div className="my-1 border-t border-slate-100" />
                <button
                  type="button"
                  onClick={() => setColumnMenuOpen((open) => !open)}
                  className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-xs font-black text-[#003399] hover:bg-blue-50"
                >
                  <span>By Column Select</span>
                  <ChevronRight size={14} className={`transition-transform ${columnMenuOpen ? 'rotate-90' : ''}`} />
                </button>

                {columnMenuOpen && (
                  <div className="mt-1 space-y-1 rounded-xl border border-[#003399]/20 bg-blue-50/40 p-2">
                    <p className="px-1 text-[10px] font-bold text-slate-500">Tick columns to update (no new accounts):</p>
                    {fieldOptions.map((option) => (
                      <label key={option.key} className="flex cursor-pointer items-center gap-2 rounded-lg bg-white px-2.5 py-1.5 text-xs font-bold text-slate-800 hover:bg-blue-50">
                        <input
                          type="checkbox"
                          checked={selectedFields.includes(option.key)}
                          onChange={() => toggleField(option.key)}
                          disabled={busy}
                          className="h-3.5 w-3.5 accent-[#003399]"
                        />
                        {option.label}
                      </label>
                    ))}
                    <button
                      type="button"
                      onClick={() => void startImport(selectedRows.length ? selectedRows : undefined, selectedFields)}
                      disabled={busy || !selectedFields.length}
                      className="mt-2 h-9 w-full rounded-lg border-2 border-[#FFD700] bg-[#003399] text-xs font-black text-white hover:bg-[#1E3A8A] disabled:opacity-40"
                    >
                      {selectedRows.length
                        ? `Update ${selectedRows.length} Selected`
                        : `Update All (${batch.rows.length})`}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>}

      {!!batch?.invalidRows.length && <details className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3"><summary className="cursor-pointer text-xs font-black text-amber-800">{batch.invalidRows.length} rows missing a policy number or holder name</summary><div className="mt-2 max-h-32 space-y-1 overflow-y-auto">{batch.invalidRows.map((row, index) => <p key={`${row}-${index}`} className="text-xs text-amber-800">{row}</p>)}</div></details>}
      {!!batch?.rows.length && <>
        <div className="mt-3 relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#003399]" size={16} />
          <input
            value={searchQuery}
            onChange={(event) => { setSearchQuery(event.target.value); setCurrentPage(1); }}
            placeholder="Search policy number or Name of Assured in preview..."
            className="h-10 w-full rounded-xl border-2 border-[#003399] bg-white pl-9 pr-3 text-xs font-medium outline-none focus:ring-2 focus:ring-blue-100"
          />
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-xs font-bold text-slate-600">Rows per page<select value={rowsPerPage} onChange={(event) => { setRowsPerPage(event.target.value as '10' | '25' | '50' | 'all'); setCurrentPage(1); }} disabled={busy} className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-xs font-bold text-slate-800"><option value="10">10</option><option value="25">25</option><option value="50">50</option><option value="all">All</option></select></label>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setCurrentPage((page) => Math.max(1, page - 1))} disabled={busy || currentPage <= 1} className="inline-flex h-9 items-center gap-1 rounded-lg border border-[#003399] px-3 text-xs font-black text-[#003399] enabled:hover:bg-blue-50 disabled:opacity-40"><ArrowLeft size={14} />Previous</button>
            <span className="min-w-20 text-center text-xs font-bold text-slate-600">Page {currentPage} of {pageCount}</span>
            <button type="button" onClick={() => setCurrentPage((page) => Math.min(pageCount, page + 1))} disabled={busy || currentPage >= pageCount} className="inline-flex h-9 items-center gap-1 rounded-lg border border-[#003399] px-3 text-xs font-black text-[#003399] enabled:hover:bg-blue-50 disabled:opacity-40">Next<ChevronRight size={14} /></button>
          </div>
        </div>

        <div className="mt-3 overflow-x-auto rounded-2xl border-2 border-[#003399] bg-white"><table className="w-full min-w-[1040px] text-left text-xs"><thead className="bg-blue-50 text-[#003399]"><tr><th className="px-3 py-3 font-black"><label className="flex items-center gap-2"><input type="checkbox" checked={isPageSelected} onChange={togglePageSelection} disabled={busy || !pageIndices.length} className="h-4 w-4 accent-[#003399]" />Select Page</label></th><th className="px-3 py-3 font-black">S.No.</th><th className="px-3 py-3 font-black">Policy No.</th><th className="px-3 py-3 font-black">Name of Assured</th><th className="px-3 py-3 font-black">SUM ASSURED</th><th className="px-3 py-3 font-black">DOB</th><th className="px-3 py-3 font-black">Plan / Term</th><th className="px-3 py-3 font-black">DOC</th><th className="px-3 py-3 font-black">Mode</th><th className="px-3 py-3 font-black">FUP</th><th className="px-3 py-3 font-black">InstPrem</th></tr></thead><tbody className="divide-y divide-slate-100">{pageRows.map(({ row, index }) => <tr key={`${row.number}-${index}`}><td className="px-3 py-3"><input type="checkbox" aria-label={`Select policy ${row.number}`} checked={selectedRows.includes(index)} onChange={() => setSelectedRows((current) => current.includes(index) ? current.filter((selected) => selected !== index) : [...current, index])} disabled={busy} className="h-4 w-4 accent-[#003399]" /></td><td className="px-3 py-3 font-bold text-slate-500">{index + 1}</td><td className="px-3 py-3 font-mono font-bold">{row.number}</td><td className="px-3 py-3 font-bold">{row.holderName}</td><td className="px-3 py-3 font-bold text-[#003399]">{row.sumAssured || '—'}</td><td className="px-3 py-3">{row.dob ? formatShortDate(row.dob) : '—'}</td><td className="px-3 py-3">{row.planNumber ? `${row.planNumber} / ${row.term || '—'}` : '—'}</td><td className="px-3 py-3">{row.doc ? formatShortDate(row.doc) : '—'}</td><td className="px-3 py-3">{modeCodes[row.mode] || row.mode || 'YLY'}</td><td className="px-3 py-3">{row.nextDue ? formatShortDate(row.nextDue) : '—'}</td><td className="px-3 py-3">{row.basicPremium || '—'}</td></tr>)}</tbody></table></div>
        <p className="mt-2 text-right text-xs text-slate-500">Showing {pageRows.length ? pageStart + 1 : 0}–{Math.min(pageStart + pageRows.length, filteredRows.length)} of {filteredRows.length} matching rows</p>
      </>}
      <ModalActions onClose={onClose} primary={phase === 'importing' ? 'Importing...' : selectedRows.length ? `Import ${selectedRows.length} Selected` : `Import ${batch?.rows.length || ''} Policies`} onPrimary={() => void startImport(selectedRows.length ? selectedRows : undefined, ['all'])} disabled={busy || !batch || total === 0} />
    </>}
  </ModalShell>;
}

function ImportProgress({ progress, label }: { progress: number; label: string }) {
  return <div className="mt-4" aria-live="polite">
    <div className="mb-2 flex items-center justify-between gap-3 text-xs font-black text-slate-600"><span>{label}</span><span>{progress}%</span></div>
    <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} className="h-3 overflow-hidden rounded-full bg-slate-200">
      <div className="h-full rounded-full bg-emerald-500 transition-[width] duration-300 ease-out" style={{ width: `${progress}%` }} />
    </div>
  </div>;
}

function createImportBatch(rows: PolicyImportRow[], branchCode: string): PolicyImportBatch {
  const valid: PolicyImportRow[] = [];
  const invalidRows: string[] = [];
  rows.forEach((row, index) => {
    const cleaned = { ...row, number: row.number.trim(), holderName: row.holderName.trim() };
    const sourceValues = [cleaned.number, cleaned.holderName, cleaned.planNumber, cleaned.doc, cleaned.nextDue, cleaned.basicPremium, cleaned.dob, cleaned.mobile, cleaned.branchCode];
    if (!sourceValues.some((value) => String(value ?? '').trim())) return;
    if (!cleaned.number || !cleaned.holderName) {
      invalidRows.push(`Row ${index + 2}: missing ${!cleaned.number ? 'policy number' : 'policyholder name'}.`);
    } else {
      valid.push(cleaned);
    }
  });
  return { rows: valid, invalidRows, branchCode };
}

function parseWorkbook(buffer: ArrayBuffer): PolicyImportBatch {
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
  const sheetName = workbook.SheetNames[0];
  const sheet = sheetName ? workbook.Sheets[sheetName] : undefined;
  if (!sheet) throw new Error('The workbook contains no sheets.');
  const sourceText = XLSX.utils.sheet_to_csv(sheet);
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '', raw: true, blankrows: false });
  return createImportBatch(rows.map((row) => toImportRow(row, true)), extractBranchCode(sourceText));
}

function parseDelimitedText(text: string): PolicyImportBatch {
  const source = text.replace(/^\uFEFF/, '').replace(/\r/g, '');
  const lines = source.split('\n').map((line) => line.trim()).filter(Boolean);
  const branchCode = extractBranchCode(source);
  const headerIndex = lines.findIndex((line) => {
    const normalized = normalizeHeader(line);
    return /policyno|policynumber/.test(normalized) && /nameofassured|holdername|policyholder|assuredname/.test(normalized);
  });
  if (headerIndex < 0) return parseLicDueListText(source, branchCode);
  const headerLine = lines[headerIndex];
  const normalizedHeader = normalizeHeader(headerLine);
  const delimiter = detectDelimiter(headerLine);
  const headers = splitDelimitedLine(headerLine, delimiter).map(normalizeHeader);
  if (/(?:sno|serialnumber)/.test(normalizedHeader) && /plntm/.test(normalizedHeader) && /instprem/.test(normalizedHeader)
    && !/(?:estimatedcommission|estcomm|commission)/.test(normalizedHeader)
    && !headers.some((header) => dobHeaderAliases.includes(header) || ['sumassured', 'sa', 'insurance', 'sassured', 'assured'].includes(header))) {
    return parseLicDueListText(source, branchCode);
  }
  const rows = lines.slice(headerIndex + 1).filter((line) => !isSummaryOrHeader(line)).map((line) => {
    const values = splitDelimitedLine(line, delimiter);
    const record: Record<string, unknown> = {};
    headers.forEach((header, index) => { record[header] = values[index]?.trim() || ''; });
    return toImportRow(record, true);
  });
  return createImportBatch(rows, branchCode);
}

function normalizeHeader(value: string) { return value.toLowerCase().replace(/[^a-z0-9]/g, ''); }

const dobHeaderAliases = ['dob', 'dateofbirth', 'dateofbirthdob', 'birthdate', 'datebirth', 'bday', 'birthday'];

function parseFamilyImportRows(sourceRows: unknown[][]): FamilyImportBatch {
  const phoneHeaders = ['phone', 'phoneno', 'phonenumber', 'mobile', 'mobileno', 'mobilenumber', 'contact', 'contactno', 'contactnumber'];
  const nameHeaders = ['name', 'mainpartyname', 'partyname', 'customername', 'customer'];
  const headerIndex = sourceRows.findIndex((row) => row.some((value) => nameHeaders.includes(normalizeHeader(String(value ?? ''))))
    && row.some((value) => phoneHeaders.includes(normalizeHeader(String(value ?? '')))));
  if (headerIndex < 0) throw new Error('Required Name and Phone / Phone Number / Mobile Number / Mobile headers were not found.');
  const headers = sourceRows[headerIndex].map((value) => normalizeHeader(String(value ?? '')));
  const textAt = (values: unknown[], ...names: string[]) => {
    for (const name of names) {
      const index = headers.indexOf(name);
      const value = index < 0 ? '' : String(values[index] ?? '').trim();
      if (value) return value;
    }
    return '';
  };
  const dateAt = (values: unknown[], ...names: string[]) => {
    for (const name of names) {
      const index = headers.indexOf(name);
      if (index < 0) continue;
      const date = normalizeImportDate(values[index]);
      if (date) return date;
    }
    return '';
  };
  const rows: FamilyImportRow[] = [];
  let skippedCloth = 0;
  let skippedInvalid = 0;
  sourceRows.slice(headerIndex + 1).forEach((values) => {
    if (!values.some((value) => String(value ?? '').trim())) return;
    if (values.some((value) => nameHeaders.includes(normalizeHeader(String(value ?? ''))))
      && values.some((value) => phoneHeaders.includes(normalizeHeader(String(value ?? ''))))) return;
    const name = textAt(values, ...nameHeaders);
    if (/\bcloth\b/i.test(name)) {
      skippedCloth += 1;
      return;
    }
    if (!name) {
      skippedInvalid += 1;
      return;
    }
    const addressLines = [textAt(values, 'billingaddress1'), textAt(values, 'billingaddress2')].filter(Boolean);
    rows.push({
      name,
      phone: textAt(values, ...phoneHeaders),
      address: addressLines.length
        ? addressLines.join(', ')
        : textAt(values, 'billingaddress', 'fulladdress', 'address'),
      district: textAt(values, 'district', 'billingdistrict', 'billingcity', 'city'),
      state: textAt(values, 'billingstate', 'state'),
      pinCode: textAt(values, 'billingpincode', 'pincode', 'pin', 'postalcode').replace(/\.0+$/, ''),
      country: textAt(values, 'billingcountry', 'country') || 'India',
      dob: dateAt(values, ...dobHeaderAliases),
    });
  });
  return { rows, skippedCloth, skippedInvalid };
}

function mergeFamilyImportRows(customers: Customer[], rows: FamilyImportRow[]) {
  const next = [...customers];
  let added = 0;
  let updated = 0;
  rows.forEach((row, index) => {
    const digits = row.phone.replace(/\D/g, '');
    const normalizedName = row.name.toLowerCase().replace(/\s+/g, ' ').trim();
    const existingIndex = next.findIndex((customer) => {
      const customerDigits = customer.phone.replace(/\D/g, '');
      return customer.name.toLowerCase().replace(/\s+/g, ' ').trim() === normalizedName
        && ((digits && customerDigits && digits === customerDigits) || (!digits && !customerDigits));
    });
    if (existingIndex >= 0) {
      const existing = next[existingIndex];
      const district = 'district' in row && typeof row.district === 'string' ? row.district : '';
      next[existingIndex] = {
        ...existing,
        accountHidden: false,
        phone: existing.phone || row.phone,
        address: existing.address || row.address,
        district: district || existing.district || '',
        state: existing.state || row.state,
        pinCode: existing.pinCode || row.pinCode,
        country: existing.country || row.country,
        dob: existing.dob || row.dob,
      };
      updated += 1;
      return;
    }
    next.push({
      id: `family-import-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 8)}`,
      name: row.name,
      phone: row.phone,
      city: '',
      address: row.address,
      district: 'district' in row && typeof row.district === 'string' ? row.district : '',
      state: row.state,
      pinCode: row.pinCode,
      country: row.country || 'India',
      dob: row.dob,
      policies: [],
      transactions: [],
    });
    added += 1;
  });
  return { customers: next, added, updated };
}

function detectDelimiter(line: string) {
  const delimiters = ['\t', '|', ',', ';'];
  return delimiters.reduce((selected, delimiter) => line.split(delimiter).length > line.split(selected).length ? delimiter : selected, ',');
}

function splitDelimitedLine(line: string, delimiter: string) {
  const values: string[] = [];
  let value = '';
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (character === '"') {
      if (quoted && line[index + 1] === '"') { value += '"'; index += 1; }
      else quoted = !quoted;
    } else if (character === delimiter && !quoted) {
      values.push(value.trim());
      value = '';
    } else {
      value += character;
    }
  }
  values.push(value.trim());
  return values;
}

function isSummaryOrHeader(line: string) {
  return /(?:page\s*total|grand\s*total|total\s+premium)/i.test(line)
    || /^\s*(?:total\b|sub\s*total\b|summary\b|branch\b|premdue\b|lic\s+(?:of|life)|life\s+insurance\s+corporation|page\s+\d+\b)/i.test(line)
    || (/policy\s*(?:no|number)/i.test(line) && /(?:assured|holder|name)/i.test(line));
}

function extractBranchCode(text: string) {
  return text.match(/\bbranch\s*code\b[\s|:#-]*(\d{1,6})\b/i)?.[1] || '';
}

function normalizePolicyMode(value: string) {
  const normalized = value.replace(/[^a-z]/gi, '').toUpperCase();
  if (['M', 'MLY', 'MONTHLY', 'MTHLY'].includes(normalized)) return 'MLY';
  if (['Q', 'QLY', 'QUARTERLY', 'QTRLY'].includes(normalized)) return 'QLY';
  if (['H', 'HLY', 'HALFYEARLY'].includes(normalized)) return 'HLY';
  if (['Y', 'YLY', 'YEARLY', 'ANNUAL'].includes(normalized)) return 'YLY';
  return '';
}

function normalizeImportDate(value: unknown) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
  if (typeof value === 'number') {
    const parts = XLSX.SSF.parse_date_code(value);
    return parts ? validIsoDate(parts.y, parts.m, parts.d) : '';
  }
  const date = String(value ?? '').trim();
  const iso = date.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (iso) return validIsoDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const monthYear = date.match(/^(\d{1,2})[./-](\d{4})$/);
  if (monthYear) return validIsoDate(Number(monthYear[2]), Number(monthYear[1]), 1);
  const localized = date.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (localized) return validIsoDate(Number(localized[3]), Number(localized[2]), Number(localized[1]));
  return '';
}

function findLabeledDob(value: string) {
  return /(?:date\s*of\s*birth|birth\s*date|date\s*birth|birthday|bday|dob)\s*[:=|]?\s*(\d{1,2}[./-]\d{1,2}[./-]\d{4}|\d{4}-\d{1,2}-\d{1,2})/i.exec(value);
}

function normalizeFupDate(value: unknown, doc: string) {
  const date = String(value ?? '').trim();
  const monthYear = date.match(/^(\d{1,2})[./-](\d{4})$/);
  if (!monthYear) return normalizeImportDate(value);
  const year = Number(monthYear[2]);
  const month = Number(monthYear[1]);
  const docDay = doc ? Number(doc.slice(8, 10)) : 1;
  const lastDay = new Date(year, month, 0).getDate();
  return validIsoDate(year, month, Math.min(docDay || 1, lastDay));
}

function validIsoDate(year: number, month: number, day: number) {
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return '';
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function toImportRow(record: Record<string, unknown>, mainPolicyImport = false): PolicyImportRow {
  const entries = Object.entries(record);
  const valueFor = (keys: string[]) => {
    const normalizedKeys = keys.map(normalizeHeader);
    return entries.find(([key, value]) => normalizedKeys.includes(normalizeHeader(key)) && value !== undefined && value !== null && String(value).trim())?.[1];
  };
  const text = (keys: string[]) => String(valueFor(keys) ?? '').trim();
  const planValue = text(['plannumber', 'plan', 'plntm', 'plantable', 'plantableterm', 'plantterm', 'planterm']);
  const planTerm = planValue.match(/\b(\d{2,4})\s*\/\s*(\d{1,2})\b/);
  const term = text(['term', 'policyterm']) || planTerm?.[2] || '25';
  const ppt = text(['ppt', 'premiumspayingterm', 'premiumpayingterm']) || term;
  const doc = normalizeImportDate(valueFor(['doc', 'docdate', 'startdate', 'dateofcommencement']));
  const fupValue = valueFor(['fup', 'fupduedate', 'fupstoppeddue', 'fupstoppedduedate', 'stoppeddue', 'lastunpaidpremiumdate'])
    ?? entries.find(([key, value]) => normalizeHeader(key).startsWith('fup') && value !== undefined && value !== null && String(value).trim())?.[1];
  const commissionHeaders = ['estimatedcommission', 'estcomm', 'commission'];
  const premiumHeaders = mainPolicyImport
    ? ['instprem', 'installmentpremium', 'basicpremium']
    : [
      'installmentpremium', 'installmentprem', 'instalmentpremium', 'instalmentprem',
      'instpremium', 'instprem', 'basicpremium', 'basicprem', 'premium',
    ];
  const premiumEntry = entries.find(([key, value]) => {
    const header = normalizeHeader(key);
    return !commissionHeaders.includes(header)
      && premiumHeaders.includes(header)
      && value !== undefined
      && value !== null
      && String(value).trim();
  });

  const rawHolderName = text(['customername', 'customer', 'policyholdername', 'holdername', 'policyholder', 'nameofassured', 'assuredname', 'name']);
  const explicitSa = normalizeImportAmount(text(['sumassured', 'sa', 'insurance', 'sassured', 'assured']));
  const mergedSaMatch = !explicitSa ? /([\d,]{4,}(?:\.\d{1,2})?)\s*$/.exec(rawHolderName) : null;
  const cleanHolderName = mergedSaMatch
    ? rawHolderName.slice(0, mergedSaMatch.index).trim().replace(/^[\s,;:-]+|[\s,;:-]+$/g, '')
    : rawHolderName;
  const cleanSumAssured = explicitSa || (mergedSaMatch ? normalizeImportAmount(mergedSaMatch[1]) : '');

  return {
    number: text(['policynumber', 'policyno', 'policy', 'number']),
    holderName: cleanHolderName,
    sumAssured: cleanSumAssured,
    planNumber: planTerm?.[1] || planValue.replace(/^plan\s*/i, ''),
    term,
    ppt,
    doc,
    nextDue: normalizeFupDate(fupValue, doc),
    mode: normalizePolicyMode(text(['mode', 'frequency', 'paymentmode', 'mod'])) || 'YLY',
    basicPremium: normalizeImportAmount(String(premiumEntry?.[1] ?? '').trim()),
    dob: normalizeImportDate(valueFor(dobHeaderAliases)),
    mobile: '',
    branchCode: '',
  };
}

function extractLapsedMobile(record: Record<string, unknown>, policyNumber: string) {
  const mobileHeaders = ['mobile', 'mobileno', 'mobilenumber', 'phone', 'phoneno', 'phonenumber', 'contact', 'contactno', 'contactnumber', 'cell', 'cellphone'];
  const entries = Object.entries(record);
  const labeled = entries.find(([key]) => mobileHeaders.includes(normalizeHeader(key)))?.[1];
  return normalizeIndianMobile(String(labeled ?? ''))
    || extractIndianMobile(String(labeled ?? ''), [policyNumber])
    || extractIndianMobile(entries.map(([, value]) => String(value ?? '')).join(' '), [policyNumber]);
}

function extractIndianMobile(value: string, excludedNumbers: string[] = []) {
  const excluded = new Set(excludedNumbers.map((number) => number.replace(/\D/g, '')));
  const matches = value.matchAll(/(?:^|\D)(?:\+?91[\s-]?)?([6-9](?:[\s-]?\d){9})(?=$|\D)/g);
  for (const match of matches) {
    const mobile = match[1].replace(/\D/g, '');
    if (!excluded.has(mobile)) return mobile;
  }
  return '';
}

function normalizeImportAmount(value: string) {
  const numeric = value.replace(/[₹,\s]/g, '').match(/-?\d+(?:\.\d+)?/)?.[0] || '';
  return formatAmountInput(numeric);
}

function parseLicDueListText(text: string, branchCode = extractBranchCode(text)): PolicyImportBatch {
  const lines = text.replace(/^\uFEFF/, '').replace(/\r/g, '').split('\n').map((line) => line.trim()).filter(Boolean);
  const records: string[] = [];
  let current: string[] = [];
  const orphanedRows: string[] = [];
  let orphanCandidate: string[] = [];
  const finishCurrent = () => {
    if (current.length) records.push(current.join(' | '));
    current = [];
  };
  const finishOrphan = () => {
    if (!orphanCandidate.length) return;
    const candidate = orphanCandidate.join(' | ');
    const fullDates = [...candidate.matchAll(/\b\d{1,2}[./-]\d{1,2}[./-]\d{4}\b/g)];
    const planMatches = [...candidate.matchAll(/\b\d{2,4}\s*\/\s*\d{1,2}\b/g)].filter((plan) => !fullDates.some((date) => plan.index! >= date.index! && plan.index! < date.index! + date[0].length));
    const markerCount = [fullDates.length > 0, planMatches.length > 0, /\b(?:hly|qly|mly|yly)\b/i.test(candidate), /\b\d{1,2}[./-]\d{4}\b/.test(candidate), /\b\d{1,7}(?:\.\d{1,2})\b/.test(candidate)].filter(Boolean).length;
    if (markerCount >= 2) orphanedRows.push(`Unrecognized policy row: ${candidate}`);
    orphanCandidate = [];
  };
  lines.forEach((line) => {
    if (isSummaryOrHeader(line)) return;
    const candidates = [...line.matchAll(/\d{8,10}/g)].filter((match) => {
      const start = match.index ?? 0;
      const end = start + match[0].length;
      return !/\d/.test(line[start - 1] || '') && !/\d/.test(line[end] || '');
    });
    const policies = candidates.filter((match) => !(candidates.length > 1 && match[0].length === 10 && /^[6-9]/.test(match[0])));
    if (policies.length) {
      finishCurrent();
      finishOrphan();
      policies.forEach((match, index) => {
        const start = match.index ?? 0;
        const segment = line.slice(start, policies[index + 1]?.index ?? line.length);
        if (index < policies.length - 1) records.push(segment);
        else current = [segment];
      });
    } else if (current.length) {
      current.push(line);
    } else if (!isSummaryOrHeader(line)) {
      orphanCandidate.push(line);
    }
  });
  finishCurrent();
  finishOrphan();
  const parsedRows = records.map(parseLicDueListRow).filter((row): row is PolicyImportRow => Boolean(row));
  const parsed = createImportBatch(parsedRows, branchCode);
  return { ...parsed, invalidRows: [...parsed.invalidRows, ...orphanedRows] };
}

function parseLicDueListRow(raw: string): PolicyImportRow | null {
  const policyMatch = /\d{8,10}/.exec(raw);
  if (!policyMatch || policyMatch.index === undefined) return null;
  if (/\d/.test(raw[policyMatch.index - 1] || '') || /\d/.test(raw[policyMatch.index + policyMatch[0].length] || '')) return null;
  const number = policyMatch[0];
  const afterNumber = raw.slice(policyMatch.index + number.length);
  const dobMatch = findLabeledDob(afterNumber);
  const fullDates = [...afterNumber.matchAll(/\b\d{1,2}[./-]\d{1,2}[./-]\d{4}\b/g)]
    .filter((date) => !dobMatch || date.index! < dobMatch.index! || date.index! >= dobMatch.index! + dobMatch[0].length);
  const monthYearDates = [...afterNumber.matchAll(/\b\d{1,2}[./-]\d{4}\b/g)].filter((candidate) => !fullDates.some((date) => candidate.index! >= date.index! && candidate.index! < date.index! + date[0].length));
  const planMatches = [...afterNumber.matchAll(/\b(\d{2,4})\s*\/\s*(\d{1,2})\b/g)];
  const planMatch = planMatches.find((candidate) => !fullDates.some((date) => candidate.index! >= date.index! && candidate.index! < date.index! + date[0].length));
  const modeMatch = /\b(?:half[\s-]*yearly|monthly|quarterly|yearly|annual|Hly|Qly|Mly|Yly|HLY|QLY|MLY|YLY)\b/i.exec(afterNumber);
  const singleModeMatch = planMatch
    ? /(?:^|[|\s])([HQMY])(?=$|[|\s])/i.exec(afterNumber.slice(planMatch.index! + planMatch[0].length))
    : null;
  const modeValue = modeMatch?.[0] || singleModeMatch?.[1] || '';
  const modeIndex = modeMatch?.index ?? (singleModeMatch && planMatch
    ? planMatch.index! + planMatch[0].length + singleModeMatch.index! + singleModeMatch[0].lastIndexOf(singleModeMatch[1])
    : undefined);
  const excludedNumericRanges = [...fullDates, ...monthYearDates, ...planMatches]
    .map((match) => [match.index!, match.index! + match[0].length] as const);
  const premiumMatches = [...afterNumber.matchAll(/\b\d{1,7}(?:,\d{3})*(?:\.\d{1,2})?\b/g)]
    .filter((match) => {
      const start = match.index ?? 0;
      const end = start + match[0].length;
      return !excludedNumericRanges.some(([rangeStart, rangeEnd]) => start < rangeEnd && end > rangeStart);
    });
  const labeledPremium = afterNumber.match(/(?:installment|instalment|inst)\s*\.?\s*(?:premium|prem)\s*[:=]?\s*₹?\s*([\d,]+(?:\.\d{1,2})?)/i)
    || afterNumber.match(/basic\s+premium\s*[:=]?\s*₹?\s*([\d,]+(?:\.\d{1,2})?)/i)
    || afterNumber.match(/\bpremium\s*[:=]\s*₹?\s*([\d,]+(?:\.\d{1,2})?)/i);
  const fallbackPremium = premiumMatches[premiumMatches.length - 1];
  const premiumIndex = labeledPremium?.index ?? fallbackPremium?.index;
  const premiumValue = labeledPremium?.[1] || fallbackPremium?.[0] || '';
  const anchors = [fullDates[0]?.index, planMatch?.index, modeIndex, monthYearDates[0]?.index, premiumIndex].filter((index): index is number => index !== undefined);
  const nameEnd = anchors.length ? Math.min(...anchors) : afterNumber.length;
  const rawNameChunk = afterNumber
    .slice(0, nameEnd)
    .replace(/(?:s\.?\s*no\.?|serial\s*(?:no|number))\s*[:#-]?\s*\d{1,3}/gi, ' ')
    .replace(/[|\t]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (/branch|due\s*month|lic04877172|lic04878172/i.test(rawNameChunk)) return null;

  const saMatch = /([\d,]{4,8}(?:\.\d{1,2})?)\s*$/.exec(rawNameChunk);
  const nameWithoutSa = saMatch ? rawNameChunk.slice(0, saMatch.index) : rawNameChunk;
  const holderName = nameWithoutSa
    .replace(/\b\d{1,3}\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[\s,;:-]+|[\s,;:-]+$/g, '');

  const nextDueToken = monthYearDates.length ? monthYearDates[0][0] : fullDates.length > 1 ? fullDates[fullDates.length - 1][0] : '';
  const doc = fullDates.length ? normalizeImportDate(fullDates[0][0]) : '';
  const nextDue = nextDueToken ? normalizeFupDate(nextDueToken, doc) : '';
  const planNumber = planMatch?.[1] || '';
  const term = planMatch?.[2] || '25';
  const premium = formatAmountInput(premiumValue);
  return {
    number,
    holderName,
    sumAssured: saMatch ? normalizeImportAmount(saMatch[1]) : '',
    planNumber,
    term,
    ppt: term,
    doc,
    nextDue,
    mode: normalizePolicyMode(modeValue) || 'YLY',
    basicPremium: premium,
    dob: normalizeImportDate(dobMatch?.[1]),
    mobile: extractIndianMobile(afterNumber, [number]),
    branchCode: '',
  };
}

function parsePremduePdfText(text: string): PolicyImportBatch | null {
  const lines = text.replace(/^\uFEFF/, '').replace(/\r/g, '').split('\n').map((line) => line.trim()).filter(Boolean);
  const normalizedText = normalizeHeader(lines.join(' '));
  if (!normalizedText.includes('policyno') || !normalizedText.includes('nameofassured') || !normalizedText.includes('instprem')) return null;

  const content = lines.filter((line) => !isPremdueFooterLine(line)).join('\n');
  const policyMatches = [...content.matchAll(/\b\d{8,10}\b/g)];
  const rows: PolicyImportRow[] = [];
  const seenPolicyNumbers = new Set<string>();
  policyMatches.forEach((match, index) => {
    const number = match[0];
    if (seenPolicyNumbers.has(number)) return;
    const start = (match.index ?? 0) + number.length;
    const end = policyMatches[index + 1]?.index ?? content.length;
    const chunk = content.slice(start, end);
    const dobMatch = findLabeledDob(chunk);
    const docMatch = [...chunk.matchAll(/\b\d{1,2}[./-]\d{1,2}[./-]\d{4}\b/g)]
      .find((date) => !dobMatch || date.index! < dobMatch.index! || date.index! >= dobMatch.index! + dobMatch[0].length);
    const modeMatch = /\b(?:Yly|Hly|Qly|Mly)\b/i.exec(chunk);
    const planStart = docMatch?.index !== undefined ? docMatch.index + docMatch[0].length : 0;
    const planEnd = modeMatch?.index ?? chunk.length;
    const planMatch = [...chunk.slice(planStart, planEnd).matchAll(/\b(\d{2,4})\s*\/\s*(\d{1,2})\b/g)][0];
    const fupStart = modeMatch ? modeMatch.index + modeMatch[0].length : chunk.length;
    const afterMode = chunk.slice(fupStart);
    const fupMatch = /\b(?:0?[1-9]|1[0-2])[./-]\d{4}\b/.exec(afterMode);
    const afterFup = fupMatch ? afterMode.slice(fupMatch.index + fupMatch[0].length) : '';
    const premiumMatch = /\b\d[\d,]*\.\d{1,2}\b/.exec(afterFup);
    const nameEnd = docMatch?.index ?? (planStart || modeMatch?.index || chunk.length);
    const beforeDoc = chunk.slice(0, nameEnd);
    const saMatch = /([\d,]{4,}(?:\.\d{1,2})?)\s*$/.exec(beforeDoc.trim());
    const rawName = saMatch ? beforeDoc.trim().slice(0, saMatch.index) : beforeDoc;
    const holderName = rawName
      .replace(/\b\d{1,3}\b/g, ' ')
      .replace(/\b(?:s\.?\s*no\.?|policy\s*no\.?)\b/gi, ' ')
      .replace(/[|\t]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^[\s,;:-]+|[\s,;:-]+$/g, '');
    const doc = docMatch ? normalizeImportDate(docMatch[0]) : '';
    const term = planMatch?.[2] || '25';
    rows.push({
      number,
      holderName,
      sumAssured: saMatch ? normalizeImportAmount(saMatch[1]) : '',
      planNumber: planMatch?.[1] || '',
      term,
      ppt: term,
      doc,
      nextDue: fupMatch ? normalizeFupDate(fupMatch[0], doc) : '',
      mode: normalizePolicyMode(modeMatch?.[0] || '') || 'YLY',
      basicPremium: normalizeImportAmount(premiumMatch?.[0] || ''),
      dob: normalizeImportDate(dobMatch?.[1]),
      mobile: '',
      branchCode: '',
    });
    seenPolicyNumbers.add(number);
  });

  return createImportBatch(rows, extractBranchCode(text));
}

function isPremdueFooterLine(line: string) {
  return /\(?\s*page\s*no\s*:/i.test(line)
    || /page\s*total|grand\s*total/i.test(line)
    || /lic04877172|lic04878172/i.test(line)
    || /due\s*month|fy\s*-\s*first\s*year/i.test(line)
    || /st\s*->|\blp\s*:|\bmt\s*\/\s*mn\s*:|\bmn\s*:/i.test(line)
    || /s\.?\s*no|policy\s*no|name\s+of\s+assured|d\.?\s*o\.?\s*c|inst\s*\.?\s*prem/i.test(line)
    || /\b(?:branch|agent)\s*(?:code|no|number)\b/i.test(line);
}

async function parsePdf(buffer: ArrayBuffer, reportProgress: (current: number, total: number) => void): Promise<PolicyImportBatch> {
  const [pdfjs, workerAsset] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = workerAsset.default;
  const document = await pdfjs.getDocument({ data: new Uint8Array(buffer) }).promise;
  const pages: string[] = [];
  for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
    const page = await document.getPage(pageNumber);
    const content = await page.getTextContent();
    const lines: { y: number; x: number; text: string }[] = [];
    content.items.forEach((item) => {
      if (!('str' in item) || !('transform' in item) || !item.str.trim()) return;
      lines.push({ y: Math.round(item.transform[5] / 3) * 3, x: item.transform[4], text: item.str.trim() });
    });
    const grouped = new Map<number, { x: number; text: string }[]>();
    lines.forEach(({ y, x, text: lineText }) => grouped.set(y, [...(grouped.get(y) ?? []), { x, text: lineText }]));
    pages.push([...grouped.entries()]
      .sort(([firstY], [secondY]) => secondY - firstY)
      .map(([, items]) => items.sort((first, second) => first.x - second.x).map(({ text: itemText }) => itemText).join(' | '))
      .join('\n'));
    reportProgress(pageNumber, document.numPages);
  }
  const text = pages.join('\n');
  const hasStructuredHeader = text.split('\n').some((line) => {
    const normalized = normalizeHeader(line);
    return /policyno|policynumber/.test(normalized)
      && /nameofassured|holdername|policyholder|assuredname|name/.test(normalized)
      && (dobHeaderAliases.some((alias) => normalized.includes(alias))
        || ['sumassured', 'sassured', 'insurance', 'assured'].some((alias) => normalized.includes(alias)));
  });
  if (hasStructuredHeader) return parseDelimitedText(text);
  return parsePremduePdfText(text) ?? parseDelimitedText(text);
}

function PolicyEditor({ index, policy, onChange, onRemove }: { index: number; policy: PolicyDraft; onChange: (index: number, key: keyof PolicyDraft, value: string) => void; onRemove?: () => void }) {
  const commitAmount = (key: 'basicPremium' | 'sumAssured', value: string) => onChange(index, key, formatAmountInput(value));
  const formatOnEnter = (key: 'basicPremium' | 'sumAssured') => (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return;
    commitAmount(key, event.currentTarget.value);
    event.currentTarget.blur();
  };
  return <div className="rounded-2xl border-2 border-[#003399] bg-slate-50 p-4"><div className="mb-4 flex items-center justify-between"><div><p className="text-xs font-black uppercase tracking-wider text-[#003399]">Policy {index + 1}</p><p className="mt-1 text-xs text-slate-500">Calculated fields remain manually editable.</p></div>{onRemove && <button onClick={onRemove} className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600" aria-label="Remove policy"><X size={17} /></button>}</div><div className="grid gap-4 sm:grid-cols-2"><Field label="Policy number"><input value={policy.number} onChange={(event) => onChange(index, 'number', event.target.value)} placeholder="9-digit policy number" className="field" /></Field><Field label="Policy holder name"><input value={policy.holderName} onChange={(event) => onChange(index, 'holderName', event.target.value)} placeholder="Specific person's name" className="field" /></Field><Field label="Date of Birth (DOB)"><span className="flex h-12 overflow-hidden rounded-xl border border-slate-200 bg-white focus-within:border-[#003399]"><input inputMode="numeric" placeholder="DD/MM/YYYY" value={policy.dob} onChange={(event) => onChange(index, 'dob', formatDobEntry(event.target.value))} className="min-w-0 flex-1 px-3 text-sm outline-none" /><span className="relative grid w-12 place-items-center border-l border-slate-200 text-[#003399]"><CalendarDays size={18} /><input type="date" aria-label="Choose date of birth" min="1960-01-01" max={`${new Date().getFullYear()}-12-31`} value={dobToIso(policy.dob)} onChange={(event) => onChange(index, 'dob', dobFromIso(event.target.value))} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" /></span></span></Field><Field label="Plan number"><input value={policy.planNumber} onChange={(event) => onChange(index, 'planNumber', event.target.value)} placeholder="915" className="field" /></Field><Field label="Payment mode"><select value={policy.mode} onChange={(event) => onChange(index, 'mode', event.target.value)} className="field">{modes.map((mode) => <option key={mode}>{mode}</option>)}</select></Field><Field label="Policy term (years)"><input type="number" min="1" value={policy.term} onChange={(event) => onChange(index, 'term', event.target.value)} className="field" /></Field><Field label="PPT (years)"><input type="number" min="1" value={policy.ppt} onChange={(event) => onChange(index, 'ppt', event.target.value)} className="field" /></Field><Field label="DOC"><input type="date" value={policy.doc} onChange={(event) => onChange(index, 'doc', event.target.value)} className="field" /></Field><Field label="Total installments"><input value={String(calculatePolicyDates(policy.doc, Number(policy.term) || 0, Number(policy.ppt) || 0, policy.mode).totalInstallments)} readOnly className="field bg-slate-100" /></Field><Field label="DOM (editable)"><input type="date" value={policy.dom} onChange={(event) => onChange(index, 'dom', event.target.value)} className="field" /></Field><Field label="LPD (editable)"><input type="date" value={policy.lpd} onChange={(event) => onChange(index, 'lpd', event.target.value)} className="field" /></Field><Field label="Basic premium (₹)"><input type="text" inputMode="decimal" value={policy.basicPremium} onChange={(event) => onChange(index, 'basicPremium', event.target.value)} onBlur={(event) => commitAmount('basicPremium', event.currentTarget.value)} onKeyDown={formatOnEnter('basicPremium')} placeholder="0.00" className="field" /></Field><Field label="Total basic premium"><input value={formatCurrency((Number(policy.basicPremium) || 0) * calculatePolicyDates(policy.doc, Number(policy.term) || 0, Number(policy.ppt) || 0, policy.mode).totalInstallments)} readOnly className="field bg-slate-100 font-black" /></Field><Field label="Sum assured (₹)"><input type="text" inputMode="decimal" value={policy.sumAssured} onChange={(event) => onChange(index, 'sumAssured', event.target.value)} onBlur={(event) => commitAmount('sumAssured', event.currentTarget.value)} onKeyDown={formatOnEnter('sumAssured')} placeholder="Optional" className="field" /></Field></div></div>;
}

function PolicyText(policy: Policy) { return `${policy.number} ${policy.holderName || ''} ${policy.planNumber || policy.plan}`; }
function policyText(policy: Policy) { return PolicyText(policy); }

function ModalShell({ title, eyebrow, onClose, wide, children }: { title: string; eyebrow: string; onClose: () => void; wide?: boolean; children: ReactNode }) { return <div className="fixed inset-0 z-40 flex items-end justify-center overflow-hidden bg-slate-950/50 p-0 backdrop-blur-sm sm:items-center sm:p-4"><div className={`max-h-[94vh] w-full max-w-full overflow-x-hidden overflow-y-auto rounded-t-3xl border-2 border-[#003399] bg-slate-50 shadow-2xl sm:rounded-3xl ${wide ? 'sm:max-w-4xl' : 'sm:max-w-2xl'}`}><div className="sticky top-0 z-10 flex items-center justify-between border-b-2 border-[#003399] bg-white px-5 py-4 sm:px-7"><div><p className="text-[10px] font-black uppercase tracking-[0.2em] text-[#003399]">{eyebrow}</p><h2 className="mt-1 text-lg font-black text-slate-950">{title}</h2></div><button onClick={onClose} className="rounded-full p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-900" aria-label="Close"><X size={20} /></button></div><div className="min-w-0 p-5 sm:p-7">{children}</div></div></div>; }
function ModalActions({ onClose, onPrimary, primary, disabled, onBack }: { onClose: () => void; onPrimary: () => void; primary: string; disabled?: boolean; onBack?: () => void }) { return <div className="mt-7 flex flex-col-reverse gap-3 border-t border-slate-200 pt-5 sm:flex-row sm:justify-end"><button onClick={onClose} className="rounded-xl px-5 py-3 text-sm font-bold text-slate-500 hover:bg-slate-100">Cancel</button>{onBack && <button onClick={onBack} className="rounded-xl px-5 py-3 text-sm font-bold text-[#003399] hover:bg-blue-50">Back</button>}<button disabled={disabled} onClick={onPrimary} className="rounded-xl bg-[#003399] px-5 py-3 text-sm font-black text-white transition enabled:hover:bg-[#1E3A8A] disabled:cursor-not-allowed disabled:opacity-50">{primary}</button></div>; }
function SectionHeading({ number, title, text }: { number: string; title: string; text: string }) { return <div className="mb-5 flex gap-3"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#003399] text-xs font-black text-white">{number}</span><div><h3 className="text-base font-black text-slate-950">{title}</h3><p className="mt-1 text-xs leading-5 text-slate-500">{text}</p></div></div>; }
function Field({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) { return <label className={`block text-xs font-bold text-slate-500 ${wide ? 'sm:col-span-2' : ''}`}>{label}<span className="mt-2 block">{children}</span></label>; }
function FilterSelect({ label, value, onChange, options }: { label: string; value: string; onChange: (value: string) => void; options: string[][] }) { return <label className="text-xs font-bold text-slate-500">{label}<select value={value} onChange={(event) => onChange(event.target.value)} className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-900 outline-none focus:border-[#003399]">{options.map(([optionValue, optionLabel]) => <option key={optionValue} value={optionValue}>{optionLabel}</option>)}</select></label>; }
function SummaryCount({ label, value, color = 'text-slate-950' }: { label: string; value: number; color?: string }) { return <div className="flex min-h-12 flex-col justify-center rounded-xl bg-slate-50 px-3 py-2"><span className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{label}</span><strong className={`mt-0.5 text-lg font-black leading-none ${color}`}>{value}</strong></div>; }
function EmptyState({ icon, title, text }: { icon: ReactNode; title: string; text: string }) { return <div className="rounded-3xl border-2 border-[#003399] bg-white p-10 text-center shadow-sm"><div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-blue-50 text-[#003399]">{icon}</div><h3 className="mt-5 text-lg font-black text-slate-950">{title}</h3><p className="mt-2 text-sm text-slate-500">{text}</p></div>; }
