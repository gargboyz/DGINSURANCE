import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Printer, X } from 'lucide-react';
import { defaultAdvisorSettings, type AdvisorSettings, type Customer, type Policy, type Transaction } from '@/appTypes';

type Props = {
  customer: Customer;
  policy: Policy;
  transaction: Transaction;
  onClose: () => void;
  settings?: AdvisorSettings;
};

const modeCodes: Record<string, string> = { Yearly: 'YLY', 'Half-yearly': 'HLY', Quarterly: 'QLY', Monthly: 'MLY' };
const currency = (value: number) => new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);

function dateParts(value: string) {
  const [year, month, day] = value.slice(0, 10).split('-');
  return year && month && day ? { year, month, day } : null;
}

function dateDisplay(value: string) {
  const parts = dateParts(value);
  return parts ? `${parts.day}/${parts.month}/${parts.year}` : '—';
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

function relationLabel(relation?: string) {
  const value = relation?.trim().toUpperCase();
  if (value === 'W/O' || value === 'WO' || value === 'WIFE OF') return 'W/O';
  if (value === 'D/O' || value === 'DO' || value === 'DAUGHTER OF') return 'D/O';
  if (value === 'S/O' || value === 'SO' || value === 'SON OF') return 'S/O';
  return relation?.trim() || '—';
}

function maskMobile(phone: string) {
  const allDigits = phone.replace(/\D/g, '');
  const digits = allDigits.length > 10 ? allDigits.slice(-10) : allDigits;
  if (digits.length < 5) return phone || '—';
  return `${digits.slice(0, 2)}${'*'.repeat(Math.max(4, digits.length - 4))}${digits.slice(-2)}`;
}

export function LICReceiptModal({ customer, policy, transaction, onClose, settings = defaultAdvisorSettings }: Props) {
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState('');
  const holder = policy.holderName || customer.name;
  const total = transaction.amount;
  const basic = transaction.premiumAmount ?? 0;
  const installments = transaction.installments ?? 1;
  const plan = policy.planNumber || policy.plan.match(/\d{3,}/)?.[0] || '---';
  const receiptTitle = receiptHeading(transaction.receiptType);
  const paymentTime = paymentStamp(transaction);
  const acknowledgementDate = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: '2-digit' }).format(new Date(paymentTime.slice(0, 10).split('/').reverse().join('-')));
  const acknowledgementTime = paymentTime.match(/\(([^)]+)\)/)?.[1] || '00:00:00';
  const address = customer.address || customer.city || '—';
  const addressLines = address.split(',');

  const printReceipt = () => window.print();
  const downloadReceipt = async () => {
    const receipt = document.getElementById('printable-lic-receipt');
    if (!receipt) {
      setDownloadError('Unable to find the receipt to download.');
      return;
    }

    setIsDownloading(true);
    setDownloadError('');
    try {
      const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas'), import('jspdf')]);
      const canvas = await html2canvas(receipt, { scale: 2, useCORS: true, backgroundColor: '#ffffff' });
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const margin = 7;
      const availableWidth = pdf.internal.pageSize.getWidth() - margin * 2;
      const availableHeight = pdf.internal.pageSize.getHeight() - margin * 2;
      const ratio = Math.min(availableWidth / canvas.width, availableHeight / canvas.height);
      const width = canvas.width * ratio;
      const height = canvas.height * ratio;
      pdf.addImage(canvas.toDataURL('image/png'), 'PNG', (pdf.internal.pageSize.getWidth() - width) / 2, margin, width, height);
      const safePolicy = policy.number.replace(/[^a-zA-Z0-9_-]/g, '_') || 'Policy';
      const safeTransaction = (transaction.transactionId || transaction.id).replace(/[^a-zA-Z0-9_-]/g, '_');
      pdf.save(`LIC_Receipt_${safePolicy}_${safeTransaction}.pdf`);
    } catch (error) {
      console.error('Failed to generate LIC receipt PDF.', error);
      setDownloadError('The PDF could not be generated. Try Print Receipt and choose Save as PDF.');
    } finally {
      setIsDownloading(false);
    }
  };

  return createPortal(<div id="lic-print-portal">
    <div className="lic-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-sm sm:p-6">
    <div className="lic-modal-dialog flex max-h-[96vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-slate-100 shadow-2xl">
      <div className="lic-modal-actions flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 sm:px-6">
        <div><p className="text-sm font-black text-[#003399]">LIC {receiptTitle}</p><p className="text-xs text-slate-500">Download the receipt PDF directly or open the print dialog.</p></div>
        <div className="flex shrink-0 items-center gap-2">
          <button onClick={downloadReceipt} disabled={isDownloading} className="inline-flex items-center gap-2 rounded-lg bg-[#003399] px-3 py-2 text-xs font-black text-white hover:bg-blue-800 disabled:cursor-wait disabled:opacity-60"><Download size={15} /><span className="hidden sm:inline">{isDownloading ? 'Creating PDF…' : 'Download PDF'}</span><span className="sm:hidden">{isDownloading ? 'Creating…' : 'PDF'}</span></button>
          <button onClick={printReceipt} className="inline-flex items-center gap-2 rounded-lg border border-[#003399] px-3 py-2 text-xs font-black text-[#003399] hover:bg-blue-50"><Printer size={15} /><span className="hidden sm:inline">Print Receipt</span><span className="sm:hidden">Print</span></button>
          <button onClick={onClose} aria-label="Close receipt" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X size={18} /></button>
        </div>
      </div>
      {downloadError && <p role="alert" className="lic-modal-actions bg-red-50 px-4 py-2 text-xs font-bold text-red-700 sm:px-6">{downloadError}</p>}
      <div className="lic-receipt-scroll overflow-auto p-3 sm:p-6">
        <article id="printable-lic-receipt" className="lic-receipt-print bg-white text-[10px] leading-[1.35] text-slate-900 shadow-lg">
          <div className="lic-receipt-main">
            <header className="relative border-b-2 border-[#003399] pb-2 pr-28 text-center text-[#003399]">
              <img src="/lic-logo.png" alt="LIC Logo" className="absolute right-0 top-0 h-14 w-auto object-contain" />
              <h1 className="pt-1 text-base font-black tracking-wide sm:text-lg">LIFE INSURANCE CORPORATION OF INDIA</h1>
              <p className="mt-1 text-[11px] font-semibold">भारतीय जीवन बीमा निगम | ਭਾਰਤੀ ਜੀਵਨ ਬੀਮਾ ਨਿਗਮ</p>
              <p className="mt-2 text-xs font-black">Agency Code : {settings.agentCode}</p>
            </header>

            <section className="lic-branch-row grid grid-cols-2 gap-3 py-3 text-[9px]">
              <div className="space-y-1">
                <p><b>Collecting Branch :</b> {transaction.collectingBranchCode || settings.defaultCollectingBranchCode}</p>
                <p><b>Transaction No :</b> {transaction.transactionId || '—'}</p>
                <p><b>Date (Time) :</b> {paymentTime}</p>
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
              <p className="mt-2 text-left">Received with thanks ₹ {currency(total)} through {transaction.paymentMethod || 'Payment Gateway'} from :</p>
              <p className="mt-1 text-left font-black">Smt./Ms./Shri : {holder}</p>
              <p className="mt-1 text-left">towards the following :</p>
            </section>

            <table className="lic-receipt-table w-full table-fixed border-collapse">
              <thead><tr className="bg-blue-50 text-[#003399]">
              <th className="w-[16%] border border-slate-700 p-1">Policy No / Name</th>
              <th className="w-[17%] border border-slate-700 p-1">Plan / PPT / Term / D.O.C. / Agency Code</th>
              <th className="w-[15%] border border-slate-700 p-1">Inst. Premium / Mode / Sum Assured (₹)</th>
              <th className="w-[12%] border border-slate-700 p-1">No of Inst / Due From / Due To</th>
              <th className="w-[15%] border border-slate-700 p-1">Total Premium / Late Fee / Extra Charges (₹)</th>
              <th className="w-[13%] border border-slate-700 p-1">CGST / SGST / Total Amt (₹)</th>
              <th className="w-[12%] border border-slate-700 p-1">Collecting Branch / Next Due Date</th>
              </tr></thead>
              <tbody><tr>
              <td className="border border-slate-700 p-1"><b>{policy.number}</b><br />{holder}</td>
              <td className="border border-slate-700 p-1">Plan {plan} / PPT {policy.ppt ?? '---'} / Term {policy.term || '---'}<br />{dateDisplay(policy.doc)}<br />{settings.agentCode}</td>
              <td className="border border-slate-700 p-1">Basic {currency(basic)}<br />{modeCodes[policy.mode] || policy.mode || '---'}<br />{policy.sumAssured === undefined ? '---' : currency(policy.sumAssured)}</td>
              <td className="border border-slate-700 p-1">{installments}<br />{monthYear(transaction.dueFrom || policy.nextDue)}<br />{monthYear(transaction.dueTo || transaction.updatedFup || policy.nextDue)}</td>
              <td className="border border-slate-700 p-1">{currency(basic * installments)}<br />{currency(transaction.lateFee ?? 0)}<br />{currency((transaction.extraCharges ?? 0) + (transaction.taxGst ?? 0))}</td>
              <td className="border border-slate-700 p-1">0.00<br />0.00<br /><b>{currency(total)}</b></td>
              <td className="border border-slate-700 p-1">{transaction.collectingBranchCode || settings.defaultCollectingBranchCode}<br />{dateDisplay(transaction.updatedFup || policy.nextDue)}</td>
              </tr><tr><td colSpan={5} className="border border-slate-700 p-1 font-black">Total Amount</td><td className="border border-slate-700 p-1 font-black">{currency(total)}</td><td className="border border-slate-700 p-1" /></tr></tbody>
            </table>

            <p className="mt-3 text-[9px]">No GST has been applied on payments under this receipt.</p>
            <p className="mt-2 text-center text-[10px] font-black uppercase">{amountInWords(total)}</p>

            <section className="lic-acknowledgement grid grid-cols-2 gap-5 text-[9px]">
            <div className="space-y-1 break-words">
              <p className="lic-customer-name">{customer.name}</p>
              <p className="lic-customer-details">{relationLabel(customer.relation)}</p>
              <p className="lic-customer-details">{addressLines.map((line, index) => <span key={`${line}-${index}`}>{line.trim()}{index < addressLines.length - 1 && <br />}</span>)}</p>
              {customer.pinCode && <p className="lic-customer-details">Pin Code : {customer.pinCode}</p>}
              <p className="lic-customer-details">Mobile : {maskMobile(customer.phone)}</p>
              <p className="lic-customer-details">Email : {customer.email || 'dginsurance0@gmail.com'}</p>
            </div>
            <div className="space-y-1 text-right">
              <p>Payment Acknowledgement generated through</p>
              <p>Online on {acknowledgementDate} Time: {acknowledgementTime}</p>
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
        </article>
      </div>
    </div>
    </div>
  </div>, document.body);
}
