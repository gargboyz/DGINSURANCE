import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { addMonthsPreservingDay, advancePolicyDueDate, calculatePolicyDates, type Customer, type CustomerDocument, type IndirectEntry, type Policy, type ReceiptAttachment, type SearchResult, type Transaction, type TransactionType } from '@/appTypes';
import { FamilyAccountsView, PolicyListView } from '@/PolicyManagement';
import type { PaidInstallmentEdit } from '@/PolicyProfile';
import { LICReceiptModal } from '@/LICReceiptModal';
import { ManageTab, IndirectEntriesPage } from '@/ManageTab';
import { formatAccountDropdownLabel, isValidBackup, loadManageData, normalizeManageData, type AccountKind, type FinancialAccount, type ManageData } from '@/manageData';
import { formatAmount, formatAmountInput, formatCurrency } from '@/lib/money';
import { StatementActions, type StatementRow } from '@/lib/StatementActions';
import { supabase } from '@/lib/supabaseClient';
import {
  Activity,
  ArrowDownToLine,
  ArrowLeft,
  ArrowUpFromLine,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleDollarSign,
  Clock3,
  Download,
  Eye,
  EyeOff,
  FileCheck2,
  FileText,
  Home as HomeIcon,
  KeyRound,
  List,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Search,
  Share2,
  SlidersHorizontal,
  Trash2,
  UploadCloud,
  UserRound,
  UsersRound,
  WalletCards,
  X,
  Filter,
} from 'lucide-react';

type AppTab = 'home' | 'policies' | 'list' | 'manage';
type HomeView = 'dashboard' | 'due-list' | 'transactions';
type BalanceDrilldown = 'payin' | 'payout' | 'opening-balances' | 'statement';
type DatePeriod = 'all' | 'all-time' | 'today' | 'yesterday' | 'weekly' | 'monthly' | 'this-month' | 'last-month' | 'custom';
type FilterState = { financialYear: string; period: DatePeriod; from: string; to: string };
type FormState = {
  amount: string;
  date: string;
  paymentTime: string;
  remarks: string;
  policyNumber: string;
  transactionId: string;
  collectingBranchCode: string;
  receiptType: string;
  paymentMethod: string;
  paymentAccountId: string;
  installments: string;
  premiumAmount: string;
  lateFee: string;
  extraCharges: string;
  discountWaived: string;
  roundOffCharges: string;
  taxGst: string;
  referenceNote: string;
  isSelfPaid?: string;
  discountAmount?: string;
  discountMode?: 'cash' | 'bank';
  discountAccountId?: string;
  roundOffDiscount?: string;
  dueFrom: string;
  dueTo: string;
};
type FamilyOtherTransactionInput = { amount: number; date: string; paymentMethod: string; paymentAccountId: string; description: string; attachment?: ReceiptAttachment; existingId?: string };
type ReceiptField = 'transactionId' | 'date' | 'premiumAmount' | 'lateFee' | 'taxGst' | 'installments';
type ExtractedReceipt = Record<ReceiptField, string>;
type CloudSyncStatus = 'syncing' | 'synced' | 'offline';

const STORAGE_KEY = 'dg-insurance-customers';
const MANAGE_STORAGE_KEY = 'dg-insurance-manage-data';
const SYNC_UPDATED_AT_KEY = 'dg-insurance-sync-updated-at';
const SMART_BALANCE_DEFAULT_KEY = 'dg-insurance-smart-balance-default';
const LOGIN_IDENTIFIER_KEY = 'dg-insurance-last-login-identifier';
const DAILY_LOGIN_DATE_KEY = 'dg-insurance-login-date';
const CLOUD_STORE_KEY = 'main_advisor_state';
const currentFinancialYearStart = (date: Date) => date.getMonth() >= 3 ? date.getFullYear() : date.getFullYear() - 1;
const FINANCIAL_YEARS = Array.from({ length: Math.max(2022, currentFinancialYearStart(new Date())) - 2022 + 1 }, (_, index) => {
  const start = 2022 + index;
  return `${start}-${String(start + 1).slice(-2)}`;
});
const SMART_BALANCE_DRILLDOWN_FINANCIAL_YEARS = Array.from({ length: Math.max(2026, currentFinancialYearStart(new Date())) - 2022 + 1 }, (_, index) => {
  const start = 2022 + index;
  return `${start}-${String(start + 1).slice(-2)}`;
});

const seedCustomers: Customer[] = [
  {
    id: 'cust-1', name: 'Sandeep Kaur', phone: '+91 98765 43210', city: 'Amritsar',
    policies: [
      { number: '399218745', plan: 'Jeevan Anand (915)', mode: 'Yearly', doc: '2021-08-14', premium: 48600, nextDue: '2027-08-14' },
      { number: '512846390', plan: 'New Endowment (914)', mode: 'Monthly', doc: '2024-02-07', premium: 4200, nextDue: '2027-02-07' },
    ],
    transactions: [
      { id: 'tx-101', type: 'payin', amount: 52000, date: '2026-04-03', remarks: 'UPI · Annual premium collection', policyNumber: '399218745', paymentMethod: 'UPI / GPay', referenceNote: 'For Policy No. 399218745' },
      { id: 'tx-102', type: 'payout', amount: 48600, date: '2026-04-04', remarks: 'LIC renewal premium', policyNumber: '399218745', transactionId: 'LIC-26-10482', receiptType: 'Renewal Premium', installments: 1, premiumAmount: 47000, lateFee: 500, extraCharges: 0, taxGst: 1100 },
      { id: 'tx-103', type: 'payin', amount: 8400, date: '2026-05-06', remarks: 'Cash · Two monthly premiums', policyNumber: '512846390', paymentMethod: 'Cash', referenceNote: 'For Policy No. 512846390' },
    ],
  },
  {
    id: 'cust-2', name: 'Amandeep Singh', phone: '+91 98152 71409', city: 'Jalandhar',
    policies: [{ number: '708451263', plan: 'Jeevan Lakshya (933)', mode: 'Half-yearly', doc: '2023-11-21', premium: 27800, nextDue: '2027-05-21' }],
    transactions: [
      { id: 'tx-201', type: 'payin', amount: 30000, date: '2026-04-18', remarks: 'Bank · Half-yearly premium', policyNumber: '708451263', paymentMethod: 'Cheque / Bank', referenceNote: 'For Policy No. 708451263' },
      { id: 'tx-202', type: 'payout', amount: 27800, date: '2026-04-19', remarks: 'LIC renewal premium', policyNumber: '708451263', transactionId: 'LIC-26-10977', receiptType: 'Renewal Premium', installments: 1, premiumAmount: 27000, lateFee: 0, extraCharges: 0, taxGst: 800 },
    ],
  },
  {
    id: 'cust-3', name: 'Amandeep Kaur', phone: '+91 98721 88412', city: 'Ludhiana',
    policies: [
      { number: '623901487', plan: 'Jeevan Umang (945)', mode: 'Yearly', doc: '2025-01-09', premium: 33600, nextDue: '2027-01-09' },
      { number: '441387206', plan: 'Bima Jyoti (860)', mode: 'Monthly', doc: '2022-06-30', premium: 1900, nextDue: '2027-06-30' },
    ],
    transactions: [
      { id: 'tx-301', type: 'payin', amount: 36000, date: '2026-06-30', remarks: 'UPI · Annual premium collection', policyNumber: '623901487', paymentMethod: 'UPI / GPay', referenceNote: 'For Policy No. 623901487' },
      { id: 'tx-302', type: 'payout', amount: 33600, date: '2026-07-01', remarks: 'LIC renewal premium', policyNumber: '623901487', transactionId: 'LIC-26-18301', receiptType: 'Renewal Premium', installments: 1, premiumAmount: 32000, lateFee: 400, extraCharges: 0, taxGst: 1200 },
      { id: 'tx-303', type: 'payin', amount: 3800, date: '2026-08-03', remarks: 'Cash · Two monthly premiums', policyNumber: '441387206', paymentMethod: 'Cash', referenceNote: 'For Policy No. 441387206' },
    ],
  },
  {
    id: 'cust-4', name: 'Gurpreet Singh', phone: '+91 98140 32578', city: 'Patiala',
    policies: [{ number: '856204731', plan: 'Jeevan Labh (936)', mode: 'Yearly', doc: '2020-12-18', premium: 52400, nextDue: '2027-12-18' }],
    transactions: [
      { id: 'tx-401', type: 'payin', amount: 55000, date: '2026-09-12', remarks: 'Bank · Annual premium collection', policyNumber: '856204731', paymentMethod: 'Cheque / Bank', referenceNote: 'For Policy No. 856204731' },
      { id: 'tx-402', type: 'payout', amount: 52400, date: '2026-09-13', remarks: 'LIC renewal premium', policyNumber: '856204731', transactionId: 'LIC-26-22814', receiptType: 'Renewal Premium', installments: 1, premiumAmount: 50000, lateFee: 800, extraCharges: 0, taxGst: 1600 },
    ],
  },
  {
    id: 'cust-5', name: 'Harpreet Kaur', phone: '+91 98785 61023', city: 'Bathinda',
    policies: [{ number: '934671825', plan: 'Jeevan Tarun (934)', mode: 'Quarterly', doc: '2024-07-25', premium: 11200, nextDue: '2027-01-25' }],
    transactions: [
      { id: 'tx-501', type: 'payin', amount: 12000, date: '2026-10-01', remarks: 'UPI · Quarterly premium collection', policyNumber: '934671825', paymentMethod: 'UPI / GPay', referenceNote: 'For Policy No. 934671825' },
      { id: 'tx-502', type: 'payout', amount: 11200, date: '2026-10-02', remarks: 'LIC renewal premium', policyNumber: '934671825', transactionId: 'LIC-26-27109', receiptType: 'Renewal Premium', installments: 1, premiumAmount: 10800, lateFee: 0, extraCharges: 0, taxGst: 400 },
    ],
  },
];

const emptyForm = (branchCode = '164'): FormState => ({
  amount: '', date: toLocalDateString(new Date()), paymentTime: '00:00', remarks: 'Payment received', policyNumber: '', transactionId: '', collectingBranchCode: branchCode, receiptType: 'Renewal Premium', paymentMethod: 'Google Pay / UPI', paymentAccountId: '', installments: '1', premiumAmount: '', lateFee: '0.00', extraCharges: '0.00', discountWaived: 'false', taxGst: '0', referenceNote: '', dueFrom: '', dueTo: '', roundOffCharges: 'false',
});

function payoutMethodOption(method?: string) {
  const normalized = method?.toLowerCase() || '';
  if (normalized.includes('cash')) return 'Cash';
  if (normalized.includes('cheque')) return 'Cheque';
  if (normalized.includes('bank')) return 'Banks';
  if (normalized.includes('card')) return 'Credit / Debit Card';
  return 'UPI';
}

function paymentTimeInput(value?: string) {
  if (!value) return '00:00';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '00:00';
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}:${String(date.getSeconds()).padStart(2, '0')}`;
}

const formatCurrencyPrecise = formatCurrency;
const formatDate = (value: string) => new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(`${value}T00:00:00`));
const toLocalDateString = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
function hasCurrentDailyLoginSession() {
  try {
    return localStorage.getItem(DAILY_LOGIN_DATE_KEY) === toLocalDateString(new Date());
  } catch (error) {
    console.error('Unable to read the daily login session.', error);
    return false;
  }
}
const getMonthRange = (month: string) => {
  const [year, monthNumber] = month.split('-').map(Number);
  const lastDay = new Date(year, monthNumber, 0).getDate();
  return { from: `${month}-01`, to: `${month}-${String(lastDay).padStart(2, '0')}` };
};
const paymentModeCode: Record<string, string> = { Monthly: 'MLY', Quarterly: 'QLY', 'Half-yearly': 'HLY', Yearly: 'YLY' };
const getGreeting = (hour: number) => hour >= 5 && hour < 12 ? 'Good Morning' : hour >= 12 && hour < 17 ? 'Good Afternoon' : hour >= 17 && hour < 21 ? 'Good Evening' : 'Good Night';
const startOfYear = (financialYear: string) => `${Number(financialYear.slice(0, 4))}-04-01`;
const endOfYear = (financialYear: string) => `${Number(financialYear.slice(0, 4)) + 1}-03-31`;

function sampleDocuments(): CustomerDocument[] {
  const pdf = 'data:application/pdf;base64,JVBERi0xLjQKJcTl8uXrp/Og0MTGjCBTYW1wbGUgUG9saWN5IEJvbmQgZG9jdW1lbnQgZm9yIGRlbW8gcHVycG9zZXMu';
  const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  return [
    { id: 'demo-doc-bond', label: 'Policy Bond', fileName: 'policy-bond-sample.pdf', mimeType: 'application/pdf', dataUrl: pdf, createdAt: new Date().toISOString() },
    { id: 'demo-doc-aadhaar', label: 'Aadhaar Card', fileName: 'aadhaar-sample.png', mimeType: 'image/png', dataUrl: image, createdAt: new Date().toISOString() },
  ];
}

function normalizeCustomers(savedCustomers: Customer[]) {
  return savedCustomers.map((customer) => ({
    ...customer,
    openingBalance: Number.isFinite(customer.openingBalance) ? customer.openingBalance : 0,
    relation: customer.relation || '',
    address: customer.address && customer.address !== customer.city ? customer.address : '',
    district: customer.district || '',
    state: customer.state || '',
    tehsil: customer.tehsil || '',
    pinCode: customer.pinCode || '',
    country: customer.country || '',
    email: customer.email || '',
    policies: customer.policies.map((policy) => {
      const term = policy.term ?? 25;
      const ppt = policy.ppt ?? 25;
      const mode = policy.mode || 'Yearly';
      const schedule = calculatePolicyDates(policy.doc, term, ppt, mode);
      return {
        ...policy,
        mode,
        holderName: policy.holderName || customer.name,
        planNumber: policy.planNumber || policy.plan.match(/\\d{3,}/)?.[0] || '',
        term,
        ppt,
        dom: policy.dom || schedule.dom,
        lpd: policy.lpd || schedule.lpd,
        totalInstallments: policy.totalInstallments || schedule.totalInstallments,
        nextDue: policy.nextDue || schedule.lpd,
      };
    }),
  }));
}

function getPeriodDates(filter: FilterState) {
  const yearStart = startOfYear(filter.financialYear);
  const yearEnd = endOfYear(filter.financialYear);
  if (filter.period === 'custom') return { from: filter.from || yearStart, to: filter.to || yearEnd };
  if (filter.period === 'all') return { from: yearStart, to: yearEnd };
  if (filter.period === 'all-time') return { from: '0001-01-01', to: '9999-12-31' };
  const base = new Date(`${toLocalDateString(new Date())}T00:00:00`);
  if (filter.period === 'this-month') return getMonthRange(toLocalDateString(base).slice(0, 7));
  if (filter.period === 'last-month') {
    const lastMonth = new Date(base.getFullYear(), base.getMonth() - 1, 1);
    return getMonthRange(toLocalDateString(lastMonth).slice(0, 7));
  }
  const from = new Date(base);
  const to = new Date(base);
  if (filter.period === 'yesterday') { from.setDate(from.getDate() - 1); to.setDate(to.getDate() - 1); }
  if (filter.period === 'weekly') from.setDate(from.getDate() - 6);
  if (filter.period === 'monthly') from.setDate(from.getDate() - 29);
  return { from: toLocalDateString(from), to: toLocalDateString(to) };
}

function readSmartBalanceDefault(): FilterState | null {
  try {
    const saved = localStorage.getItem(SMART_BALANCE_DEFAULT_KEY);
    if (!saved) return null;
    const parsed: unknown = JSON.parse(saved);
    if (typeof parsed === 'object' && parsed !== null && 'financialYear' in parsed && 'period' in parsed
      && typeof parsed.financialYear === 'string' && /^\d{4}-\d{2}$/.test(parsed.financialYear)
      && ['all', 'all-time', 'today', 'yesterday', 'weekly', 'monthly', 'this-month', 'last-month', 'custom'].includes(String(parsed.period))
      && 'from' in parsed && typeof parsed.from === 'string' && 'to' in parsed && typeof parsed.to === 'string') {
      return parsed as FilterState;
    }
  } catch (error) {
    console.error('Unable to load the saved Smart Balance period.', error);
  }
  return null;
}

function isSameSmartBalanceSelection(first: FilterState, second: FilterState) {
  if (first.period !== second.period) return false;
  if (first.period === 'all') return first.financialYear === second.financialYear;
  if (first.period === 'custom') {
    return first.financialYear === second.financialYear && first.from === second.from && first.to === second.to;
  }
  return true;
}

const accountKindsForPayment: Record<string, AccountKind[]> = {
  UPI: ['upi'],
  Cash: ['cash'],
  Banks: ['bank'],
  Cheque: ['bank'],
  'Credit / Debit Card': ['credit-card', 'debit-card'],
  'UPI / GPay': ['upi'],
  'Google Pay / UPI': ['upi'],
  'Cheque / Bank': ['bank'],
  'Credit Card': ['credit-card'],
};
const PaymentAccountsContext = createContext<FinancialAccount[]>([]);

function matchingPaymentAccounts(method: string, accounts: FinancialAccount[]) {
  const kinds = accountKindsForPayment[method] ?? [];
  return accounts.filter((account) => kinds.includes(account.kind));
}

function dateForMonth(month: string, referenceDate: string) {
  if (!/^\d{4}-\d{2}$/.test(month)) return referenceDate;
  const [year, monthNumber] = month.split('-').map(Number);
  const day = Math.min(Number(referenceDate.match(/^\d{4}-\d{2}-(\d{2})$/)?.[1] ?? '01'), new Date(year, monthNumber, 0).getDate());
  return `${month}-${String(day).padStart(2, '0')}`;
}

function readCachedSyncTimestamp() {
  try {
    return localStorage.getItem(SYNC_UPDATED_AT_KEY);
  } catch (error) {
    console.error('Unable to read the cloud sync timestamp from local storage.', error);
    return null;
  }
}

function canonicalLoginIdentifier(value: string) {
  const identifier = value.trim();
  if (identifier.toLowerCase() === 'gargboyz345@gmail.com') return 'gargboyz345@gmail.com';
  if (identifier.replace(/[\s()-]/g, '') === '9464630345') return '9464630345';
  const agencyCode = identifier.toUpperCase().replace(/\s+/g, '');
  if (agencyCode === '04877172' || agencyCode === 'LIC04877172') return '04877172';
  return null;
}

function readRememberedLoginIdentifier() {
  try {
    const saved = localStorage.getItem(LOGIN_IDENTIFIER_KEY);
    return saved ? canonicalLoginIdentifier(saved) ?? '' : '';
  } catch (error) {
    console.error('Unable to read the remembered login identifier.', error);
    return '';
  }
}

function App() {
  const [isSplashVisible, setIsSplashVisible] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(hasCurrentDailyLoginSession);
  const [updateAvailable, setUpdateAvailable] = useState('');
  const [loginIdentifier, setLoginIdentifier] = useState(readRememberedLoginIdentifier);
  const [loginPin, setLoginPin] = useState('');
  const [isPinVisible, setIsPinVisible] = useState(false);
  const [loginError, setLoginError] = useState('');
  const [currentDate, setCurrentDate] = useState(() => new Date());
  const [quickIndirect, setQuickIndirect] = useState<{ type: 'income' | 'expense'; showStatement: boolean } | null>(null);
  const openQuickIndirect = (type: 'income' | 'expense', showStatement: boolean) => {
  const title = type === 'income' ? 'Indirect Income' : 'Indirect Expenses';
  setQuickIndirect({ type, showStatement });
  handlePageChange(title, () => {
    setQuickIndirect(null);
    handlePageChange(null);
  });
};

const closeQuickIndirect = () => {
  setQuickIndirect(null);
  handlePageChange(null);
};
  const [customers, setCustomers] = useState<Customer[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return normalizeCustomers((saved ? JSON.parse(saved) as Customer[] : seedCustomers).map((customer, index) => index === 0 ? { ...customer, documents: customer.documents?.length ? customer.documents : sampleDocuments() } : customer));
    } catch {
      return normalizeCustomers(seedCustomers.map((customer, index) => index === 0 ? { ...customer, documents: sampleDocuments() } : customer));
    }
  });
  const [manageData, setManageData] = useState<ManageData>(() => loadManageData(customers));
  const [cloudSyncStatus, setCloudSyncStatus] = useState<CloudSyncStatus>(supabase ? 'syncing' : 'offline');
  const appStateRef = useRef({ customers, manageData });
  const previousPersistedStateRef = useRef({ customers, manageData });
  const localUpdatedAtRef = useRef(readCachedSyncTimestamp());
  const cloudInitializedRef = useRef(false);
  const localChangedDuringInitRef = useRef(false);
  const cloudHydrationRef = useRef(false);
  const stateVersionRef = useRef(0);
  const syncRequestIdRef = useRef(0);
  const syncQueueRef = useRef<Promise<void>>(Promise.resolve());
  const syncTimerRef = useRef<number | null>(null);
  const [activeTab, setActiveTab] = useState<AppTab>('home');
  const [subPage, setSubPage] = useState<{ title: string; onBack: () => void } | null>(null);
  const ledgerReturnPageRef = useRef<{ title: string; onBack: () => void } | null>(null);
  const [homeView, setHomeView] = useState<HomeView>('dashboard');
  const [balanceDrilldown, setBalanceDrilldown] = useState<BalanceDrilldown | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [profileCustomerId, setProfileCustomerId] = useState<string | null>(null);
  const [ledgerCustomerId, setLedgerCustomerId] = useState<string | null>(null);
  const [savedSmartBalanceDefault, setSavedSmartBalanceDefault] = useState<FilterState | null>(readSmartBalanceDefault);
  const [filter, setFilter] = useState<FilterState>(() => {
    if (savedSmartBalanceDefault) return savedSmartBalanceDefault;
    const start = currentFinancialYearStart(new Date());
    return { financialYear: `${start}-${String(start + 1).slice(-2)}`, period: 'all', from: '', to: '' };
  });
  const [transactionType, setTransactionType] = useState<TransactionType | null>(null);
  const [homeLedgerMode, setHomeLedgerMode] = useState<'policy' | 'family'>('policy');
  const [editingTransactionId, setEditingTransactionId] = useState<string | null>(null);
  const [editingInstallmentReceipt, setEditingInstallmentReceipt] = useState<{ policyNumber: string; dueDate: string; calculatedOnly: boolean } | null>(null);
  const [editingOtherTransaction, setEditingOtherTransaction] = useState<{ customer: Customer; transaction: Transaction } | null>(null);
  const [transactionQuery, setTransactionQuery] = useState('');
  const [selectedTransactionCustomerId, setSelectedTransactionCustomerId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [receiptAttachment, setReceiptAttachment] = useState<ReceiptAttachment | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [duePeriod, setDuePeriod] = useState<DateFilterState>(() => currentDateFilter());
  const [txPeriod, setTxPeriod] = useState<DateFilterState>(() => currentDateFilter());
  const [txTypeFilter, setTxTypeFilter] = useState<'all' | 'payin' | 'payout'>('all');

  appStateRef.current = { customers, manageData };

  const logoutApp = useCallback(() => {
    try {
      localStorage.removeItem(DAILY_LOGIN_DATE_KEY);
    } catch (error) {
      console.error('Unable to clear the daily login session.', error);
      setToast('Unable to clear the saved login date on this device.');
    }

    if (supabase) {
      void supabase.auth.signOut().then(({ error }) => {
        if (error) console.error('Unable to clear the Supabase Auth session.', error);
      }).catch((error: unknown) => {
        console.error('Unable to clear the Supabase Auth session.', error);
      });
    }

    setIsAuthenticated(false);
    setLoginPin('');
    setLoginError('');
    setIsPinVisible(false);
    setActiveTab('home');
    setSubPage(null);
    setProfileCustomerId(null);
    setLedgerCustomerId(null);
    ledgerReturnPageRef.current = null;
    setHomeView('dashboard');
    setTransactionType(null);
    setSelectedTransactionCustomerId(null);
    setReceiptAttachment(null);
  }, []);

  const checkDailyLoginSession = useCallback(() => {
    try {
      const savedLoginDate = localStorage.getItem(DAILY_LOGIN_DATE_KEY);
      if (savedLoginDate && savedLoginDate !== toLocalDateString(new Date())) logoutApp();
    } catch (error) {
      console.error('Unable to validate the daily login session.', error);
    }
  }, [logoutApp]);

  const checkForAppUpdate = useCallback(async () => {
    if (import.meta.env.DEV) return;

    try {
      const configuredManifestUrl = import.meta.env.VITE_UPDATE_MANIFEST_URL?.trim();
      const manifestUrl = new URL(configuredManifestUrl || `${import.meta.env.BASE_URL}version.json`, window.location.origin);
      manifestUrl.searchParams.set('check', String(Date.now()));
      const response = await fetch(manifestUrl, { cache: 'no-store' });
      if (!response.ok) throw new Error(`Update manifest request failed with status ${response.status}.`);
      const manifest: unknown = await response.json();
      const remoteVersion = typeof manifest === 'object' && manifest !== null && 'version' in manifest && typeof manifest.version === 'string'
        ? manifest.version
        : '';
      const remoteBuildTimestamp = typeof manifest === 'object' && manifest !== null && 'builtAt' in manifest && typeof manifest.builtAt === 'number'
        ? manifest.builtAt
        : 0;
      setUpdateAvailable(remoteVersion && remoteBuildTimestamp > __APP_BUILD_TIMESTAMP__ ? remoteVersion : '');
    } catch (error) {
      console.error('Unable to check for an app update.', error);
    }
  }, []);

  const applyAppUpdate = async () => {
    if ('caches' in window) {
      try {
        const cacheNames = await window.caches.keys();
        await Promise.all(cacheNames.map((cacheName) => window.caches.delete(cacheName)));
      } catch (error) {
        console.error('Unable to clear the browser cache before updating.', error);
      }
    }

    if ('serviceWorker' in navigator) {
      try {
        const registrations = await navigator.serviceWorker.getRegistrations();
        await Promise.all(registrations.map((registration) => registration.unregister()));
      } catch (error) {
        console.error('Unable to clear service worker registrations before updating.', error);
      }
    }

    const reloadUrl = new URL(window.location.href);
    reloadUrl.searchParams.set('app_update', updateAvailable);
    window.location.replace(reloadUrl.toString());
  };

  const syncToCloud = useCallback(async () => {
    const client = supabase;
    if (!client) {
      setCloudSyncStatus('offline');
      return false;
    }
    if (!cloudInitializedRef.current) {
      setCloudSyncStatus('syncing');
      return false;
    }

    const requestId = ++syncRequestIdRef.current;
    const stateVersion = stateVersionRef.current;
    const snapshot = appStateRef.current;
    const updatedAt = new Date().toISOString();
    setCloudSyncStatus('syncing');

    const operation = syncQueueRef.current.then(async () => {
      const { error } = await client
        .from('dg_insurance_store')
        .upsert({ store_key: CLOUD_STORE_KEY, payload: snapshot, updated_at: updatedAt }, { onConflict: 'store_key' });
      if (error) throw error;
    });
    syncQueueRef.current = operation.then(() => undefined, () => undefined);

    try {
      await operation;
      if (stateVersion === stateVersionRef.current) {
        localUpdatedAtRef.current = updatedAt;
        try {
          localStorage.setItem(SYNC_UPDATED_AT_KEY, updatedAt);
        } catch (error) {
          console.error('Unable to save the cloud sync timestamp locally.', error);
        }
      }
      if (requestId === syncRequestIdRef.current) {
        setCloudSyncStatus(stateVersion === stateVersionRef.current ? 'synced' : 'syncing');
      }
      return true;
    } catch (error) {
      console.error('Unable to sync advisor data to Supabase.', error);
      if (requestId === syncRequestIdRef.current) setCloudSyncStatus('offline');
      return false;
    }
  }, []);

  useEffect(() => {
    const timeout = window.setTimeout(() => setIsSplashVisible(false), 2500);
    return () => window.clearTimeout(timeout);
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setCurrentDate(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let disposed = false;
    let appStateListener: PluginListenerHandle | undefined;
    const checkOnResume = () => {
      if (document.visibilityState !== 'visible') return;
      checkDailyLoginSession();
      void checkForAppUpdate();
    };

    checkDailyLoginSession();
    void checkForAppUpdate();
    document.addEventListener('visibilitychange', checkOnResume);

    if (Capacitor.isNativePlatform()) {
      void CapacitorApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) {
          checkDailyLoginSession();
          void checkForAppUpdate();
        }
      }).then((listener) => {
        if (disposed) void listener.remove();
        else appStateListener = listener;
      }).catch((error: unknown) => {
        console.error('Unable to listen for native app resume events.', error);
      });
    }

    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', checkOnResume);
      if (appStateListener) void appStateListener.remove();
    };
  }, [checkDailyLoginSession, checkForAppUpdate]);

  useEffect(() => {
    const previous = previousPersistedStateRef.current;
    const changed = previous.customers !== customers || previous.manageData !== manageData;
    previousPersistedStateRef.current = { customers, manageData };
    if (changed) stateVersionRef.current += 1;

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(customers));
      localStorage.setItem(MANAGE_STORAGE_KEY, JSON.stringify(manageData));
    } catch (error) {
      console.error('Unable to persist advisor data to local storage.', error);
      setToast('Unable to save all changes locally. Check available browser storage.');
    }

    if (!changed) return;
    if (cloudHydrationRef.current) {
      cloudHydrationRef.current = false;
      return;
    }

    const updatedAt = new Date().toISOString();
    localUpdatedAtRef.current = updatedAt;
    try {
      localStorage.setItem(SYNC_UPDATED_AT_KEY, updatedAt);
    } catch (error) {
      console.error('Unable to persist the local data timestamp.', error);
    }

    if (!cloudInitializedRef.current) {
      localChangedDuringInitRef.current = true;
      return;
    }
    if (!supabase) {
      setCloudSyncStatus('offline');
      return;
    }

    setCloudSyncStatus('syncing');
    if (syncTimerRef.current !== null) window.clearTimeout(syncTimerRef.current);
    syncTimerRef.current = window.setTimeout(() => {
      syncTimerRef.current = null;
      void syncToCloud();
    }, 500);
  }, [customers, manageData, syncToCloud]);

  useEffect(() => {
    if (!isAuthenticated) return;
    let cancelled = false;
    const initializeCloud = async () => {
      if (!supabase) {
        cloudInitializedRef.current = true;
        setCloudSyncStatus('offline');
        return;
      }

      setCloudSyncStatus('syncing');
      try {
        const { data, error } = await supabase
          .from('dg_insurance_store')
          .select('payload, updated_at')
          .eq('store_key', CLOUD_STORE_KEY)
          .maybeSingle();
        if (error) throw error;
        if (cancelled) return;

        if (!data) {
          cloudInitializedRef.current = true;
          await syncToCloud();
          return;
        }
        if (!isValidBackup(data.payload)) throw new Error('The saved Supabase advisor state is invalid.');

        const cloudUpdatedAt = typeof data.updated_at === 'string' ? data.updated_at : '';
        const localUpdatedAt = localUpdatedAtRef.current;
        const localTime = localUpdatedAt ? Date.parse(localUpdatedAt) : Number.NaN;
        const cloudTime = cloudUpdatedAt ? Date.parse(cloudUpdatedAt) : Number.NaN;
        if (localChangedDuringInitRef.current || (Number.isFinite(localTime) && Number.isFinite(cloudTime) && localTime > cloudTime)) {
          cloudInitializedRef.current = true;
          await syncToCloud();
          return;
        }

        const cloudCustomers = normalizeCustomers(data.payload.customers);
        const cloudManageData = normalizeManageData(data.payload.manageData, cloudCustomers);
        if (!cloudManageData) throw new Error('The saved Supabase Manage data could not be validated.');
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(cloudCustomers));
          localStorage.setItem(MANAGE_STORAGE_KEY, JSON.stringify(cloudManageData));
          if (cloudUpdatedAt) localStorage.setItem(SYNC_UPDATED_AT_KEY, cloudUpdatedAt);
        } catch (storageError) {
          console.error('Unable to cache the Supabase advisor state locally.', storageError);
        }
        localUpdatedAtRef.current = cloudUpdatedAt || null;
        cloudHydrationRef.current = true;
        cloudInitializedRef.current = true;
        setCustomers(cloudCustomers);
        setManageData(cloudManageData);
        setCloudSyncStatus('synced');
      } catch (error) {
        if (cancelled) return;
        console.error('Unable to load advisor state from Supabase.', error);
        cloudInitializedRef.current = true;
        setCloudSyncStatus('offline');
      }
    };

    void initializeCloud();
    return () => {
      cancelled = true;
      if (syncTimerRef.current !== null) window.clearTimeout(syncTimerRef.current);
    };
  }, [isAuthenticated, syncToCloud]);

  useEffect(() => {
    const handleOnline = () => {
      if (isAuthenticated && supabase && cloudInitializedRef.current) void syncToCloud();
    };
    const handleOffline = () => setCloudSyncStatus('offline');
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [isAuthenticated, syncToCloud]);

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(null), 3000);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  const searchedResults = useMemo<SearchResult[]>(() => {
    const term = searchQuery.trim().toLowerCase();
    if (!term) return [];
    return customers.flatMap((customer) => {
      const matchingPolicies = customer.policies.filter((policy) => policy.number.includes(term));
      if (customer.name.toLowerCase().includes(term) || customer.phone.includes(term)) return [{ customer }];
      return matchingPolicies.map((policy) => ({ customer, policy }));
    }).slice(0, 6);
  }, [customers, searchQuery]);

  const periodDates = getPeriodDates(filter);
  const localToday = toLocalDateString(currentDate);
  const currentMonth = localToday.slice(0, 7);
  const allTransactions = useMemo(() => customers.flatMap((customer) => customer.transactions.map((transaction) => ({ ...transaction, customer }))), [customers]);
  const monthTransactions = useMemo(() => allTransactions.filter((transaction) => transaction.date.startsWith(currentMonth)), [allTransactions, currentMonth]);
  const duePolicies = useMemo(() => {
    const records = customers.flatMap((customer) => customer.policies.map((policy) => ({ customer, policy, dueDate: policy.nextDue || policy.lpd || policy.doc })));
    return [...new Map(records.map((record) => [record.policy.number, record])).values()];
  }, [customers]);
  const monthDuePolicies = useMemo(() => duePolicies.filter(({ dueDate }) => dueDate.startsWith(currentMonth)), [duePolicies, currentMonth]);
  const visibleTransactions = useMemo(() => allTransactions.filter(({ date }) => date >= periodDates.from && date <= periodDates.to), [allTransactions, periodDates.from, periodDates.to]);
  const totals = useMemo(() => ({
    payin: visibleTransactions.filter(({ type, category }) => type === 'payin' && category !== 'customer-self-paid').reduce((sum, transaction) => sum + transaction.amount, 0),
    payout: visibleTransactions.filter(({ type, category }) => type === 'payout' && category !== 'customer-self-paid').reduce((sum, transaction) => sum + transaction.amount, 0),
  }), [visibleTransactions]);
  const totalOpeningBalance = useMemo(() => customers.reduce((sum, customer) => sum + (customer.openingBalance ?? 0), 0), [customers]);
  const netBalance = totals.payin - totals.payout;
  const monthDuePremium = monthDuePolicies.reduce((sum, { policy }) => sum + policy.premium, 0);
  const monthTransactionTotal = monthTransactions.reduce((sum, transaction) => sum + transaction.amount, 0);
 const currentFyStart = new Date().getMonth() >= 3 ? new Date().getFullYear() : new Date().getFullYear() - 1;
  const currentFyLabel = `FY ${currentFyStart}-${String(currentFyStart + 1).slice(-2)}`;
  const prevFyLabel = `FY ${currentFyStart - 1}-${String(currentFyStart).slice(-2)}`;
  const getFyFromDate = (dateStr?: string) => {
    if (!dateStr || dateStr.length < 7) return '';
    const year = Number(dateStr.slice(0, 4));
    const month = Number(dateStr.slice(5, 7));
    if (!year || !month) return '';
    const fyStart = month >= 4 ? year : year - 1;
    return `FY ${fyStart}-${String(fyStart + 1).slice(-2)}`;
  };

 const filteredDuePolicies = useMemo(() => {
    return duePolicies.filter(({ dueDate }) => dueDate >= duePeriod.from && dueDate <= duePeriod.to);
  }, [duePolicies, duePeriod.from, duePeriod.to]);

  const filteredDuePremium = useMemo(() => {
    return filteredDuePolicies.reduce((sum, { policy }) => sum + Number(policy.premium || 0), 0);
  }, [filteredDuePolicies]);

  const filteredHomeTransactions = useMemo(() => {
    return allTransactions.filter((t) => {
      if (t.category === 'customer-self-paid') return false;
      if (t.date < txPeriod.from || t.date > txPeriod.to) return false;
      if (txTypeFilter !== 'all' && t.type !== txTypeFilter) return false;
      return true;
    });
  }, [allTransactions, txPeriod.from, txPeriod.to, txTypeFilter]);

  const filteredHomeTxTotal = useMemo(() => {
    return filteredHomeTransactions.reduce((sum, t) => sum + Number(t.amount || 0), 0);
  }, [filteredHomeTransactions]);

  const saveSmartBalanceDefault = (selection: FilterState) => {
    try {
      localStorage.setItem(SMART_BALANCE_DEFAULT_KEY, JSON.stringify(selection));
      setSavedSmartBalanceDefault(selection);
      setToast('Smart Balance default period saved on this device.');
    } catch (error) {
      console.error('Unable to save the Smart Balance default period.', error);
      setToast('The Smart Balance default could not be saved. Check local storage permissions.');
    }
  };
  const profileCustomer = customers.find((customer) => customer.id === profileCustomerId) ?? null;
  const ledgerCustomer = customers.find((customer) => customer.id === ledgerCustomerId) ?? null;
  const transactionCustomer = customers.find((customer) => customer.id === selectedTransactionCustomerId) ?? null;
  const transactionResults = useMemo<SearchResult[]>(() => {
    const term = homeLedgerMode === 'policy'
      ? transactionQuery.replace(/\D/g, '')
      : transactionQuery.trim().toLowerCase();
    if (term.length < 3) return [];
    if (homeLedgerMode === 'family') {
      const phoneTerm = term.replace(/\D/g, '');
      return customers
        .filter((customer) => !customer.accountHidden
          && (customer.name.toLowerCase().includes(term)
            || customer.phone.toLowerCase().includes(term)
            || (phoneTerm.length > 0 && customer.phone.replace(/\D/g, '').includes(phoneTerm))
            || customer.policies.some((policy) => (policy.holderName ?? '').toLowerCase().includes(term)
              || policy.number.toLowerCase().includes(term))))
        .slice(0, 6)
        .map((customer) => ({ customer }));
    }
    return customers.flatMap((customer) => {
      const matchingPolicies = customer.policies.filter((policy) => policy.number.includes(term));
      return matchingPolicies.map((policy) => ({ customer, policy }));
    }).slice(0, 6);
  }, [customers, transactionQuery, homeLedgerMode]);

  const updateForm = (key: keyof FormState, value: string) => setForm((current) => {
    const updated = { ...current, [key]: value };
    if (key === 'installments' && transactionType === 'payout') {
      const policy = transactionCustomer?.policies.find((item) => item.number === current.policyNumber);
      if (policy && current.dueFrom) updated.dueTo = advancePolicyDueDate(current.dueFrom, policy.mode, Math.max(1, Number(value) || 1) - 1);
    }
    return updated;
  });

  const updateDueFromMonth = (month: string) => setForm((current) => {
    const policy = transactionCustomer?.policies.find((item) => item.number === current.policyNumber);
    if (!policy) return current;
    const dueFrom = dateForMonth(month, current.dueFrom || policy.nextDue || policy.lpd || policy.doc);
    return { ...current, dueFrom, dueTo: advancePolicyDueDate(dueFrom, policy.mode, Math.max(1, Number(current.installments) || 1) - 1) };
  });

  const updateDueToMonth = (month: string) => setForm((current) => ({
    ...current,
    dueTo: dateForMonth(month, current.dueTo || current.dueFrom),
  }));

  const updatePaymentMethod = (method: string) => {
    const accountId = method === 'Cash'
      ? 'cash'
      : manageData.accounts.find((account) => account.id !== 'cash')?.id ?? '';
    setForm((current) => ({ ...current, paymentMethod: method, paymentAccountId: accountId }));
  };

  const forceCloudSync = useCallback(async () => {
    if (!cloudInitializedRef.current) {
      setToast('Cloud data is still loading. Try syncing again shortly.');
      return;
    }
    const synced = await syncToCloud();
    setToast(synced ? 'Cloud sync completed.' : 'Cloud sync is unavailable. Changes remain saved locally.');
  }, [syncToCloud]);

  const openTransaction = (type: TransactionType, customerId?: string, policyNumber?: string) => {
    setEditingTransactionId(null);
    setEditingInstallmentReceipt(null);
    setTransactionType(type);
    setTransactionQuery('');
    setSelectedTransactionCustomerId(customerId ?? null);
    const policy = customers.find((customer) => customer.id === customerId)?.policies.find((item) => item.number === policyNumber);
    const paymentMethod = 'UPI';
    const paymentAccountId = matchingPaymentAccounts(paymentMethod, manageData.accounts)[0]?.id ?? '';
    const dueFrom = policy?.nextDue || policy?.lpd || policy?.doc || '';
    const policyIsLapsed = Boolean(policy && (policy.status === 'Lapsed'
      || (/^\d{4}-\d{2}-\d{2}$/.test(dueFrom) && toLocalDateString(new Date()) > addMonthsPreservingDay(dueFrom, 6))));
    let revivalInstallments = 1;
    let dueTo = dueFrom;
    if (type === 'payout' && policyIsLapsed && policy && /^\d{4}-\d{2}-\d{2}$/.test(dueFrom)) {
      const localToday = toLocalDateString(new Date());
      let nextUnpaidDue = dueFrom;
      let missedCount = 0;
      while (nextUnpaidDue <= localToday && missedCount < 1200) {
        missedCount += 1;
        nextUnpaidDue = advancePolicyDueDate(dueFrom, policy.mode, missedCount);
      }
      if (missedCount) {
        revivalInstallments = missedCount;
        dueTo = advancePolicyDueDate(dueFrom, policy.mode, missedCount - 1);
      }
    }
    setForm({
      ...emptyForm(manageData.settings.defaultCollectingBranchCode),
      paymentMethod,
      paymentAccountId,
      policyNumber: policyNumber ?? '',
      collectingBranchCode: policy?.servicingBranchCode || manageData.settings.defaultCollectingBranchCode,
      receiptType: type === 'payout' && policyIsLapsed ? 'Revival Premium Receipt' : 'Renewal Premium',
      installments: String(revivalInstallments),
      premiumAmount: type === 'payout' && policy?.premium ? formatAmountInput(String(policy.premium)) : '',
      dueFrom,
      dueTo,
    });
    setReceiptAttachment(null);
  };

  const closeTransactionModal = () => {
    setTransactionType(null);
    setEditingTransactionId(null);
    setEditingInstallmentReceipt(null);
    setSelectedTransactionCustomerId(null);
    setTransactionQuery('');
    setForm(emptyForm(manageData.settings.defaultCollectingBranchCode));
    setReceiptAttachment(null);
  };

  const chooseTransactionResult = (result: SearchResult) => {
    setSelectedTransactionCustomerId(result.customer.id);
    const policy = result.policy ?? result.customer.policies[0];
    const dueFrom = policy?.nextDue || policy?.lpd || policy?.doc || '';
    setForm((current) => ({ ...current, policyNumber: policy?.number ?? '', collectingBranchCode: policy?.servicingBranchCode || manageData.settings.defaultCollectingBranchCode, premiumAmount: transactionType === 'payout' && policy?.premium ? formatAmountInput(String(policy.premium)) : current.premiumAmount, dueFrom, dueTo: dueFrom }));
    setTransactionQuery('');
  };

  const changeSelectedPolicy = (policyNumber: string) => {
    const policy = transactionCustomer?.policies.find((item) => item.number === policyNumber);
    const dueFrom = policy?.nextDue || policy?.lpd || policy?.doc || '';
    setForm((current) => ({ ...current, policyNumber, collectingBranchCode: policy?.servicingBranchCode || manageData.settings.defaultCollectingBranchCode, premiumAmount: policy?.premium ? formatAmountInput(String(policy.premium)) : '', dueFrom, dueTo: policy ? advancePolicyDueDate(dueFrom, policy.mode, Math.max(1, Number(current.installments) || 1) - 1) : '' }));
  };

  const saveTransaction = () => {
    if (!transactionType || !transactionCustomer) return;
    if (homeLedgerMode === 'policy' && !form.policyNumber) return;
    const installments = Math.max(1, Number(form.installments) || 1);
    const premiumAmount = Number(form.premiumAmount || 0);
    const enteredLateFee = Number(form.lateFee || 0);
    const enteredExtraCharges = Number(form.extraCharges || 0);
    const discountWaived = form.discountWaived === 'true';
    const enteredDiscount = Math.max(0, Number(String(form.discountAmount || '0').replace(/,/g, '')) || 0);

   // 1. Late Fee ਤੇ Extra Charges (R/O ਟਿੱਕ ਹੋਣ 'ਤੇ Round Off)
    const shouldRoundOff = form.roundOffCharges === 'true';
    const lateFee = shouldRoundOff ? Math.round(enteredLateFee) : enteredLateFee;
    const extraCharges = shouldRoundOff ? Math.round(enteredExtraCharges) : enteredExtraCharges;
    const bankAmount = premiumAmount * installments + enteredLateFee + enteredExtraCharges;

   // 2. Discount (Indirect Expense) ਬਿਲਕੁਲ ਵੱਖਰੀ ਐਂਟਰੀ ਰਹੇਗੀ
    const rawDiscountAmount = enteredDiscount > 0
      ? enteredDiscount
      : (discountWaived ? enteredLateFee + enteredExtraCharges : 0);
    const shouldRoundOffDiscount = form.roundOffDiscount === 'true';
    const discountAmount = shouldRoundOffDiscount ? Math.round(rawDiscountAmount) : rawDiscountAmount;

    if (transactionType === 'payout' && [premiumAmount, enteredLateFee, enteredExtraCharges].some((value) => !Number.isFinite(value) || value < 0)) {
      setToast('Premium, late fee, and extra charges must be non-negative amounts.');
      return;
    }
    const amount = transactionType === 'payin'
      ? Number(form.amount)
      : premiumAmount * installments + lateFee + extraCharges;
    if (!amount || amount <= 0) {
      setToast('Enter an amount before saving the transaction.');
      return;
    }
    const selectedPolicy = transactionCustomer.policies.find((policy) => policy.number === form.policyNumber);
    const previousTransaction = transactionCustomer.transactions.find((transaction) => transaction.id === editingTransactionId);
    const previousFup = selectedPolicy?.nextDue || selectedPolicy?.lpd || selectedPolicy?.doc || '';
    if (transactionType === 'payout' && homeLedgerMode === 'policy' && (!selectedPolicy || !form.dueFrom || !form.dueTo)) {
      setToast('Choose a policy and verify its Due From and Due To periods.');
      return;
    }
    const isSelfPaid = transactionType === 'payout' && form.isSelfPaid === 'true';
    const accountForPayment = isSelfPaid
      ? undefined
      : form.paymentMethod === 'Cash'
        ? manageData.accounts.find((account) => account.id === 'cash')
        : manageData.accounts.find((account) => account.id === form.paymentAccountId && account.id !== 'cash');
    if (!isSelfPaid && !accountForPayment) {
      setToast(form.paymentMethod === 'Cash'
        ? 'The Cash account is unavailable. Check Manage → Banking & Accounts.'
        : 'Choose a matching payment account before saving.');
      return;
    }
    const paymentAccountId = accountForPayment?.id ?? '';
    const savedInstallmentReceipt = editingInstallmentReceipt?.calculatedOnly
      ? selectedPolicy?.installmentReceipts?.[editingInstallmentReceipt.dueDate]
      : undefined;
    const newTransactionId = editingTransactionId ?? savedInstallmentReceipt?.id ?? `tx-${Date.now()}`;

    // Indirect Expense: ਪਾਲਿਸੀ ਹੋਲਡਰ ਦੇ ਨਾਮ ਤੇ ਪਾਲਿਸੀ ਨੰਬਰ ਦੇ ਨਾਲ ਵੱਖਰੀ ਡਿਸਕਾਊਂਟ ਐਂਟਰੀ
    const holderLabel = selectedPolicy?.holderName || transactionCustomer.name;
    const cashAccount = manageData.accounts.find((account) => account.id === 'cash');
    const selectedDiscountAccount = form.discountMode === 'bank' && form.discountAccountId
      ? manageData.accounts.find((account) => account.id === form.discountAccountId)
      : cashAccount;
    const discountAccount = selectedDiscountAccount ?? cashAccount;
    const discountEntry: IndirectEntry | undefined = transactionType === 'payout' && discountAmount > 0
      ? {
          id: `discount-${newTransactionId}`,
          type: 'expense',
          date: form.date,
          amount: discountAmount,
          source: `Discount / Waived (${discountAccount?.name || 'Cash'})`,
          accountId: discountAccount?.id || 'cash',
          accountName: discountAccount?.name || 'Cash',
          tagType: 'policy',
          familyId: transactionCustomer.id,
          policyNumber: form.policyNumber,
          linkedTransactionId: newTransactionId,
          note: `Discount via ${holderLabel}${form.policyNumber ? ` · Policy ${form.policyNumber}` : ''}${form.transactionId.trim() ? ` · Ref ${form.transactionId.trim()}` : ''}`,
        }
      : undefined;
    const dueFrom = transactionType === 'payout' ? form.dueFrom : previousFup;
    const dueTo = transactionType === 'payout'
      ? form.dueTo
      : selectedPolicy ? advancePolicyDueDate(previousFup, selectedPolicy.mode, installments - 1) : '';
    const updatedFup = selectedPolicy ? advancePolicyDueDate(dueTo || previousFup, selectedPolicy.mode) : '';
    const shouldMarkInforce = /^\d{4}-\d{2}-\d{2}$/.test(updatedFup)
      && toLocalDateString(new Date()) <= addMonthsPreservingDay(updatedFup, 6);
    let transactionId = form.transactionId.trim();
    if (transactionType === 'payout' && !transactionId && !editingTransactionId && !editingInstallmentReceipt) {
      do {
        transactionId = String(Math.floor(10000000 + Math.random() * 90000000));
      } while (customers.some((customer) => customer.transactions.some((transaction) => transaction.transactionId === transactionId)));
    }
    const editedPaymentDateTime = editingTransactionId || editingInstallmentReceipt
      ? new Date(`${form.date}T${form.paymentTime || '00:00'}`)
      : null;
    const paymentDateTime = editedPaymentDateTime && !Number.isNaN(editedPaymentDateTime.getTime())
      ? editedPaymentDateTime.toISOString()
      : new Date().toISOString();
    const newTransaction: Transaction = transactionType === 'payin'
      ? { ...(transactionCustomer.transactions.find((transaction) => transaction.id === newTransactionId) ?? {}), id: newTransactionId, type: 'payin', ledgerScope: homeLedgerMode, amount, date: form.date, remarks: `${form.paymentMethod} · ${form.remarks || 'Payment received'}`, paymentMethod: form.paymentMethod, paymentAccountId, paymentAccountName: accountForPayment?.name, description: form.remarks || 'Payment received', policyNumber: form.policyNumber, referenceNote: form.referenceNote || undefined, receiptAttachment: receiptAttachment ? { ...receiptAttachment, customName: receiptAttachment.customName.trim() || 'Receipt' } : undefined, createdAt: transactionCustomer.transactions.find((transaction) => transaction.id === newTransactionId)?.createdAt ?? new Date().toISOString() }
      : { ...(transactionCustomer.transactions.find((transaction) => transaction.id === newTransactionId) ?? savedInstallmentReceipt ?? {}), id: newTransactionId, type: 'payout', ledgerScope: homeLedgerMode, amount, date: form.date, remarks: isSelfPaid ? 'Customer Self Paid' : `${form.receiptType} · ${form.paymentMethod}`, paymentMethod: isSelfPaid ? 'Customer Self Paid' : form.paymentMethod, paymentAccountId: isSelfPaid ? undefined : paymentAccountId, paymentAccountName: isSelfPaid ? undefined : accountForPayment?.name, category: isSelfPaid ? 'customer-self-paid' : undefined, description: form.remarks || (isSelfPaid ? 'Customer Self Paid' : `${form.receiptType} · ${form.paymentMethod}`), policyNumber: form.policyNumber, transactionId, collectingBranchCode: form.collectingBranchCode.trim() || manageData.settings.defaultCollectingBranchCode, receiptType: form.receiptType, installments, premiumAmount, lateFee, extraCharges, discountAmount, taxGst: 0, paymentDateTime, referenceNote: form.referenceNote || undefined, dueFrom, dueTo, updatedFup, createdAt: transactionCustomer.transactions.find((transaction) => transaction.id === newTransactionId)?.createdAt ?? savedInstallmentReceipt?.createdAt ?? new Date().toISOString(), receiptAttachment: receiptAttachment ? { ...receiptAttachment, customName: receiptAttachment.customName.trim() || 'Receipt' } : undefined };
   if (editingInstallmentReceipt?.calculatedOnly) {
      setCustomers((current) => current.map((customer) => {
        if (customer.id !== transactionCustomer.id) return customer;
        const nextTransactions = customer.transactions.some((tx) => tx.id === newTransaction.id)
          ? customer.transactions.map((tx) => (tx.id === newTransaction.id ? newTransaction : tx))
          : [newTransaction, ...customer.transactions];
        const nextIndirectEntries = (customer.indirectEntries ?? []).filter(
          (entry) => entry.linkedTransactionId !== newTransaction.id,
        );
        return {
          ...customer,
          transactions: nextTransactions,
          indirectEntries: discountEntry ? [discountEntry, ...nextIndirectEntries] : nextIndirectEntries,
          policies: customer.policies.map((policy) => policy.number === editingInstallmentReceipt.policyNumber
            ? {
                ...policy,
                installmentReceipts: { ...policy.installmentReceipts, [editingInstallmentReceipt.dueDate]: newTransaction },
                installmentTransactionNumbers: { ...policy.installmentTransactionNumbers, [editingInstallmentReceipt.dueDate]: transactionId },
              }
            : policy),
        };
      }));
      if (paymentAccountId || discountEntry) setManageData((current) => {
        const nextIndirectEntries = current.indirectEntries.filter((entry) => entry.linkedTransactionId !== newTransaction.id);
        const nextAccountEntries = current.accountEntries.filter((entry) =>
          entry.id !== `account-entry-${newTransaction.id}`
          && entry.id !== `account-entry-discount-${newTransaction.id}`
          && entry.id !== `legacy-${transactionCustomer.id}-${newTransaction.id}`
        );
        if (paymentAccountId) {
          nextAccountEntries.push({
            id: `account-entry-${newTransaction.id}`,
            accountId: paymentAccountId,
            date: form.date,
            direction: 'debit',
            amount: bankAmount,
            description: `LIC Pay-Out · ${transactionCustomer.name} · Policy ${form.policyNumber}`,
          });
        }
        if (discountEntry) {
          nextAccountEntries.push({
            id: `account-entry-discount-${newTransaction.id}`,
            accountId: discountEntry.accountId,
            date: discountEntry.date,
            direction: 'debit',
            amount: discountEntry.amount,
            description: `${discountEntry.source} · ${discountEntry.note}`,
          });
        }
        return {
          ...current,
          indirectEntries: discountEntry ? [discountEntry, ...nextIndirectEntries] : nextIndirectEntries,
          accountEntries: nextAccountEntries,
        };
      });
      closeTransactionModal();
      setToast('Paid installment receipt updated and synced to Manage.');
      return;
    }
    setCustomers((current) => current.map((customer) => {
      const policies = transactionType === 'payout' && selectedPolicy
        ? customer.policies.map((policy) => {
            if (policy.number === form.policyNumber) {
              const updatedPolicy = { ...policy, nextDue: updatedFup, ...(shouldMarkInforce ? { status: 'Inforce' as const } : {}) };
              if (editingInstallmentReceipt && !editingInstallmentReceipt.calculatedOnly && policy.number === editingInstallmentReceipt.policyNumber) {
                const transactionNumbers = { ...policy.installmentTransactionNumbers };
                delete transactionNumbers[editingInstallmentReceipt.dueDate];
                return { ...updatedPolicy, installmentTransactionNumbers: Object.keys(transactionNumbers).length ? transactionNumbers : undefined };
              }
              return updatedPolicy;
            }
            if (previousTransaction?.type === 'payout' && policy.number === previousTransaction.policyNumber && previousTransaction.policyNumber !== form.policyNumber) {
              const latest = current.flatMap((item) => item.transactions).filter((item) => item.id !== previousTransaction.id && item.type === 'payout' && item.policyNumber === policy.number).sort((first, second) => second.date.localeCompare(first.date))[0];
              return { ...policy, nextDue: latest?.updatedFup || policy.lpd || policy.doc };
            }
            return policy;
          })
        : customer.policies;
      if (customer.id !== transactionCustomer.id) return policies === customer.policies ? customer : { ...customer, policies };
      const transactions = customer.transactions.some((transaction) => transaction.id === newTransaction.id)
        ? customer.transactions.map((transaction) => transaction.id === newTransaction.id ? newTransaction : transaction)
        : [newTransaction, ...customer.transactions];
      const nextIndirectEntries = (customer.indirectEntries ?? []).filter((entry) => entry.linkedTransactionId !== newTransaction.id);
      return {
        ...customer,
        policies,
        transactions,
        indirectEntries: discountEntry ? [discountEntry, ...nextIndirectEntries] : nextIndirectEntries,
      };
    }));
    if (paymentAccountId || discountEntry) setManageData((current) => {
      const nextIndirectEntries = current.indirectEntries.filter((entry) => entry.linkedTransactionId !== newTransaction.id);
      const nextAccountEntries = current.accountEntries.filter((entry) =>
        entry.id !== `account-entry-${newTransaction.id}`
        && entry.id !== `account-entry-discount-${newTransaction.id}`
        && entry.id !== `legacy-${transactionCustomer.id}-${newTransaction.id}`
      );
      if (paymentAccountId) {
        nextAccountEntries.push({
          id: `account-entry-${newTransaction.id}`,
          accountId: paymentAccountId,
          date: form.date,
          direction: transactionType === 'payin' ? 'credit' : 'debit',
          amount: transactionType === 'payin' ? amount : bankAmount,
          description: `${transactionType === 'payin' ? 'Pay-In' : 'LIC Pay-Out'} · ${transactionCustomer.name} · Policy ${form.policyNumber}`,
        });
      }
      if (discountEntry) {
        nextAccountEntries.push({
          id: `account-entry-discount-${newTransaction.id}`,
          accountId: discountEntry.accountId,
          date: discountEntry.date,
          direction: 'debit',
          amount: discountEntry.amount,
          description: `${discountEntry.source} · ${discountEntry.note}`,
        });
      }
      return {
        ...current,
        indirectEntries: discountEntry ? [discountEntry, ...nextIndirectEntries] : nextIndirectEntries,
        accountEntries: nextAccountEntries,
      };
    });
    closeTransactionModal();
    setToast(transactionType === 'payin' ? 'Pay-In saved and balance updated.' : 'LIC Pay-Out saved successfully.');
  };

  const markPolicyPaid = (customerId: string, policyNumber: string, details: { amount: number; date: string; lateFee: number; transactionId: string }) => {
    const policy = customers.find((customer) => customer.id === customerId)?.policies.find((item) => item.number === policyNumber);
    if (!policy) {
      setToast('The selected policy could not be found.');
      return;
    }
    const currentFup = policy.nextDue || policy.lpd || policy.doc;
    const updatedFup = advancePolicyDueDate(currentFup, policy.mode);
    const transaction: Transaction = {
      id: `tx-${Date.now()}`,
      type: 'payout',
      amount: details.amount + details.lateFee,
      date: details.date,
      remarks: 'Customer Self Paid',
      description: 'Customer Self Paid',
      paymentMethod: 'Customer Self Paid',
      policyNumber,
      transactionId: details.transactionId || 'Customer Self Paid',
      receiptType: 'Renewal Premium',
      installments: 1,
      premiumAmount: details.amount,
      lateFee: details.lateFee,
      extraCharges: 0,
      dueFrom: currentFup,
      dueTo: currentFup,
      updatedFup,
      category: 'customer-self-paid',
      createdAt: new Date().toISOString(),
    };
    setCustomers((current) => current.map((customer) => {
      if (!customer.policies.some((item) => item.number === policyNumber)) return customer;
      return {
        ...customer,
        policies: customer.policies.map((item) => item.number === policyNumber ? { ...item, nextDue: updatedFup, status: 'Inforce' as const } : item),
        transactions: customer.id === customerId ? [transaction, ...customer.transactions] : customer.transactions,
      };
    }));
    setToast('Customer payment recorded, receipt is available in Manage → Receipt Printing, and FUP advanced.');
  };

 const editTransaction = (customer: Customer, transaction: Transaction, installmentEdit?: { policyNumber: string; dueDate: string; calculatedOnly: boolean }) => {
    if (!transaction.policyNumber) {
      setEditingOtherTransaction({ customer, transaction });
      return;
    }
    setEditingTransactionId(installmentEdit?.calculatedOnly ? null : transaction.id);
    setEditingInstallmentReceipt(installmentEdit ?? null);
    setTransactionType(transaction.type);
    setHomeLedgerMode(transaction.ledgerScope ?? 'policy');
    setSelectedTransactionCustomerId(customer.id);
    setTransactionQuery('');
    const paymentMethod = payoutMethodOption(transaction.paymentMethod);
    const paymentAccountId = manageData.accounts.some((account) => account.id === transaction.paymentAccountId)
      ? transaction.paymentAccountId!
      : matchingPaymentAccounts(paymentMethod, manageData.accounts)[0]?.id ?? (paymentMethod === 'Cash' ? 'cash' : '');
    const installments = Math.max(1, transaction.installments || 1);
    const premiumAmountValue = transaction.premiumAmount ?? Math.max(0, (transaction.amount - (transaction.lateFee ?? 0) - (transaction.extraCharges ?? 0)) / installments);
    const savedBankEntry = manageData.accountEntries.find((entry) => entry.id === `account-entry-${transaction.id}`);
    const wasRoundedOff = transaction.type === 'payout'
      && !!savedBankEntry
      && Math.abs(savedBankEntry.amount - transaction.amount) > 0.001;
    const restoredLateFee = wasRoundedOff
      ? Math.max(0, savedBankEntry.amount - premiumAmountValue * installments - (transaction.extraCharges ?? 0))
      : (transaction.lateFee ?? 0);

    setForm({
      ...emptyForm(manageData.settings.defaultCollectingBranchCode),
      amount: formatAmountInput(String(transaction.amount)),
      date: transaction.date,
      paymentTime: paymentTimeInput(transaction.paymentDateTime || transaction.createdAt),
      remarks: transaction.description || transaction.remarks,
      policyNumber: transaction.policyNumber,
      transactionId: transaction.transactionId || '',
      collectingBranchCode: transaction.collectingBranchCode || manageData.settings.defaultCollectingBranchCode,
      receiptType: transaction.receiptType || 'Renewal Premium',
      paymentMethod,
      paymentAccountId,
      referenceNote: transaction.referenceNote || '',
      isSelfPaid: transaction.category === 'customer-self-paid' ? 'true' : 'false',
      installments: String(installments),
      premiumAmount: formatAmountInput(String(premiumAmountValue)),
      lateFee: formatAmountInput(String(restoredLateFee)),
      extraCharges: formatAmountInput(String(transaction.extraCharges ?? 0)),
      roundOffCharges: wasRoundedOff ? 'true' : 'false',
      discountAmount: formatAmountInput(String(transaction.discountAmount ?? 0)),
      discountWaived: transaction.discountAmount ? 'true' : 'false',
      dueFrom: transaction.dueFrom || '',
      dueTo: transaction.dueTo || '',
    });
    setReceiptAttachment(transaction.receiptAttachment ?? null);
  };

  const editPaidInstallment = (customer: Customer, policy: Policy, installment: PaidInstallmentEdit) => {
    editTransaction(customer, installment.receipt, {
      policyNumber: policy.number,
      dueDate: installment.dueDate,
      calculatedOnly: !installment.transaction,
    });
  };

  const saveFamilyOtherTransaction = (customerId: string, type: TransactionType, input: FamilyOtherTransactionInput) => {
    const account = input.paymentMethod === 'Cash'
      ? manageData.accounts.find((item) => item.id === 'cash')
      : matchingPaymentAccounts(input.paymentMethod, manageData.accounts).find((item) => item.id === input.paymentAccountId);
    if (!account) {
      setToast(input.paymentMethod === 'Cash' ? 'The Cash account is unavailable.' : 'Select a matching account before saving.');
      return false;
    }
    const currentCustomer = customers.find((item) => item.id === customerId);
    if (!currentCustomer) {
      setToast('The family account could not be found.');
      return false;
    }
    const existing = input.existingId ? currentCustomer.transactions.find((transaction) => transaction.id === input.existingId) : undefined;
    const id = existing?.id ?? `tx-${Date.now()}`;
    const transaction: Transaction = {
      ...existing,
      id,
      type,
      amount: input.amount,
      date: input.date,
      remarks: `${input.paymentMethod} · ${input.description || (type === 'payin' ? 'Pay-In' : 'Pay-Out')}`,
      description: input.description.trim(),
      policyNumber: '',
      paymentMethod: input.paymentMethod,
      paymentAccountId: account.id,
      paymentAccountName: account.name,
      receiptAttachment: input.attachment,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
    };
    setCustomers((current) => current.map((customer) => customer.id !== customerId ? customer : {
      ...customer,
      transactions: existing
        ? customer.transactions.map((item) => item.id === id ? transaction : item)
        : [transaction, ...customer.transactions],
    }));
    setManageData((current) => ({
      ...current,
      accountEntries: [...current.accountEntries.filter((entry) => entry.id !== `account-entry-${id}`), {
        id: `account-entry-${id}`,
        accountId: account.id,
        date: input.date,
        direction: type === 'payin' ? 'credit' : 'debit',
        amount: input.amount,
        description: `${type === 'payin' ? 'Pay-In' : 'Pay-Out'} · ${currentCustomer.name}${input.description ? ` · ${input.description}` : ''}`,
      }],
    }));
    setToast(existing ? 'Family ledger entry updated and balances recalculated.' : 'Family ledger entry saved and balances updated.');
    return true;
  };

  const deleteTransaction = (customerId: string, transaction: Transaction) => {
    if (!window.confirm('Delete this entry permanently?')) return;
    setCustomers((current) => current.map((customer) => {
      const policies = transaction.type === 'payout'
        ? customer.policies.map((policy) => {
            if (policy.number !== transaction.policyNumber) return policy;
            const latest = current.flatMap((item) => item.transactions).filter((item) => item.id !== transaction.id && item.type === 'payout' && item.policyNumber === policy.number).sort((first, second) => second.date.localeCompare(first.date))[0];
            return { ...policy, nextDue: latest?.updatedFup || policy.lpd || policy.doc };
          })
        : customer.policies;
      if (customer.id !== customerId && policies === customer.policies) return customer;
      const transactions = customer.id === customerId ? customer.transactions.filter((item) => item.id !== transaction.id) : customer.transactions;
      return { ...customer, transactions, policies, indirectEntries: customer.id === customerId ? (customer.indirectEntries ?? []).filter((entry) => entry.linkedTransactionId !== transaction.id) : customer.indirectEntries };
    }));
    setManageData((current) => ({
      ...current,
      accountEntries: current.accountEntries.filter((entry) => entry.id !== `account-entry-${transaction.id}` && entry.id !== `legacy-${customerId}-${transaction.id}`),
      indirectEntries: current.indirectEntries.filter((entry) => entry.linkedTransactionId !== transaction.id),
    }));
    setToast('Transaction deleted and linked balances recalculated.');
  };

  const handleReceiptUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf && !file.type.startsWith('image/')) {
      setToast('Attach a PDF or image receipt.');
      input.value = '';
      return;
    }
    if (isPdf && file.size > 2 * 1024 * 1024) {
      setToast('Receipt attachments must be 2 MB or smaller to fit local storage.');
      input.value = '';
      return;
    }
    try {
      let attachmentFile: Blob = file;
      let mimeType = isPdf ? 'application/pdf' : file.type;
      if (!isPdf && file.size > 1 * 1024 * 1024) {
        const image = await createImageBitmap(file);
        try {
          const canvas = document.createElement('canvas');
          canvas.width = Math.min(image.width, 1600);
          canvas.height = Math.max(1, Math.round(image.height * canvas.width / image.width));
          const context = canvas.getContext('2d');
          if (!context) throw new Error('The selected image could not be prepared.');
          context.drawImage(image, 0, 0, canvas.width, canvas.height);

          let compressed: Blob | null = null;
          for (let quality = 0.8; quality >= 0.45; quality = Math.max(0.45, Number((quality - 0.1).toFixed(2)))) {
            compressed = await new Promise<Blob>((resolve, reject) => {
              canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('The selected image could not be compressed.')), 'image/jpeg', quality);
            });
            if (compressed.size < 1 * 1024 * 1024 || quality === 0.45) break;
          }
          if (!compressed || compressed.size >= 1 * 1024 * 1024) {
            setToast('The image could not be compressed below 1 MB. Choose a smaller image.');
            return;
          }
          attachmentFile = compressed;
          mimeType = 'image/jpeg';
        } finally {
          image.close();
        }
      }
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('The selected attachment could not be read.'));
        reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('The selected attachment has no readable content.'));
        reader.readAsDataURL(attachmentFile);
      });
      setReceiptAttachment({ customName: file.name.replace(/\.[^.]+$/, '') || 'Receipt', mimeType, dataUrl });
    } catch (error) {
      console.error('Unable to read receipt attachment.', error);
      setToast('Unable to read the selected receipt attachment.');
    } finally {
      input.value = '';
    }
  };

  const handleLoginSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const validIdentifier = canonicalLoginIdentifier(loginIdentifier);
    if (!validIdentifier || !/^\d{4}$/.test(loginPin) || loginPin !== '3129') {
      setLoginError('Invalid Mobile/Email/Agency Code or 4-digit PIN');
      return;
    }

    setLoginIdentifier(validIdentifier);
    setLoginPin('');
    setLoginError('');
    try {
      localStorage.setItem(LOGIN_IDENTIFIER_KEY, validIdentifier);
      localStorage.setItem(DAILY_LOGIN_DATE_KEY, toLocalDateString(new Date()));
    } catch (error) {
      console.error('Unable to save the login session locally.', error);
      setToast('Logged in, but this browser could not save the daily session.');
    }
    setIsAuthenticated(true);
  };

  if (isSplashVisible) return <SplashScreen />;
  if (!isAuthenticated) return <LoginScreen identifier={loginIdentifier} onIdentifierChange={(value) => { setLoginIdentifier(value); setLoginError(''); }} pin={loginPin} onPinChange={(value) => { setLoginPin(value.replace(/\D/g, '').slice(0, 4)); setLoginError(''); }} showPin={isPinVisible} onTogglePin={() => setIsPinVisible((visible) => !visible)} error={loginError} onSubmit={handleLoginSubmit} />;

  const pageTitle = subPage?.title ?? (activeTab === 'home' ? homeView === 'due-list' ? 'Due List' : homeView === 'transactions' ? 'Transaction History' : 'DG Insurance Policy Manage Data' : activeTab === 'policies' ? 'Family Accounts' : activeTab === 'list' ? 'Master Policy List' : 'Manage');
  const handlePageChange = (title: string | null, onBack?: () => void) => setSubPage(title ? { title, onBack: onBack ?? (() => setSubPage(null)) } : null);
  const openCustomerProfile = (customerId: string) => { setProfileCustomerId(customerId); setHomeView('dashboard'); setSubPage(null); setActiveTab('home'); };

  return (
    <PaymentAccountsContext.Provider value={manageData.accounts}>
    <div className="min-h-screen bg-slate-50 text-slate-900 pb-24">
      <header className="sticky top-0 z-30 bg-[#003399] text-white shadow-md">
        <div className="relative mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6 lg:px-8">
          {subPage ? <button onClick={subPage.onBack} className="z-10 inline-flex h-10 items-center gap-1 rounded-xl px-2 text-sm font-black text-white transition hover:bg-white/15" aria-label="Back"><ArrowLeft size={21} /><span>Back</span></button> : <span className="w-16" />}
          <h1 className="absolute left-1/2 max-w-[65%] -translate-x-1/2 truncate text-center text-sm font-black tracking-tight sm:text-base">{pageTitle}</h1>
          <span className="w-16" />
        </div>
      </header>

      {updateAvailable && <button type="button" onClick={() => void applyAppUpdate()} className="sticky top-14 z-20 flex w-full items-center justify-center gap-2 border-b-2 border-[#FFD700] bg-[#0f144a] px-4 py-3 text-center text-sm font-black text-[#FFD700] shadow-md">New Update Available — Tap to Update</button>}

      <main className="mx-auto max-w-6xl px-4 py-5 sm:px-6 sm:py-8 lg:px-8">
        {activeTab === 'home' && !quickIndirect && (
          balanceDrilldown ? null : profileCustomer ? <ProfileView customer={profileCustomer} onBack={() => setProfileCustomerId(null)} /> : homeView === 'dashboard' ? <>
            <section className="mb-6">
              <div className="mb-4 flex items-end justify-between gap-4"><div><p className="mb-1 text-xs font-bold tracking-[0.18em] text-[#003399]">{getGreeting(currentDate.getHours())}</p><h2 className="text-2xl font-black tracking-tight text-slate-950 sm:text-3xl">Your Business At A Glance</h2></div><div className="hidden rounded-2xl bg-amber-50 p-3 text-amber-700 sm:block"><Activity size={22} /></div></div>
              <div className="relative"><Search className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={19} /><input value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder="Search by customer name or policy number" className="h-14 w-full rounded-2xl border border-slate-200 bg-white pl-12 pr-4 text-sm font-medium shadow-sm outline-none transition placeholder:text-slate-400 focus:border-[#003399] focus:ring-4 focus:ring-blue-100" />
                {searchQuery && <button onClick={() => setSearchQuery('')} className="absolute right-4 top-1/2 -translate-y-1/2 rounded-full p-1 text-slate-400 hover:bg-slate-100" aria-label="Clear search"><X size={17} /></button>}
                {searchQuery && <div className="absolute left-0 right-0 top-[calc(100%+8px)] z-20 overflow-hidden rounded-2xl border-2 border-[#003399] bg-white p-2 shadow-xl">{searchedResults.length ? searchedResults.map((result) => <button key={`${result.customer.id}-${result.policy?.number ?? 'customer'}`} onClick={() => { setProfileCustomerId(result.customer.id); setSearchQuery(''); }} className="flex w-full items-center justify-between gap-4 rounded-xl px-3 py-3 text-left transition hover:bg-blue-50"><span className="flex min-w-0 items-center gap-3"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-blue-50 text-[#003399]"><UserRound size={17} /></span><span className="min-w-0"><span className="block truncate text-sm font-bold text-slate-900">{result.customer.name}</span><span className="block truncate text-xs text-slate-500">{result.policy ? `${result.policy.number} · ${result.policy.plan}` : `${result.customer.policies.length} linked policies`}</span></span></span><ChevronRight size={17} className="shrink-0 text-slate-300" /></button>) : <div className="px-4 py-5 text-center text-sm text-slate-500">No customers or policies found.</div>}</div>}
              </div>
            </section>

            <section className="mb-6 overflow-hidden rounded-3xl border-2 border-[#FFD700] bg-[#003399] p-5 text-white shadow-[0_0_12px_rgba(250,204,21,0.35)] sm:p-7">
              <SmartBalancePeriodPanel filter={filter} onChange={setFilter} savedDefault={savedSmartBalanceDefault} onSaveDefault={saveSmartBalanceDefault} />
              <button type="button" onClick={() => setBalanceDrilldown('opening-balances')} className="mb-5 text-left text-xs font-bold text-yellow-200 underline decoration-yellow-200/60 underline-offset-4 hover:text-white">Opening Balance: {totalOpeningBalance < 0 ? '−' : ''}{formatCurrency(Math.abs(totalOpeningBalance))}</button>
              <div className="grid grid-cols-2 gap-3">
                <Metric label="Total Pay-In" value={formatCurrency(totals.payin)} icon={<ArrowDownToLine size={18} />} color="text-emerald-300" onClick={() => setBalanceDrilldown('payin')} />
                <Metric label="Total Pay-Out" value={formatCurrency(totals.payout)} icon={<ArrowUpFromLine size={18} />} color="text-amber-300" onClick={() => setBalanceDrilldown('payout')} />
                <button type="button" onClick={() => setBalanceDrilldown('statement')} aria-label="View net balance statement" className="col-span-2 rounded-2xl border-2 border-[#FFD700] bg-white/10 p-4 text-left shadow-[0_0_12px_rgba(250,204,21,0.35)] ring-1 ring-white/10 transition hover:bg-white/15 focus:outline-none focus:ring-4 focus:ring-yellow-200/50">
                  <div className="mb-3 flex items-center justify-between"><span className="text-xs font-semibold text-blue-100">Net balance</span><CircleDollarSign size={18} className={netBalance >= 0 ? 'text-emerald-300' : 'text-red-300'} /></div>
                  <p className={`text-xl font-black ${netBalance >= 0 ? 'text-emerald-300' : 'text-red-300'}`}>{netBalance < 0 ? '-' : ''}{formatCurrency(Math.abs(netBalance))}</p>
                  <p className="mt-1 text-[11px] text-blue-100">{netBalance >= 0 ? 'Available with advisor' : 'Customer amount due'}</p>
                </button>
              </div>
            </section>

            <section className="mb-7 rounded-3xl border-2 border-[#003399] bg-white p-4 shadow-sm sm:p-5">
              <div className="mb-3"><p className="text-xs font-black uppercase tracking-[0.16em] text-[#003399]">Pay In / Pay Out</p></div>
              <select value={homeLedgerMode} onChange={(event) => setHomeLedgerMode(event.target.value as 'policy' | 'family')} className="h-12 w-full rounded-xl border-2 border-[#003399] bg-white px-3 text-sm font-bold text-slate-900 outline-none focus:ring-4 focus:ring-blue-100">
                <option value="policy">By Policy</option>
                <option value="family">By Family Account</option>
              </select>
              <div className="mt-3 grid grid-cols-2 gap-3">
                <button type="button" onClick={() => openTransaction('payin')} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border-2 border-emerald-600 bg-emerald-50 px-3 text-sm font-black text-emerald-700"><ArrowDownToLine size={18} />Pay In</button>
                <button type="button" onClick={() => openTransaction('payout')} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border-2 border-[#FFD700] bg-[#003399] px-3 text-sm font-black text-white"><ArrowUpFromLine size={18} />Pay Out</button>
              </div>
            </section>

            {/* ਨਵਾਂ ਕਾਰਡ: Indirect Income & Indirect Expenses */}
            <section className="mb-7 rounded-3xl border-2 border-[#003399] bg-white p-4 shadow-sm sm:p-5">
              <div className="mb-3">
                <p className="text-xs font-black uppercase tracking-[0.16em] text-[#003399]">Indirect Income / Expenses</p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openQuickIndirect('income', false)}
                    className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border-2 border-emerald-600 bg-emerald-50 px-3 text-xs font-black text-emerald-700 sm:text-sm"
                  >
                    Indirect Income
                  </button>
                  <button
                    type="button"
                    onClick={() => openQuickIndirect('income', true)}
                    className="text-[11px] font-black text-[#003399] underline decoration-dotted underline-offset-2 hover:text-[#1E3A8A]"
                  >
                    View Statement
                  </button>
                </div>

                <div className="flex flex-col items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openQuickIndirect('expense', false)}
                    className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border-2 border-red-500 bg-red-50 px-3 text-xs font-black text-red-700 sm:text-sm"
                  >
                    Indirect Expenses
                  </button>
                  <button
                    type="button"
                    onClick={() => openQuickIndirect('expense', true)}
                    className="text-[11px] font-black text-[#003399] underline decoration-dotted underline-offset-2 hover:text-[#1E3A8A]"
                  >
                    View Statement
                  </button>
                </div>
              </div>
            </section>

           <section className="grid gap-4 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setHomeView('due-list')}
                className="rounded-2xl border-2 border-[#003399] bg-white p-4 text-left shadow-sm transition hover:bg-blue-50"
              >
                <h3 className="text-sm font-black text-slate-900">Upcoming Due List</h3>
                <p className="mt-0.5 text-[11px] font-bold text-[#003399]/80">
                  {duePeriod.from === duePeriod.to
                    ? formatDate(duePeriod.from)
                    : `${formatDate(duePeriod.from)} – ${formatDate(duePeriod.to)}`}
                </p>
                <p className="mt-2 text-lg font-black text-[#003399]">
                  {filteredDuePolicies.length} {filteredDuePolicies.length === 1 ? 'Policy Due' : 'Policies Due'}
                </p>
                <p className="mt-1 text-sm font-bold text-slate-700">{formatCurrency(filteredDuePremium)}</p>
              </button>

              <div className="rounded-2xl border-2 border-[#FFD700] bg-white p-4 text-left shadow-sm transition hover:bg-amber-50">
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setHomeView('transactions')}
                    className="min-w-0 flex-1 text-left"
                  >
                    <h3 className="text-sm font-black text-slate-900">Recent Transactions</h3>
                    <p className="mt-0.5 text-[11px] font-bold text-amber-700">
                      {txPeriod.from === txPeriod.to
                        ? formatDate(txPeriod.from)
                        : `${formatDate(txPeriod.from)} – ${formatDate(txPeriod.to)}`}
                    </p>
                  </button>
                  <div className="flex shrink-0 overflow-hidden rounded-lg border border-amber-300 bg-amber-50 text-[10px] font-black">
                    {([['all', 'All'], ['payin', 'In'], ['payout', 'Out']] as const).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setTxTypeFilter(key)}
                        className={`px-2 py-1 transition ${
                          txTypeFilter === key
                            ? 'bg-[#003399] text-white'
                            : 'text-slate-700 hover:bg-amber-100'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setHomeView('transactions')}
                  className="mt-2 block w-full text-left"
                >
                  <p className="text-lg font-black text-[#003399]">
                    {filteredHomeTransactions.length} {filteredHomeTransactions.length === 1 ? 'Transaction' : 'Transactions'}
                  </p>
                  <p className="mt-1 text-sm font-bold text-slate-700">{formatCurrency(filteredHomeTxTotal)}</p>
                </button>
              </div>
            </section>
          </> : homeView === 'due-list' ? <DueListView customers={customers} today={localToday} period={duePeriod} onPeriodChange={setDuePeriod} onBack={() => setHomeView('dashboard')} onMarkPaid={markPolicyPaid} /> : <TransactionHistoryView transactions={allTransactions} customers={customers} period={txPeriod} onPeriodChange={setTxPeriod} typeFilter={txTypeFilter} onTypeFilterChange={setTxTypeFilter} onBack={() => setHomeView('dashboard')} receiptSettings={manageData.settings} onEdit={editTransaction} onDelete={deleteTransaction} />
        )}
        {activeTab === 'home' && quickIndirect && (
          <div className="pb-4">
            <IndirectEntriesPage
              type={quickIndirect.type}
              customers={customers}
              data={manageData}
              onCustomersChange={setCustomers}
              onDataChange={setManageData}
              onToast={setToast}
              onPageChange={handlePageChange}
              onExitToManage={closeQuickIndirect}
              initialShowStatement={quickIndirect.showStatement}
              hideStatementCard={!quickIndirect.showStatement}
            />
          </div>
        )}
        {activeTab === 'home' && balanceDrilldown && <SmartBalanceDrilldown
          view={balanceDrilldown}
          customers={customers}
          transactions={allTransactions}
          filter={filter}
          onFilterChange={setFilter}
          onClose={() => setBalanceDrilldown(null)}
          onEdit={(customer, transaction) => { setBalanceDrilldown(null); editTransaction(customer, transaction); }}
          onDelete={deleteTransaction}
        />}
        {activeTab === 'policies' && <div className={ledgerCustomer ? 'hidden' : ''}><FamilyAccountsView customers={customers} onUpdate={(updater) => setCustomers(updater)} manageData={manageData} onManageDataUpdate={setManageData} onToast={setToast} onOpenCustomer={openCustomerProfile} onStartTransaction={openTransaction} onEditPaidInstallment={editPaidInstallment} onOpenLedger={(customerId) => {
          const familyPage = subPage;
          ledgerReturnPageRef.current = familyPage;
          setProfileCustomerId(null);
          setLedgerCustomerId(customerId);
          setSubPage({ title: 'Account Ledger Statement', onBack: () => { setLedgerCustomerId(null); setSubPage(familyPage); } });
        }} onPageChange={handlePageChange} /></div>}
       {activeTab === 'policies' && ledgerCustomer && <FamilyLedgerPage customer={ledgerCustomer} allCustomers={customers} onBack={() => { setLedgerCustomerId(null); setSubPage(ledgerReturnPageRef.current); }} onStartTransaction={openTransaction} receiptSettings={manageData.settings} accounts={manageData.accounts} onEdit={editTransaction} onDelete={deleteTransaction} onSaveOther={saveFamilyOtherTransaction} />}
        {activeTab === 'list' && <PolicyListView customers={customers} onUpdate={(updater) => setCustomers(updater)} manageData={manageData} onManageDataUpdate={setManageData} onToast={setToast} onOpenCustomer={openCustomerProfile} onStartTransaction={openTransaction} onEditPaidInstallment={editPaidInstallment} onOpenLedger={() => {}} onPageChange={handlePageChange} />}
        {activeTab === 'manage' && <ManageTab customers={customers} onCustomersChange={setCustomers} data={manageData} onDataChange={setManageData} onToast={setToast} onPageChange={handlePageChange} onLogout={logoutApp} cloudSyncStatus={cloudSyncStatus} onForceCloudSync={forceCloudSync} onEditPaidInstallment={editPaidInstallment} />}
      </main>

      <BottomNav activeTab={activeTab} onChange={(tab) => { setActiveTab(tab); setSubPage(null); setProfileCustomerId(null); setLedgerCustomerId(null); if (tab === 'home') setHomeView('dashboard'); }} />
      {transactionType === 'payout' && <PayoutTransactionModal isEditing={Boolean(editingTransactionId || editingInstallmentReceipt)} homeLedgerMode={homeLedgerMode} query={transactionQuery} setQuery={setTransactionQuery} results={transactionResults} customer={transactionCustomer} form={form} updateForm={updateForm} onSelect={chooseTransactionResult} onClose={closeTransactionModal} onSave={saveTransaction} accounts={manageData.accounts} attachment={receiptAttachment} onUpload={handleReceiptUpload} onAttachmentNameChange={(customName) => setReceiptAttachment((current) => current ? { ...current, customName } : current)} onRemoveAttachment={() => setReceiptAttachment(null)} onPaymentMethodChange={updatePaymentMethod} onPolicyChange={changeSelectedPolicy} onDueFromMonthChange={updateDueFromMonth} onDueToMonthChange={updateDueToMonth} defaultBranchCode={manageData.settings.defaultCollectingBranchCode} />}
      {transactionType === 'payin' && <TransactionModal homeLedgerMode={homeLedgerMode} type="payin" query={transactionQuery} setQuery={setTransactionQuery} results={transactionResults} customer={transactionCustomer} form={form} updateForm={updateForm} onSelect={chooseTransactionResult} onClose={closeTransactionModal} onSave={saveTransaction} fileName="" onUpload={handleReceiptUpload} extracted={null} checkedFields={{ transactionId: false, date: false, premiumAmount: false, lateFee: false, taxGst: false, installments: false }} onToggleField={() => undefined} defaultBranchCode={manageData.settings.defaultCollectingBranchCode} accounts={manageData.accounts} onPaymentMethodChange={updatePaymentMethod} attachment={receiptAttachment} onAttachmentNameChange={(customName) => setReceiptAttachment((current) => current ? { ...current, customName } : current)} onRemoveAttachment={() => setReceiptAttachment(null)} />}
      {editingOtherTransaction && <FamilyOtherTransactionModal customer={editingOtherTransaction.customer} type={editingOtherTransaction.transaction.type} accounts={manageData.accounts} transaction={editingOtherTransaction.transaction} onClose={() => setEditingOtherTransaction(null)} onSave={(input) => { if (saveFamilyOtherTransaction(editingOtherTransaction.customer.id, editingOtherTransaction.transaction.type, { ...input, existingId: editingOtherTransaction.transaction.id })) setEditingOtherTransaction(null); }} />}
      {toast && <div className="fixed bottom-24 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full bg-slate-950 px-4 py-3 text-sm font-bold text-white shadow-2xl sm:bottom-8"><CheckCircle2 size={17} className="text-emerald-400" />{toast}</div>}
    </div>
    </PaymentAccountsContext.Provider>
  );
}

type DateFilterState = { financialYear: string; from: string; to: string };
type JoinedTransaction = Transaction & { customer: Customer };

function currentDateFilter(): DateFilterState {
  const month = toLocalDateString(new Date()).slice(0, 7);
  return { financialYear: 'current-month', ...getMonthRange(month) };
}

function getFinancialYears(date: Date) {
  const currentStart = date.getMonth() >= 3 ? date.getFullYear() : date.getFullYear() - 1;
  const lastStart = Math.max(2022, currentStart + 1);
  return Array.from({ length: lastStart - 2022 + 1 }, (_, index) => {
    const start = 2022 + index;
    return { value: String(start), label: `FY ${start}-${String(start + 1).slice(-2)}` };
  });
}

function DateRangeFilter({ value, onChange }: { value: DateFilterState; onChange: (value: DateFilterState) => void }) {
  const financialYears = getFinancialYears(new Date());
  return <div className="mb-5 space-y-3 rounded-2xl border-2 border-[#003399] bg-white p-4">
    <label className="block text-xs font-bold text-slate-500">Financial Year (FY)<select value={value.financialYear} onChange={(event) => { const financialYear = event.target.value; if (financialYear === 'current-month') { const month = toLocalDateString(new Date()).slice(0, 7); onChange({ financialYear, ...getMonthRange(month) }); } else if (financialYear === 'custom') onChange({ ...value, financialYear }); else { const start = Number(financialYear); onChange({ financialYear, from: `${start}-04-01`, to: `${start + 1}-03-31` }); } }} className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold outline-none focus:border-[#003399]"><option value="current-month">Current Month</option><option value="custom">Custom Range</option>{financialYears.map((year) => <option key={year.value} value={year.value}>{year.label}</option>)}</select></label>
    <div className="grid grid-cols-2 gap-3">
      <label className="text-xs font-bold text-slate-500">From Date<input type="date" value={value.from} onChange={(event) => onChange({ ...value, financialYear: 'custom', from: event.target.value })} className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold outline-none focus:border-[#003399]" /></label>
      <label className="text-xs font-bold text-slate-500">To Date<input type="date" value={value.to} onChange={(event) => onChange({ ...value, financialYear: 'custom', to: event.target.value })} className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold outline-none focus:border-[#003399]" /></label>
    </div>
  </div>;
}

function DueListView({ customers, today, period, onPeriodChange, onBack, onMarkPaid }: { customers: Customer[]; today: string; period: DateFilterState; onPeriodChange: (value: DateFilterState) => void; onBack: () => void; onMarkPaid: (customerId: string, policyNumber: string, details: { amount: number; date: string; lateFee: number; transactionId: string }) => void }) {
  const [selectedPolicy, setSelectedPolicy] = useState<{ customer: Customer; policy: Policy } | null>(null);
  const [paidAmount, setPaidAmount] = useState('');
  const [paymentDate, setPaymentDate] = useState(toLocalDateString(new Date()));
  const [lateFee, setLateFee] = useState('0.00');
  const [transactionMode, setTransactionMode] = useState('Customer Self Paid');
  const [paymentError, setPaymentError] = useState('');
  const policies = useMemo(() => customers.flatMap((customer) => customer.policies.map((policy) => ({
    customer,
    policy,
    dueDate: policy.nextDue || policy.lpd || policy.doc,
  }))).filter(({ dueDate }) => dueDate >= period.from && dueDate <= period.to).sort((first, second) => first.dueDate.localeCompare(second.dueDate)), [customers, period.from, period.to]);
  const dueTotal = policies.reduce((sum, { policy }) => sum + policy.premium, 0);

  return <section>
    <button onClick={onBack} className="mb-5 inline-flex items-center gap-2 text-sm font-black text-[#003399] hover:underline"><ArrowLeft size={17} />Back to Home</button>
    <div className="mb-5 flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-xl bg-amber-100 text-[#003399]"><CalendarDays size={21} /></span><div><h2 className="text-2xl font-black text-slate-950">Due List</h2><p className="mt-1 text-sm text-slate-500">Upcoming and overdue policy installments</p></div></div>
    <DateRangeFilter value={period} onChange={onPeriodChange} />
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#003399] px-4 py-3 text-white"><span className="text-sm font-bold">{policies.length} {policies.length === 1 ? 'Policy' : 'Policies'} Due</span><span className="text-sm font-black">{formatCurrency(dueTotal)}</span></div>
    <div className="space-y-3">
      {policies.map(({ customer, policy, dueDate }) => {
        const lapsedAfter = addMonthsPreservingDay(dueDate, 6);
        const isLapsed = policy.status === 'Lapsed' || (/^\d{4}-\d{2}-\d{2}$/.test(dueDate) && today > lapsedAfter);
        return <article key={`${customer.id}-${policy.number}`} className="rounded-2xl border-2 border-[#003399] bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2"><h3 className="font-mono text-sm font-black text-[#003399]">{policy.number}</h3><span className={`rounded-full px-2.5 py-1 text-[10px] font-black ${isLapsed ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-700'}`}>{isLapsed ? 'Lapsed' : 'Inforce'}</span></div>
              <p className="mt-1 text-sm font-bold text-slate-900">{policy.holderName || customer.name}</p>
            </div>
            <button type="button" onClick={() => { setSelectedPolicy({ customer, policy }); setPaidAmount(formatAmountInput(String(policy.premium))); setPaymentDate(toLocalDateString(new Date())); setLateFee('0.00'); setTransactionMode('Customer Self Paid'); setPaymentError(''); }} className="inline-flex items-center gap-2 rounded-xl border-2 border-[#003399] bg-white px-3 py-2 text-xs font-black text-[#003399]"><Pencil size={14} />Edit</button>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-100 pt-3 text-xs sm:grid-cols-4">
            <div><p className="text-slate-400">Payment Mode</p><p className="mt-1 font-black text-slate-800">{paymentModeCode[policy.mode] || policy.mode || '—'}</p></div>
            <div><p className="text-slate-400">Installment Premium</p><p className="mt-1 font-black text-slate-800">{formatCurrency(policy.premium)}</p></div>
            <div className="col-span-2 sm:col-span-1"><p className="text-slate-400">FUP Due Date</p><p className="mt-1 font-black text-slate-800">{formatDate(dueDate)}</p></div>
          </div>
        </article>;
      })}
      {!policies.length && <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-10 text-center text-sm font-semibold text-slate-500">No policies are due in this date range.</div>}
    </div>
    {selectedPolicy && <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/60 p-4"><form onSubmit={(event) => {
      event.preventDefault();
      const amount = Number(paidAmount.replace(/,/g, ''));
      const fee = Number(lateFee.replace(/,/g, ''));
      if (!Number.isFinite(amount) || amount <= 0 || !Number.isFinite(fee) || fee < 0 || !paymentDate) {
        setPaymentError('Enter a positive amount, valid date, and non-negative late fee.');
        return;
      }
      onMarkPaid(selectedPolicy.customer.id, selectedPolicy.policy.number, { amount, date: paymentDate, lateFee: fee, transactionId: transactionMode.trim() || 'Customer Self Paid' });
      setSelectedPolicy(null);
    }} className="w-full max-w-lg space-y-4 rounded-2xl border-2 border-[#FFD700] bg-white p-5 shadow-2xl">
      <div className="flex items-start justify-between gap-3"><div><p className="text-[10px] font-black uppercase tracking-wider text-[#003399]">{selectedPolicy.customer.name}</p><h3 className="text-lg font-black">Record Customer Payment</h3></div><button type="button" onClick={() => setSelectedPolicy(null)} className="rounded-lg px-3 py-1 text-sm font-bold text-slate-500">Close</button></div>
      <label className="block text-xs font-bold text-slate-600">Amount Paid<input required type="text" inputMode="decimal" value={paidAmount} onChange={(event) => setPaidAmount(event.target.value)} onBlur={(event) => setPaidAmount(formatAmountInput(event.currentTarget.value))} className="field mt-2" /></label>
      <label className="block text-xs font-bold text-slate-600">Date<input required type="date" value={paymentDate} onChange={(event) => setPaymentDate(event.target.value)} className="field mt-2" /></label>
      <label className="block text-xs font-bold text-slate-600">Late Fee / Extra Charges<input required type="text" inputMode="decimal" value={lateFee} onChange={(event) => setLateFee(event.target.value)} onBlur={(event) => setLateFee(formatAmountInput(event.currentTarget.value))} className="field mt-2" /></label>
      <label className="block text-xs font-bold text-slate-600">Transaction Mode / ID<input required value={transactionMode} onChange={(event) => setTransactionMode(event.target.value)} className="field mt-2" /></label>
      {paymentError && <p role="alert" className="text-xs font-bold text-red-600">{paymentError}</p>}
      <button type="submit" className="h-11 w-full rounded-xl bg-[#003399] text-sm font-black text-white">Save Payment</button>
    </form></div>}
  </section>;
}

function TransactionHistoryView({ transactions, customers, period, onPeriodChange, typeFilter, onTypeFilterChange, onBack, receiptSettings, onEdit, onDelete }: { transactions: JoinedTransaction[]; customers: Customer[]; period: DateFilterState; onPeriodChange: (value: DateFilterState) => void; typeFilter: 'all' | 'payin' | 'payout'; onTypeFilterChange: (value: 'all' | 'payin' | 'payout') => void; onBack: () => void; receiptSettings: ManageData['settings']; onEdit: (customer: Customer, transaction: Transaction) => void; onDelete: (customerId: string, transaction: Transaction) => void }) {
  const [receiptSelection, setReceiptSelection] = useState<{ customer: Customer; transaction: Transaction } | null>(null);
  const filteredTransactions = useMemo(
    () =>
      transactions
        .filter(({ date, category, type }) => category !== 'customer-self-paid' && date >= period.from && date <= period.to && (typeFilter === 'all' || type === typeFilter))
        .sort((first, second) => second.date.localeCompare(first.date) || (second.createdAt || '').localeCompare(first.createdAt || '')),
    [transactions, period.from, period.to, typeFilter],
  );
  const total = filteredTransactions.filter((transaction) => transaction.category !== 'customer-self-paid').reduce((sum, transaction) => sum + transaction.amount, 0);
  const receiptPolicy = receiptSelection
    ? customers.find((customer) => customer.id === receiptSelection.customer.id)?.policies.find((policy) => policy.number === receiptSelection.transaction.policyNumber) ?? {
      number: receiptSelection.transaction.policyNumber,
      plan: 'LIC Policy',
      mode: '',
      doc: '',
      premium: receiptSelection.transaction.premiumAmount ?? 0,
      nextDue: '',
    }
    : null;

  return <section>
    <button onClick={onBack} className="mb-5 inline-flex items-center gap-2 text-sm font-black text-[#003399] hover:underline"><ArrowLeft size={17} />Back to Home</button>
    <div className="mb-5 flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-xl bg-amber-100 text-[#003399]"><Clock3 size={21} /></span><div><h2 className="text-2xl font-black text-slate-950">Transaction History</h2><p className="mt-1 text-sm text-slate-500">Pay-In and Pay-Out activity</p></div></div>
    <DateRangeFilter value={period} onChange={onPeriodChange} />
    <div className="mb-4 flex gap-2">
      {([['all', 'All'], ['payin', 'Pay-In'], ['payout', 'Pay-Out']] as const).map(([key, label]) => (
        <button
          key={key}
          type="button"
          onClick={() => onTypeFilterChange(key)}
          className={`flex-1 rounded-xl border-2 py-2 text-xs font-black transition ${
            typeFilter === key
              ? 'border-[#FFD700] bg-[#003399] text-white'
              : 'border-[#003399] bg-white text-[#003399] hover:bg-blue-50'
          }`}
        >
          {label}
        </button>
      ))}
    </div>
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#003399] px-4 py-3 text-white"><span className="text-sm font-bold">{filteredTransactions.length} {filteredTransactions.length === 1 ? 'Transaction' : 'Transactions'}</span><span className="text-sm font-black">{formatCurrency(total)}</span></div>
    <div className="divide-y divide-slate-100 rounded-2xl border-2 border-[#003399] bg-white px-4">
      {filteredTransactions.map((transaction) => <article key={`${transaction.customer.id}-${transaction.id}`} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span className={`mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl ${transaction.type === 'payin' ? 'bg-emerald-50 text-emerald-700' : 'bg-blue-50 text-[#003399]'}`}>{transaction.type === 'payin' ? <ArrowDownToLine size={17} /> : <ArrowUpFromLine size={17} />}</span>
          <div className="min-w-0"><p className="truncate text-sm font-black text-slate-900">{transaction.customer.name}</p><p className="mt-1 text-xs text-slate-500">{formatDate(transaction.date)} · Policy {transaction.policyNumber}</p><p className="mt-1 text-xs text-slate-600">{transaction.remarks}</p>{transaction.transactionId && <p className="mt-1 text-xs font-semibold text-slate-500">Transaction ID: {transaction.transactionId}</p>}</div>
        </div>
        <div className="flex shrink-0 items-center justify-between gap-3 sm:justify-end">
          <p className={`text-sm font-black ${transaction.type === 'payin' ? 'text-emerald-700' : 'text-[#003399]'}`}>{transaction.type === 'payin' ? '+' : '−'}{formatCurrency(transaction.amount)}</p>
          <div className="flex items-center gap-1">
            {!transaction.category && <><button type="button" onClick={() => onEdit(transaction.customer, transaction)} aria-label="Edit transaction" title="Edit" className="rounded-lg p-2 text-[#003399] hover:bg-blue-50"><Pencil size={15} /></button><button type="button" onClick={() => onDelete(transaction.customer.id, transaction)} aria-label="Delete transaction" title="Delete" className="rounded-lg p-2 text-red-600 hover:bg-red-50"><Trash2 size={15} /></button></>}
            {transaction.type === 'payout' && Boolean(transaction.policyNumber) && !transaction.category && <button onClick={() => setReceiptSelection({ customer: transaction.customer, transaction })} className="inline-flex items-center gap-1.5 rounded-lg border-2 border-[#FFD700] bg-[#003399] px-3 py-2 text-xs font-black text-white transition hover:bg-[#1E3A8A]">View Receipt</button>}
          </div>
        </div>
      </article>)}
      {!filteredTransactions.length && <div className="py-10 text-center text-sm font-semibold text-slate-500">No transactions in this date range.</div>}
    </div>
    {receiptSelection && receiptPolicy && <LICReceiptModal customers={customers} customer={customers.find((customer) => customer.id === receiptSelection.customer.id) ?? receiptSelection.customer} policy={receiptPolicy} transaction={receiptSelection.transaction} onClose={() => setReceiptSelection(null)} settings={receiptSettings} />}
  </section>;
}

type FamilyLedgerRecord =
  | { kind: 'transaction'; id: string; date: string; createdAt?: string; amount: number; direction: 'credit' | 'debit'; transaction: Transaction }
  | { kind: 'indirect'; id: string; date: string; createdAt?: string; amount: number; direction: 'credit' | 'debit'; entry: IndirectEntry };

function FamilyLedgerPage({ customer, allCustomers, onBack, onStartTransaction, receiptSettings, accounts, onEdit, onDelete, onSaveOther }: { customer: Customer; allCustomers: Customer[]; onBack: () => void; onStartTransaction: (type: TransactionType, customerId?: string, policyNumber?: string) => void; receiptSettings: ManageData['settings']; accounts: FinancialAccount[]; onEdit: (customer: Customer, transaction: Transaction) => void; onDelete: (customerId: string, transaction: Transaction) => void; onSaveOther: (customerId: string, type: TransactionType, input: FamilyOtherTransactionInput) => boolean }) {
  const [period, setPeriod] = useState<'all' | 'this-month' | 'last-month' | 'financial-year' | 'custom'>('all');
  const [financialYear, setFinancialYear] = useState('2026-27');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [receiptTransaction, setReceiptTransaction] = useState<Transaction | null>(null);
  const [entryType, setEntryType] = useState<'policy' | 'other'>('policy');
  const [otherType, setOtherType] = useState<TransactionType | null>(null);
  const [editingOther, setEditingOther] = useState<Transaction | null>(null);
  const sorted = useMemo(() => {
    const linkedPolicyNumbers = new Set(customer.policies.map((p) => p.number));
    const seenTxIds = new Set<string>();

    const allRelevantTransactions: Transaction[] = [];
    // 1. ਇਸ ਫੈਮਿਲੀ ਅਕਾਊਂਟ ਦੀਆਂ ਆਪਣੀਆਂ ਸਾਰੀਆਂ ਟਰਾਂਜੈਕਸ਼ਨਾਂ (Self-Paid ਛੱਡ ਕੇ)
    for (const tx of customer.transactions) {
      if (tx.category === 'customer-self-paid') continue;
      seenTxIds.add(tx.id);
      allRelevantTransactions.push(tx);
    }
    // 2. ਇਸ ਫੈਮਿਲੀ ਨਾਲ ਲਿੰਕਡ ਪਾਲਿਸੀਆਂ ਦੀਆਂ ਟਰਾਂਜੈਕਸ਼ਨਾਂ (ਜੇ ਕਿਤੇ ਹੋਰ ਸੇਵ ਹੋਈਆਂ ਹੋਣ)
    if (linkedPolicyNumbers.size > 0) {
      for (const other of allCustomers) {
        if (other.id === customer.id) continue;
        for (const tx of other.transactions) {
          if (tx.category === 'customer-self-paid') continue;
          if (tx.policyNumber && linkedPolicyNumbers.has(tx.policyNumber) && !seenTxIds.has(tx.id)) {
            seenTxIds.add(tx.id);
            allRelevantTransactions.push(tx);
          }
        }
      }
    }

    const records: FamilyLedgerRecord[] = [
      ...allRelevantTransactions.map((transaction) => ({
        kind: 'transaction' as const,
        id: transaction.id,
        date: transaction.date,
        createdAt: transaction.createdAt,
        amount: transaction.amount,
        direction: transaction.type === 'payin' ? 'credit' as const : 'debit' as const,
        transaction,
      })),
      ...(customer.indirectEntries ?? []).map((entry) => ({
        kind: 'indirect' as const,
        id: entry.id,
        date: entry.date,
        amount: entry.amount,
        direction: entry.type === 'income' || entry.source.toLowerCase().includes('discount') ? 'credit' as const : 'debit' as const,
        entry,
      })),
    ];
    return records.sort((first, second) => {
      const firstKey = `${first.date}T${first.createdAt ?? '00:00:00.000Z'}-${first.id}`;
      const secondKey = `${second.date}T${second.createdAt ?? '00:00:00.000Z'}-${second.id}`;
      return firstKey < secondKey ? -1 : firstKey > secondKey ? 1 : 0;
    });
  }, [customer, allCustomers]);
  const todayDate = toLocalDateString(new Date());
  const dateBounds = useMemo(() => {
    if (period === 'this-month') return { from: `${todayDate.slice(0, 7)}-01`, to: todayDate };
    if (period === 'last-month') {
      const start = new Date(`${todayDate.slice(0, 7)}-01T00:00:00`);
      start.setMonth(start.getMonth() - 1);
      const from = toLocalDateString(start);
      const end = new Date(`${todayDate.slice(0, 7)}-01T00:00:00`);
      end.setDate(0);
      return { from, to: toLocalDateString(end) };
    }
    if (period === 'financial-year') {
      const startYear = Number(financialYear.slice(0, 4));
      return { from: `${startYear}-04-01`, to: `${startYear + 1}-03-31` };
    }
    if (period === 'custom') return { from: fromDate, to: toDate };
    return { from: '', to: '' };
  }, [period, financialYear, fromDate, toDate, todayDate]);
  let running = customer.openingBalance ?? 0;
  const cumulative = sorted.map((record) => {
    running += record.direction === 'credit' ? record.amount : -record.amount;
    return { record, net: running };
  });
  const visibleRows = cumulative.filter(({ record }) => (!dateBounds.from || record.date >= dateBounds.from) && (!dateBounds.to || record.date <= dateBounds.to));
  const firstVisibleIndex = visibleRows.length ? cumulative.findIndex(({ record }) => record.id === visibleRows[0].record.id && record.kind === visibleRows[0].record.kind) : -1;
  const openingBalance = firstVisibleIndex > 0
    ? cumulative[firstVisibleIndex - 1].net
    : firstVisibleIndex < 0 && dateBounds.from
      ? cumulative.filter(({ record }) => record.date < dateBounds.from).slice(-1)[0]?.net ?? customer.openingBalance ?? 0
      : customer.openingBalance ?? 0;
  const rows = [...visibleRows].reverse();
  const payinTotal = visibleRows.filter(({ record }) => record.direction === 'credit').reduce((total, { record }) => total + record.amount, 0);
  const payoutTotal = visibleRows.filter(({ record }) => record.direction === 'debit').reduce((total, { record }) => total + record.amount, 0);
  const closingBalance = visibleRows.length ? visibleRows[visibleRows.length - 1].net : openingBalance;
  const currentBalance = cumulative.length ? cumulative[cumulative.length - 1].net : customer.openingBalance ?? 0;
  const isFiltered = period !== 'all';
  const formatStamp = (record: FamilyLedgerRecord) => {
    if (!record.createdAt) return formatDate(record.date);
    const stamp = new Date(record.createdAt);
    if (Number.isNaN(stamp.getTime())) return formatDate(record.date);
    return `${formatDate(record.date)} · ${stamp.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`;
  };
  const familyStatementRows: StatementRow[] = rows.map(({ record }) => ({
    date: formatStamp(record),
    party: record.kind === 'transaction' ? `${customer.name} · Policy ${record.transaction.policyNumber || '—'}` : `${customer.name} · ${record.entry.source}`,
    description: record.kind === 'transaction'
      ? `${record.transaction.type === 'payin' ? 'Pay-In' : 'Pay-Out'} · ${record.transaction.remarks}${record.transaction.paymentMethod ? ` · ${record.transaction.paymentMethod}` : ''}${record.transaction.referenceNote ? ` · ${record.transaction.referenceNote}` : ''}`
      : `${record.entry.type === 'income' ? 'Indirect income' : 'Indirect expense'} · ${record.entry.source} · ${record.entry.accountName}${record.entry.note ? ` · ${record.entry.note}` : ''}`,
    debit: record.direction === 'debit' ? record.amount : undefined,
    credit: record.direction === 'credit' ? record.amount : undefined,
  }));
  return <section className="family-ledger-statement">
    <button onClick={onBack} className="manage-print-hide mb-5 inline-flex items-center gap-2 text-sm font-black text-[#003399] hover:underline"><ArrowLeft size={17} />Back to {customer.name}</button>
    <div className="ledger-summary mb-5 rounded-3xl border-2 border-[#FFD700] bg-[#003399] p-5 text-white shadow-md sm:p-6">
      <p className="text-[10px] font-black uppercase tracking-[0.2em] text-blue-100">Account Ledger Statement</p>
      <h2 className="mt-1 text-2xl font-black tracking-tight">{customer.name}</h2>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <div><p className="text-[10px] font-bold uppercase tracking-wider text-blue-100">Mobile Number</p><p className="mt-1 text-sm font-bold">{customer.phone || 'No mobile added'}</p></div>
        <div><p className="text-[10px] font-bold uppercase tracking-wider text-blue-100">Linked Policies</p><p className="mt-1 text-sm font-bold">{customer.policies.length}</p></div>
        <div><p className="text-[10px] font-bold uppercase tracking-wider text-blue-100">Current Net Balance</p><p className={`mt-1 text-lg font-black ${currentBalance >= 0 ? 'text-emerald-300' : 'text-red-300'}`}>{currentBalance < 0 ? '-' : ''}{formatCurrency(Math.abs(currentBalance))}</p></div>
      </div>
    </div>
    <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
      <div className="rounded-2xl border-2 border-[#003399] bg-white p-3 text-center sm:p-4"><p className="text-[10px] font-black uppercase tracking-wider text-slate-400">Opening Balance</p><p className={`mt-1 text-sm font-black sm:text-lg ${openingBalance >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>{openingBalance < 0 ? '-' : ''}{formatCurrency(Math.abs(openingBalance))}</p></div>
      <div className="rounded-2xl border-2 border-[#003399] bg-white p-3 text-center sm:p-4"><p className="text-[10px] font-black uppercase tracking-wider text-slate-400">Total Credit</p><p className="mt-1 text-sm font-black text-emerald-700 sm:text-lg">{formatCurrency(payinTotal)}</p></div>
      <div className="rounded-2xl border-2 border-[#003399] bg-white p-3 text-center sm:p-4"><p className="text-[10px] font-black uppercase tracking-wider text-slate-400">Total Debit</p><p className="mt-1 text-sm font-black text-red-600 sm:text-lg">{formatCurrency(payoutTotal)}</p></div>
      <div className="rounded-2xl border-2 border-[#003399] bg-white p-3 text-center sm:p-4"><p className="text-[10px] font-black uppercase tracking-wider text-slate-400">Period Closing Balance</p><p className={`mt-1 text-sm font-black sm:text-lg ${closingBalance >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>{closingBalance < 0 ? '-' : ''}{formatCurrency(Math.abs(closingBalance))}</p></div>
    </div>
    <div className="manage-print-hide mb-5 flex flex-col gap-3 rounded-2xl border-2 border-[#003399] bg-white p-4 sm:flex-row sm:items-end">
      <label className="flex-1 text-xs font-bold text-slate-500">Period<select value={period} onChange={(event) => setPeriod(event.target.value as typeof period)} className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold outline-none focus:border-[#003399]"><option value="all">All Time</option><option value="this-month">This Month</option><option value="last-month">Last Month</option><option value="financial-year">Financial Year</option><option value="custom">Custom Date</option></select></label>
      {period === 'financial-year' && <label className="flex-1 text-xs font-bold text-slate-500">Financial Year<select value={financialYear} onChange={(event) => setFinancialYear(event.target.value)} className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold outline-none focus:border-[#003399]">{FINANCIAL_YEARS.map((year) => <option key={year} value={year}>{`FY ${year}`}</option>)}</select></label>}
      {period === 'custom' && <><label className="flex-1 text-xs font-bold text-slate-500">From Date<input type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-[#003399]" /></label><label className="flex-1 text-xs font-bold text-slate-500">To Date<input type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-[#003399]" /></label></>}
      <StatementActions title={`${customer.name} Account Statement`} rows={familyStatementRows} totals={[{ label: 'Opening Balance', value: openingBalance }, { label: 'Total Credit', value: payinTotal }, { label: 'Total Debit', value: payoutTotal }, { label: 'Period Closing Balance', value: closingBalance }]} />
    </div>
    
    <div className="overflow-hidden rounded-3xl border-2 border-[#003399] bg-white shadow-sm">
      <div className="ledger-table-header grid grid-cols-[minmax(0,1fr)_70px_70px_92px] gap-2 border-b-2 border-[#003399] bg-blue-50 px-3 py-3 text-[9px] font-black uppercase tracking-wide text-[#003399] sm:grid-cols-[minmax(0,1fr)_110px_110px_130px] sm:px-5 sm:text-[10px]">
        <span>Description</span><span className="text-right">Credit (₹)</span><span className="text-right">Debit (₹)</span><span className="text-right">Balance (₹)</span>
      </div>
      {rows.map(({ record, net }) => {
        const transaction = record.kind === 'transaction' ? record.transaction : null;
        const title = record.kind === 'indirect'
          ? record.entry.source.toLowerCase().includes('discount')
            ? record.entry.source
            : `${record.entry.type === 'income' ? 'Indirect Income' : 'Indirect Expense'} · ${record.entry.source}`
          : transaction?.category === 'family-transfer-in' ? 'F2F Transfer In'
            : transaction?.category === 'family-transfer-out' ? 'F2F Transfer Out'
              : transaction?.type === 'payin' ? `Pay-In · ${customer.name}` : `LIC Pay-Out · Policy ${transaction?.policyNumber}`;
        const detail = record.kind === 'indirect'
          ? `${formatDate(record.date)} · ${record.entry.accountName}${record.entry.tagType === 'policy' ? ` · Policy ${record.entry.policyNumber}` : record.entry.tagType === 'family' ? ` · Family ${customer.name}` : ''}${record.entry.note ? ` · ${record.entry.note}` : ''}`
          : `${formatStamp(record)}${transaction?.paymentMethod ? ` · ${transaction.paymentMethod}` : ''}${transaction?.remarks ? ` · ${transaction.remarks}` : ''}${transaction?.referenceNote ? ` · ${transaction.referenceNote}` : ''}`;
        return <div key={`${record.kind}-${record.id}`} className="family-ledger-row grid grid-cols-[minmax(0,1fr)_70px_70px_92px] gap-2 border-b border-slate-100 px-3 py-4 text-xs last:border-b-0 sm:grid-cols-[minmax(0,1fr)_110px_110px_130px] sm:px-5">
          <span className="min-w-0"><span className="block text-sm font-black text-slate-900">{title}</span><span className="mt-1 block text-[10px] leading-4 text-slate-500 sm:text-[11px]">{detail}</span>{transaction?.type === 'payout' && Boolean(transaction.policyNumber) && !transaction.category && <button onClick={() => setReceiptTransaction(transaction)} className="manage-print-hide mt-2 inline-flex items-center gap-1 rounded-lg border border-[#003399] px-2.5 py-1.5 text-[10px] font-black text-[#003399] hover:bg-blue-50"><FileText size={13} />View Receipt</button>}{record.kind === 'transaction' && !transaction?.category && <span className="manage-print-hide mt-2 flex items-center gap-1"><button type="button" onClick={() => transaction?.policyNumber ? onEdit(customer, transaction) : setEditingOther(transaction)} aria-label="Edit ledger transaction" className="rounded-md p-1.5 text-[#003399] hover:bg-blue-50"><Pencil size={14} /></button><button type="button" onClick={() => onDelete(customer.id, transaction!)} aria-label="Delete ledger transaction" className="rounded-md p-1.5 text-red-600 hover:bg-red-50"><Trash2 size={14} /></button></span>}</span>
          <span className="text-right text-xs font-black text-emerald-700 sm:text-sm">{record.direction === 'credit' ? formatCurrency(record.amount) : '—'}</span>
          <span className="text-right text-xs font-black text-red-600 sm:text-sm">{record.direction === 'debit' ? formatCurrency(record.amount) : '—'}</span>
          <span className={`text-right text-xs font-black sm:text-sm ${net >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>{net < 0 ? '-' : ''}{formatCurrency(Math.abs(net))}</span>
        </div>;
      })}
      {rows.length > 0 && isFiltered && <div className="flex items-center justify-between gap-2 bg-slate-50 px-3 py-3 text-xs font-black text-slate-500 sm:px-5"><span>Opening balance carried forward</span><span className={openingBalance >= 0 ? 'text-emerald-700' : 'text-red-600'}>{openingBalance < 0 ? '-' : ''}{formatCurrency(Math.abs(openingBalance))}</span></div>}
      {!rows.length && <p className="px-5 py-10 text-center text-sm text-slate-500">No ledger entries recorded for this period.</p>}
    </div>
    {receiptTransaction && <LICReceiptModal customers={[customer]} customer={customer} policy={customer.policies.find((policy) => policy.number === receiptTransaction.policyNumber) ?? { number: receiptTransaction.policyNumber, plan: 'LIC Policy', mode: '', doc: '', premium: 0, nextDue: '' }} transaction={receiptTransaction} onClose={() => setReceiptTransaction(null)} settings={receiptSettings} />}
    {(otherType || editingOther) && <FamilyOtherTransactionModal key={editingOther?.id ?? otherType} customer={customer} type={editingOther?.type ?? otherType!} accounts={accounts} transaction={editingOther ?? undefined} onClose={() => { setOtherType(null); setEditingOther(null); }} onSave={(input) => { const saved = onSaveOther(customer.id, editingOther?.type ?? otherType!, { ...input, existingId: editingOther?.id }); if (saved) { setOtherType(null); setEditingOther(null); } }} />}
  </section>;
}

function FamilyOtherTransactionModal({ customer, type, accounts, transaction, onClose, onSave }: { customer: Customer; type: TransactionType; accounts: FinancialAccount[]; transaction?: Transaction; onClose: () => void; onSave: (input: FamilyOtherTransactionInput) => void }) {
  const methods = ['Cash', 'UPI', 'Banks', 'Cheque', 'Credit / Debit Card'];
  const initialMethod = methods.includes(transaction?.paymentMethod || '') ? transaction?.paymentMethod || 'Cash' : 'Cash';
  const [amount, setAmount] = useState(transaction ? formatAmountInput(String(transaction.amount)) : '');
  const [date, setDate] = useState(transaction?.date || toLocalDateString(new Date()));
  const [paymentMethod, setPaymentMethod] = useState(initialMethod);
  const [paymentAccountId, setPaymentAccountId] = useState(transaction?.paymentAccountId || 'cash');
  const [description, setDescription] = useState(transaction?.description || transaction?.remarks.replace(/^[^·]+ · /, '') || '');
  const [attachment, setAttachment] = useState<ReceiptAttachment | undefined>(transaction?.receiptAttachment);
  const [error, setError] = useState('');
  const paymentAccounts = paymentMethod === 'Cash' ? [] : matchingPaymentAccounts(paymentMethod, accounts);
  const onMethodChange = (method: string) => {
    setPaymentMethod(method);
    setPaymentAccountId(method === 'Cash' ? 'cash' : matchingPaymentAccounts(method, accounts)[0]?.id || '');
  };
  const attachFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024 || !(file.type === 'application/pdf' || file.type.startsWith('image/'))) {
      setError('Attach a PDF or image up to 2 MB.');
      event.currentTarget.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => setError('Unable to read the selected attachment.');
    reader.onload = () => {
      if (typeof reader.result === 'string') setAttachment({ customName: file.name.replace(/\.[^.]+$/, '') || 'Attachment', mimeType: file.type || 'application/octet-stream', dataUrl: reader.result });
    };
    reader.readAsDataURL(file);
    event.currentTarget.value = '';
  };
  return <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/60 p-4"><form onSubmit={(event) => {
    event.preventDefault();
    const value = Number(amount.replace(/,/g, ''));
    if (!date || !Number.isFinite(value) || value <= 0 || (paymentMethod !== 'Cash' && !paymentAccounts.some((account) => account.id === paymentAccountId))) {
      setError('Enter an amount and date, and select a matching payment account.');
      return;
    }
    onSave({ amount: value, date, paymentMethod, paymentAccountId: paymentMethod === 'Cash' ? 'cash' : paymentAccountId, description: description.trim(), attachment });
  }} className="max-h-[90vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-2xl border-2 border-[#FFD700] bg-white p-5 shadow-2xl">
    <div className="flex items-start justify-between gap-3"><div><p className="text-[10px] font-black uppercase tracking-wider text-[#003399]">{customer.name}</p><h3 className="text-lg font-black">{transaction ? 'Edit' : 'New'} {type === 'payin' ? 'Pay-In' : 'Pay-Out'} · By Other Transaction</h3></div><button type="button" onClick={onClose} className="rounded-lg px-3 py-1 text-sm font-bold text-slate-500">Close</button></div>
    <label className="block text-xs font-bold text-slate-600">Amount<input required type="text" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} onBlur={(event) => setAmount(formatAmountInput(event.currentTarget.value))} className="field mt-2" /></label>
    <label className="block text-xs font-bold text-slate-600">Date<input required type="date" value={date} onChange={(event) => setDate(event.target.value)} className="field mt-2" /></label>
    <label className="block text-xs font-bold text-slate-600">Payment Method<select required value={paymentMethod} onChange={(event) => onMethodChange(event.target.value)} className="field mt-2">{methods.map((method) => <option key={method}>{method}</option>)}</select></label>
    {paymentMethod !== 'Cash' && <label className="block text-xs font-bold text-slate-600">Payment Account<select required value={paymentAccountId} onChange={(event) => setPaymentAccountId(event.target.value)} className="field mt-2"><option value="">Choose account</option>{paymentAccounts.map((account) => <option key={account.id} value={account.id}>{formatAccountDropdownLabel(account)}</option>)}</select></label>}
    <label className="block text-xs font-bold text-slate-600">Notes / Description<textarea value={description} onChange={(event) => setDescription(event.target.value)} rows={2} className="field mt-2" /></label>
    <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-[#003399] px-3 py-3 text-xs font-black text-[#003399]"><UploadCloud size={16} />{attachment?.customName || 'Attach File'}<input type="file" accept="application/pdf,image/*" onChange={attachFile} className="hidden" /></label>
    {error && <p role="alert" className="text-xs font-bold text-red-600">{error}</p>}
    <button type="submit" className="h-11 w-full rounded-xl bg-[#003399] text-sm font-black text-white">Save</button>
  </form></div>;
}

function LoginScreen({ identifier, onIdentifierChange, pin, onPinChange, showPin, onTogglePin, error, onSubmit }: {
  identifier: string;
  onIdentifierChange: (value: string) => void;
  pin: string;
  onPinChange: (value: string) => void;
  showPin: boolean;
  onTogglePin: () => void;
  error: string;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return <main className="login-screen-enter relative grid min-h-screen place-items-center overflow-hidden border border-[#FFD700]/35 bg-[#0f144a] px-4 py-8 text-white shadow-[inset_0_0_36px_rgba(250,204,21,0.06)]">
    <div aria-hidden="true" className="pointer-events-none absolute inset-3 rounded-3xl border border-[#FFD700]/45 sm:inset-5" />
    <section className="relative z-10 w-full max-w-md px-2 py-4 sm:px-8">
      <header className="mb-7 text-center">
      <div className="login-logo-wrap mx-auto rounded-full p-0"><img src="/app-logo.png" alt="DG Insurance emblem" className="block h-auto w-full" /></div>
        <h1 className="mt-6 text-3xl font-black uppercase tracking-[0.12em] text-[#FFD700]">DG INSURANCE</h1>
        <h2 className="mt-2 text-xl font-bold text-white">Welcome Back</h2>
        <p className="mt-2 text-sm text-blue-100">Enter your identifier and 4-digit PIN to unlock your app.</p>
      </header>
      <form onSubmit={onSubmit} className="space-y-4">
        <label className="block text-xs font-bold text-white">Mobile Number / Email / Agency Code
          <input aria-required="true" autoComplete="username" value={identifier} onChange={(event) => onIdentifierChange(event.target.value)} placeholder="Mobile number, email, or LIC agency code" className="mt-2 h-12 w-full rounded-xl border-2 border-[#FFD700] bg-white px-3 text-sm text-[#0f144a] outline-none transition placeholder:text-slate-400 focus:ring-4 focus:ring-[#FFD700]/25" />
        </label>
        <label className="block text-xs font-bold text-white">4-Digit PIN
          <span className="relative mt-2 block">
            <KeyRound size={17} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
            <input aria-required="true" autoComplete="current-password" inputMode="numeric" maxLength={4} type={showPin ? 'text' : 'password'} value={pin} onChange={(event) => onPinChange(event.target.value)} placeholder="••••" className="h-12 w-full rounded-xl border-2 border-[#FFD700] bg-white pl-10 pr-12 text-base tracking-[0.4em] text-[#0f144a] outline-none transition placeholder:text-slate-400 focus:ring-4 focus:ring-[#FFD700]/25" />
            <button type="button" onClick={onTogglePin} aria-label={showPin ? 'Hide PIN' : 'Show PIN'} className="absolute right-2 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-lg text-slate-600 hover:bg-slate-100">{showPin ? <EyeOff size={18} /> : <Eye size={18} />}</button>
          </span>
        </label>
        {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm font-bold text-red-700">{error}</p>}
        <button type="submit" className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border-2 border-[#FFD700] bg-[#0f144a] px-4 text-sm font-black text-white transition hover:bg-[#1b236b]"><KeyRound size={17} />LOGIN</button>
      </form>
      <p className="mt-5 text-center text-[11px] font-medium text-blue-100/70">Your last-used valid identifier is remembered on this device.</p>
    </section>
  </main>;
}

function SplashScreen() {
  return <div className="splash-screen relative grid min-h-screen place-items-center overflow-hidden px-8 text-center"><div className="splash-glow splash-glow-one" /><div className="splash-glow splash-glow-two" /><div className="splash-frame splash-frame-top"><span className="bg-[#003399]" /><span className="bg-[#FACC15]" /></div><div className="splash-frame splash-frame-bottom"><span className="bg-[#FACC15]" /><span className="bg-[#003399]" /></div><div className="splash-frame splash-frame-left"><span className="bg-[#FACC15]" /><span className="bg-[#003399]" /></div><div className="splash-frame splash-frame-right"><span className="bg-[#003399]" /><span className="bg-[#FACC15]" /></div><div className="relative z-10 flex w-full max-w-sm flex-col items-center"><div className="splash-logo-wrap"><img src="/app-logo.png" alt="DG Insurance and Financial Benefactor" className="h-auto w-full" /></div><p className="mt-8 text-sm font-black uppercase tracking-[0.24em] text-[#FACC15]">Welcome to DG Insurance</p><h1 className="mt-2 text-xl font-black tracking-tight text-white sm:text-2xl">DG Insurance Policy Manage Data</h1><div className="mt-7 h-1.5 w-40 overflow-hidden rounded-full bg-white/20"><div className="splash-loader h-full w-1/2 rounded-full bg-[#FACC15]" /></div></div></div>;
}

function Metric({ label, value, icon, color, onClick }: { label: string; value: string; icon: ReactNode; color: string; onClick: () => void }) {
  return <button type="button" onClick={onClick} aria-label={`View ${label} transactions`} className="rounded-2xl border-2 border-[#FFD700] bg-white/10 p-4 text-left shadow-[0_0_12px_rgba(250,204,21,0.35)] ring-1 ring-white/10 transition hover:bg-white/15 focus:outline-none focus:ring-4 focus:ring-yellow-200/50"><span className="mb-3 flex items-center justify-between"><span className="text-xs font-semibold text-blue-100">{label}</span><span className={color}>{icon}</span></span><span className="block text-xl font-black text-white">{value}</span><span className="mt-1 block text-[11px] text-blue-100">Updated instantly</span></button>;
}

function SmartBalancePeriodPanel({ filter, onChange, savedDefault, onSaveDefault }: {
  filter: FilterState;
  onChange: (updater: (current: FilterState) => FilterState) => void;
  savedDefault: FilterState | null;
  onSaveDefault: (selection: FilterState) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [customDateOpen, setCustomDateOpen] = useState(false);
  const allSelection: FilterState = { ...filter, period: 'all-time', from: '', to: '' };
  const customSelection = filter.period === 'custom' ? filter : { ...filter, period: 'custom' as const, from: '', to: '' };
  const customRangeValid = Boolean(filter.from && filter.to && filter.from <= filter.to);
  const saveSelectedDefault = (selection: FilterState) => {
    onSaveDefault(selection);
    setMenuOpen(false);
  };
  const renderOption = (label: string, selection: FilterState, selected: boolean, onSelect: () => void) => {
    const isDefault = Boolean(savedDefault && isSameSmartBalanceSelection(savedDefault, selection));
    return <div key={label} className={`flex items-center gap-2 rounded-lg px-2 py-1 ${selected ? 'bg-blue-50' : ''}`}>
      <button type="button" aria-pressed={selected} onClick={onSelect} className={`min-w-0 flex-1 py-1.5 text-left text-xs font-semibold transition ${selected ? 'text-[#003399]' : 'text-slate-700 hover:text-[#003399]'}`}>{label}</button>
      {selected && (isDefault
        ? <span className="shrink-0 rounded-md bg-emerald-100 px-2 py-1 text-[10px] font-black text-emerald-700">Default</span>
        : <button type="button" disabled={selection.period === 'custom' && !customRangeValid} onClick={() => saveSelectedDefault(selection)} className="shrink-0 rounded-md bg-yellow-300 px-2 py-1 text-[10px] font-black text-slate-900 transition hover:bg-yellow-200 disabled:cursor-not-allowed disabled:opacity-40">Set as Default</button>)}
    </div>;
  };
  const selectPeriod = (period: 'all-time' | 'custom') => {
    if (period === 'all-time') {
      onChange(() => allSelection);
      setCustomDateOpen(false);
    } else {
      onChange((current) => ({ ...current, period, ...(current.period === 'custom' ? {} : { from: '', to: '' }) }));
      setCustomDateOpen(true);
    }
    setMenuOpen(false);
  };
  const selectFinancialYear = (financialYear: string) => {
    onChange((current) => ({ ...current, financialYear, period: 'all', from: '', to: '' }));
    setMenuOpen(false);
    setCustomDateOpen(false);
  };

  return <div className="mb-5">
    <div className="flex items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-2 text-blue-100"><WalletCards size={17} className="shrink-0" /><span className="truncate text-xs font-bold uppercase tracking-[0.16em]">Smart Balance</span></div>
      <button type="button" aria-expanded={menuOpen} onClick={() => setMenuOpen((open) => !open)} className="flex shrink-0 items-center gap-2 rounded-xl bg-white/10 px-3 py-2 text-xs font-bold text-white ring-1 ring-white/20 transition hover:bg-white/20"><SlidersHorizontal size={15} />Select Period<ChevronDown size={14} className={`transition-transform ${menuOpen ? 'rotate-180' : ''}`} /></button>
    </div>
    {menuOpen && <div className="mt-3 rounded-xl border border-white/20 bg-white p-2 text-slate-900 shadow-lg">
      {renderOption('All (All Time)', allSelection, filter.period === 'all-time', () => selectPeriod('all-time'))}
      <p className="px-2 pt-2 text-[10px] font-black uppercase tracking-wider text-slate-400">Financial Years</p>
      {SMART_BALANCE_DRILLDOWN_FINANCIAL_YEARS.map((year) => {
        const selection: FilterState = { ...filter, financialYear: year, period: 'all', from: '', to: '' };
        return renderOption(`FY ${year}`, selection, filter.period === 'all' && filter.financialYear === year, () => selectFinancialYear(year));
      })}
      {renderOption('Custom Date', customSelection, filter.period === 'custom', () => selectPeriod('custom'))}
    </div>}
    {customDateOpen && <div className="mt-3 rounded-xl border border-white/20 bg-white p-3 text-slate-900">
      <div className="grid grid-cols-2 gap-3">
        <label className="text-[11px] font-bold text-slate-500">Start Date<input type="date" value={filter.from} onChange={(event) => onChange((current) => ({ ...current, from: event.target.value }))} className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 px-2 text-xs font-semibold outline-none focus:border-[#003399]" /></label>
        <label className="text-[11px] font-bold text-slate-500">End Date<input type="date" value={filter.to} onChange={(event) => {
          const to = event.target.value;
          onChange((current) => ({ ...current, to }));
          if (to && filter.from && filter.from <= to) setCustomDateOpen(false);
        }} className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 px-2 text-xs font-semibold outline-none focus:border-[#003399]" /></label>
      </div>
      <button type="button" disabled={!customRangeValid} onClick={() => setCustomDateOpen(false)} className="mt-3 h-9 rounded-lg bg-[#003399] px-4 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-40">Apply</button>
    </div>}
  </div>;
}

function SmartBalanceDrilldownPeriodFilter({ filter, onChange }: {
  filter: FilterState;
  onChange: (updater: (current: FilterState) => FilterState) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [customDateOpen, setCustomDateOpen] = useState(false);
  const quickPeriods: [DatePeriod, string][] = [
    ['all-time', 'All Time'],
    ['this-month', 'This Month'],
    ['last-month', 'Last Month'],
    ['today', 'Today'],
    ['yesterday', 'Yesterday'],
    ['weekly', 'Last 7 Days'],
    ['monthly', 'Last 30 Days'],
  ];
  const compactDate = (date: string, includeYear = false) => new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    ...(includeYear ? { year: 'numeric' as const } : {}),
  }).format(new Date(`${date}T00:00:00`));
  const periodDates = getPeriodDates(filter);
  let selectedLabel: string;
  if (filter.period === 'all') selectedLabel = `FY ${filter.financialYear}`;
  else if (filter.period === 'all-time') selectedLabel = 'All Time';
  else if (filter.period === 'today' || filter.period === 'yesterday') {
    selectedLabel = filter.period === 'today' ? 'Today' : 'Yesterday';
  }
  else if (filter.period === 'this-month' || filter.period === 'last-month') {
    selectedLabel = new Intl.DateTimeFormat('en-IN', { month: 'short', year: 'numeric' }).format(new Date(`${periodDates.from}T00:00:00`));
  } else if (filter.period === 'custom') {
    selectedLabel = filter.from && filter.to
      ? `${compactDate(filter.from)} - ${compactDate(filter.to, filter.from.slice(0, 4) !== filter.to.slice(0, 4))}`
      : 'Custom Date';
  } else {
    selectedLabel = `${compactDate(periodDates.from)} - ${compactDate(periodDates.to)}`;
  }
  const selectPeriod = (period: DatePeriod) => {
    if (period === 'custom') {
      onChange((current) => ({ ...current, period, from: '', to: '' }));
      setMenuOpen(false);
      setCustomDateOpen(true);
      return;
    }
    onChange((current) => ({ ...current, period, from: '', to: '' }));
    setMenuOpen(false);
    setCustomDateOpen(false);
  };
  const selectFinancialYear = (financialYear: string) => {
    onChange((current) => ({ ...current, financialYear, period: 'all', from: '', to: '' }));
    setMenuOpen(false);
    setCustomDateOpen(false);
  };
  const customRangeValid = Boolean(filter.from && filter.to && filter.from <= filter.to);

  if (customDateOpen) return <div className="mb-5 rounded-2xl border border-slate-200 bg-white p-3">
    <div className="grid grid-cols-2 gap-3">
      <label className="text-[11px] font-bold text-slate-500">Start Date<input type="date" value={filter.from} onChange={(event) => onChange((current) => ({ ...current, from: event.target.value }))} className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 px-2 text-xs font-semibold outline-none focus:border-[#003399]" /></label>
      <label className="text-[11px] font-bold text-slate-500">End Date<input type="date" value={filter.to} onChange={(event) => {
        const to = event.target.value;
        onChange((current) => ({ ...current, to }));
        if (to && filter.from && filter.from <= to) setCustomDateOpen(false);
      }} className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 px-2 text-xs font-semibold outline-none focus:border-[#003399]" /></label>
    </div>
    <button type="button" disabled={!customRangeValid} onClick={() => setCustomDateOpen(false)} className="mt-3 h-9 rounded-lg bg-[#003399] px-4 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-40">Apply</button>
  </div>;

  return <div className="relative mb-5">
    <button type="button" aria-expanded={menuOpen} onClick={() => setMenuOpen((open) => !open)} className="inline-flex h-10 max-w-full items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-[#003399] shadow-sm transition hover:bg-blue-50">
      <CalendarDays size={15} className="shrink-0" /><span className="truncate">{selectedLabel}</span><ChevronDown size={15} className={`shrink-0 transition-transform ${menuOpen ? 'rotate-180' : ''}`} />
    </button>
    {menuOpen && <div className="absolute left-0 top-[calc(100%+6px)] z-20 max-h-[60vh] w-full max-w-sm overflow-y-auto rounded-2xl border border-slate-200 bg-white p-3 shadow-xl">
      <p className="px-2 pb-1 text-[10px] font-black uppercase tracking-wider text-slate-400">Quick Periods</p>
      <div className="grid grid-cols-2 gap-1">{quickPeriods.map(([period, label]) => <button key={period} type="button" onClick={() => selectPeriod(period)} className={`rounded-lg px-2.5 py-2 text-left text-xs font-semibold transition ${filter.period === period ? 'bg-blue-50 text-[#003399]' : 'text-slate-700 hover:bg-slate-50'}`}>{label}</button>)}</div>
      <p className="mt-3 px-2 pb-1 text-[10px] font-black uppercase tracking-wider text-slate-400">Financial Years</p>
      <div className="grid grid-cols-2 gap-1">{SMART_BALANCE_DRILLDOWN_FINANCIAL_YEARS.map((year) => <button key={year} type="button" onClick={() => selectFinancialYear(year)} className={`rounded-lg px-2.5 py-2 text-left text-xs font-semibold transition ${filter.period === 'all' && filter.financialYear === year ? 'bg-blue-50 text-[#003399]' : 'text-slate-700 hover:bg-slate-50'}`}>{`FY ${year}`}</button>)}</div>
      <button type="button" onClick={() => selectPeriod('custom')} className="mt-2 w-full rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-slate-700 transition hover:bg-slate-50">Custom Date</button>
    </div>}
  </div>;
}

type BalanceStatementRow = { date: string; description: string; credit?: number; debit?: number; balance: number };

type SmartBalanceDrilldownProps = {
  view: BalanceDrilldown;
  customers: Customer[];
  transactions: JoinedTransaction[];
  filter: FilterState;
  onFilterChange: (updater: (current: FilterState) => FilterState) => void;
  onClose: () => void;
  onEdit: (customer: Customer, transaction: Transaction) => void;
  onDelete: (customerId: string, transaction: Transaction) => void;
};

const statementBlobToBase64 = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).replace(/^data:.*?;base64,/i, ''));
  reader.onerror = () => reject(reader.error ?? new Error('The statement PDF could not be read.'));
  reader.readAsDataURL(blob);
});

async function createBalanceStatementPdf(rows: BalanceStatementRow[], title: string, periodLabel: string) {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true });
  const margin = 10;
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const descriptionX = 36;
  const descriptionWidth = 154;
  let y = 16;
  const writeHeader = () => {
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(14);
    pdf.text(title, margin, y);
    y += 6;
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    pdf.text(`${periodLabel} · ${rows.length} entries`, margin, y);
    y += 8;
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8);
    pdf.text('Date', margin, y);
    pdf.text('Description', descriptionX, y);
    pdf.text('Credit (Pay-In)', 216, y, { align: 'right' });
    pdf.text('Debit (Pay-Out)', 248, y, { align: 'right' });
    pdf.text('Balance', pageWidth - margin, y, { align: 'right' });
    y += 3;
    pdf.setDrawColor(0, 51, 153);
    pdf.line(margin, y, pageWidth - margin, y);
    y += 5;
    pdf.setFont('helvetica', 'normal');
  };
  writeHeader();
  rows.forEach((row) => {
    const descriptionLines = pdf.splitTextToSize(row.description || '—', descriptionWidth);
    const rowHeight = Math.max(1, descriptionLines.length) * 4 + 3;
    if (y + rowHeight > pageHeight - margin) {
      pdf.addPage();
      y = 16;
      writeHeader();
    }
    pdf.setFontSize(8);
    pdf.text(row.date || '—', margin, y);
    pdf.text(descriptionLines, descriptionX, y);
    pdf.text(row.credit === undefined ? '—' : formatAmount(row.credit), 216, y, { align: 'right' });
    pdf.text(row.debit === undefined ? '—' : formatAmount(row.debit), 248, y, { align: 'right' });
    pdf.text(formatAmount(row.balance), pageWidth - margin, y, { align: 'right' });
    y += rowHeight;
  });
  const safeTitle = title.replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '') || 'statement';
  return { blob: pdf.output('blob') as Blob, filename: `${safeTitle}_${new Date().toISOString().slice(0, 10)}.pdf` };
}

function downloadStatementBlob(blob: Blob, filename: string) {
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.style.position = 'fixed';
  anchor.style.left = '-9999px';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

function SmartBalanceDrilldown({ view, customers, transactions, filter, onFilterChange, onClose, onEdit, onDelete }: SmartBalanceDrilldownProps) {
  const [openingFilter, setOpeningFilter] = useState<'all' | 'plus' | 'minus'>('all');
  const [pdfAction, setPdfAction] = useState<'download' | 'share' | null>(null);
  const [pdfError, setPdfError] = useState('');
  const [pdfMessage, setPdfMessage] = useState('');
  const periodDates = getPeriodDates(filter);
  const openingRows = customers
    .map((customer) => ({ customer, amount: customer.openingBalance ?? 0 }))
    .filter(({ amount }) => amount !== 0)
    .sort((first, second) => first.customer.name.localeCompare(second.customer.name, undefined, { sensitivity: 'base' }));
  const netOpeningBalance = openingRows.reduce((sum, row) => sum + row.amount, 0);
  const visibleOpeningRows = openingRows.filter(({ amount }) => openingFilter === 'all' || (openingFilter === 'plus' ? amount > 0 : amount < 0));
  const visibleTransactions = useMemo(() => transactions
    .filter((transaction) => transaction.category !== 'customer-self-paid'
      && transaction.date >= periodDates.from && transaction.date <= periodDates.to
      && (view === 'statement' || transaction.type === view))
    .sort((first, second) => view === 'statement'
      ? first.date.localeCompare(second.date) || (first.createdAt || '').localeCompare(second.createdAt || '')
      : second.date.localeCompare(first.date) || (second.createdAt || '').localeCompare(first.createdAt || '')),
  [transactions, periodDates.from, periodDates.to, view]);
  let runningBalance = 0;
  const statementRows: BalanceStatementRow[] = visibleTransactions.map((transaction) => {
    const isPayin = transaction.type === 'payin';
    runningBalance += isPayin ? transaction.amount : -transaction.amount;
    const policy = transaction.customer.policies.find((item) => item.number === transaction.policyNumber);
    const description = transaction.policyNumber
      ? `${transaction.customer.name} · ${policy?.holderName || transaction.customer.name} · Policy ${transaction.policyNumber}`
      : `${transaction.customer.name} · Family Account`;
    return {
      date: formatDate(transaction.date),
      description,
      credit: isPayin ? transaction.amount : undefined,
      debit: isPayin ? undefined : transaction.amount,
      balance: runningBalance,
    };
  });
  const transactionTotal = visibleTransactions.reduce((sum, transaction) => sum + transaction.amount, 0);
  const statementCredits = visibleTransactions.filter((transaction) => transaction.type === 'payin').reduce((sum, transaction) => sum + transaction.amount, 0);
  const statementDebits = visibleTransactions.filter((transaction) => transaction.type === 'payout').reduce((sum, transaction) => sum + transaction.amount, 0);
  const periodLabel = filter.period === 'all'
    ? `FY ${filter.financialYear}`
    : filter.period === 'all-time'
      ? 'All Time'
      : filter.period === 'custom'
        ? `Custom Date · ${filter.from || 'start'} to ${filter.to || 'end'}`
        : filter.period === 'this-month' || filter.period === 'last-month'
          ? new Intl.DateTimeFormat('en-IN', { month: 'short', year: 'numeric' }).format(new Date(`${periodDates.from}T00:00:00`))
          : `${filter.period.charAt(0).toUpperCase()}${filter.period.slice(1)}`;
  const title = view === 'payin' ? 'Total Pay-In Transactions'
    : view === 'payout' ? 'Total Pay-Out Transactions'
      : view === 'opening-balances' ? 'Opening Balances'
        : 'Net Balance Statement';

  const exportStatement = async (action: 'download' | 'share') => {
    setPdfAction(action);
    setPdfError('');
    setPdfMessage('');
    try {
      const { blob, filename } = await createBalanceStatementPdf(statementRows, title, periodLabel);
      if (action === 'download') {
        if (Capacitor.isNativePlatform()) {
          await Filesystem.writeFile({ path: filename, data: await statementBlobToBase64(blob), directory: Directory.Documents });
          setPdfMessage(`Saved to Documents: ${filename}`);
        } else {
          downloadStatementBlob(blob, filename);
          setPdfMessage(`Download started: ${filename}`);
        }
        return;
      }
      if (Capacitor.isNativePlatform()) {
        const saved = await Filesystem.writeFile({ path: filename, data: await statementBlobToBase64(blob), directory: Directory.Cache });
        await Share.share({ title: 'Share Net Balance Statement', text: filename, url: saved.uri, dialogTitle: 'Share statement PDF' });
        setPdfMessage(`Ready to share: ${filename}`);
        return;
      }
      if (navigator.share) {
        const file = new File([blob], filename, { type: 'application/pdf' });
        if (!navigator.canShare || navigator.canShare({ files: [file] })) {
          await navigator.share({ title: filename, files: [file] });
          return;
        }
      }
      downloadStatementBlob(blob, filename);
      setPdfMessage('File sharing is not available in this browser; the PDF download has started.');
    } catch (reason) {
      if (reason instanceof Error && reason.name === 'AbortError') {
        setPdfMessage('Sharing was canceled.');
      } else {
        console.error(`Unable to ${action} net balance statement PDF.`, reason);
        setPdfError(reason instanceof Error ? reason.message : `Unable to ${action} the statement PDF.`);
      }
    } finally {
      setPdfAction(null);
    }
  };

  return <div className="mx-auto max-w-6xl">
      <button type="button" onClick={onClose} className="mb-4 inline-flex h-10 items-center gap-2 rounded-xl px-2 text-sm font-black text-[#003399] transition hover:bg-blue-50"><ArrowLeft size={17} />Back to Smart Balance</button>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div><p className="text-xs font-black uppercase tracking-[0.18em] text-[#003399]">Smart Balance</p><h1 className="mt-1 text-2xl font-black text-slate-950">{title}</h1></div>
        {view === 'statement' && <div className="flex gap-2"><button type="button" onClick={() => void exportStatement('download')} disabled={pdfAction !== null} className="inline-flex h-10 items-center gap-2 rounded-xl border-2 border-[#003399] bg-white px-4 text-xs font-black text-[#003399] disabled:opacity-60"><Download size={15} />{pdfAction === 'download' ? 'Preparing…' : 'Download'}</button><button type="button" onClick={() => void exportStatement('share')} disabled={pdfAction !== null} className="inline-flex h-10 items-center gap-2 rounded-xl border-2 border-[#FFD700] bg-[#003399] px-4 text-xs font-black text-white disabled:opacity-60"><Share2 size={15} />{pdfAction === 'share' ? 'Preparing…' : 'Share'}</button></div>}
      </div>
      {view !== 'opening-balances' && <SmartBalanceDrilldownPeriodFilter filter={filter} onChange={onFilterChange} />}
      {pdfError && <p role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-bold text-red-700">{pdfError}</p>}
      {pdfMessage && <p role="status" className="mb-4 rounded-xl border border-blue-100 bg-blue-50 px-3 py-2 text-xs font-bold text-[#003399]">{pdfMessage}</p>}
      {view === 'opening-balances' ? <>
        <div className="mb-5 rounded-2xl border-2 border-[#003399] bg-white p-4 shadow-sm"><p className="text-xs font-bold uppercase tracking-wider text-slate-500">Net Opening Balance</p><p className={`mt-1 text-2xl font-black ${netOpeningBalance >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>{netOpeningBalance < 0 ? '−' : ''}{formatCurrency(Math.abs(netOpeningBalance))}</p></div>
        <div className="mb-4 flex flex-wrap gap-2">{([['all', 'All'], ['plus', 'Plus (+)'], ['minus', 'Minus (-)']] as const).map(([value, label]) => <button key={value} type="button" aria-pressed={openingFilter === value} onClick={() => setOpeningFilter(value)} className={`rounded-xl border-2 px-4 py-2 text-xs font-black ${openingFilter === value ? 'border-[#003399] bg-[#003399] text-white' : 'border-slate-200 bg-white text-slate-700 hover:bg-blue-50'}`}>{label}</button>)}</div>
        <div className="divide-y divide-slate-100 rounded-2xl border-2 border-[#003399] bg-white px-4">
          {visibleOpeningRows.map(({ customer, amount }) => <article key={customer.id} className="flex items-center justify-between gap-3 py-4"><div className="min-w-0"><p className="truncate text-sm font-black text-slate-900">{customer.name}</p><p className="mt-1 text-xs text-slate-500">{customer.phone || 'No mobile added'}</p></div><p className={`shrink-0 text-sm font-black ${amount >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>{amount < 0 ? '−' : '+'}{formatCurrency(Math.abs(amount))}</p></article>)}
          {!visibleOpeningRows.length && <p className="py-10 text-center text-sm font-semibold text-slate-500">No family accounts match this opening balance filter.</p>}
        </div>
      </> : view === 'statement' ? <>
        <div className="mb-4 grid grid-cols-3 gap-2"><div className="rounded-xl border border-slate-200 bg-white p-3"><p className="text-[10px] font-bold text-slate-500">Credit</p><p className="mt-1 text-sm font-black text-emerald-700">{formatCurrency(statementCredits)}</p></div><div className="rounded-xl border border-slate-200 bg-white p-3"><p className="text-[10px] font-bold text-slate-500">Debit</p><p className="mt-1 text-sm font-black text-red-600">{formatCurrency(statementDebits)}</p></div><div className="rounded-xl border border-slate-200 bg-white p-3"><p className="text-[10px] font-bold text-slate-500">Net Balance</p><p className={`mt-1 text-sm font-black ${runningBalance >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>{runningBalance < 0 ? '−' : ''}{formatCurrency(Math.abs(runningBalance))}</p></div></div>
        <div className="overflow-x-auto rounded-2xl border-2 border-[#003399] bg-white">
          <table className="w-full min-w-[760px] text-left text-xs"><thead className="bg-blue-50 text-[#003399]"><tr><th className="px-3 py-3 font-black">Date</th><th className="px-3 py-3 font-black">Description</th><th className="px-3 py-3 text-right font-black">Credit (Pay-In)</th><th className="px-3 py-3 text-right font-black">Debit (Pay-Out)</th><th className="px-3 py-3 text-right font-black">Balance</th></tr></thead><tbody className="divide-y divide-slate-100">{statementRows.map((row, index) => <tr key={`${row.date}-${index}`}><td className="whitespace-nowrap px-3 py-3 text-slate-600">{row.date}</td><td className="px-3 py-3 font-semibold text-slate-800">{row.description}</td><td className="whitespace-nowrap px-3 py-3 text-right font-bold text-emerald-700">{row.credit === undefined ? '—' : formatCurrency(row.credit)}</td><td className="whitespace-nowrap px-3 py-3 text-right font-bold text-red-600">{row.debit === undefined ? '—' : formatCurrency(row.debit)}</td><td className={`whitespace-nowrap px-3 py-3 text-right font-black ${row.balance >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>{row.balance < 0 ? '−' : ''}{formatCurrency(Math.abs(row.balance))}</td></tr>)}</tbody></table>
          {!statementRows.length && <p className="py-10 text-center text-sm font-semibold text-slate-500">No Pay-In or Pay-Out transactions in this period.</p>}
        </div>
      </> : <>
        <div className="mb-4 rounded-xl bg-[#003399] px-4 py-3 text-white"><span className="text-sm font-bold">{visibleTransactions.length} {visibleTransactions.length === 1 ? 'Transaction' : 'Transactions'}</span><span className="float-right text-sm font-black">{formatCurrency(transactionTotal)}</span></div>
        <div className="divide-y divide-slate-100 rounded-2xl border-2 border-[#003399] bg-white px-4">
          {visibleTransactions.map((transaction) => <article key={`${transaction.customer.id}-${transaction.id}`} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-start gap-3"><span className={`mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl ${transaction.type === 'payin' ? 'bg-emerald-50 text-emerald-700' : 'bg-blue-50 text-[#003399]'}`}>{transaction.type === 'payin' ? <ArrowDownToLine size={17} /> : <ArrowUpFromLine size={17} />}</span><div className="min-w-0"><p className="truncate text-sm font-black text-slate-900">{transaction.customer.name}</p><p className="mt-1 text-xs text-slate-500">{formatDate(transaction.date)}{transaction.policyNumber ? ` · Policy ${transaction.policyNumber}` : ' · Family Account'}</p><p className="mt-1 text-xs text-slate-600">{transaction.remarks}</p></div></div>
            <div className="flex shrink-0 items-center justify-between gap-3 sm:justify-end"><p className={`text-sm font-black ${transaction.type === 'payin' ? 'text-emerald-700' : 'text-[#003399]'}`}>{transaction.type === 'payin' ? '+' : '−'}{formatCurrency(transaction.amount)}</p><div className="flex items-center gap-1"><button type="button" onClick={() => onEdit(transaction.customer, transaction)} aria-label="Edit transaction" title="Edit" className="rounded-lg p-2 text-[#003399] hover:bg-blue-50"><Pencil size={15} /></button><button type="button" onClick={() => onDelete(transaction.customer.id, transaction)} aria-label="Delete transaction" title="Delete" className="rounded-lg p-2 text-red-600 hover:bg-red-50"><Trash2 size={15} /></button></div></div>
          </article>)}
          {!visibleTransactions.length && <p className="py-10 text-center text-sm font-semibold text-slate-500">No transactions in this period.</p>}
        </div>
      </>}
  </div>;
}

function ActionButton({ label, helper, icon, onClick }: { label: string; helper: string; icon: ReactNode; onClick: () => void }) {
  return <button onClick={onClick} className="group flex items-center justify-between rounded-2xl border-2 border-[#003399] bg-white p-4 text-left shadow-sm ring-1 ring-slate-200 transition hover:-translate-y-0.5 hover:shadow-lg hover:ring-blue-200"><span className="flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-xl bg-[#003399] text-white transition group-hover:bg-[#1E3A8A]">{icon}</span><span><span className="block text-sm font-black text-slate-950">{label}</span><span className="mt-0.5 block text-xs text-slate-500">{helper}</span></span></span><Plus size={18} className="text-slate-300 transition group-hover:rotate-90 group-hover:text-[#003399]" /></button>;
}

function ProfileView({ customer, onBack }: { customer: Customer; onBack: () => void }) {
  const familyTransactions = customer.transactions.filter((transaction) => transaction.ledgerScope !== 'policy');
  const payin = familyTransactions.filter((transaction) => transaction.type === 'payin' && transaction.category !== 'customer-self-paid').reduce((sum, transaction) => sum + transaction.amount, 0);
  const payout = familyTransactions.filter((transaction) => transaction.type === 'payout' && transaction.category !== 'customer-self-paid').reduce((sum, transaction) => sum + transaction.amount, 0);
  return <section><button onClick={onBack} className="mb-5 inline-flex items-center gap-2 text-sm font-bold text-[#003399] hover:underline"><ArrowLeft size={17} />Back to dashboard</button><div className="mb-6 rounded-3xl border-2 border-[#FFD700] bg-[#003399] p-5 text-white shadow-[0_0_12px_rgba(250,204,21,0.35)] sm:p-7"><div className="flex items-start justify-between gap-4"><div className="flex items-center gap-4"><div className="grid h-14 w-14 place-items-center rounded-2xl bg-[#EAB308] text-lg font-black text-[#003399]">{customer.name.split(' ').map((part) => part[0]).join('').slice(0, 2)}</div><div><h2 className="text-2xl font-black tracking-tight">{customer.name}</h2><div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-blue-100"><span className="inline-flex items-center gap-1"><Phone size={12} />{customer.phone}</span><span className="inline-flex items-center gap-1"><MapPin size={12} />{customer.city}</span></div></div></div><UserRound className="hidden text-blue-200 sm:block" size={24} /></div><div className="mt-7 grid grid-cols-3 gap-2 sm:gap-4"><div><p className="text-[10px] font-bold uppercase tracking-wider text-blue-200">Paid in</p><p className="mt-1 text-base font-black text-emerald-300 sm:text-xl">{formatCurrency(payin)}</p></div><div><p className="text-[10px] font-bold uppercase tracking-wider text-blue-200">Paid out</p><p className="mt-1 text-base font-black text-amber-300 sm:text-xl">{formatCurrency(payout)}</p></div><div><p className="text-[10px] font-bold uppercase tracking-wider text-blue-200">Net balance</p><p className={`mt-1 text-base font-black sm:text-xl ${payin - payout >= 0 ? 'text-emerald-300' : 'text-red-300'}`}>{payin - payout < 0 ? '-' : ''}{formatCurrency(Math.abs(payin - payout))}</p></div></div></div><div className="mb-6 rounded-3xl border-2 border-[#003399] bg-white p-5 shadow-sm sm:p-6"><div className="mb-5 flex items-center justify-between"><div><p className="text-xs font-bold uppercase tracking-[0.16em] text-slate-400">Policy register</p><h3 className="mt-1 text-lg font-extrabold">Linked policies</h3></div><span className="rounded-full bg-blue-50 px-3 py-1.5 text-xs font-bold text-[#003399]">{customer.policies.length} policies</span></div><div className="grid gap-3 md:grid-cols-2">{customer.policies.map((policy) => <div key={policy.number} className="rounded-2xl border border-slate-100 bg-slate-50 p-4"><div className="flex items-start justify-between gap-3"><div><p className="font-mono text-sm font-black tracking-wider text-[#003399]">{policy.number}</p><p className="mt-1 text-sm font-bold text-slate-900">{policy.plan}</p></div><span className="rounded-lg bg-white px-2 py-1 text-[10px] font-bold text-slate-500">{policy.mode}</span></div><div className="mt-4 grid grid-cols-2 gap-3 text-xs"><div><p className="text-slate-400">DOC</p><p className="mt-1 font-bold text-slate-700">{formatDate(policy.doc)}</p></div><div><p className="text-slate-400">Annual premium</p><p className="mt-1 font-bold text-slate-700">{formatCurrency(policy.premium)}</p></div></div></div>)}</div></div><div className="rounded-3xl border-2 border-[#003399] bg-white p-5 shadow-sm sm:p-6"><div className="mb-5 flex items-center gap-3"><div className="grid h-10 w-10 place-items-center rounded-xl bg-blue-50 text-[#003399]"><FileText size={19} /></div><div><p className="text-xs font-bold uppercase tracking-[0.16em] text-slate-400">Account history</p><h3 className="mt-1 text-lg font-extrabold">Policy ledger</h3></div></div>  <div className="divide-y divide-slate-100">{familyTransactions.map((transaction) =>  <div key={transaction.id} className="flex items-start gap-3 py-4 first:pt-0 last:pb-0"><div className={`mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl ${transaction.type === 'payin' ? 'bg-emerald-50 text-emerald-700' : 'bg-blue-50 text-[#003399]'}`}>{transaction.type === 'payin' ? <ArrowDownToLine size={16} /> : <ArrowUpFromLine size={16} />}</div><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-bold text-slate-900">{transaction.remarks}</p><p className={`text-sm font-black ${transaction.type === 'payin' ? 'text-emerald-700' : 'text-[#003399]'}`}>{transaction.type === 'payin' ? '+' : '-'}{formatCurrency(transaction.amount)}</p></div><p className="mt-1 text-xs text-slate-500">{formatDate(transaction.date)} · Policy {transaction.policyNumber}{transaction.transactionId ? ` · ${transaction.transactionId}` : ''}</p></div></div>)}</div></div></section>;
}

type TransactionModalProps = {
  homeLedgerMode: 'policy' | 'family';
  type: TransactionType;
  query: string;
  setQuery: (value: string) => void;
  results: SearchResult[];
  customer: Customer | null;
  form: FormState;
  updateForm: (key: keyof FormState, value: string) => void;
  onSelect: (result: SearchResult) => void;
  onClose: () => void;
  onSave: () => void;
  fileName: string;
  onUpload: (event: ChangeEvent<HTMLInputElement>) => void;
  extracted: ExtractedReceipt | null;
  checkedFields: Record<ReceiptField, boolean>;
  onToggleField: (field: ReceiptField) => void;
  defaultBranchCode: string;
  accounts: FinancialAccount[];
  onPaymentMethodChange: (method: string) => void;
  attachment: ReceiptAttachment | null;
  onAttachmentNameChange: (value: string) => void;
  onRemoveAttachment: () => void;
};

function TransactionModal({ homeLedgerMode, type, query, setQuery, results, customer, form, updateForm, onSelect, onClose, onSave, fileName, onUpload, extracted, checkedFields, onToggleField, defaultBranchCode, attachment, onAttachmentNameChange, onRemoveAttachment }: TransactionModalProps) {
  const isPayin = type === 'payin';
  return <div className="fixed inset-0 z-40 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-sm sm:items-center sm:p-4"><div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-3xl border-2 border-[#003399] bg-slate-50 shadow-2xl sm:rounded-3xl"><div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-5 py-4 sm:px-7"><div><p className="text-[10px] font-black uppercase tracking-[0.2em] text-[#003399]">New transaction</p><h2 className="mt-1 text-lg font-black text-slate-950">{isPayin ? 'Record customer Pay-In' : 'Record LIC Pay-Out'}</h2></div><button onClick={onClose} className="rounded-full p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-900" aria-label="Close"><X size={20} /></button></div><div className="p-5 sm:p-7">{!customer ? <div><div className="mb-5 rounded-2xl bg-blue-50 p-4 text-sm text-[#003399]"><p className="font-bold">Search before entering payment details</p><p className="mt-1 text-xs leading-5 text-blue-800/70">Type at least 3 letters of a name or 3 digits from a policy number to continue.</p></div><div className="relative"><Search className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} /><input autoFocus value={query} onChange={(event) => setQuery(homeLedgerMode === 'policy' ? event.target.value.replace(/\D/g, '').slice(0, 9) : event.target.value)} inputMode={homeLedgerMode === 'policy' ? 'numeric' : undefined} maxLength={homeLedgerMode === 'policy' ? 9 : undefined} placeholder={homeLedgerMode === 'policy' ? 'Enter 9-digit policy number' : 'Search family account name or mobile'} className="h-14 w-full rounded-2xl border border-slate-200 bg-white pl-12 pr-4 text-sm font-medium outline-none focus:border-[#003399] focus:ring-4 focus:ring-blue-100" /></div>{query.length > 0 && query.length < 3 && <p className="mt-3 text-xs font-semibold text-amber-700">Keep typing {3 - query.length} more character{3 - query.length === 1 ? '' : 's'}.</p>}<div className="mt-3 space-y-2">{results.map((result) => <button key={`${result.customer.id}-${result.policy?.number ?? 'customer'}`} onClick={() => onSelect(result)} className="flex w-full items-center justify-between gap-3 rounded-2xl border-2 border-[#003399] bg-white p-4 text-left transition hover:border-blue-200 hover:bg-blue-50"><span className="flex min-w-0 items-center gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-blue-50 text-[#003399]"><UserRound size={17} /></span><span className="min-w-0"><span className="block truncate text-sm font-black">{result.customer.name}</span><span className="mt-1 block truncate text-xs text-slate-500">{result.policy ? `${result.policy.number} · ${result.policy.plan}` : `${result.customer.policies.map((policy) => policy.number).join(' · ')}`}</span></span></span><ChevronRight size={17} className="shrink-0 text-slate-300" /></button>)}{query.length >= 3 && !results.length && <div className="py-8 text-center text-sm text-slate-500">No matching customer or policy found.</div>}</div>  </div> : <TransactionForm type={type} customer={customer} form={form} updateForm={updateForm} onSave={onSave} fileName={fileName} onUpload={onUpload} extracted={extracted} checkedFields={checkedFields} onToggleField={onToggleField} defaultBranchCode={defaultBranchCode} attachment={attachment} onAttachmentNameChange={onAttachmentNameChange} onRemoveAttachment={onRemoveAttachment} />}</div></div></div>;
}

function TransactionForm({ type, customer, form, updateForm, onSave, fileName, onUpload, extracted, checkedFields, onToggleField, defaultBranchCode, accounts, onPaymentMethodChange, attachment, onAttachmentNameChange, onRemoveAttachment }: { type: TransactionType; customer: Customer; form: FormState; updateForm: (key: keyof FormState, value: string) => void; onSave: () => void; fileName: string; onUpload: (event: ChangeEvent<HTMLInputElement>) => void; extracted: ExtractedReceipt | null; checkedFields: Record<ReceiptField, boolean>; onToggleField: (field: ReceiptField) => void; defaultBranchCode: string; accounts?: FinancialAccount[]; onPaymentMethodChange?: (method: string) => void; attachment: ReceiptAttachment | null; onAttachmentNameChange: (value: string) => void; onRemoveAttachment: () => void }) {
  const [previewOpen, setPreviewOpen] = useState(false);
  const contextAccounts = useContext(PaymentAccountsContext);
  const availableAccounts = accounts ?? contextAccounts;
  const isPayin = type === 'payin';
  const changePaymentMethod = (method: string) => {
    if (onPaymentMethodChange) onPaymentMethodChange(method);
    else {
      updateForm('paymentMethod', method);
      updateForm('paymentAccountId', method === 'Cash' ? 'cash' : availableAccounts.find((account) => account.id !== 'cash')?.id ?? '');
    }
  };
  const commitAmount = (key: 'amount' | 'premiumAmount' | 'lateFee' | 'extraCharges' | 'discountAmount', value: string) => updateForm(key, formatAmountInput(value));
  const formatOnEnter = (key: 'amount' | 'premiumAmount' | 'lateFee' | 'extraCharges' |'discountAmount') => (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return;
    commitAmount(key, event.currentTarget.value);
    event.currentTarget.blur();
  };
  return <div>
    <div className="mb-5 flex items-center gap-3 rounded-2xl border-2 border-[#003399] bg-white p-4"><div className="grid h-10 w-10 place-items-center rounded-xl bg-[#003399] text-white"><UserRound size={18} /></div><div className="min-w-0 flex-1"><p className="truncate text-sm font-black">{customer.name}</p><p className="mt-1 truncate text-xs text-slate-500">{customer.phone} · {customer.city}</p></div><span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-700">Selected</span></div>
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Policy number"><select value={form.policyNumber} onChange={(event) => { const selected = customer.policies.find((policy) => policy.number === event.target.value); updateForm('policyNumber', event.target.value); if (!isPayin) { updateForm('collectingBranchCode', selected?.servicingBranchCode || defaultBranchCode); updateForm('premiumAmount', selected?.premium ? String(selected.premium) : ''); } }} className="field"><option value="">Choose policy</option>{customer.policies.map((policy) => <option key={policy.number} value={policy.number}>{policy.number} · {policy.plan}</option>)}</select></Field>
      {isPayin ? <Field label="Amount (₹)"><input type="text" inputMode="decimal" value={form.amount} onChange={(event) => updateForm('amount', event.target.value)} onBlur={(event) => commitAmount('amount', event.currentTarget.value)} onKeyDown={formatOnEnter('amount')} placeholder="e.g. 12000.00" className="field" /></Field> : <Field label="Transaction ID (optional)"><input value={form.transactionId} onChange={(event) => updateForm('transactionId', event.target.value)} placeholder="Auto-generated 8-digit ID if blank" className="field" /></Field>}
      {!isPayin && <Field label="Collecting Branch Code"><input value={form.collectingBranchCode} onChange={(event) => updateForm('collectingBranchCode', event.target.value)} placeholder="164" className="field" /></Field>}
      <Field label={isPayin ? 'Date' : 'Payment date'}><input type="date" value={form.date} onChange={(event) => updateForm('date', event.target.value)} className="field" /></Field>
      {!isPayin && <Field label="Payment time"><input type="time" step="1" value={form.paymentTime} onChange={(event) => updateForm('paymentTime', event.target.value)} className="field" /></Field>}
      {isPayin && <Field label="Payment method"><select value={form.paymentMethod} onChange={(event) => changePaymentMethod(event.target.value)} className="field"><option>Cash</option><option>UPI</option><option>Banks</option><option>Cheque</option><option>Credit / Debit Card</option></select></Field>}
      {isPayin && form.paymentMethod !== 'Cash' && <Field label="Payment account"><select required value={form.paymentAccountId} onChange={(event) => updateForm('paymentAccountId', event.target.value)} className="field"><option value="">Choose account</option>{availableAccounts.filter((account) => account.id !== 'cash').map((account) => <option key={account.id} value={account.id}>{formatAccountDropdownLabel(account)}</option>)}</select></Field>}
      {isPayin && <Field label="Reference Note" wide><input type="text" value={form.referenceNote} onChange={(event) => updateForm('referenceNote', event.target.value)} placeholder="Optional reference note" className="field" /></Field>}
    </div>
    {!isPayin && <>
      <div className="my-6 border-t border-slate-200 pt-6">
        <div className="mb-3 flex items-center justify-between"><div><p className="text-sm font-black text-slate-950">Import & audit receipt</p><p className="mt-1 text-xs text-slate-500">Upload a LIC PDF or text receipt to prefill fields.</p></div><FileCheck2 size={21} className="text-[#003399]" /></div>
        <label className="flex cursor-pointer items-center justify-center gap-2 rounded-2xl border border-dashed border-blue-200 bg-blue-50/60 px-4 py-5 text-sm font-bold text-[#003399] transition hover:bg-blue-50"><UploadCloud size={20} />{fileName || 'Choose receipt file'}<input type="file" accept=".pdf,.txt,application/pdf,text/plain" onChange={onUpload} className="hidden" /></label>
        {extracted && <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-4"><div className="mb-3 flex items-center justify-between"><p className="text-xs font-black uppercase tracking-wider text-slate-500">Audit checklist</p><span className="text-[10px] font-bold text-emerald-700">Review before import</span></div><div className="grid gap-2 sm:grid-cols-2">{([['transactionId', 'Transaction ID'], ['date', 'Payment Date'], ['premiumAmount', 'Premium Amount'], ['lateFee', 'Late Fee'], ['taxGst', 'Extra Charges / GST'], ['installments', 'No. of Installments']] as [ReceiptField, string][]).map(([field, label]) => <button key={field} onClick={() => onToggleField(field)} className="flex items-center gap-3 rounded-xl bg-slate-50 p-3 text-left"><span className={`grid h-5 w-5 shrink-0 place-items-center rounded-md border ${checkedFields[field] ? 'border-[#003399] bg-[#003399] text-white' : 'border-slate-300 bg-white text-transparent'}`}><Check size={13} strokeWidth={3} /></span><span className="min-w-0"><span className="block text-xs font-bold text-slate-600">{label}</span><span className="mt-0.5 block truncate text-xs font-black text-slate-900">{extracted[field] || 'Not found'}</span></span></button>)}</div></div>}
      </div>
    <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Number of installments"><input type="number" min="1" value={form.installments} onChange={(event) => updateForm('installments', event.target.value)} className="field" /></Field>
        <Field label="Basic premium (₹)"><input type="text" inputMode="decimal" value={form.premiumAmount} onChange={(event) => updateForm('premiumAmount', event.target.value)} onBlur={(event) => commitAmount('premiumAmount', event.currentTarget.value)} onKeyDown={formatOnEnter('premiumAmount')} placeholder="0.00" className="field" /></Field>
        <div className="block text-xs font-bold text-slate-600">
          <span>Late fee (₹)</span>
          <div className="mt-1.5 flex items-center gap-2">
            <input
              type="text"
              inputMode="decimal"
              value={form.lateFee}
              onChange={(event) => updateForm('lateFee', event.target.value)}
              onBlur={(event) => commitAmount('lateFee', event.currentTarget.value)}
              onKeyDown={formatOnEnter('lateFee')}
              className="field min-w-0 flex-1"
              placeholder="0"
            />
            <label className="flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-black text-[#003399] hover:bg-blue-50">
              <input
                type="checkbox"
                checked={form.roundOffCharges === 'true'}
                onChange={(event) => updateForm('roundOffCharges', event.target.checked ? 'true' : 'false')}
                className="h-4 w-4 accent-[#003399]"
              />
              R/O
            </label>
            <button
              type="button"
              onClick={() => {
                const next = form.discountWaived !== 'true';
                updateForm('discountWaived', next ? 'true' : 'false');
                if (next) {
                  updateForm('discountAmount', form.lateFee || '0');
                } else {
                  updateForm('discountAmount', '0');
                }
              }}
              className={`inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl border-2 px-3 text-xs font-black transition ${
                form.discountWaived === 'true'
                  ? 'border-[#003399] bg-[#003399] text-white'
                  : 'border-slate-300 bg-slate-50 text-slate-700 hover:bg-blue-50'
              }`}
            >
              <span className={`inline-block h-3.5 w-3.5 rounded border ${form.discountWaived === 'true' ? 'border-[#FFD700] bg-[#FFD700]' : 'border-slate-400 bg-white'}`} />
              Discount
            </button>
          </div>
          {form.discountWaived === 'true' && (
            <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-blue-200 bg-blue-50/60 p-2.5">
              <span className="shrink-0 text-[11px] font-black text-[#003399]">Discount (₹):</span>
              <input
                type="text"
                inputMode="decimal"
                value={form.discountAmount ?? ''}
                onChange={(event) => updateForm('discountAmount', event.target.value)}
                onBlur={(event) => commitAmount('discountAmount', event.currentTarget.value)}
                onKeyDown={formatOnEnter('discountAmount')}
                className="field h-9 w-28 bg-white text-xs font-black text-[#003399]"
                placeholder="0"
              />
              <span className="text-[11px] font-semibold text-slate-600">
                Net Late Fee: ₹{Math.max(0, Number(String(form.lateFee || '0').replace(/,/g, '')) - Number(String(form.discountAmount || '0').replace(/,/g, ''))).toLocaleString('en-IN')}
              </span>
            </div>
          )}
        </div>
        <Field label="Extra charges / GST (₹)"><input type="text" inputMode="decimal" value={form.extraCharges} onChange={(event) => updateForm('extraCharges', event.target.value)} onBlur={(event) => commitAmount('extraCharges', event.currentTarget.value)} onKeyDown={formatOnEnter('extraCharges')} className="field" /></Field>
      </div>
    </>}
    {isPayin && <p className="mt-4 rounded-xl bg-slate-100 px-3 py-2 text-xs text-slate-500">This collection will be added to {customer.name}'s Pay-In immediately.</p>}
    {isPayin && <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
      <label className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-lg border-2 border-[#003399] px-3 text-xs font-black text-[#003399] transition hover:bg-blue-50"><Plus size={15} />Attach File<input type="file" accept="application/pdf,image/*,.pdf" onChange={onUpload} className="hidden" /></label>
      {attachment && <>
        <input aria-label="Custom Document Name" value={attachment.customName} onChange={(event) => onAttachmentNameChange(event.target.value)} className="h-10 w-40 rounded-lg border border-slate-200 px-2 text-xs font-semibold outline-none focus:border-[#003399]" placeholder="Custom document name" />
        <button type="button" onClick={() => setPreviewOpen(true)} className="max-w-40 truncate rounded-full bg-blue-50 px-3 py-2 text-xs font-black text-[#003399] underline decoration-dotted underline-offset-2">{attachment.customName || 'Receipt attachment'}</button>
        <button type="button" onClick={onRemoveAttachment} aria-label="Delete attachment" className="rounded-lg p-2 text-red-600 hover:bg-red-50"><Trash2 size={16} /></button>
      </>}
    </div>}
    {!isPayin && <p className="mt-4 rounded-xl bg-slate-100 px-3 py-2 text-xs text-slate-500">Total Paid Amount: <span className="font-black text-slate-900">{formatCurrencyPrecise(Number(form.premiumAmount || 0) * Math.max(1, Number(form.installments) || 1) + Number(form.lateFee || 0) + Number(form.extraCharges || 0))}</span></p>}
    <button onClick={onSave} className="mt-6 flex h-13 w-full items-center justify-center gap-2 rounded-2xl bg-[#003399] px-4 py-3.5 text-sm font-black text-white shadow-lg shadow-blue-950/15 transition hover:bg-[#1E3A8A]">{isPayin ? <ArrowDownToLine size={18} /> : <CheckCircle2 size={18} />}{isPayin ? 'Save Pay-In' : 'Save LIC Pay-Out'}</button>
    {previewOpen && attachment && <ReceiptAttachmentPreview attachment={attachment} onClose={() => setPreviewOpen(false)} onDelete={onRemoveAttachment} />}
  </div>;
}

function PayoutTransactionModal({ isEditing = false, homeLedgerMode, query, setQuery, results, customer, form, updateForm, onSelect, onClose, onSave, accounts, attachment, onUpload, onAttachmentNameChange, onRemoveAttachment, onPaymentMethodChange, onPolicyChange, onDueFromMonthChange, onDueToMonthChange, defaultBranchCode }: {
  isEditing?: boolean;
  homeLedgerMode: 'policy' | 'family';
  query: string;
  setQuery: (value: string) => void;
  results: SearchResult[];
  customer: Customer | null;
  form: FormState;
  updateForm: (key: keyof FormState, value: string) => void;
  onSelect: (result: SearchResult) => void;
  onClose: () => void;
  onSave: () => void;
  accounts: FinancialAccount[];
  attachment: ReceiptAttachment | null;
  onUpload: (event: ChangeEvent<HTMLInputElement>) => void;
  onAttachmentNameChange: (value: string) => void;
  onRemoveAttachment: () => void;
  onPaymentMethodChange: (method: string) => void;
  onPolicyChange: (policyNumber: string) => void;
  onDueFromMonthChange: (month: string) => void;
  onDueToMonthChange: (month: string) => void;
  defaultBranchCode: string;
}) {
  return <div className="fixed inset-0 z-40 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-sm sm:items-center sm:p-4">
    <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-t-3xl border-2 border-[#003399] bg-slate-50 shadow-2xl sm:rounded-3xl">
      <header className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-5 py-3 sm:px-6">
       <div><p className="text-[10px] font-black uppercase tracking-[0.2em] text-[#003399]">{isEditing ? 'Edit transaction' : 'New transaction'}</p><h2 className="mt-1 text-lg font-black text-slate-950">{isEditing ? 'Edit LIC Pay-Out' : 'Record LIC Pay-Out'}</h2></div>
        <button onClick={onClose} className="rounded-full p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-900" aria-label="Close"><X size={20} /></button>
      </header>
      <div className="p-4 sm:p-6">
        {!customer ? <div>
          <div className="mb-5 rounded-2xl bg-blue-50 p-4 text-sm text-[#003399]"><p className="font-bold">Search for a policyholder</p><p className="mt-1 text-xs leading-5 text-blue-800/70">Type at least 3 letters of a name or 3 digits from a policy number.</p></div>
          <div className="relative"><Search className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} /><input autoFocus value={query} onChange={(event) => setQuery(homeLedgerMode === 'policy' ? event.target.value.replace(/\D/g, '').slice(0, 9) : event.target.value)} inputMode={homeLedgerMode === 'policy' ? 'numeric' : undefined} maxLength={homeLedgerMode === 'policy' ? 9 : undefined} placeholder={homeLedgerMode === 'policy' ? 'Enter 9-digit policy number' : 'Search family account name or mobile'} className="h-12 w-full rounded-xl border border-slate-200 bg-white pl-12 pr-4 text-sm font-medium outline-none focus:border-[#003399] focus:ring-4 focus:ring-blue-100" /></div>
          <div className="mt-3 space-y-2">{results.map((result) => <button key={`${result.customer.id}-${result.policy?.number ?? 'customer'}`} onClick={() => onSelect(result)} className="flex w-full items-center justify-between gap-3 rounded-xl border-2 border-[#003399] bg-white p-3 text-left transition hover:bg-blue-50"><span className="min-w-0"><span className="block truncate text-sm font-black">{result.customer.name}</span><span className="mt-1 block truncate text-xs text-slate-500">{result.policy ? `${result.policy.number} · ${result.policy.plan}` : 'No linked policy'}</span></span><ChevronRight size={17} className="shrink-0 text-slate-300" /></button>)}{query.length >= 3 && !results.length && <div className="py-8 text-center text-sm text-slate-500">No matching customer or policy found.</div>}</div>
        </div> : <PayoutForm isEditing={isEditing} customer={customer} form={form} updateForm={updateForm} onSave={onSave} accounts={accounts} attachment={attachment} onUpload={onUpload} onAttachmentNameChange={onAttachmentNameChange} onRemoveAttachment={onRemoveAttachment} onPaymentMethodChange={onPaymentMethodChange} onPolicyChange={onPolicyChange} onDueFromMonthChange={onDueFromMonthChange} onDueToMonthChange={onDueToMonthChange} defaultBranchCode={defaultBranchCode} />}
      </div>
    </div>
  </div>;
}

function PayoutForm({ isEditing = false, customer, form, updateForm, onSave, accounts, attachment, onUpload, onAttachmentNameChange, onRemoveAttachment, onPaymentMethodChange, onPolicyChange, onDueFromMonthChange, onDueToMonthChange, defaultBranchCode }: {
  isEditing?: boolean;
  customer: Customer;
  form: FormState;
  updateForm: (key: keyof FormState, value: string) => void;
  onSave: () => void;
  accounts: FinancialAccount[];
  attachment: ReceiptAttachment | null;
  onUpload: (event: ChangeEvent<HTMLInputElement>) => void;
  onAttachmentNameChange: (value: string) => void;
  onRemoveAttachment: () => void;
  onPaymentMethodChange: (method: string) => void;
  onPolicyChange: (policyNumber: string) => void;
  onDueFromMonthChange: (month: string) => void;
  onDueToMonthChange: (month: string) => void;
  defaultBranchCode: string;
}) {
  const [previewOpen, setPreviewOpen] = useState(false);
  const [discountOpen, setDiscountOpen] = useState(() => form.discountWaived === 'true' || Number(String(form.discountAmount || '0').replace(/,/g, '')) > 0);
  const commitLateFee = (value: string) => updateForm('lateFee', formatAmountInput(value));
  const formatLateFeeOnEnter = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return;
    commitLateFee(event.currentTarget.value);
    event.currentTarget.blur();
  };
  const policy = customer.policies.find((item) => item.number === form.policyNumber);
  const installments = Math.max(1, Number(form.installments) || 1);
  const basicPremium = Number(form.premiumAmount || 0) * installments;
  const enteredDiscount = Math.max(0, Number(String(form.discountAmount || '0').replace(/,/g, '')) || 0);
  const payableCharges = Math.max(0, (Number(form.lateFee || 0) + Number(form.extraCharges || 0)));
  const nextDueDate = policy && form.dueTo ? advancePolicyDueDate(form.dueTo, policy.mode) : '';
  const paymentAccounts = form.paymentMethod === 'Cash' ? [] : accounts.filter((account) => account.id !== 'cash');
  const bankAccounts = accounts.filter((account) => account.id !== 'cash');
  const planTableTerm = policy ? `Plan ${policy.planNumber || policy.plan.match(/\d{3,}/)?.[0] || '—'} · ${policy.ppt ?? '—'}-${policy.term ?? '—'}` : '—';

  return <div>
    {/* ਉੱਪਰਲਾ ਹੈਡਰ (Compact + Always-Visible Policy Dropdown) */}
    <div className="mb-3 rounded-xl border border-blue-200 bg-white px-3 py-2.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-black uppercase tracking-wider text-[#003399]">Policyholder / Policy</p>
          {customer.policies.length > 1 ? (
            <select
              aria-label="Choose policy"
              value={form.policyNumber}
              onChange={(event) => onPolicyChange(event.target.value)}
              className="field mt-1 h-9 w-full max-w-xs border-[#003399] bg-blue-50/40 text-xs font-black text-[#003399]"
            >
              {customer.policies.map((item) => (
                <option key={item.number} value={item.number}>
                  {item.number} · {item.holderName || customer.name} ({item.planNumber || item.plan})
                </option>
              ))}
            </select>
          ) : (
            <h3 className="mt-0.5 truncate text-sm font-black text-slate-950">
              {policy?.holderName || customer.name}{' '}
              {policy ? <span className="text-xs font-bold text-[#003399]">({policy.number})</span> : null}
            </h3>
          )}
          <label className="mt-1.5 inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-black text-[#003399]">
            <input
              type="checkbox"
              checked={form.isSelfPaid === 'true'}
              onChange={(event) => updateForm('isSelfPaid', event.target.checked ? 'true' : 'false')}
              className="h-3.5 w-3.5 accent-[#003399]"
            />
            Policyholder Self Pay-Out
          </label>
        </div>

        <div className="shrink-0 text-right">
          <p className="text-[10px] font-bold text-slate-500">{planTableTerm}</p>
          <label className="mt-1 flex items-center justify-end gap-1.5 text-[10px] font-bold text-slate-500">
            Branch
            <input
              value={form.collectingBranchCode}
              onChange={(event) => updateForm('collectingBranchCode', event.target.value)}
              placeholder={defaultBranchCode || '172'}
              className="field h-7 w-16 px-1.5 text-center text-xs font-black text-[#003399]"
            />
          </label>
        </div>
      </div>
    </div>

    {/* ਲਾਈਨ 1: Transaction ID | Payment Date */}
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <Field label="Transaction ID">
        <input value={form.transactionId} onChange={(event) => updateForm('transactionId', event.target.value)} placeholder="Reference / UTR / transaction number" className="field" />
      </Field>
      <Field label="Payment Date">
        <input type="date" value={form.date} onChange={(event) => updateForm('date', event.target.value)} className="field" />
      </Field>
    </div>

    {/* ਲਾਈਨ 2: Late Fee / Extra Charges | Basic Premium */}
   <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div className="block text-xs font-bold text-slate-500">
        <span>Late Fee / Extra Charges (₹)</span>
        <div className="mt-2 flex items-center gap-2">
          <input
            aria-label="Late Fee / Extra Charges (₹)"
            type="text"
            inputMode="decimal"
            value={form.lateFee}
            onChange={(event) => updateForm('lateFee', event.target.value)}
            onBlur={(event) => commitLateFee(event.currentTarget.value)}
            onKeyDown={formatLateFeeOnEnter}
            className="field min-w-0 flex-1"
            placeholder="0"
          />
          <label className="flex h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs font-black text-[#003399] hover:bg-blue-50">
            <input
              type="checkbox"
              checked={form.roundOffCharges === 'true'}
              onChange={(event) => updateForm('roundOffCharges', event.target.checked ? 'true' : 'false')}
              className="h-4 w-4 accent-[#003399]"
            />
            R/O
          </label>
        </div>
      </div>
      <div className="flex flex-col justify-center rounded-xl border border-blue-100 bg-white px-3 py-2">
        <p className="text-[11px] font-bold text-slate-500">Basic Premium · {installments} × {formatCurrencyPrecise(Number(form.premiumAmount || 0))}</p>
        <p className="mt-1 text-base font-black text-[#003399]">{formatCurrencyPrecise(basicPremium)}</p>
      </div>
    </div>

    {/* ਲਾਈਨ 3: No. of Installments | Receipt Type */}
    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
      <Field label="No. of Installments">
        <input type="number" min="1" step="1" value={form.installments} onChange={(event) => updateForm('installments', event.target.value)} className="field" />
      </Field>
      <Field label="Receipt Type">
        <select value={form.receiptType} onChange={(event) => updateForm('receiptType', event.target.value)} className="field">
          <option>First Premium</option>
          <option>Renewal Premium</option>
          <option>Revival Premium Receipt</option>
        </select>
      </Field>
    </div>

    {/* ਲਾਈਨ 4: Total Amount (Navy Blue + Golden Border + White Text) */}
    <div className="mt-3 rounded-2xl border-2 border-[#FFD700] bg-[#003399] px-4 py-3 text-white shadow-md">
      <p className="text-[11px] font-bold uppercase tracking-wider text-blue-100">Total Amount / Total Premium</p>
      <p className="mt-1 text-2xl font-black text-white">{formatCurrencyPrecise(basicPremium + payableCharges)}</p>
    </div>

    {/* ਲਾਈਨ 5: Due From | Due To */}
    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
      <Field label="Due From (FUP)">
        <input aria-label="Due From (FUP)" type="month" value={form.dueFrom.slice(0, 7)} onChange={(event) => onDueFromMonthChange(event.target.value)} className="field" />
      </Field>
      <Field label="Due To">
        <input aria-label="Due To" type="month" value={form.dueTo.slice(0, 7)} onChange={(event) => onDueToMonthChange(event.target.value)} className="field" />
      </Field>
    </div>

    {/* ਲਾਈਨ 6: Next Due Date */}
    <div className="mt-3 rounded-xl border border-blue-100 bg-white px-3 py-2">
      <p className="text-[11px] font-bold text-slate-500">Next Due Date</p>
      <p className="mt-1 text-sm font-black text-[#003399]">{nextDueDate ? formatDate(nextDueDate) : '—'}</p>
    </div>

    {/* ਲਾਈਨ 7: Payment Method | Payment Account */}
    {form.isSelfPaid === 'true' ? (
      <div className="mt-3">
        <Field label="Reference Transaction">
          <input
            value={form.referenceNote}
            onChange={(event) => updateForm('referenceNote', event.target.value)}
            placeholder="e.g. Paid via Google Pay, Self QR, Customer Bank..."
            className="field"
          />
        </Field>
      </div>
    ) : (
      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Payment Method">
          <select value={form.paymentMethod} onChange={(event) => onPaymentMethodChange(event.target.value)} className="field">
            <option>Cash</option>
            <option>UPI</option>
            <option>Banks</option>
            <option>Cheque</option>
            <option>Credit / Debit Card</option>
          </select>
        </Field>
        {form.paymentMethod !== 'Cash' && (
          <Field label="Payment Account">
            <select required value={form.paymentAccountId} onChange={(event) => updateForm('paymentAccountId', event.target.value)} className="field">
              <option value="">Choose account</option>
              {paymentAccounts.map((account) => <option key={account.id} value={account.id}>{formatAccountDropdownLabel(account)}</option>)}
            </select>
            {!paymentAccounts.length && <span className="mt-1 block text-[11px] text-amber-700">Add a non-cash account in Manage → Bank Accounts first.</span>}
          </Field>
        )}
      </div>
    )}

    {/* ਲਾਈਨ 8: ਨਵਾਂ Discount ਸਿਸਟਮ (By Cash / By Bank) */}
    <div className="mt-3 rounded-xl border border-blue-200 bg-blue-50/50 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-black text-[#003399]">Discount (Indirect Expense)</span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setDiscountOpen(true);
              updateForm('discountWaived', 'true');
              updateForm('discountMode', 'cash');
              updateForm('discountAccountId', 'cash');
            }}
            className={`rounded-lg border px-2.5 py-1 text-[11px] font-black transition ${discountOpen && (form.discountMode || 'cash') === 'cash' ? 'border-[#FFD700] bg-[#003399] text-white' : 'border-[#003399] bg-white text-[#003399]'}`}
          >
            By Cash
          </button>
          <button
            type="button"
            onClick={() => {
              setDiscountOpen(true);
              updateForm('discountWaived', 'true');
              updateForm('discountMode', 'bank');
            }}
            className={`rounded-lg border px-2.5 py-1 text-[11px] font-black transition ${discountOpen && form.discountMode === 'bank' ? 'border-[#FFD700] bg-[#003399] text-white' : 'border-[#003399] bg-white text-[#003399]'}`}
          >
            By Bank
          </button>
          {discountOpen && (
            <button
              type="button"
              onClick={() => {
                setDiscountOpen(false);
                updateForm('discountWaived', 'false');
                updateForm('discountAmount', '0');
                updateForm('roundOffDiscount', 'false');
              }}
              className="rounded-lg border border-red-200 bg-white px-2 py-1 text-[11px] font-black text-red-600"
            >
              Clear
            </button>
          )}
        </div>
      </div>
      {discountOpen && (
        <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="text-[11px] font-bold text-slate-600">
            Discount Amount (₹)
            <div className="mt-1 flex items-center gap-2">
              <input
                type="text"
                inputMode="decimal"
                value={form.discountAmount ?? ''}
                onChange={(event) => updateForm('discountAmount', event.target.value)}
                onBlur={(event) => updateForm('discountAmount', formatAmountInput(event.currentTarget.value))}
                className="field min-w-0 flex-1 bg-white text-xs font-black text-[#003399]"
                placeholder="0"
              />
              <label className="flex h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-black text-[#003399] hover:bg-blue-50">
                <input
                  type="checkbox"
                  checked={form.roundOffDiscount === 'true'}
                  onChange={(event) => updateForm('roundOffDiscount', event.target.checked ? 'true' : 'false')}
                  className="h-4 w-4 accent-[#003399]"
                />
                R/O
              </label>
            </div>
          </label>
          {form.discountMode === 'bank' && (
            <label className="text-[11px] font-bold text-slate-600">
              Select Bank Account
              <select
                value={form.discountAccountId ?? ''}
                onChange={(event) => updateForm('discountAccountId', event.target.value)}
                className="field mt-1 bg-white text-xs font-bold"
              >
                <option value="">Choose bank account</option>
                {bankAccounts.map((account) => (
                  <option key={account.id} value={account.id}>{formatAccountDropdownLabel(account)}</option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}
    </div>

    {/* ਲਾਈਨ 9: Attach Receipt / PDF (Compact Link) */}
    <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
      <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-black text-[#003399] underline decoration-dotted underline-offset-2 hover:text-[#1E3A8A]">
        <Plus size={14} />Attach Receipt / PDF
        <input type="file" accept="application/pdf,image/*,.pdf" onChange={onUpload} className="hidden" />
      </label>
      {attachment && (
        <>
          <input aria-label="Custom Document Name" value={attachment.customName} onChange={(event) => onAttachmentNameChange(event.target.value)} className="h-9 w-40 rounded-lg border border-slate-200 px-2 text-xs font-semibold outline-none focus:border-[#003399]" placeholder="Custom document name" />
          <button type="button" onClick={() => setPreviewOpen(true)} className="max-w-48 truncate rounded-full bg-blue-50 px-3 py-1.5 text-xs font-black text-[#003399] underline decoration-dotted underline-offset-2">{attachment.customName || 'Receipt attachment'}</button>
        </>
      )}
    </div>

    <button onClick={onSave} className="mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#003399] px-4 py-3 text-sm font-black text-white shadow-lg shadow-blue-950/15 transition hover:bg-[#1E3A8A]">
      <CheckCircle2 size={18} />{isEditing ? 'Update LIC Pay-Out' : 'Save LIC Pay-Out'}
    </button>
    {previewOpen && attachment && <ReceiptAttachmentPreview attachment={attachment} onClose={() => setPreviewOpen(false)} onDelete={onRemoveAttachment} />}
  </div>;
}

function ReceiptAttachmentPreview({ attachment, onClose, onDelete }: { attachment: ReceiptAttachment; onClose: () => void; onDelete: () => void }) {
  const extension = attachment.mimeType === 'application/pdf' ? 'pdf' : attachment.mimeType.split('/')[1] || 'image';
  const safeName = attachment.customName.trim() || 'Receipt';
  const downloadName = /\.[a-z0-9]+$/i.test(safeName) ? safeName : `${safeName}.${extension}`;
  const isImage = attachment.mimeType.startsWith('image/');
  return <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/70 p-3 backdrop-blur-sm sm:p-6">
    <section role="dialog" aria-modal="true" aria-label="Receipt file preview" className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border-2 border-[#FFD700] bg-white shadow-2xl">
      <header className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3"><div className="min-w-0"><p className="text-[10px] font-black uppercase tracking-wider text-[#003399]">File Preview</p><h3 className="truncate text-sm font-black text-slate-950">{safeName}</h3></div><button onClick={onClose} aria-label="Close preview" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X size={18} /></button></header>
      <div className="min-h-0 flex-1 overflow-auto bg-slate-100 p-3">{isImage ? <img src={attachment.dataUrl} alt={safeName} className="mx-auto max-h-[60vh] max-w-full object-contain" /> : <iframe title={safeName} src={attachment.dataUrl} className="h-[60vh] w-full rounded-lg border border-slate-200 bg-white" />}</div>
      <footer className="flex flex-wrap justify-end gap-2 border-t border-slate-200 p-3"><a href={attachment.dataUrl} download={downloadName} className="rounded-lg border border-[#003399] px-4 py-2 text-xs font-black text-[#003399] hover:bg-blue-50">Download</a><a href={attachment.dataUrl} target="_blank" rel="noreferrer" className="rounded-lg bg-[#003399] px-4 py-2 text-xs font-black text-white hover:bg-[#1E3A8A]">View</a><button onClick={() => { onDelete(); onClose(); }} className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-xs font-black text-red-700 hover:bg-red-100">Delete</button></footer>
    </section>
  </div>;
}

function Field({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) { return <label className={`block text-xs font-bold text-slate-500 ${wide ? 'sm:col-span-2' : ''}`}>{label}<span className="mt-2 block">{children}</span></label>; }

function BottomNav({ activeTab, onChange }: { activeTab: AppTab; onChange: (tab: AppTab) => void }) {
  const items: { id: AppTab; label: string; icon: ReactNode }[] = [{ id: 'home', label: 'Home', icon: <HomeIcon size={19} /> }, { id: 'policies', label: 'Family Accounts', icon: <UsersRound size={19} /> }, { id: 'list', label: 'Policy List', icon: <List size={19} /> }, { id: 'manage', label: 'Manage', icon: <WalletCards size={19} /> }];
  return <nav className="fixed bottom-0 left-0 right-0 z-30 border-t border-slate-200 bg-white/95 px-2 pb-[max(8px,env(safe-area-inset-bottom))] pt-2 shadow-[0_-8px_24px_rgba(15,23,42,0.06)] backdrop-blur"><div className="mx-auto grid max-w-lg grid-cols-4 gap-1">{items.map((item) => <button key={item.id} onClick={() => onChange(item.id)} className={`flex flex-col items-center gap-1 rounded-xl px-2 py-2 text-[10px] font-bold transition ${activeTab === item.id ? 'bg-blue-50 text-[#003399]' : 'text-slate-400 hover:bg-slate-50 hover:text-slate-700'}`}>{item.icon}<span>{item.label}</span></button>)}</div></nav>;
}

export default App;