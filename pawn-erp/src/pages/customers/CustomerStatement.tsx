import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { customersApi, type CustomerStatement as Statement, type StatementEvent } from '../../api/customers';
import { useBranch } from '../../context/BranchContext';
import { Button } from '../../components/ui/Button';
import { Card, CardTitle } from '../../components/ui/Card';
import { Field, Input } from '../../components/ui/Input';
import { formatDateIN } from '../../lib/formatDate';
import { todayInIndia } from '../../lib/todayIndia';

/** Rupees with paise, Indian grouping. */
const money = (v: number) => v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const inr = (v: number) => `₹${money(v)}`;

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Statement of account for one customer: money events across all loans in the current branch. */
export function CustomerStatement({ customerId }: { customerId: number }) {
  const { t } = useTranslation('customer');
  const { branchId } = useBranch();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState(todayInIndia());

  const { data, isLoading, error } = useQuery({
    queryKey: ['customers', customerId, 'statement', branchId, from, to],
    queryFn: () => customersApi.statement(customerId, branchId, { from: from || undefined, to: to || undefined }),
  });

  const describe = (e: StatementEvent) => {
    const parts: string[] = [];
    if (e.type === 'renewal_new' || e.type === 'renewal_close') {
      parts.push(e.linkedInvoiceNo ? t(`statement.ev.${e.type}`, { no: e.linkedInvoiceNo }) : t(`statement.ev.${e.type}_plain`));
    } else if (e.type === 'auction_refund_pending') {
      parts.push(t('statement.ev.auction_refund_pending', { amount: inr(e.amount ?? 0) }));
    } else {
      parts.push(t(`statement.ev.${e.type}`));
    }
    if (e.mode === 'cash' || e.mode === 'upi') parts[0] += ` (${t(`statement.mode_${e.mode}`)})`;
    if (e.principalPart > 0 || e.interestPart > 0) {
      if (e.type !== 'advance_interest') {
        parts.push(t('statement.split', { principal: inr(e.principalPart), interest: inr(e.interestPart) }));
      }
    }
    if ((e.type === 'closure' || e.type === 'renewal_close') && e.amount) {
      parts.push(t('statement.waived', { amount: inr(e.amount) }));
    }
    return parts.join(' · ');
  };

  const fileStem = (s: Statement) => `statement-${s.customer.customerId}-${s.from}-${s.to}`;

  const downloadCsv = (s: Statement) => {
    const cell = (v: string | number) => {
      const str = String(v);
      return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
    };
    const rows: (string | number)[][] = [
      [t('statement.col_date'), t('statement.col_receipt'), t('statement.col_description'), t('statement.col_debit'), t('statement.col_credit'), t('statement.col_balance')],
      [s.from, '', t('statement.opening'), '', '', s.openingBalance.toFixed(2)],
      ...s.events.map((e) => [e.date, e.invoiceNo, describe(e), e.debit ? e.debit.toFixed(2) : '', e.credit ? e.credit.toFixed(2) : '', e.balance.toFixed(2)]),
      [s.to, '', t('statement.closing'), s.totals.totalDebit.toFixed(2), s.totals.totalCredit.toFixed(2), s.closingBalance.toFixed(2)],
    ];
    // BOM so Excel reads Indian-language text as UTF-8
    const blob = new Blob(['﻿' + rows.map((r) => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${fileStem(s)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const print = (s: Statement) => {
    const w = window.open('', '_blank', 'width=900,height=700');
    if (!w) return;
    const row = (e: StatementEvent) =>
      `<tr><td>${esc(formatDateIN(e.date))}</td><td>${e.invoiceNo}</td><td>${esc(describe(e))}</td><td class="n">${e.debit ? money(e.debit) : ''}</td><td class="n">${e.credit ? money(e.credit) : ''}</td><td class="n">${money(e.balance)}</td></tr>`;
    const sum = (k: string, v: number) => `<tr><td>${esc(k)}</td><td class="n">${esc(inr(v))}</td></tr>`;
    const open = s.openLoans
      .map((l) => `<tr><td>${l.invoiceNo}</td><td>${esc(formatDateIN(l.loanDate))}</td><td>${esc(formatDateIN(l.dueDate))}</td><td class="n">${money(l.principal)}</td><td class="n">${money(l.interestDue)}</td><td class="n">${money(l.payableToday)}</td></tr>`)
      .join('');
    w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(fileStem(s))}</title>
<style>
@page { size: A4; margin: 12mm; }
body { font-family: Inter, 'Noto Sans', sans-serif; color: #000; font-size: 11px; margin: 0; }
h1 { font-size: 16px; margin: 0; text-align: center; }
h2 { font-size: 13px; margin: 14px 0 6px; }
.c { text-align: center; }
.meta { display: flex; justify-content: space-between; margin: 10px 0; gap: 16px; }
table { border-collapse: collapse; width: 100%; }
th, td { border: 1px solid #000; padding: 3px 5px; vertical-align: top; }
th { background: #eef1f5; text-align: left; }
.n { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
tfoot td, .b td { font-weight: bold; }
.sum { width: 55%; }
.small { font-size: 9px; margin-top: 8px; }
</style></head><body>
<h1>${esc(s.shop.name)}</h1>
<div class="c">${esc([s.shop.branch, s.shop.address, s.shop.licenceNo ? `${t('statement.licence')} ${s.shop.licenceNo}` : ''].filter(Boolean).join(' · '))}</div>
<div class="c" style="font-size:14px;font-weight:bold;margin-top:6px">${esc(t('statement.title'))}</div>
<div class="meta"><div><b>${esc(t('statement.customer'))}:</b> ${esc(s.customer.name)} (${s.customer.customerId})<br>${esc(s.customer.address)}${s.customer.mobileNo ? `<br><b>${esc(t('statement.mobile'))}:</b> ${esc(s.customer.mobileNo)}` : ''}</div>
<div style="text-align:right"><b>${esc(t('statement.period'))}:</b> ${esc(formatDateIN(s.from))} – ${esc(formatDateIN(s.to))}<br>${esc(t('statement.printed_on', { date: formatDateIN(todayInIndia()) }))}</div></div>
<table><thead><tr><th>${esc(t('statement.col_date'))}</th><th>${esc(t('statement.col_receipt'))}</th><th>${esc(t('statement.col_description'))}</th><th class="n">${esc(t('statement.col_debit'))}</th><th class="n">${esc(t('statement.col_credit'))}</th><th class="n">${esc(t('statement.col_balance'))}</th></tr></thead>
<tbody><tr class="b"><td>${esc(formatDateIN(s.from))}</td><td></td><td>${esc(t('statement.opening'))}</td><td></td><td></td><td class="n">${money(s.openingBalance)}</td></tr>
${s.events.map(row).join('')}</tbody>
<tfoot><tr><td colspan="3">${esc(t('statement.closing'))}</td><td class="n">${money(s.totals.totalDebit)}</td><td class="n">${money(s.totals.totalCredit)}</td><td class="n">${money(s.closingBalance)}</td></tr></tfoot></table>
<h2>${esc(t('statement.summary_title'))}</h2>
<table class="sum">${sum(t('statement.borrowed'), s.totals.borrowed)}${sum(t('statement.repaid'), s.totals.repaid)}${sum(t('statement.principal_repaid'), s.totals.principalRepaid)}${sum(t('statement.interest_paid'), s.totals.interestPaid)}${s.totals.fees ? sum(t('statement.fees'), s.totals.fees) : ''}${s.totals.refunded ? sum(t('statement.refunded'), s.totals.refunded) : ''}</table>
${s.openLoans.length ? `<h2>${esc(t('statement.open_title'))} (${esc(formatDateIN(s.asOf))})</h2>
<table><thead><tr><th>${esc(t('statement.col_receipt'))}</th><th>${esc(t('statement.col_date'))}</th><th>${esc(t('statement.due_date'))}</th><th class="n">${esc(t('statement.principal'))}</th><th class="n">${esc(t('statement.interest_due'))}</th><th class="n">${esc(t('statement.payable'))}</th></tr></thead><tbody>${open}</tbody></table>` : ''}
<p class="small">${esc(t('statement.legend'))}</p>
</body></html>`);
    w.document.close();
    w.focus();
    w.print();
  };

  const outstanding = data?.openLoans.reduce((a, l) => a + l.payableToday, 0) ?? 0;

  return (
    <Card className="p-0" data-testid="customer-statement">
      <div className="px-5 pt-[18px]">
        <CardTitle
          actions={
            data && (
              <div className="flex gap-2">
                <Button variant="secondary" size="sm" onClick={() => downloadCsv(data)}>
                  {t('statement.csv')}
                </Button>
                <Button variant="secondary" size="sm" onClick={() => print(data)}>
                  {t('statement.print')}
                </Button>
              </div>
            )
          }
        >
          {t('statement.title')}
        </CardTitle>
        <p className="m-0 mt-1 text-sm text-ink-2">{t('statement.subtitle')}</p>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <Field label={t('statement.from')} className="w-44">
            <Input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label={t('statement.to')} className="w-44">
            <Input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
          </Field>
          <p className="m-0 pb-2 text-xs text-ink-2">{t('statement.from_hint')}</p>
        </div>
      </div>

      {isLoading && <p className="px-5 py-4 text-sm text-ink-2">{t('statement.loading')}</p>}
      {error && <p className="px-5 py-4 text-sm text-red-600">{(error as Error).message}</p>}

      {data && (
        <>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs font-bold uppercase tracking-[.06em] text-ink-2">
                  <th className="px-5 py-2.5">{t('statement.col_date')}</th>
                  <th className="px-3 py-2.5">{t('statement.col_receipt')}</th>
                  <th className="px-3 py-2.5">{t('statement.col_description')}</th>
                  <th className="px-3 py-2.5 text-right">{t('statement.col_debit')}</th>
                  <th className="px-3 py-2.5 text-right">{t('statement.col_credit')}</th>
                  <th className="px-5 py-2.5 text-right">{t('statement.col_balance')}</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-line bg-row font-semibold">
                  <td className="px-5 py-2">{formatDateIN(data.from)}</td>
                  <td />
                  <td className="px-3 py-2">{t('statement.opening')}</td>
                  <td />
                  <td />
                  <td className="px-5 py-2 text-right tabular-nums">{inr(data.openingBalance)}</td>
                </tr>
                {data.events.map((e, i) => (
                  <tr key={`${e.loanId}-${e.type}-${i}`} className="border-b border-line">
                    <td className="whitespace-nowrap px-5 py-2">{formatDateIN(e.date)}</td>
                    <td className="px-3 py-2 tabular-nums">
                      <Link to={`/loans/${e.loanId}`} className="font-semibold text-[#8A6100] underline">
                        {e.invoiceNo}
                      </Link>
                    </td>
                    <td className="px-3 py-2">{describe(e)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{e.debit ? inr(e.debit) : ''}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{e.credit ? inr(e.credit) : ''}</td>
                    <td className="px-5 py-2 text-right tabular-nums">{inr(e.balance)}</td>
                  </tr>
                ))}
                {data.events.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-5 py-6 text-center text-ink-2">
                      {t('statement.empty')}
                    </td>
                  </tr>
                )}
                <tr className="bg-row font-bold">
                  <td className="px-5 py-2">{formatDateIN(data.to)}</td>
                  <td />
                  <td className="px-3 py-2">{t('statement.closing')}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{inr(data.totals.totalDebit)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{inr(data.totals.totalCredit)}</td>
                  <td className="px-5 py-2 text-right tabular-nums">{inr(data.closingBalance)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="m-0 px-5 pt-2 text-xs text-ink-2">{t('statement.legend')}</p>

          <div className="grid gap-5 px-5 py-4 lg:grid-cols-2">
            <div>
              <h3 className="m-0 mb-2 text-base font-bold text-ink">{t('statement.summary_title')}</h3>
              <dl className="space-y-1.5 text-sm">
                <SumRow k={t('statement.borrowed')} v={inr(data.totals.borrowed)} />
                <SumRow k={t('statement.repaid')} v={inr(data.totals.repaid)} />
                <SumRow k={t('statement.principal_repaid')} v={inr(data.totals.principalRepaid)} />
                <SumRow k={t('statement.interest_paid')} v={inr(data.totals.interestPaid)} />
                {data.totals.fees > 0 && <SumRow k={t('statement.fees')} v={inr(data.totals.fees)} />}
                {data.totals.refunded > 0 && <SumRow k={t('statement.refunded')} v={inr(data.totals.refunded)} />}
              </dl>
            </div>
            <div>
              <h3 className="m-0 mb-2 text-base font-bold text-ink">
                {t('statement.open_title')} ({formatDateIN(data.asOf)})
              </h3>
              {data.openLoans.length === 0 ? (
                <p className="m-0 text-sm text-ink-2">{t('statement.open_none')}</p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-line text-left text-xs font-bold text-ink-2">
                      <th className="py-1.5 pr-2">{t('statement.col_receipt')}</th>
                      <th className="py-1.5 pr-2">{t('statement.due_date')}</th>
                      <th className="py-1.5 pr-2 text-right">{t('statement.principal')}</th>
                      <th className="py-1.5 pr-2 text-right">{t('statement.interest_due')}</th>
                      <th className="py-1.5 text-right">{t('statement.payable')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.openLoans.map((l) => (
                      <tr key={l.loanId} className="border-b border-line">
                        <td className="py-1.5 pr-2 tabular-nums">
                          <Link to={`/loans/${l.loanId}`} className="font-semibold text-[#8A6100] underline">
                            {l.invoiceNo}
                          </Link>
                        </td>
                        <td className="py-1.5 pr-2">{formatDateIN(l.dueDate)}</td>
                        <td className="py-1.5 pr-2 text-right tabular-nums">{inr(l.principal)}</td>
                        <td className="py-1.5 pr-2 text-right tabular-nums">{inr(l.interestDue)}</td>
                        <td className="py-1.5 text-right tabular-nums">{inr(l.payableToday)}</td>
                      </tr>
                    ))}
                    <tr className="font-bold">
                      <td className="py-1.5 pr-2" colSpan={4}>
                        {t('statement.outstanding_total')}
                      </td>
                      <td className="py-1.5 text-right tabular-nums">{inr(outstanding)}</td>
                    </tr>
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </>
      )}
    </Card>
  );
}

function SumRow({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-ink-2">{k}</dt>
      <dd className="m-0 text-right font-semibold tabular-nums">{v}</dd>
    </div>
  );
}
