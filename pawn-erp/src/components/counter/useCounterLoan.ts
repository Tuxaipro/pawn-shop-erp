import { useSearchParams } from 'react-router-dom';

/**
 * The pledge a counter screen is working on lives in the URL (?loanId=), so links from the
 * dashboard, pledge list and loan page open it directly and Back works. ?invoiceNo= pre-fills the finder.
 */
export function useCounterLoan() {
  const [params, setParams] = useSearchParams();
  const loanId = Number(params.get('loanId')) || 0;
  const initialQuery = params.get('invoiceNo') ?? '';

  const select = (id: number) =>
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('loanId', String(id));
      next.delete('invoiceNo');
      return next;
    });

  const clear = () =>
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete('loanId');
      next.delete('invoiceNo');
      return next;
    });

  return { loanId, initialQuery, select, clear };
}
