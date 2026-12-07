import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { loansApi, type LoanListItem } from '../../api/loans';
import { useBranch } from '../../context/BranchContext';
import { formatDateIN } from '../../lib/formatDate';
import { cn } from '../../lib/cn';
import { Badge } from '../ui/Badge';
import { inr } from './CounterSummary';

/** Receipt numbers are short; 7+ digits is taken as (part of) a mobile number. */
function lookupParams(q: string): Record<string, string | number> | null {
  const v = q.trim();
  if (!v) return null;
  if (/^\d{1,6}$/.test(v)) return { invoiceNo: Number(v) };
  if (/^\d+$/.test(v)) return { search: v };
  return v.length >= 2 ? { search: v } : null;
}

function isOverdue(renewalDate: string) {
  return !!renewalDate && renewalDate < new Date().toISOString().slice(0, 10);
}

/**
 * "Find the pledge" on the counter screens: one box for receipt no., customer name or mobile.
 * Shows matching open pledges; Enter picks the only (or first) match.
 */
export function PledgeFinder({ onSelect, initialQuery = '' }: { onSelect: (loanId: number) => void; initialQuery?: string }) {
  const { t } = useTranslation('renewal');
  const { branchId } = useBranch();
  const [q, setQ] = useState(initialQuery);
  const [debounced, setDebounced] = useState(initialQuery);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    input.current?.focus();
  }, []);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(q), 250);
    return () => clearTimeout(id);
  }, [q]);

  const params = lookupParams(debounced);
  const { data, isFetching, error } = useQuery({
    queryKey: ['loans', 'counter-find', branchId, params],
    queryFn: async () => {
      const base = { page: 1, limit: 8, settlementStatus: 0 };
      const found = await loansApi.list(branchId, { ...base, ...params! });
      // A short number that is not a receipt may be part of a mobile number.
      if (found.items.length === 0 && 'invoiceNo' in params! && debounced.trim().length >= 4) {
        return loansApi.list(branchId, { ...base, search: debounced.trim() });
      }
      return found;
    },
    enabled: !!params,
    staleTime: 10_000,
  });
  const results: LoanListItem[] = params ? data?.items ?? [] : [];
  const waiting = !!lookupParams(q) && (q !== debounced || isFetching);

  return (
    <div>
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          if (results[0] && q === debounced) onSelect(results[0].id);
        }}
      >
        <div className="relative">
          <svg className="pointer-events-none absolute top-1/2 left-3.5 h-5 w-5 -translate-y-1/2 text-ink-2" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            ref={input}
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t('counter.find_placeholder')}
            aria-label={t('counter.find_title')}
            data-testid="pledge-find"
            className="block min-h-12 w-full rounded-xl border border-line-2 bg-white py-2 pr-3 pl-11 text-base text-ink placeholder:text-[#6B7589] focus:border-navy focus:ring-2 focus:ring-gold/60 focus:outline-none"
          />
        </div>
      </form>
      <p className="mt-2 mb-0 text-xs text-ink-2">{t('counter.find_hint')}</p>

      {error && <p className="mt-3 text-sm text-red-700">{(error as Error).message}</p>}
      {waiting && results.length === 0 && <p className="mt-3 text-sm text-ink-2">{t('counter.searching')}</p>}
      {!waiting && params && results.length === 0 && !error && (
        <p className="mt-3 rounded-xl bg-page px-4 py-3 text-sm text-ink-2">{t('counter.no_match', { q: debounced.trim() })}</p>
      )}

      {results.length > 0 && (
        <ul className="mt-3 divide-y divide-line overflow-hidden rounded-xl border border-line" data-testid="pledge-results">
          {results.map((r, i) => (
            <li key={r.id}>
              <button
                type="button"
                onClick={() => onSelect(r.id)}
                className={cn('flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-[#FFFBF0]', i === 0 && 'bg-page/60')}
              >
                <span className="min-w-[72px] rounded-lg bg-navy px-2 py-1 text-center text-xs font-bold text-white tabular-nums">#{r.invoiceNo}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-ink">{r.customer.name}</span>
                  <span className="block truncate text-xs text-ink-2">
                    {[r.customer.mobileNo, r.itemsSummary, `${t('counter.loan_date')} ${formatDateIN(r.loanDate)}`].filter(Boolean).join(' · ')}
                  </span>
                </span>
                {isOverdue(r.renewalDate) && <Badge variant="red">{t('counter.overdue')}</Badge>}
                <span className="font-semibold text-ink tabular-nums">{inr(r.loanAmount)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
