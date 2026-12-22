import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Printer, X } from 'lucide-react';
import { formatAmount } from '@/lib/money';

export type StatementRow = {
  date: string;
  party: string;
  description: string;
  amount?: number;
  debit?: number;
  credit?: number;
};

type Props = {
  title: string;
  rows: StatementRow[];
  totals?: { label: string; value: number }[];
  className?: string;
  actionStyle?: 'buttons' | 'menu';
  onAction?: () => void;
};

type ExportMode = 'simple' | 'detailed';

function rowAmount(row: StatementRow, mode: 'debit' | 'credit' | 'amount') {
  const value = mode === 'debit' ? row.debit : mode === 'credit' ? row.credit : row.amount;
  return value === undefined ? '—' : `INR ${formatAmount(value)}`;
}

export function StatementActions({ title, rows, totals = [], className = '', actionStyle = 'buttons', onAction }: Props) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [intent, setIntent] = useState<'print' | 'download'>('print');
  const [mode, setMode] = useState<ExportMode | null>(null);
  const [error, setError] = useState('');
  const isPrintMode = mode !== null && intent === 'print';

  useEffect(() => {
    if (!isPrintMode) return;
    document.body.classList.add('statement-export-print');
    const cleanup = () => {
      document.body.classList.remove('statement-export-print');
      setMode(null);
    };
    const timeout = window.setTimeout(() => window.print(), 150);
    window.addEventListener('afterprint', cleanup, { once: true });
    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener('afterprint', cleanup);
      document.body.classList.remove('statement-export-print');
    };
  }, [isPrintMode]);

  const downloadPdf = async (selectedMode: ExportMode) => {
    setError('');
    try {
      const { jsPDF } = await import('jspdf');
      const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
      const margin = 12;
      const pageWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();
      const detailed = selectedMode === 'detailed';
      const columns = detailed
        ? [margin, 42, 91, 178, 220, 260]
        : [margin, 47, 126, 202, 242];
      let y = 16;
      const writeHeading = () => {
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(15);
        pdf.text(title, margin, y);
        y += 7;
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(9);
        pdf.text(`${detailed ? 'Full Detailed Statement' : 'Simple Entry Summary'} · ${rows.length} entries`, margin, y);
        y += 8;
        pdf.setFont('helvetica', 'bold');
        pdf.text('Date', columns[0], y);
        pdf.text(detailed ? 'Party / Policy' : 'Party / Policy / Entry', columns[1], y);
        if (detailed) {
          pdf.text('Full Description', columns[2], y);
          pdf.text('Debit', columns[4], y, { align: 'right' });
          pdf.text('Credit', columns[5], y, { align: 'right' });
        } else {
          pdf.text('Amount / Debit', columns[3], y, { align: 'right' });
          pdf.text('Credit', columns[3], y, { align: 'right' });
        }
        y += 4;
        pdf.setDrawColor(0, 51, 153);
        pdf.line(margin, y, pageWidth - margin, y);
        y += 5;
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(8);
      };
      writeHeading();
      rows.forEach((row) => {
        const description = detailed
          ? pdf.splitTextToSize(row.description || '—', columns[3] - columns[2] - 4)
          : [];
        const party = pdf.splitTextToSize(row.party || '—', columns[2] - columns[1] - 4);
        const lineCount = Math.max(1, party.length, description.length);
        const rowHeight = lineCount * 4 + 3;
        if (y + rowHeight > pageHeight - 22) {
          pdf.addPage();
          y = 16;
          writeHeading();
        }
        pdf.text(row.date || '—', columns[0], y);
        pdf.text(party, columns[1], y);
        if (detailed) {
          pdf.text(description, columns[2], y);
          pdf.text(rowAmount(row, 'debit'), columns[4], y, { align: 'right' });
          pdf.text(rowAmount(row, 'credit'), columns[5], y, { align: 'right' });
        } else {
          pdf.text(rowAmount({ ...row, amount: row.debit ?? row.amount }, 'amount'), columns[3], y, { align: 'right' });
          pdf.text(rowAmount(row, 'credit'), columns[4], y, { align: 'right' });
        }
        y += rowHeight;
      });
      if (totals.length) {
        if (y + totals.length * 6 > pageHeight - 12) {
          pdf.addPage();
          y = 18;
        }
        pdf.setDrawColor(0, 51, 153);
        pdf.line(margin, y, pageWidth - margin, y);
        y += 6;
        pdf.setFont('helvetica', 'bold');
        totals.forEach(({ label, value }) => {
          pdf.text(label, margin, y);
          pdf.text(`INR ${formatAmount(value)}`, pageWidth - margin, y, { align: 'right' });
          y += 5;
        });
      }
      const filename = title.replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '') || 'statement';
      pdf.save(`${filename}_${selectedMode}.pdf`);
      setDialogOpen(false);
    } catch (reason) {
      console.error('Unable to generate statement PDF.', reason);
      setError('The PDF could not be generated. Try Print and choose Save as PDF.');
    }
  };

  const chooseFormat = (selectedMode: ExportMode) => {
    if (intent === 'download') {
      void downloadPdf(selectedMode);
      return;
    }
    setDialogOpen(false);
    setMode(selectedMode);
  };
  const menuStyle = actionStyle === 'menu';
  const printButtonClass = menuStyle
    ? 'block w-full rounded-md px-3 py-2 text-left text-sm font-medium text-slate-700 hover:bg-slate-50'
    : 'inline-flex h-10 items-center gap-2 rounded-xl border-2 border-[#003399] px-4 text-xs font-black text-[#003399]';
  const downloadButtonClass = menuStyle
    ? 'block w-full rounded-md px-3 py-2 text-left text-sm font-medium text-slate-700 hover:bg-slate-50'
    : 'inline-flex h-10 items-center gap-2 rounded-xl border-2 border-[#FFD700] bg-[#003399] px-4 text-xs font-black text-white';

  return <>
    <div className={`flex ${menuStyle ? 'flex-col gap-0' : 'flex-wrap gap-2'} ${className}`}>
      <button onClick={() => { onAction?.(); setIntent('print'); setError(''); setDialogOpen(true); }} className={printButtonClass} title="Print">{!menuStyle && <Printer size={15} />}{menuStyle ? 'Print' : 'Print'}</button>
      <button onClick={() => { onAction?.(); setIntent('download'); setError(''); setDialogOpen(true); }} className={downloadButtonClass} title="Download PDF" aria-label="Download PDF">{!menuStyle && <Download size={15} />}{menuStyle ? 'Download' : 'Download PDF'}</button>
    </div>
    {dialogOpen && createPortal(<div className="fixed inset-0 z-[70] grid place-items-center bg-slate-950/60 p-4">
      <section role="dialog" aria-modal="true" aria-labelledby="statement-export-title" className="w-full max-w-lg rounded-2xl border-2 border-[#FFD700] bg-white p-5 shadow-2xl">
        <div className="mb-4 flex items-start justify-between gap-3"><div><p className="text-xs font-black uppercase tracking-wider text-[#003399]">{intent === 'print' ? 'Print format' : 'PDF format'}</p><h2 id="statement-export-title" className="mt-1 text-lg font-black">Choose statement format</h2><p className="mt-1 text-xs text-slate-500">{title}</p></div><button onClick={() => setDialogOpen(false)} aria-label="Close" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X size={18} /></button></div>
        <div className="space-y-3">
          <button onClick={() => chooseFormat('simple')} className="w-full rounded-xl border-2 border-[#003399] p-4 text-left hover:bg-blue-50"><strong className="block text-sm font-black text-[#003399]">Simple Entry Summary</strong><span className="mt-1 block text-xs text-slate-600">Compact date- and entry-wise view with amounts and closing totals.</span></button>
          <button onClick={() => chooseFormat('detailed')} className="w-full rounded-xl border-2 border-[#003399] p-4 text-left hover:bg-blue-50"><strong className="block text-sm font-black text-[#003399]">Full Detailed Statement</strong><span className="mt-1 block text-xs text-slate-600">Complete itemized view with descriptions, debit/credit and closing totals.</span></button>
        </div>
        {error && <p role="alert" className="mt-3 text-xs font-bold text-red-600">{error}</p>}
      </section>
    </div>, document.body)}
    {isPrintMode && createPortal(<article className="statement-print-root">
      <h1>{title}</h1>
      <p>{mode === 'detailed' ? 'Full Detailed Statement' : 'Simple Entry Summary'}</p>
      <table><thead><tr><th>Date</th><th>Party / Policy / Entry</th>{mode === 'detailed' && <th>Full Description</th>}<th>Debit / Amount</th><th>Credit</th></tr></thead>
        <tbody>{rows.map((row, index) => <tr key={`${row.date}-${index}`}><td>{row.date || '—'}</td><td>{row.party || '—'}</td>{mode === 'detailed' && <td>{row.description || '—'}</td>}<td>{row.debit !== undefined ? `₹${formatAmount(row.debit)}` : row.amount !== undefined ? `₹${formatAmount(row.amount)}` : '—'}</td><td>{row.credit !== undefined ? `₹${formatAmount(row.credit)}` : '—'}</td></tr>)}</tbody>
      </table>
      {totals.map(({ label, value }) => <p className="statement-print-total" key={label}><strong>{label}</strong><span>₹{formatAmount(value)}</span></p>)}
    </article>, document.body)}
  </>;
}
