import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { registersApi, type RegisterCode } from '../../api/registers';
import { useBranch } from '../../context/BranchContext';
import { formatDateIN } from '../../lib/formatDate';

const fmt = (v: string | number | null | undefined, kind: string) => {
  if (v == null || v === '') return '';
  if (kind === 'money' && typeof v === 'number') return v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (kind === 'weight' && typeof v === 'number') return v.toFixed(3);
  if (kind === 'date' && typeof v === 'string') return formatDateIN(v);
  return String(v);
};

/** Statutory register for printing (A4 landscape), headings in English and the state language. */
export function RegisterPrintPage() {
  const { t } = useTranslation('registers');
  const { code } = useParams();
  const [params] = useSearchParams();
  const { branchId } = useBranch();
  const p = { state: params.get('state') ?? undefined, from: params.get('from') ?? undefined, to: params.get('to') ?? undefined };
  const { data, error } = useQuery({ queryKey: ['register-print', branchId, code, p], queryFn: () => registersApi.rows(branchId, code as RegisterCode, p) });

  if (error) return <p className="p-6 font-semibold text-alert">{(error as Error).message}</p>;
  if (!data) return <p className="p-6">…</p>;
  const cols = data.template.columns;
  return (
    <div className="min-h-screen bg-white p-6 text-black print:p-0" style={{ fontFamily: `Inter, '${data.state.font}', sans-serif` }}>
      <style>{`@page { size: A4 landscape; margin: 10mm; } table { border-collapse: collapse; } th, td { border: 1px solid #000; }`}</style>
      <div className="no-print mb-4 flex items-center gap-3">
        <Link to="/registers" className="text-sm font-semibold">
          {t('back')}
        </Link>
        <button type="button" onClick={() => window.print()} className="ml-auto min-h-10 rounded-[10px] bg-gold px-4 text-sm font-bold text-navy">
          {t('print_now')}
        </button>
      </div>
      <header className="mb-3 text-center">
        <div className="text-lg font-bold">{data.shop.name}</div>
        <div className="text-sm">
          {data.shop.branch}
          {data.shop.address ? ` · ${data.shop.address}` : ''}
          {data.shop.licenceNo ? ` · ${t('licence_no')} ${data.shop.licenceNo}` : ''}
        </div>
        <div className="mt-1 text-base font-bold">
          {data.template.title.en} / <span lang={data.state.lang}>{data.template.title.local}</span>
          {data.template.formNo ? ` (${data.template.formNo})` : ''}
        </div>
        <div className="text-xs">
          {data.state.act} · {formatDateIN(data.from)} – {formatDateIN(data.to)}
        </div>
      </header>
      <table className="w-full text-[10px] leading-tight">
        <thead>
          <tr>
            {cols.map((c) => (
              <th key={c.key} className="bg-[#EEF1F5] px-1 py-1 text-left align-bottom font-bold">
                <div>{c.label.en}</div>
                <div lang={data.state.lang} className="font-semibold">
                  {c.label.local}
                </div>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.rows.length === 0 && (
            <tr>
              <td colSpan={cols.length} className="px-1 py-3 text-center">
                {t('no_rows')}
              </td>
            </tr>
          )}
          {data.rows.map((r, i) => (
            <tr key={i} style={{ breakInside: 'avoid' }}>
              {cols.map((c) => (
                <td key={c.key} lang={c.key === 'articles' ? data.state.lang : undefined} className={`px-1 py-1 align-top ${c.kind === 'money' || c.kind === 'weight' || c.kind === 'number' ? 'text-right tabular-nums' : ''}`}>
                  {fmt(r[c.key], c.kind)}
                </td>
              ))}
            </tr>
          ))}
          <tr className="font-bold">
            {cols.map((c, i) => (
              <td key={c.key} className={`px-1 py-1 ${c.kind === 'money' || c.kind === 'weight' ? 'text-right tabular-nums' : ''}`}>
                {i === 0 ? t('total') : fmt(data.totals[c.key], c.kind)}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
      <footer className="mt-8 flex justify-between text-xs">
        <span>{t('prepared_by')} ____________________</span>
        <span>{t('signature')} ____________________</span>
      </footer>
    </div>
  );
}
