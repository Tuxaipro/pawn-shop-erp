import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { approvalsApi } from '../../api/approvals';
import { Card } from '../ui/Card';

const ROLES = ['SUPER_ADMIN', 'BRANCH_MANAGER', 'CASHIER', 'APPRAISER', 'ACCOUNTANT', 'AUDITOR'] as const;

/** What each role can do (redesign matrix). Mirrors the server's role permissions and the sidebar. */
const MATRIX: { key: string; allow: Partial<Record<(typeof ROLES)[number], true | 'view'>> }[] = [
  { key: 'new_pledge', allow: { SUPER_ADMIN: true, BRANCH_MANAGER: true, CASHIER: true, APPRAISER: true } },
  { key: 'collect', allow: { SUPER_ADMIN: true, BRANCH_MANAGER: true, CASHIER: true } },
  { key: 'bank_auction', allow: { SUPER_ADMIN: true, BRANCH_MANAGER: true } },
  { key: 'cash', allow: { SUPER_ADMIN: true, BRANCH_MANAGER: true, CASHIER: true, ACCOUNTANT: true } },
  { key: 'reports', allow: { SUPER_ADMIN: true, BRANCH_MANAGER: true, CASHIER: true, ACCOUNTANT: true, AUDITOR: true } },
  { key: 'rates', allow: { SUPER_ADMIN: true, BRANCH_MANAGER: true, APPRAISER: 'view' } },
  { key: 'approve', allow: { SUPER_ADMIN: true, BRANCH_MANAGER: true } },
  { key: 'admin', allow: { SUPER_ADMIN: true } },
];

const Tick = () => (
  <svg className="mx-auto h-4 w-4 text-[#1E7A44]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-label="yes">
    <path d="M5 12l5 5 9-10" />
  </svg>
);

export function RoleCapabilities() {
  const { t } = useTranslation('settings');
  return (
    <Card className="mt-6 p-0" data-testid="role-matrix">
      <h2 className="m-0 px-5 pt-[18px] text-lg font-bold text-ink">{t('page.roles_title')}</h2>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line text-xs font-bold uppercase tracking-[.06em] text-ink-2">
              <th className="px-5 py-2.5 text-left" />
              {ROLES.map((r) => (
                <th key={r} className="px-3 py-2.5 text-center">
                  {t(`security.roles.${r}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {MATRIX.map((m) => (
              <tr key={m.key} className="border-b border-line last:border-0">
                <td className="px-5 py-2.5 text-ink">{t(`page.cap_${m.key}`)}</td>
                {ROLES.map((r) => (
                  <td key={r} className="px-3 py-2.5 text-center">
                    {m.allow[r] === true ? <Tick /> : m.allow[r] === 'view' ? <span className="text-ink-2">{t('page.view')}</span> : <span className="text-line-2">—</span>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

export function ApprovalRulesSummary() {
  const { t } = useTranslation(['settings', 'approvals']);
  const { data: rules } = useQuery({ queryKey: ['approvals', 'rules'], queryFn: approvalsApi.rules });
  const enabled = (rules ?? []).filter((r) => r.enabled);
  return (
    <Card className="mt-6" data-testid="approval-rules-summary">
      <h2 className="m-0 mb-2 text-lg font-bold text-ink">{t('page.rules_title')}</h2>
      {enabled.length === 0 && <p className="m-0 text-sm text-ink-2">{t('page.rules_none')}</p>}
      {enabled.map((r) => (
        <div key={r.type} className="flex justify-between gap-3 py-1 text-sm">
          <span className="text-ink-2">
            {t(`approvals:types.${r.type}`, { defaultValue: r.type })}
            {r.thresholdAmount ? ` · ₹${r.thresholdAmount.toLocaleString('en-IN')}+` : ''}
          </span>
          <span className="font-semibold text-ink">{r.approverRoles.map((x) => t(`security.roles.${x}`)).join(' / ')}</span>
        </div>
      ))}
      <Link to="/settings/approvals" className="mt-3 flex min-h-11 items-center justify-center rounded-[10px] border border-navy text-sm font-semibold text-ink no-underline hover:bg-navy hover:text-white hover:no-underline">
        {t('page.rules_edit')}
      </Link>
    </Card>
  );
}
