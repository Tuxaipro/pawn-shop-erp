import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { approvalsApi, type ApprovalRule, type Role } from '../../api/approvals';
import { Button } from '../../components/ui/Button';
import { Card, CardTitle } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { DataTable, TableCard, TBody, TD, TH, THead } from '../../components/ui/Table';
import { useToast } from '../../context/ToastContext';

const APPROVER_ROLES: Role[] = ['SUPER_ADMIN', 'BRANCH_MANAGER', 'ACCOUNTANT'];

function RuleRow({ rule }: { rule: ApprovalRule }) {
  const { t } = useTranslation('approvals');
  const toast = useToast();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState(rule);
  useEffect(() => setDraft(rule), [rule]);
  const usesAmount = rule.type === 'loan_large' || rule.type === 'interest_waiver' || rule.type === 'cash_over_limit';
  const dirty = JSON.stringify(draft) !== JSON.stringify(rule);

  const save = useMutation({
    mutationFn: () =>
      approvalsApi.updateRule(rule.type, {
        enabled: draft.enabled,
        approverRoles: draft.approverRoles,
        ...(usesAmount ? { thresholdAmount: draft.thresholdAmount } : {}),
      }),
    onSuccess: () => {
      toast(t('rules.saved'), 'success');
      queryClient.invalidateQueries({ queryKey: ['approvals', 'rules'] });
    },
    onError: (e: Error) => toast(e.message, 'error'),
  });

  const toggleRole = (role: Role) =>
    setDraft((d) => {
      const has = d.approverRoles.includes(role);
      const next = has ? d.approverRoles.filter((r) => r !== role) : [...d.approverRoles, role];
      return { ...d, approverRoles: next.includes('SUPER_ADMIN') ? next : ['SUPER_ADMIN', ...next] };
    });

  return (
    <tr>
      <TD>
        <label className="flex items-center gap-2 font-medium text-zinc-950">
          <input
            type="checkbox"
            className="h-4 w-4"
            checked={draft.enabled}
            onChange={(e) => setDraft((d) => ({ ...d, enabled: e.target.checked }))}
          />
          {t(`types.${rule.type}`)}
        </label>
      </TD>
      <TD>
        {usesAmount ? (
          <div className="w-36">
            <Input
              type="number"
              min={0}
              value={draft.thresholdAmount ?? ''}
              placeholder={rule.type === 'cash_over_limit' ? t('rules.threshold_cash') : ''}
              onChange={(e) => setDraft((d) => ({ ...d, thresholdAmount: e.target.value === '' ? null : Number(e.target.value) }))}
            />
          </div>
        ) : (
          <span className="text-zinc-500">{t('rules.threshold_always')}</span>
        )}
      </TD>
      <TD>
        <div className="flex flex-wrap gap-3">
          {APPROVER_ROLES.map((role) => (
            <label key={role} className="flex items-center gap-1.5 text-sm">
              <input
                type="checkbox"
                className="h-4 w-4"
                checked={draft.approverRoles.includes(role)}
                disabled={role === 'SUPER_ADMIN'}
                onChange={() => toggleRole(role)}
              />
              {t(`roles.${role}`)}
            </label>
          ))}
        </div>
      </TD>
      <TD>
        <Button variant="secondary" disabled={!dirty || save.isPending} onClick={() => save.mutate()}>
          {t('common:actions.save', 'Save')}
        </Button>
      </TD>
    </tr>
  );
}

/** Settings → Approval rules (owner only). */
export function ApprovalRulesPage() {
  const { t } = useTranslation('approvals');
  const { data } = useQuery({ queryKey: ['approvals', 'rules'], queryFn: approvalsApi.rules });
  return (
    <div className="space-y-4">
      <Card className="p-4">
        <CardTitle>{t('rules.title')}</CardTitle>
        <p className="mt-1 text-sm text-zinc-600">{t('rules.help')}</p>
      </Card>
      <TableCard>
        <DataTable>
          <THead>
            <tr>
              <TH>{t('rules.type')}</TH>
              <TH>{t('rules.threshold')}</TH>
              <TH>{t('rules.approvers')}</TH>
              <TH> </TH>
            </tr>
          </THead>
          <TBody>
            {data?.map((r) => (
              <RuleRow key={r.type} rule={r} />
            ))}
          </TBody>
        </DataTable>
      </TableCard>
    </div>
  );
}
