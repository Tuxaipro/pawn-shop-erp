import type { TFunction } from 'i18next';
import type { CustomerStatement as Statement, StatementEvent } from '../api/customers';
import { formatDateIN } from './formatDate';
import { todayInIndia } from './todayIndia';

/**
 * Customer statement text, CSV and print page. Shared by the staff customer page and the
 * customer portal. `t` must be bound to the 'customer' namespace.
 */

/** Rupees with paise, Indian grouping. */
export const money = (v: number) => v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const inr = (v: number) => `₹${money(v)}`;

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function describeStatementEvent(t: TFunction, e: StatementEvent) {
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
}

const fileStem = (s: Statement) => `statement-${s.customer.customerId}-${s.from}-${s.to}`;

export function downloadStatementCsv(t: TFunction, s: Statement) {
  const cell = (v: string | number) => {
    const str = String(v);
    return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
  };
  const rows: (string | number)[][] = [
    [t('statement.col_date'), t('statement.col_receipt'), t('statement.col_description'), t('statement.col_debit'), t('statement.col_credit'), t('statement.col_balance')],
    [s.from, '', t('statement.opening'), '', '', s.openingBalance.toFixed(2)],
    ...s.events.map((e) => [e.date, e.invoiceNo, describeStatementEvent(t, e), e.debit ? e.debit.toFixed(2) : '', e.credit ? e.credit.toFixed(2) : '', e.balance.toFixed(2)]),
    [s.to, '', t('statement.closing'), s.totals.totalDebit.toFixed(2), s.totals.totalCredit.toFixed(2), s.closingBalance.toFixed(2)],
  ];
  // BOM so Excel reads Indian-language text as UTF-8
  const blob = new Blob(['﻿' + rows.map((r) => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${fileStem(s)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function printStatement(t: TFunction, s: Statement) {
  const w = window.open('', '_blank', 'width=900,height=700');
  if (!w) return;
  const row = (e: StatementEvent) =>
    `<tr><td>${esc(formatDateIN(e.date))}</td><td>${e.invoiceNo}</td><td>${esc(describeStatementEvent(t, e))}</td><td class="n">${e.debit ? money(e.debit) : ''}</td><td class="n">${e.credit ? money(e.credit) : ''}</td><td class="n">${money(e.balance)}</td></tr>`;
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
}
