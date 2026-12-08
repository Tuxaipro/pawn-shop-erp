import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { gstApi } from '../../api/gst';
import { useBranch } from '../../context/BranchContext';
import { amountInWords } from '../../lib/amountInWords';
import { formatDateIN } from '../../lib/formatDate';

const m = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** GST tax invoice (A4), headings in English and Tamil. */
export function InvoicePrintPage() {
  const { t } = useTranslation('gst');
  const { id } = useParams();
  const { branchId } = useBranch();
  const { data: inv, error } = useQuery({ queryKey: ['gst', 'invoice', branchId, id], queryFn: () => gstApi.invoice(branchId, Number(id)) });
  if (error) return <p className="p-6 font-semibold text-alert">{(error as Error).message}</p>;
  if (!inv) return <p className="p-6">…</p>;
  const intra = inv.supplyType === 'intra';
  const cell = 'border border-black px-1.5 py-1';
  return (
    <div className="mx-auto max-w-[210mm] bg-white p-6 text-[12px] text-black print:p-0">
      <style>{`@page { size: A4; margin: 12mm; }`}</style>
      <div className="no-print mb-4 flex items-center gap-3">
        <Link to="/gst" className="text-sm font-semibold">
          {t('print.back')}
        </Link>
        <button type="button" onClick={() => window.print()} className="ml-auto min-h-10 rounded-[10px] bg-gold px-4 text-sm font-bold text-navy">
          {t('print.print')}
        </button>
      </div>
      {inv.status === 'cancelled' && (
        <div className="mb-3 border-2 border-[#8F2D1F] p-2 text-center text-base font-bold text-[#8F2D1F]">
          {t('print.cancelled')} — {inv.cancelReason}
        </div>
      )}
      <h1 className="m-0 text-center text-lg font-bold">
        {t('print.tax_invoice')} / <span lang="ta">வரி விலைப்பட்டியல்</span>
      </h1>
      <div className="mt-3 grid grid-cols-2 gap-0 border border-black">
        <div className="border-r border-black p-2">
          <div className="text-base font-bold">{inv.seller.name}</div>
          <div>{inv.seller.branch}</div>
          <div>{inv.seller.address}</div>
          {inv.seller.phone && <div>{inv.seller.phone}</div>}
          <div className="mt-1 font-mono font-bold">GSTIN: {inv.seller.gstin}</div>
          <div>
            {t('print.state')}: {inv.seller.state} ({inv.seller.stateCode})
          </div>
        </div>
        <div className="p-2">
          <div>
            {t('print.invoice_no')}: <b className="font-mono">{inv.invoiceNo}</b>
          </div>
          <div>
            {t('print.date')}: <b>{formatDateIN(inv.invoiceDate)}</b>
          </div>
          <div>
            {t('print.place_of_supply')}: {inv.placeOfSupplyName} ({inv.placeOfSupply})
          </div>
          {inv.receiptNo && (
            <div>
              {t('print.receipt')}: {inv.receiptNo}
            </div>
          )}
          <div className="mt-2 font-bold">{t('print.bill_to')}</div>
          <div>{inv.buyer.name}</div>
          {inv.buyer.address && <div>{inv.buyer.address}</div>}
          {inv.buyer.gstin && <div className="font-mono">GSTIN: {inv.buyer.gstin}</div>}
        </div>
      </div>
      <table className="mt-3 w-full border-collapse">
        <thead>
          <tr className="bg-[#EEF1F5]">
            <th className={cell}>#</th>
            <th className={`${cell} text-left`}>{t('print.description')}</th>
            <th className={cell}>HSN/SAC</th>
            <th className={cell}>{t('print.qty')}</th>
            <th className={`${cell} text-right`}>{t('print.taxable')}</th>
            <th className={cell}>{t('print.rate')}</th>
            {intra ? (
              <>
                <th className={`${cell} text-right`}>CGST</th>
                <th className={`${cell} text-right`}>SGST</th>
              </>
            ) : (
              <th className={`${cell} text-right`}>IGST</th>
            )}
          </tr>
        </thead>
        <tbody>
          {inv.lines.map((l, i) => (
            <tr key={i}>
              <td className={`${cell} text-center`}>{i + 1}</td>
              <td className={cell}>{l.description}</td>
              <td className={`${cell} text-center font-mono`}>{l.hsnSac}</td>
              <td className={`${cell} text-right`}>
                {l.qty} {l.unit}
              </td>
              <td className={`${cell} text-right tabular-nums`}>{m(l.taxable)}</td>
              <td className={`${cell} text-center`}>{l.exempt ? t('exempt') : `${l.ratePercent}%`}</td>
              {intra ? (
                <>
                  <td className={`${cell} text-right tabular-nums`}>{m(l.cgst)}</td>
                  <td className={`${cell} text-right tabular-nums`}>{m(l.sgst)}</td>
                </>
              ) : (
                <td className={`${cell} text-right tabular-nums`}>{m(l.igst)}</td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-3 flex justify-between gap-6">
        <div className="max-w-[60%]">
          <div className="font-bold">{t('print.in_words')}</div>
          <div>{amountInWords(inv.total)}</div>
        </div>
        <table className="border-collapse">
          <tbody>
            {[
              [t('print.taxable'), inv.taxable],
              ...(inv.exemptAmount ? [[t('print.exempt_value'), inv.exemptAmount]] : []),
              ...(intra ? [['CGST', inv.cgst], ['SGST', inv.sgst]] : [['IGST', inv.igst]]),
              [t('print.round_off'), inv.roundOff],
            ].map(([k, v]) => (
              <tr key={String(k)}>
                <td className="px-2 py-0.5">{k}</td>
                <td className="px-2 py-0.5 text-right tabular-nums">{m(Number(v))}</td>
              </tr>
            ))}
            <tr className="border-t-2 border-black text-sm font-bold">
              <td className="px-2 py-1">{t('print.total')}</td>
              <td className="px-2 py-1 text-right tabular-nums">₹{m(inv.total)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div className="mt-10 flex justify-between">
        <span className="text-[11px]">{t('print.computer')}</span>
        <span>
          {t('print.for')} {inv.seller.name}
          <br />
          <br />
          {t('print.signatory')}
        </span>
      </div>
    </div>
  );
}
