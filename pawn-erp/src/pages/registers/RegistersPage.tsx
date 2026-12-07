import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { registersApi, type RegisterCode, type StateCode } from '../../api/registers';
import { PageHeader } from '../../components/PageHeader';
import { Alert } from '../../components/ui/Alert';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardTitle } from '../../components/ui/Card';
import { Chips } from '../../components/ui/Chips';
import { Field, Input } from '../../components/ui/Input';
import { DataTable, TableCard, TBody, TD, TH, THead } from '../../components/ui/Table';
import { useBranch } from '../../context/BranchContext';
import { useToast } from '../../context/ToastContext';
import { formatDateIN, todayISOLocal } from '../../lib/formatDate';

const LISTED: RegisterCode[] = ['pledge_register', 'notice_of_sale', 'account_of_sale'];

export function RegistersPage() {
  const { t } = useTranslation('registers');
  const { branchId } = useBranch();
  const toast = useToast();
  const [state, setState] = useState<StateCode | ''>('');
  const today = todayISOLocal();
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const { data } = useQuery({ queryKey: ['registers', branchId, state], queryFn: () => registersApi.overview(branchId, state || undefined) });
  const s = state || data?.state || 'TN';
  const printUrl = (code: RegisterCode) => `/registers/${code}/print?state=${s}&from=${from}&to=${to}`;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader compact title={t('title')} subtitle={t('subtitle')} />
      <div className="flex flex-wrap items-end gap-3">
        <Chips
          label={t('state')}
          value={s}
          onChange={(v) => setState(v as StateCode)}
          options={(data?.states ?? []).map((x) => [x.code, x.name] as [StateCode, string])}
        />
        <div className="ml-auto flex flex-wrap items-end gap-3">
          <Field label={t('from')}>
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label={t('to')}>
            <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </Field>
        </div>
      </div>
      <Alert variant="info">{t('placeholder_note')}</Alert>
      {data?.branchState && data.branchState !== s && <p className="text-sm text-ink-2">{t('other_state', { state: data.branchState })}</p>}

      <Card className="p-0">
        <div className="px-5 pt-[18px] pb-2">
          <CardTitle>{data?.stateInfo.name ?? ''}</CardTitle>
          <p className="mt-1 text-sm text-ink-2">{data?.stateInfo.act}</p>
        </div>
        <TableCard className="rounded-none border-0">
          <DataTable>
            <THead>
              <tr>
                <TH>{t('col.register')}</TH>
                <TH>{t('col.holds')}</TH>
                <TH>{t('col.period')}</TH>
                <TH />
              </tr>
            </THead>
            <TBody>
              {data?.templates.map((tpl) => (
                <tr key={tpl.code}>
                  <TD>
                    <div className="font-bold">{tpl.title.en}</div>
                    <div lang={data.stateInfo.lang} className="text-sm text-ink-2">
                      {tpl.title.local}
                    </div>
                    <Badge variant="grey" className="mt-1">
                      {tpl.formNo ?? t('form_unconfirmed')}
                    </Badge>
                  </TD>
                  <TD className="text-ink-2">
                    {tpl.code === 'licence' && data.licence.licenceNo
                      ? t('licence_line', { no: data.licence.licenceNo, date: data.licence.licenceExpiry ? formatDateIN(data.licence.licenceExpiry) : '—' })
                      : t(`holds.${tpl.code}`)}
                  </TD>
                  <TD>{t(`period.${tpl.period}`)}</TD>
                  <TD>
                    <div className="flex flex-wrap justify-end gap-2">
                      {LISTED.includes(tpl.code) && (
                        <>
                          <Link to={printUrl(tpl.code)} target="_blank" className="no-underline hover:no-underline">
                            <Button size="sm" variant="secondary">
                              {t('print')}
                            </Button>
                          </Link>
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => registersApi.downloadXlsx(branchId, tpl.code, { state: s, from, to }).catch((e: Error) => toast(e.message, 'error'))}
                          >
                            {t('excel')}
                          </Button>
                        </>
                      )}
                      {tpl.code === 'pawn_ticket' && (
                        <Link to="/loans" className="self-center text-sm font-semibold">
                          {t('preview_ticket')}
                        </Link>
                      )}
                      {tpl.code === 'licence' &&
                        (data.licence.remind ? (
                          <Badge variant={data.licence.daysLeft != null && data.licence.daysLeft < 0 ? 'red' : 'amber'}>
                            {data.licence.daysLeft != null && data.licence.daysLeft < 0 ? t('licence_expired') : t('licence_days', { count: data.licence.daysLeft ?? 0 })}
                          </Badge>
                        ) : (
                          <Link to="/settings/branches" className="self-center text-sm font-semibold">
                            {data.licence.licenceNo ? t('licence_reminder') : t('licence_add')}
                          </Link>
                        ))}
                    </div>
                  </TD>
                </tr>
              ))}
            </TBody>
          </DataTable>
        </TableCard>
      </Card>
      <p className="text-sm text-ink-2">
        {data?.interestCapMonthly != null ? t('cap_set', { cap: data.interestCapMonthly }) : t('cap_unset')}{' '}
        <Link to="/settings/branches">{t('cap_edit')}</Link>
      </p>
    </div>
  );
}
