import { useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { Download, Share2, X } from 'lucide-react';
import { defaultAdvisorSettings, normalizeRelation, type AdvisorSettings, type Customer, type Policy, type Transaction } from '@/appTypes';
import { formatAmount } from '@/lib/money';

export type LICReceiptEntry = {
  customer: Customer;
  policy: Policy;
  transaction: Transaction;
};

type Props = {
  customer?: Customer;
  policy?: Policy;
  transaction?: Transaction;
  entries?: LICReceiptEntry[];
  customers?: Customer[];
  layout?: 'single' | 'combined' | 'separate';
  onClose: () => void;
  settings?: AdvisorSettings;
};

const modeCodes: Record<string, string> = { Yearly: 'YLY', 'Half-yearly': 'HLY', Quarterly: 'QLY', Monthly: 'MLY' };
const currency = formatAmount;

const blobToBase64 = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => {
    const result = String(reader.result);
    resolve(result.replace(/^data:.*?;base64,/i, ''));
  };
  reader.onerror = () => reject(reader.error ?? new Error('The PDF could not be read.'));
  reader.readAsDataURL(blob);
});

function dateParts(value: string) {
  const [year, month, day] = value.slice(0, 10).split('-');
  return year && month && day ? { year, month, day } : null;
}

function dateDisplay(value: string) {
  const parts = dateParts(value);
  return parts ? `${parts.day}/${parts.month}/${parts.year}` : '—';
}

function acknowledgementDate(value: string) {
  if (!value || !/^(\d{4})-(\d{2})-(\d{2})/.test(value)) return '—';
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (match) {
    const [, yearText, monthText, dayText] = match;
    const year = Number(yearText);
    const month = Number(monthText);
    const day = Number(dayText);
    const date = new Date(0);
    date.setFullYear(year, month - 1, day);
    date.setHours(0, 0, 0, 0);
    if (date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day) {
      return new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: '2-digit' }).format(date);
    }
  }
  return dateDisplay(value);
}

function monthYear(value: string) {
  const parts = dateParts(value);
  return parts ? `${parts.month}/${parts.year.slice(-2)}` : '—';
}

function paymentStamp(transaction: Transaction) {
  const value = transaction.paymentDateTime || transaction.createdAt || `${transaction.date}T00:00:00`;
  const timestamp = new Date(value);
  const time = Number.isNaN(timestamp.getTime())
    ? '00:00:00'
    : new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(timestamp);
  return `${dateDisplay(transaction.date)} (${time})`;
}

function receiptHeading(receiptType?: string) {
  const type = receiptType?.trim() || 'Renewal Premium';
  return type.toUpperCase().includes('RECEIPT') ? type.toUpperCase() : `${type.toUpperCase()} RECEIPT`;
}

function numberWordsUnderThousand(value: number): string {
  const ones = ['ZERO', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE', 'TEN', 'ELEVEN', 'TWELVE', 'THIRTEEN', 'FOURTEEN', 'FIFTEEN', 'SIXTEEN', 'SEVENTEEN', 'EIGHTEEN', 'NINETEEN'];
  const tens = ['', '', 'TWENTY', 'THIRTY', 'FORTY', 'FIFTY', 'SIXTY', 'SEVENTY', 'EIGHTY', 'NINETY'];
  if (value < 20) return ones[value];
  if (value < 100) return `${tens[Math.floor(value / 10)]}${value % 10 ? ` ${ones[value % 10]}` : ''}`;
  return `${ones[Math.floor(value / 100)]} HUNDRED${value % 100 ? ` ${numberWordsUnderThousand(value % 100)}` : ''}`;
}

function amountInWords(value: number) {
  const amount = Math.max(0, value);
  const minorUnits = Math.round(amount * 100);
  let rupees = Math.floor(minorUnits / 100);
  const paise = minorUnits % 100;
  const groups: [number, string][] = [[10000000, 'CRORE'], [100000, 'LAKH'], [1000, 'THOUSAND'], [1, '']];
  const parts: string[] = [];
  groups.forEach(([unit, label]) => {
    if (rupees < unit) return;
    const count = Math.floor(rupees / unit);
    rupees %= unit;
    parts.push(`${numberWordsUnderThousand(count)}${label ? ` ${label}` : ''}`);
  });
  return `${parts.join(' ') || 'ZERO'} RUPEES AND ${numberWordsUnderThousand(paise)} PAISE`;
}

function maskMobile(phone: string) {
  const allDigits = phone.replace(/\D/g, '');
  const digits = allDigits.length > 10 ? allDigits.slice(-10) : allDigits;
  if (digits.length < 5) return '00******00';
  return `${digits.slice(0, 2)}${'*'.repeat(Math.max(4, digits.length - 4))}${digits.slice(-2)}`;
}

function safeText(value: unknown, fallback = '') {
  return typeof value === 'string' && value.trim() ? value : fallback;
}

function safeNumber(value: unknown, fallback = 0) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function safeOptionalNumber(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function safeOptionalText(value: unknown) {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

function isAbortError(error: unknown) {
  return typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError';
}

function normalizeReceiptEntry(entry: Partial<LICReceiptEntry> | null | undefined): LICReceiptEntry {
  const sourceCustomer = entry?.customer;
  const sourcePolicy = entry?.policy;
  const sourceTransaction = entry?.transaction;
  return {
    customer: {
      id: safeText(sourceCustomer?.id, '—'),
      name: safeText(sourceCustomer?.name, '—'),
      phone: safeText(sourceCustomer?.phone),
      city: safeText(sourceCustomer?.city),
      relation: safeOptionalText(sourceCustomer?.relation),
      address: safeText(sourceCustomer?.address),
      district: safeText(sourceCustomer?.district),
      state: safeText(sourceCustomer?.state),
      tehsil: safeText(sourceCustomer?.tehsil),
      pinCode: safeText(sourceCustomer?.pinCode),
      country: safeOptionalText(sourceCustomer?.country),
      accountHidden: Boolean(sourceCustomer?.accountHidden),
      email: safeOptionalText(sourceCustomer?.email),
      policies: Array.isArray(sourceCustomer?.policies) ? sourceCustomer.policies : [],
      transactions: Array.isArray(sourceCustomer?.transactions) ? sourceCustomer.transactions : [],
    },
    policy: {
      number: safeText(sourcePolicy?.number, '—'),
      plan: safeText(sourcePolicy?.plan, '—'),
      mode: safeText(sourcePolicy?.mode, '—'),
      doc: safeText(sourcePolicy?.doc),
      premium: safeNumber(sourcePolicy?.premium),
      nextDue: safeText(sourcePolicy?.nextDue),
      holderName: safeOptionalText(sourcePolicy?.holderName),
      relation: typeof sourcePolicy?.relation === 'string' ? sourcePolicy.relation : undefined,
      planNumber: safeOptionalText(sourcePolicy?.planNumber),
      term: safeOptionalNumber(sourcePolicy?.term),
      ppt: safeOptionalNumber(sourcePolicy?.ppt),
      sumAssured: safeOptionalNumber(sourcePolicy?.sumAssured),
      mobile: safeOptionalText(sourcePolicy?.mobile),
      email: safeOptionalText(sourcePolicy?.email),
    },
    transaction: {
      id: safeText(sourceTransaction?.id, '—'),
      type: sourceTransaction?.type === 'payin' ? 'payin' : 'payout',
      amount: safeNumber(sourceTransaction?.amount),
      date: safeText(sourceTransaction?.date),
      remarks: safeText(sourceTransaction?.remarks, '—'),
      policyNumber: safeText(sourceTransaction?.policyNumber, '—'),
      transactionId: safeOptionalText(sourceTransaction?.transactionId),
      collectingBranchCode: safeOptionalText(sourceTransaction?.collectingBranchCode),
      paymentMethod: safeOptionalText(sourceTransaction?.paymentMethod),
      receiptType: safeOptionalText(sourceTransaction?.receiptType),
      installments: safeOptionalNumber(sourceTransaction?.installments),
      premiumAmount: safeOptionalNumber(sourceTransaction?.premiumAmount),
      lateFee: safeOptionalNumber(sourceTransaction?.lateFee),
      extraCharges: safeOptionalNumber(sourceTransaction?.extraCharges),
      discountAmount: safeOptionalNumber(sourceTransaction?.discountAmount),
      taxGst: safeOptionalNumber(sourceTransaction?.taxGst),
      paymentDateTime: safeOptionalText(sourceTransaction?.paymentDateTime),
      dueFrom: safeOptionalText(sourceTransaction?.dueFrom),
      dueTo: safeOptionalText(sourceTransaction?.dueTo),
      updatedFup: safeOptionalText(sourceTransaction?.updatedFup),
      createdAt: safeOptionalText(sourceTransaction?.createdAt),
    },
  };
}

function ReceiptPreviewFrame({ children }: { children: ReactNode }) {
  const frameRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const [dimensions, setDimensions] = useState({ scale: 1, height: 0 });

  useLayoutEffect(() => {
    const frame = frameRef.current;
    const sheet = sheetRef.current;
    if (!frame || !sheet) return;

    const updateDimensions = () => {
      const availableWidth = Math.max(280, frame.clientWidth);
      const scale = Math.min(1, availableWidth / 794);
      const height = Math.max(100, Math.ceil(sheet.offsetHeight * scale));
      setDimensions((current) => current.scale === scale && current.height === height ? current : { scale, height });
    };
    const observer = new ResizeObserver(updateDimensions);
    observer.observe(frame);
    observer.observe(sheet);
    updateDimensions();
    return () => observer.disconnect();
  }, []);

  return <div ref={frameRef} className="lic-receipt-preview-frame" style={{ height: dimensions.height || undefined }}>
    <div ref={sheetRef} className="lic-receipt-preview-sheet" style={{ transform: `scale(${dimensions.scale})` }}>{children}</div>
  </div>;
}

function ReceiptPage({ entries, settings, combined, customers }: { entries: LICReceiptEntry[]; settings: AdvisorSettings; combined: boolean; customers?: Customer[] }) {
  const first = entries[0];
  const { customer, policy, transaction } = first;
  const holder = policy.holderName || customer.name;
  const total = entries.reduce((sum, entry) => sum + entry.transaction.amount, 0);
  const receiptTitle = combined ? 'COMBINED RECEIPT' : receiptHeading(transaction.receiptType);
  const paymentTime = paymentStamp(transaction);
  const acknowledgementDateText = acknowledgementDate(transaction.date);
  const acknowledgementTime = paymentTime.match(/\(([^)]+)\)/)?.[1] || '00:00:00';
  const targetPolicyNumber = policy.number.trim();
  const linkedFamily = customers?.find((candidate) => !candidate.accountHidden
    && candidate.policies.some((candidatePolicy) => candidatePolicy.number.trim() === targetPolicyNumber))
    ?? (!customer.accountHidden && customer.policies.some((candidatePolicy) => candidatePolicy.number.trim() === targetPolicyNumber) ? customer : undefined);
  const relationShort = normalizeRelation(typeof policy.relation === 'string' ? policy.relation : linkedFamily?.relation);
  const fullAddress = linkedFamily?.address?.trim() || '';
  const addressWords = fullAddress.split(/\s+/).filter(Boolean);
  const firstTwoAddressWords = addressWords.slice(0, 2).join(' ').replace(/,+$/, '');
  const remainingAddress = addressWords.slice(2).join(' ').replace(/^[,\s]+/, '').trim();
  const relationAddressLine = relationShort
    ? [relationShort, firstTwoAddressWords].filter(Boolean).join(' ')
    : fullAddress;
  const streetAndDistrict = [relationShort ? remainingAddress : '', linkedFamily?.district]
    .map((value) => value?.trim())
    .filter(Boolean)
    .join(', ');
  const regionLine = [linkedFamily?.state, linkedFamily?.pinCode, linkedFamily?.country]
    .map((value) => value?.trim())
    .filter(Boolean)
    .join(', ');
  const policyMobile = policy.mobile?.trim() || '';
  const familyMobile = linkedFamily?.phone?.trim() || '';
  const receiptMobile = policyMobile.replace(/\D/g, '').length >= 5
    ? policyMobile
    : familyMobile.replace(/\D/g, '').length >= 5
      ? familyMobile
      : '';
  const receiptEmail = policy.email?.trim() || linkedFamily?.email?.trim() || 'dginsurance0@gmail.com';
  const distinctHolders = new Set(entries.map((entry) => entry.policy.holderName || entry.customer.name));
  const paymentMethod = combined
    ? new Set(entries.map((entry) => entry.transaction.paymentMethod || 'Payment Gateway')).size === 1
      ? transaction.paymentMethod || 'Payment Gateway'
      : 'Multiple Payment Methods'
    : transaction.paymentMethod || 'Payment Gateway';

  return <article className="lic-receipt-print bg-white text-[10px] leading-[1.35] text-slate-900 shadow-lg">
    <div className="lic-receipt-main">
      <header className="relative border-b-2 border-[#003399] pb-2 pr-28 text-center text-[#003399]">
        <img src="/lic-logo.png" alt="LIC Logo" loading="eager" decoding="sync" className="absolute right-0 top-0 h-14 w-auto object-contain" />
        <h1 className="pt-1 text-base font-black tracking-wide sm:text-lg">LIFE INSURANCE CORPORATION OF INDIA</h1>
        <p className="mt-1 text-[11px] font-semibold">भारतीय जीवन बीमा निगम | ਭਾਰਤੀ ਜੀਵਨ ਬੀਮਾ ਨਿਗਮ</p>
        <p className="mt-2 text-xs font-black">Agency Code : {settings.agentCode}</p>
      </header>

      <section className="lic-branch-row grid grid-cols-2 gap-3 py-3 text-[9px]">
        <div className="space-y-1">
          <p><b>Collecting Branch :</b> {combined && entries.length > 1 ? 'Multiple' : transaction.collectingBranchCode || settings.defaultCollectingBranchCode}</p>
          <p><b>Transaction No :</b> {combined && entries.length > 1 ? 'Multiple Transactions' : transaction.transactionId || '—'}</p>
          <p><b>Date (Time) :</b> {combined && entries.length > 1 ? `${dateDisplay(entries[entries.length - 1].transaction.date)} – ${dateDisplay(transaction.date)}` : paymentTime}</p>
        </div>
        <div className="space-y-0.5 text-right">
          <p><b>Servicing Branch :</b> 172</p>
          <p>LIC of India, Sangrur Branch Office</p>
          <p>JEEVAN JYOTI BUILDING</p>
          <p>RAILWAY ROAD, SANGRUR</p>
          <p>SANGRUR, 148001, BO_172@LICINDIA.COM</p>
        </div>
      </section>

      <section className="lic-receipt-title-section text-center">
        <h2 className="text-sm font-black tracking-wide text-[#003399]">{receiptTitle}</h2>
        <p className="mt-2 text-left">Received with thanks ₹ {currency(total)} through {paymentMethod} from :</p>
        <p className="mt-1 text-left font-black">Smt./Ms./Shri : {combined && distinctHolders.size > 1 ? `${distinctHolders.size} Policyholders (listed below)` : holder}</p>
        <p className="mt-1 text-left">towards the following :</p>
      </section>

      <table className="lic-receipt-table w-full table-fixed border-collapse">
        <thead><tr className="bg-blue-50 text-[#003399]">
          <th className="w-[16%] border border-slate-700 p-1">Policy No / Name</th>
          <th className="w-[17%] border border-slate-700 p-1">Table / Term / D.O.C. / Agency Code</th>
          <th className="w-[15%] border border-slate-700 p-1">Inst. Premium / Mode / Sum Assured (₹)</th>
          <th className="w-[12%] border border-slate-700 p-1">No of Inst / Due From / Due To</th>
          <th className="w-[15%] border border-slate-700 p-1">Premium / Late Fee / Extra (₹)</th>
          <th className="w-[13%] border border-slate-700 p-1">CGST / SGST / Total Amt (₹)</th>
          <th className="w-[12%] border border-slate-700 p-1">Collecting Branch / Next Due Date</th>
        </tr></thead>
        <tbody>
          {entries.map((entry, index) => {
            const rowHolder = entry.policy.holderName || entry.customer.name;
            const rowTransaction = entry.transaction;
            const rowPolicy = entry.policy;
            const rowBasic = rowTransaction.premiumAmount ?? 0;
            const rowInstallments = rowTransaction.installments ?? 1;
            const rowPlan = rowPolicy.planNumber || rowPolicy.plan.match(/\d{3,}/)?.[0] || '—';
            return <tr key={`${entry.customer.id}-${rowTransaction.id}-${index}`}>
              <td className="border border-slate-700 p-1"><b>{rowPolicy.number}</b><br />{rowHolder}</td>
              <td className="border border-slate-700 p-1">{rowPlan} / {rowPolicy.ppt ?? '---'}/{rowPolicy.term || '---'}<br />{dateDisplay(rowPolicy.doc)}<br />{settings.agentCode}</td>
              <td className="border border-slate-700 p-1">{currency(rowBasic)}<br />{modeCodes[rowPolicy.mode] || rowPolicy.mode || '—'}<br />{rowPolicy.sumAssured === undefined ? '—' : currency(rowPolicy.sumAssured)}</td>
              <td className="border border-slate-700 p-1">{rowInstallments}<br />{monthYear(rowTransaction.dueFrom || rowPolicy.nextDue)}<br />{monthYear(rowTransaction.dueTo || rowTransaction.updatedFup || rowPolicy.nextDue)}</td>
              <td className="border border-slate-700 p-1">{currency(rowBasic * rowInstallments)}<br />{currency(rowTransaction.lateFee ?? 0)}<br />{currency((rowTransaction.extraCharges ?? 0) + (rowTransaction.taxGst ?? 0))}</td>
              <td className="border border-slate-700 p-1">0.00<br />0.00<br /><b>{currency(rowTransaction.amount)}</b></td>
              <td className="border border-slate-700 p-1">{combined && entries.length > 1 ? rowTransaction.collectingBranchCode || settings.defaultCollectingBranchCode : rowTransaction.collectingBranchCode || settings.defaultCollectingBranchCode}<br />{dateDisplay(rowTransaction.updatedFup || rowPolicy.nextDue)}</td>
            </tr>;
          })}
          <tr><td colSpan={5} className="border border-slate-700 p-1 font-black">{combined ? 'Grand Total' : 'Total Amount'}</td><td className="border border-slate-700 p-1 font-black">{currency(total)}</td><td className="border border-slate-700 p-1" /></tr>
        </tbody>
      </table>

      <p className="mt-3 text-[9px]">No GST has been applied on payments under this receipt.</p>
      <p className="mt-2 text-center text-[10px] font-black uppercase">{amountInWords(total)}</p>

     <section className="lic-acknowledgement grid grid-cols-2 gap-5 text-[9px]">
        <div className="space-y-1 break-words">
          <p className="lic-customer-name">{combined && distinctHolders.size > 1 ? `${distinctHolders.size} Selected Policyholders` : holder}</p>
          {!combined && <p className="lic-customer-details">{relationAddressLine || '—'}</p>}
          {!combined && (
            <div className="lic-customer-details lic-receipt-address space-y-1 pb-2">
              {streetAndDistrict || regionLine ? (
                <>
                  {streetAndDistrict && <p className="lic-receipt-address-line line-clamp-2 break-words leading-normal">{streetAndDistrict}</p>}
                  {regionLine && <p className="lic-receipt-address-line break-words leading-normal">{regionLine}</p>}
                </>
              ) : (
                <p className="lic-receipt-address-line leading-normal">—</p>
              )}
            </div>
          )}
          {!combined && <p className="lic-customer-details">Mobile : {maskMobile(receiptMobile)}</p>}
          {!combined && <p className="lic-customer-details">Email : {receiptEmail}</p>}
          {combined && <p className="lic-customer-details">Policyholder details are listed in the receipt rows above.</p>}
        </div>
        <div className="space-y-1 text-right">
          <p>Payment Acknowledgement generated through</p>
          <p>Online on {acknowledgementDateText} Time: {acknowledgementTime}</p>
          <p className="mt-4 font-black">By {settings.advisorName} ({settings.agentCode})</p>
        </div>
      </section>
    </div>

    <div className="lic-receipt-bottom">
      <p className="lic-contact-banner rounded bg-yellow-100 px-2 py-2 text-[#003399]">{settings.receiptFooterContact}</p>
      <footer className="mt-4 border-t border-slate-500 pt-2 text-center text-[9px]">
        <p>This receipt is electronically generated and no signature is required.</p>
        <p className="mt-1 font-black text-[#003399]">Har Pal Aapke Saath!</p>
        <p className="mt-2 text-right">Page 1 of 1</p>
      </footer>
    </div>
  </article>;
}

export function LICReceiptModal({ customer, policy, transaction, entries: providedEntries, customers: linkedCustomers, layout = 'single', onClose, settings = defaultAdvisorSettings }: Props) {
  const [isPrinting, setIsPrinting] = useState(false);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);
  const [downloadError, setDownloadError] = useState('');
  const [downloadMessage, setDownloadMessage] = useState('');
  const rawEntries: Array<Partial<LICReceiptEntry> | null | undefined> = Array.isArray(providedEntries) && providedEntries.length
    ? providedEntries
    : customer || policy || transaction ? [{ customer, policy, transaction }] : [];
  const entries = rawEntries.map(normalizeReceiptEntry);
  if (!entries.length) return null;

  const combined = layout === 'combined';
  const modalTitle = combined ? 'Combined Receipt' : layout === 'separate' ? 'Separate Receipts' : `LIC ${receiptHeading(entries[0].transaction.receiptType)}`;

  const createReceiptPdf = async () => {
    let captureRoot: HTMLDivElement | null = null;
    try {
      await Promise.race([
        document.fonts?.ready ?? Promise.resolve(),
        new Promise((resolve) => window.setTimeout(resolve, 1500)),
      ]);
      const { default: html2canvas } = await import('html2canvas');
      const { jsPDF } = await import('jspdf');
      const receiptPages = Array.from(document.querySelectorAll<HTMLElement>('#lic-print-portal .lic-receipt-print'));
      if (!receiptPages.length) throw new Error('No receipt pages are available to export.');

      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
      const margin = 6;
      const contentWidth = 210 - margin * 2;
      const contentHeight = 297 - margin * 2;
      let hasPage = false;
      captureRoot = document.createElement('div');
      captureRoot.id = 'lic-receipt-capture-root';
      Object.assign(captureRoot.style, { position: 'fixed', top: '0', left: '-9999px', width: '794px', opacity: '1', visibility: 'visible', zIndex: '49', pointerEvents: 'none' });
      document.body.appendChild(captureRoot);
      for (const receiptPage of receiptPages) {
        const capturePage = receiptPage.cloneNode(true) as HTMLElement;
        capturePage.style.width = '794px';
        capturePage.style.maxWidth = 'none';
        capturePage.style.margin = '0';
        captureRoot.replaceChildren(capturePage);
        const images = Array.from(capturePage.querySelectorAll('img'));
        await Promise.race([
          Promise.all(images.map((image) => image.decode().catch(() => undefined))),
          new Promise((resolve) => window.setTimeout(resolve, 1500)),
        ]);
        const canvas = await html2canvas(capturePage, {
          scale: 2,
          useCORS: true,
          backgroundColor: '#ffffff',
          logging: false,
          windowWidth: 1024,
          onclone: (clonedDocument) => {
            const clonedRoot = clonedDocument.getElementById('lic-receipt-capture-root');
            if (!clonedRoot) return;
            clonedRoot.style.visibility = 'visible';
            const address = clonedRoot.querySelector<HTMLElement>('.lic-receipt-address');
            if (address) {
              address.style.setProperty('display', 'block', 'important');
              address.style.setProperty('overflow', 'visible', 'important');
              address.style.setProperty('height', 'auto', 'important');
              address.style.setProperty('max-height', 'none', 'important');
              address.style.setProperty('line-height', '1.6');
              address.style.setProperty('padding-bottom', '8px');
            }
            clonedRoot.querySelectorAll<HTMLElement>('.lic-receipt-address-line').forEach((line) => {
              const isClamped = line.classList.contains('line-clamp-2');
              line.style.setProperty('display', isClamped ? '-webkit-box' : 'block', 'important');
              line.style.setProperty('overflow', isClamped ? 'hidden' : 'visible', 'important');
              line.style.setProperty('height', 'auto', 'important');
              line.style.setProperty('max-height', 'none', 'important');
              line.style.setProperty('line-height', '1.6');
              line.style.setProperty('padding-top', '2px');
              line.style.setProperty('padding-bottom', '6px');
              line.style.setProperty('margin-bottom', '2px');
              if (isClamped) {
                line.style.setProperty('-webkit-box-orient', 'vertical');
                line.style.setProperty('-webkit-line-clamp', '2');
              }
            });
          },
        });
        const widthRatio = contentWidth / canvas.width;
        const pageSliceHeight = Math.floor(contentHeight / widthRatio);
        for (let offsetY = 0; offsetY < canvas.height; offsetY += pageSliceHeight) {
          if (hasPage) pdf.addPage();
          hasPage = true;
          const sliceHeight = Math.min(pageSliceHeight, canvas.height - offsetY);
          const slice = document.createElement('canvas');
          slice.width = canvas.width;
          slice.height = sliceHeight;
          const context = slice.getContext('2d');
          if (!context) throw new Error('The receipt image could not be prepared for PDF export.');
          context.drawImage(canvas, 0, offsetY, canvas.width, sliceHeight, 0, 0, canvas.width, sliceHeight);
          pdf.addImage(slice.toDataURL('image/jpeg', 0.72), 'JPEG', margin, margin, contentWidth, sliceHeight * widthRatio, undefined, 'FAST');
        }
      }
      const identifier = combined ? 'Combined' : layout === 'separate' ? 'Separate-Receipts' : entries[0].policy.number;
      const safeIdentifier = identifier.replace(/[^a-zA-Z0-9-]+/g, '-').replace(/^-|-$/g, '') || 'Receipt';
      const filename = `LIC_Receipt_${safeIdentifier}_${new Date().toISOString().slice(0, 10)}.pdf`;
      return { pdf, filename };
    } finally {
      captureRoot?.remove();
    }
  };

  const triggerPdfDownload = (pdf: Awaited<ReturnType<typeof createReceiptPdf>>['pdf'], blob: Blob, filename: string) => {
    let objectUrl: string | null = null;
    let anchor: HTMLAnchorElement | null = null;
    try {
      objectUrl = URL.createObjectURL(blob);
      anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = filename;
      anchor.style.position = 'fixed';
      anchor.style.left = '-9999px';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      anchor = null;
     const urlToRevoke = objectUrl;
      window.setTimeout(() => URL.revokeObjectURL(urlToRevoke), 1000);
      setDownloadMessage(`Download started: ${filename}`);
    } catch (error) {
      console.error('Unable to trigger receipt PDF download.', error);
      anchor?.remove();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      try {
        pdf.save(filename);
        setDownloadMessage(`Download started: ${filename}`);
      } catch (fallbackError) {
        console.error('Unable to save receipt PDF with the fallback method.', fallbackError);
        setDownloadError('The receipt PDF could not be downloaded. Try Share and save from your PDF viewer.');
      }
    }
  };

  const downloadPdf = async () => {
    setIsDownloadingPdf(true);
    setDownloadError('');
    setDownloadMessage('');
    try {
      const { pdf, filename } = await createReceiptPdf();
      const blob = pdf.output('blob');
      if (Capacitor.isNativePlatform()) {
        const base64 = await blobToBase64(blob);
        await Filesystem.writeFile({
          path: filename,
          data: base64,
          directory: Directory.Documents,
        });
        setDownloadMessage(`Receipt PDF saved to Documents: ${filename}`);
        return;
      }
      triggerPdfDownload(pdf, blob, filename);
    } catch (error) {
      if (isAbortError(error)) return;
      console.error('Unable to prepare or download receipt PDF.', error);
      const reason = error instanceof Error ? error.message : String(error);
      setDownloadError(`PDF Error: ${reason}`);
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  const shareReceipt = async () => {
    setIsPrinting(true);
    setDownloadError('');
    setDownloadMessage('');
    try {
      const { pdf, filename } = await createReceiptPdf();
      const blob = pdf.output('blob');
      if (Capacitor.isNativePlatform()) {
        const base64 = await blobToBase64(blob);
        const saved = await Filesystem.writeFile({
          path: filename,
          data: base64,
          directory: Directory.Cache,
        });
        await Share.share({
          title: 'Share Receipt PDF',
          text: filename,
          url: saved.uri,
          dialogTitle: 'Share receipt via WhatsApp, NokoPrint or PDF Viewer',
        });
        setDownloadMessage(`Ready to share: ${filename}`);
        return;
      }
      if (navigator.share) {
        const file = new File([blob], filename, { type: 'application/pdf' });
        if (navigator.canShare?.({ files: [file] })) {
          await navigator.share({ title: filename, files: [file] });
          return;
        }
      }
      triggerPdfDownload(pdf, blob, filename);
    } catch (error) {
      if (isAbortError(error)) return;
      console.error('Unable to share receipt PDF.', error);
      const reason = error instanceof Error ? error.message : String(error);
      setDownloadError(`Share failed: ${reason}`);
    } finally {
      setIsPrinting(false);
    }
  };

  return createPortal(<div id="lic-print-portal">
    <div className="lic-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-sm sm:p-6">
      <div className="lic-modal-dialog flex max-h-[96vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-slate-100 shadow-2xl">
        <div className="lic-modal-actions flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 sm:px-6">
          <div><p className="text-sm font-black text-[#003399]">{modalTitle}</p><p className="text-xs text-slate-500">Print or download the receipt{layout === 'separate' ? 's' : ''}.</p></div>
          <div className="flex shrink-0 items-center gap-2">
            <button type="button" onClick={() => void shareReceipt()} disabled={isPrinting} className="inline-flex h-10 items-center gap-2 rounded-xl border-2 border-[#003399] px-4 text-xs font-black text-[#003399] disabled:opacity-60"><Share2 size={15} />{isPrinting ? 'Preparing…' : 'Share'}</button>
            <button type="button" onClick={() => void downloadPdf()} disabled={isDownloadingPdf} className="inline-flex h-10 items-center gap-2 rounded-xl border-2 border-[#FFD700] bg-[#003399] px-4 text-xs font-black text-white disabled:opacity-60"><Download size={15} />{isDownloadingPdf ? 'Preparing PDF…' : 'Download PDF'}</button>
            <button onClick={onClose} aria-label="Close receipt" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X size={18} /></button>
          </div>
          {downloadError && <p role="alert" className="w-full text-xs font-bold text-red-600">{downloadError}</p>}
          {downloadMessage && <p role="status" className="w-full text-xs font-bold text-[#003399]">{downloadMessage}</p>}
        </div>
        <div className={`lic-receipt-scroll overflow-auto p-3 sm:p-6 ${layout === 'separate' ? 'lic-separate-receipts' : ''}`}>
          {combined
            ? <ReceiptPreviewFrame><ReceiptPage entries={entries} settings={settings} combined customers={linkedCustomers} /></ReceiptPreviewFrame>
            : layout === 'separate'
              ? entries.map((entry) => <div className="lic-receipt-page" key={`${entry.customer.id}-${entry.transaction.id}`}><ReceiptPreviewFrame><ReceiptPage entries={[entry]} settings={settings} combined={false} customers={linkedCustomers} /></ReceiptPreviewFrame></div>)
              : <ReceiptPreviewFrame><ReceiptPage entries={[entries[0]]} settings={settings} combined={false} customers={linkedCustomers} /></ReceiptPreviewFrame>}
        </div>
      </div>
    </div>
  </div>, document.body);
}