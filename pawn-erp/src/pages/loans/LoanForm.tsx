import { todayInIndia } from '../../lib/todayIndia';
import { FormEvent, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { customersApi, type Customer } from '../../api/customers';
import { ApiError, isApprovalPending } from '../../api/client';
import { loansApi, type LoanFormData, type LoanItemInput } from '../../api/loans';
import { useAuth } from '../../context/AuthContext';
import { useBranch } from '../../context/BranchContext';
import { useToast } from '../../context/ToastContext';
import { amountInWords, formatAmountInWords } from '../../lib/amountInWords';
import { cn } from '../../lib/cn';
import { localizedName } from '../../lib/localizedName';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Card, CardTitle } from '../../components/ui/Card';
import { Field, Input, Label, RequiredLabel, Select } from '../../components/ui/Input';

const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

function CustomerSummary({
  customer,
  onChange,
}: {
  customer: Customer;
  onChange?: () => void;
}) {
  const { t } = useTranslation(['customer', 'loan']);
  return (
    <div className="flex items-start gap-3 rounded-lg bg-zinc-50 p-3 ring-1 ring-zinc-950/5">
      {customer.photoUrl ? (
        <img
          src={customer.photoUrl}
          alt={customer.name}
          className="h-14 w-14 shrink-0 rounded-lg object-cover ring-1 ring-zinc-950/10"
        />
      ) : (
        <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-zinc-200 text-lg font-semibold text-zinc-600">
          {customer.name.charAt(0)}
        </span>
      )}
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-medium text-zinc-950">
          {customer.name}
          <span className="font-normal text-zinc-500"> · #{customer.customerId}</span>
        </p>
        <p className="text-zinc-600">{customer.fatherHusbandName}</p>
        <p className="text-zinc-600">{customer.mobileNo || '—'}</p>
        {customer.isBlacklisted && (
          <p className="mt-1 text-xs font-medium text-amber-700">{t('fields.blacklisted_status')}</p>
        )}
        {onChange && (
          <button
            type="button"
            className="mt-1 text-xs font-medium text-zinc-500 underline hover:text-zinc-950"
            onClick={onChange}
          >
            {t('change')}
          </button>
        )}
      </div>
    </div>
  );
}

const emptyItem = (commodityType: LoanFormData['commodityType'] = 'gold'): LoanItemInput => ({
  subCategoryId: 0,
  itemId: 0,
  purityId: commodityType === 'gold' ? 1 : 0,
  noOfItems: 1,
  grossWeight: 0,
  stoneWeight: 0,
  wastageWeight: 0,
  netWeight: 0,
});

/** Net = Gross − Stone − Wastage, to 3 decimals (the server repeats this). */
export function netOf(item: Pick<LoanItemInput, 'grossWeight' | 'stoneWeight' | 'wastageWeight'>): number {
  const net = (Number(item.grossWeight) || 0) - (Number(item.stoneWeight) || 0) - (Number(item.wastageWeight) || 0);
  return Math.round(net * 1000) / 1000;
}

/** Older data has only a net weight: show it as gross with no stone or wastage. */
export function toItemInput(i: {
  subCategoryId: number;
  itemId: number;
  purityId: number;
  noOfItems: number;
  netWeight: number;
  grossWeight?: number;
  stoneWeight?: number;
  wastageWeight?: number;
}): LoanItemInput {
  const grossWeight = i.grossWeight && i.grossWeight > 0 ? i.grossWeight : i.netWeight;
  const item = {
    subCategoryId: i.subCategoryId,
    itemId: i.itemId,
    purityId: i.purityId,
    noOfItems: i.noOfItems,
    grossWeight,
    stoneWeight: i.stoneWeight ?? 0,
    wastageWeight: i.wastageWeight ?? 0,
    netWeight: 0,
  };
  return { ...item, netWeight: netOf(item) };
}

function weightError(item: LoanItemInput): string | null {
  if (!(item.grossWeight > 0)) return null;
  if (item.stoneWeight < 0 || item.wastageWeight < 0) return 'negative';
  if (netOf(item) <= 0) return 'too_much';
  return null;
}

function isItemRowComplete(
  item: LoanItemInput,
  commodityType: LoanFormData['commodityType']
): boolean {
  const base =
    item.subCategoryId > 0 && item.itemId > 0 && item.noOfItems > 0 && netOf(item) > 0;
  if (commodityType === 'silver') return base;
  return base && item.purityId > 0;
}

interface LoanFormProps {
  initial?: Partial<LoanFormData> & { interest?: number };
  submitLabel: string;
  requirePin?: boolean;
  onSubmit: (data: LoanFormData & { securityPin?: string; interest?: number }) => Promise<void>;
  onCancel: () => void;
}

export function LoanForm({ initial, submitLabel, requirePin, onSubmit, onCancel }: LoanFormProps) {
  const { t, i18n } = useTranslation(['loan', 'customer', 'common']);
  const toast = useToast();
  const { branchId } = useBranch();
  const { user } = useAuth();
  const canOverrideLtv = user?.role === 'SUPER_ADMIN' || user?.role === 'BRANCH_MANAGER';
  const [ltvBlocked, setLtvBlocked] = useState<{ eligibleAmount: number; capPercent: number } | null>(null);
  const [overrideReason, setOverrideReason] = useState('');
  const [customerQuery, setCustomerQuery] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState<number | null>(
    initial?.customerId ?? null
  );
  const [form, setForm] = useState<LoanFormData>({
    customerId: initial?.customerId ?? 0,
    invoiceNo: initial?.invoiceNo ?? 0,
    loanDate: initial?.loanDate ?? todayInIndia(),
    commodityType: initial?.commodityType ?? 'gold',
    loanCondition: initial?.loanCondition ?? 'general',
    loanConditionDeadlineMonth: initial?.loanConditionDeadlineMonth,
    conditionTimeType: initial?.conditionTimeType,
    loanCustomerType: initial?.loanCustomerType ?? 'general',
    loanAmount: initial?.loanAmount ?? 0,
    loanAmountWords:
      initial?.loanAmount && initial.loanAmount > 0
        ? amountInWords(initial.loanAmount)
        : initial?.loanAmountWords
          ? formatAmountInWords(initial.loanAmountWords)
          : '',
    items: initial?.items?.length ? initial.items.map(toItemInput) : [emptyItem(initial?.commodityType ?? 'gold')],
  });
  const [interest, setInterest] = useState(initial?.interest ?? 0);
  const [securityPin, setSecurityPin] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  // F9 saves (and prints, on the create screen), as in the redesign.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F9') {
        e.preventDefault();
        formRef.current?.requestSubmit();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const [itemOptions, setItemOptions] = useState<
    Record<number, Array<{ id: number; name: string; nameEn: string; nameTa?: string }>>
  >({});

  const { data: options } = useQuery({
    queryKey: ['loans', 'form-options', form.commodityType],
    queryFn: () => loansApi.formOptions(form.commodityType),
  });

  const trimmedQuery = customerQuery.trim();
  const canSearch =
    trimmedQuery.length >= 2 || (/^\d+$/.test(trimmedQuery) && trimmedQuery.length >= 1);

  const { data: customerResults } = useQuery({
    queryKey: ['customers', 'search', trimmedQuery],
    queryFn: () => customersApi.search(trimmedQuery),
    enabled: canSearch && !initial?.customerId,
  });

  const { data: selectedCustomer } = useQuery({
    queryKey: ['customers', selectedCustomerId],
    queryFn: () => customersApi.get(selectedCustomerId!),
    enabled: !!selectedCustomerId,
  });

  const update = <K extends keyof LoanFormData>(field: K, value: LoanFormData[K]) => {
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const setLoanCondition = (loanCondition: LoanFormData['loanCondition']) => {
    setForm((prev) => ({
      ...prev,
      loanCondition,
      loanConditionDeadlineMonth: undefined,
      conditionTimeType: undefined,
    }));
  };

  const timeTypeLabel = (code: string) =>
    t(`condition.time_${code}` as 'condition.time_week');

  const setLoanAmount = (loanAmount: number) => {
    setLtvBlocked(null);
    setForm((prev) => ({
      ...prev,
      loanAmount,
      loanAmountWords: loanAmount > 0 ? amountInWords(loanAmount) : '',
    }));
  };

  const updateItem = (index: number, patch: Partial<LoanItemInput>) => {
    setForm((prev) => {
      const items = [...prev.items];
      const next = { ...items[index], ...patch };
      items[index] = { ...next, netWeight: netOf(next) };
      return { ...prev, items };
    });
    setLtvBlocked(null);
  };

  const loadSubItems = async (
    index: number,
    subCategoryId: number,
    commodityType: LoanFormData['commodityType'] = form.commodityType
  ) => {
    if (!subCategoryId) return;
    const items = await loansApi.subItems(subCategoryId, commodityType);
    setItemOptions((prev) => ({ ...prev, [index]: items }));
    if (items.length > 0) {
      setForm((prev) => {
        const next = [...prev.items];
        const current = next[index];
        if (!current.itemId) {
          next[index] = { ...current, itemId: items[0].id };
        }
        return { ...prev, items: next };
      });
    }
  };

  useEffect(() => {
    initial?.items?.forEach((item, index) => {
      if (item.subCategoryId) loadSubItems(index, item.subCategoryId);
    });
  }, [initial?.items, form.commodityType]);

  const { data: calculatedInterest } = useQuery({
    queryKey: [
      'loans',
      'interest',
      branchId,
      form.loanAmount,
      form.commodityType,
      form.loanCustomerType,
    ],
    queryFn: () =>
      loansApi.calculateInterest(branchId, {
        loanAmount: form.loanAmount,
        commodityType: form.commodityType,
        loanCustomerType: form.loanCustomerType,
      }),
    enabled: form.loanAmount > 0,
    staleTime: 0,
  });

  useEffect(() => {
    if (form.loanAmount <= 0) {
      setInterest(0);
      return;
    }
    if (calculatedInterest != null) {
      setInterest(calculatedInterest.interestRate);
    }
  }, [form.loanAmount, calculatedInterest]);

  const valuationItems = form.items.filter((item) => netOf(item) > 0 && (form.commodityType === 'silver' || item.purityId > 0));
  const { data: valuation } = useQuery({
    queryKey: ['loans', 'valuation', branchId, form.loanDate, form.commodityType, form.loanAmount, valuationItems],
    queryFn: () =>
      loansApi.valuation(branchId, {
        loanDate: form.loanDate,
        commodityType: form.commodityType,
        loanAmount: form.loanAmount > 0 ? form.loanAmount : undefined,
        items: valuationItems,
      }),
    enabled: valuationItems.length > 0,
    staleTime: 0,
  });

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!selectedCustomerId) {
      setError(t('errors.select_customer'));
      return;
    }
    if (form.items.some((item) => weightError(item))) {
      setError(t('errors.weight_invalid'));
      return;
    }
    if (ltvBlocked && overrideReason.trim().length < 5) {
      setError(t('valuation.override_reason_required'));
      return;
    }
    setSaving(true);
    try {
      await onSubmit({
        ...form,
        customerId: selectedCustomerId,
        items: form.items.map((item) => ({
          ...item,
          purityId: form.commodityType === 'silver' ? 0 : item.purityId,
        })),
        ...(ltvBlocked ? { ltvOverride: { reason: overrideReason.trim() } } : {}),
        securityPin: requirePin ? securityPin : undefined,
        interest: requirePin ? interest : undefined,
      });
    } catch (err) {
      if (isApprovalPending(err)) return; // the app shows "sent for approval" and opens Approvals
      if (err instanceof ApiError && err.code === 'LTV_EXCEEDED') {
        const d = err.details as { eligibleAmount: number; capPercent: number };
        setLtvBlocked(d);
        setError(
          canOverrideLtv
            ? t('valuation.exceeded_can_override', { eligible: d.eligibleAmount.toLocaleString('en-IN'), cap: d.capPercent })
            : t('valuation.exceeded_request', { eligible: d.eligibleAmount.toLocaleString('en-IN'), cap: d.capPercent })
        );
      } else if (err instanceof ApiError && err.code === 'RATE_MISSING') {
        setError(t('valuation.rate_missing_submit'));
      } else {
        setError(err instanceof Error ? err.message : t('common:errors.save_failed'));
      }
    } finally {
      setSaving(false);
    }
  };

  // Gold/silver category ids differ per shop: match by the category code from form options.
  const commodityId = options?.commodityTypes.find((c) => c.code === form.commodityType)?.id;
  const subCategories = options?.subCategories.filter((s) => s.commodityTypeId === commodityId) ?? [];

  const totalNet = Math.round(form.items.reduce((sum, item) => sum + Math.max(0, netOf(item)), 0) * 1000) / 1000;
  const goldNetWt = form.commodityType === 'gold' ? totalNet : 0;
  const silverNetWt = form.commodityType === 'silver' ? totalNet : 0;

  const isGold = form.commodityType === 'gold';
  // sub-category, item, [purity], qty, gross, stone, wastage, net, [remove]
  // (full class strings so Tailwind can find them)
  // Value of each item row (the valuation only covers rows with weights entered).
  const valueByIndex: Array<number | null> = [];
  {
    let k = 0;
    form.items.forEach((item, i) => {
      const counted = netOf(item) > 0 && (form.commodityType === 'silver' || item.purityId > 0);
      valueByIndex[i] = counted ? valuation?.items[k++]?.itemValue ?? null : null;
    });
  }


  const handleAddRow = () => {
    const incomplete = form.items.some((item) => !isItemRowComplete(item, form.commodityType));
    if (incomplete) {
      toast(t('errors.complete_collateral_row'), 'error');
      return;
    }
    update('items', [...form.items, emptyItem(form.commodityType)]);
  };

  return (
    <form onSubmit={handleSubmit} ref={formRef} className="space-y-4" data-testid="loan-form">
      {error && <Alert>{error}</Alert>}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px] xl:items-start">
        <div className="min-w-0 space-y-4">
      <Card className="p-4">
        <CardTitle>{t('sections.customer')}</CardTitle>
        <div className="mt-3 space-y-2">
          {!initial?.customerId && !selectedCustomerId && (
            <>
              <Input
                placeholder={t('placeholders.search_customer')}
                value={customerQuery}
                onChange={(e) => setCustomerQuery(e.target.value)}
              />
              {canSearch && customerResults && customerResults.length > 0 && (
                <ul className="overflow-hidden rounded-xl ring-1 ring-zinc-950/10">
                  {customerResults.map((c) => (
                    <li key={c.id}>
                      <button
                        type="button"
                        className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm hover:bg-zinc-50"
                        onClick={() => {
                          setSelectedCustomerId(c.id);
                          setCustomerQuery('');
                        }}
                      >
                        {c.photoUrl ? (
                          <img
                            src={c.photoUrl}
                            alt=""
                            className="h-9 w-9 shrink-0 rounded-lg object-cover ring-1 ring-zinc-950/10"
                          />
                        ) : (
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-zinc-200 text-sm font-semibold text-zinc-600">
                            {c.name.charAt(0)}
                          </span>
                        )}
                        <span>
                          <span className="font-medium text-zinc-950">{c.name}</span>
                          <span className="mt-0.5 block text-xs text-zinc-500">
                            {c.fatherHusbandName}
                            {c.mobileNo ? ` · ${c.mobileNo}` : ''} · #{c.customerId}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {canSearch && customerResults && customerResults.length === 0 && (
                <p className="text-sm text-zinc-500">{t('placeholders.no_customers')}</p>
              )}
            </>
          )}
          {selectedCustomer && (
            <CustomerSummary
              customer={selectedCustomer}
              onChange={
                initial?.customerId
                  ? undefined
                  : () => {
                      setSelectedCustomerId(null);
                      setCustomerQuery('');
                    }
              }
            />
          )}
        </div>
      </Card>

          <Card className="p-4">
            <CardTitle>{t('sections.pledge_details')}</CardTitle>
            <div className="mt-3 space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('fields.receipt_no')} required>
              <Input
                type="number"
                value={form.invoiceNo || ''}
                onChange={(e) => update('invoiceNo', Number(e.target.value))}
                required
              />
            </Field>
            <Field label={t('fields.loan_date')} required>
              <Input
                type="date"
                value={form.loanDate}
                max={options?.maxLoanDate}
                onChange={(e) => update('loanDate', e.target.value)}
                required
              />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('fields.commodity')} required>
              <Select
                value={form.commodityType}
                onChange={(e) =>
                  update('commodityType', e.target.value as LoanFormData['commodityType'])
                }
              >
                <option value="gold">{t('commodity.gold')}</option>
                <option value="silver">{t('commodity.silver')}</option>
              </Select>
            </Field>
            <Field label={t('fields.customer_type')} required>
              <Select
                value={form.loanCustomerType}
                onChange={(e) =>
                  update('loanCustomerType', e.target.value as LoanFormData['loanCustomerType'])
                }
              >
                <option value="general">{t('customer_type.general')}</option>
                <option value="other">{t('customer_type.other')}</option>
              </Select>
            </Field>
          </div>
          <div className="space-y-2">
            <div className="flex flex-wrap items-end gap-x-5 gap-y-3">
              <div className="space-y-2">
                <Label>
                  <RequiredLabel required>{t('fields.condition')}</RequiredLabel>
                </Label>
                <div className="flex flex-wrap items-center gap-5">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-zinc-950">
                    <input
                      type="radio"
                      name="loanCondition"
                      value="personal"
                      checked={form.loanCondition === 'personal'}
                      onChange={() => setLoanCondition('personal')}
                      className="h-4 w-4 border-zinc-300 text-amber-700 focus:ring-amber-600"
                    />
                    {t('condition.personal')}
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-zinc-950">
                    <input
                      type="radio"
                      name="loanCondition"
                      value="general"
                      checked={form.loanCondition === 'general'}
                      onChange={() => setLoanCondition('general')}
                      className="h-4 w-4 border-zinc-300 text-amber-700 focus:ring-amber-600"
                    />
                    {t('condition.general')}
                  </label>
                </div>
              </div>
              {form.loanCondition === 'personal' && (
                <>
                  <Field label={t('fields.duration')} required className="w-25">
                    <Input
                      type="number"
                      min={1}
                      value={form.loanConditionDeadlineMonth ?? ''}
                      onChange={(e) =>
                        update('loanConditionDeadlineMonth', Number(e.target.value))
                      }
                      required
                    />
                  </Field>
                  <Field label={t('fields.time_unit')} required className="w-48">
                    <Select
                      value={form.conditionTimeType ?? ''}
                      onChange={(e) => update('conditionTimeType', Number(e.target.value))}
                      required
                    >
                      <option value="">{t('condition.select_time')}</option>
                      {options?.conditionTimeTypes.map((timeType) => (
                        <option key={timeType.id} value={timeType.id}>
                          {timeTypeLabel(timeType.code)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </>
              )}
            </div>
            {form.loanCondition === 'general' && (
              <p className="text-sm font-semibold text-fuchsia-700">
                {t('condition.agreement_general')}
              </p>
            )}
            {form.loanCondition === 'personal' && (
              <p className="text-sm font-semibold text-fuchsia-700">
                {t('condition.mortgaged_prefix')}{' '}
                {t('condition.agreement_personal')}
              </p>
            )}
          </div>
            </div>
          </Card>

      <Card className="p-4" data-testid="items-card">
        <div className="mb-3 flex items-center justify-between">
          <CardTitle>{t('sections.items_pledged')}</CardTitle>
          <span className="text-xs text-ink-2">{t('valuation.rate_of', { date: valuation?.rateDate ?? form.loanDate })}</span>
        </div>
        <div>
          {form.items.map((item, index) => (
            <div key={index} className={cn('space-y-2 py-3', index > 0 && 'border-t border-line')} data-testid={`item-row-${index}`}>
              <div className={cn('grid gap-2', isGold ? 'sm:grid-cols-3' : 'sm:grid-cols-2')}>
              <Select
                aria-label={t('collateral.sub_category')}
                className="min-w-0"
                value={item.subCategoryId || ''}
                onChange={(e) => {
                  const subCategoryId = Number(e.target.value);
                  updateItem(index, { subCategoryId, itemId: 0 });
                  void loadSubItems(index, subCategoryId);
                }}
                required
              >
                <option value="">{t('common:select')}</option>
                {subCategories.map((s) => (
                  <option key={s.id} value={s.id}>
                    {localizedName(s, i18n.language)}
                  </option>
                ))}
              </Select>
              <Select
                aria-label={t('collateral.item')}
                className="min-w-0"
                value={item.itemId || ''}
                onChange={(e) => updateItem(index, { itemId: Number(e.target.value) })}
                required
              >
                <option value="">{t('common:select')}</option>
                {(itemOptions[index] ?? []).map((i) => (
                  <option key={i.id} value={i.id}>
                    {localizedName(i, i18n.language)}
                  </option>
                ))}
              </Select>
              {isGold && (
                <Select
                  aria-label={t('collateral.purity')}
                  className="min-w-0"
                  value={item.purityId || ''}
                  onChange={(e) => updateItem(index, { purityId: Number(e.target.value) })}
                  required
                >
                  <option value="">{t('common:select')}</option>
                  {options?.purities.map((p) => (
                    <option key={p.id} value={p.id}>
                      {i18n.language.startsWith('ta') ? p.nameTn || p.nameEn : p.nameEn}
                    </option>
                  ))}
                </Select>
              )}
              </div>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-[4rem_repeat(4,minmax(0,1fr))_6rem_auto] sm:items-start">
              <Input
                type="number"
                min={1}
                aria-label={t('collateral.qty')}
                title={t('collateral.qty')}
                value={item.noOfItems}
                onChange={(e) => updateItem(index, { noOfItems: Number(e.target.value) })}
                required
              />
              <Input
                type="number"
                step="0.001"
                min="0.001"
                inputMode="decimal"
                aria-label={t('collateral.gross_wt')}
                placeholder={t('collateral.gross_wt')}
                value={item.grossWeight || ''}
                onChange={(e) => updateItem(index, { grossWeight: Number(e.target.value) })}
                required
              />
              <Input
                type="number"
                step="0.001"
                min="0"
                inputMode="decimal"
                aria-label={t('collateral.stone_wt')}
                value={item.stoneWeight || ''}
                placeholder={t('collateral.stone_wt')}
                onChange={(e) => updateItem(index, { stoneWeight: Number(e.target.value) })}
              />
              <Input
                type="number"
                step="0.001"
                min="0"
                inputMode="decimal"
                aria-label={t('collateral.wastage_wt')}
                value={item.wastageWeight || ''}
                placeholder={t('collateral.wastage_wt')}
                onChange={(e) => updateItem(index, { wastageWeight: Number(e.target.value) })}
              />
              <div>
                <Input
                  type="text"
                  readOnly
                  tabIndex={-1}
                  aria-label={t('collateral.net_wt')}
                  className={cn('bg-zinc-50 font-medium', weightError(item) && 'text-red-700 ring-red-300')}
                  value={item.grossWeight > 0 ? netOf(item).toFixed(3) : ''}
                  placeholder={t('collateral.net_wt')}
                />
                {weightError(item) && (
                  <p className="mt-1 text-xs text-red-700">{t(`errors.weight_${weightError(item)}`)}</p>
                )}
              </div>
              <span className="pt-2.5 text-right text-sm font-semibold tabular-nums sm:col-auto col-span-1" data-testid={`item-value-${index}`}>
                {valueByIndex[index] != null ? inr(valueByIndex[index]!) : '—'}
              </span>
              {form.items.length > 1 && (
                <Button
                  type="button"
                  variant="danger"
                  onClick={() => update('items', form.items.filter((_, i) => i !== index))}
                >
                  {t('collateral.remove')}
                </Button>
              )}
              </div>
            </div>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap items-end justify-between gap-3 border-t border-zinc-100 pt-4">
          <div>
            <button type="button" onClick={handleAddRow} className="text-sm font-semibold text-[#8A6100] hover:underline">
              + {t('collateral.add_item')}
            </button>
            <p className="mt-2 text-xs text-ink-2">{t('collateral.net_hint')}</p>
          </div>
          {form.commodityType === 'gold' && (
            <Field label={t('fields.gold_net_wt')} className="w-48">
              <Input
                type="text"
                readOnly
                className="bg-zinc-50"
                value={goldNetWt > 0 ? goldNetWt.toFixed(3) : ''}
                placeholder="—"
              />
            </Field>
          )}
          {form.commodityType === 'silver' && (
            <Field label={t('fields.silver_net_wt')} className="w-48">
              <Input
                type="text"
                readOnly
                className="bg-zinc-50"
                value={silverNetWt > 0 ? silverNetWt.toFixed(3) : ''}
                placeholder="—"
              />
            </Field>
          )}
        </div>
      </Card>        </div>

        <aside className="space-y-4 xl:sticky xl:top-20" data-testid="loan-card">
          <Card className="p-4">
            <CardTitle>{t('sections.loan')}</CardTitle>
            <dl className="mt-3 space-y-1.5 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-ink-2">
                  {t(form.commodityType === 'gold' ? 'summary.gold_value' : 'summary.silver_value', {
                    weight: (form.commodityType === 'gold' ? goldNetWt : silverNetWt).toFixed(3),
                  })}
                </dt>
                <dd className="font-semibold tabular-nums">{valuation?.marketValue != null ? inr(valuation.marketValue) : '—'}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-2">{t('summary.eligible', { cap: valuation?.ltv?.capPercent ?? '—' })}</dt>
                <dd className="font-semibold tabular-nums">{valuation?.ltv ? inr(valuation.ltv.eligibleAmount) : '—'}</dd>
              </div>
            </dl>
            {valuation && valuation.missingPurityIds.length > 0 && (
              <p className="mt-2 rounded-lg bg-[#FBF3DF] px-3 py-2 text-xs text-[#6B4800]">
                {t('valuation.rate_missing', { date: valuation.rateDate })}{' '}
                <Link to="/masters/rates" className="font-semibold underline">
                  {t('valuation.enter_rate')}
                </Link>
              </p>
            )}
            <div className="mt-4 space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('fields.loan_amount')} required>
              <Input
                type="number"
                step="0.01"
                min="0.01"
                value={form.loanAmount || ''}
                onChange={(e) => setLoanAmount(Number(e.target.value))}
                required
              />
            </Field>
            <Field label={t('fields.interest_rate')}>
              <Input
                type="text"
                value={form.loanAmount > 0 ? interest : ''}
                readOnly
                className="bg-zinc-50"
                placeholder={t('placeholders.enter_loan_amount')}
              />
            </Field>
          </div>
          <Field label={t('fields.amount_words')}>
            <Input
              value={form.loanAmountWords}
              readOnly
              className="bg-zinc-50 text-sm"
              placeholder={t('placeholders.amount_words')}
            />
          </Field>
            </div>
            {valuation?.ltv && form.loanAmount > 0 && (
              <div className="mt-3" data-testid="ltv-meter">
                <div className="flex justify-between text-sm">
                  <span className="text-ink-2">{t('valuation.ltv')}</span>
                  <span className={cn('font-semibold', valuation.ltv.exceedsCap && 'text-[#A23B2A]')}>
                    {t('summary.ltv_of_limit', { pct: Math.round(valuation.ltv.ltvPercent ?? 0), cap: valuation.ltv.capPercent })}
                  </span>
                </div>
                <div className="relative mt-1.5 h-2 rounded-full bg-page">
                  <div
                    className={cn('h-2 rounded-full', valuation.ltv.exceedsCap ? 'bg-[#A23B2A]' : 'bg-[#C9952B]')}
                    style={{ width: `${Math.min(100, ((valuation.ltv.ltvPercent ?? 0) / Math.max(1, valuation.ltv.capPercent)) * 85)}%` }}
                  />
                  <div className="absolute top-[-3px] h-[14px] w-0.5 bg-ink" style={{ left: '85%' }} />
                </div>
              </div>
            )}
            <dl className="mt-4 space-y-1.5 border-t border-line pt-3 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-ink-2">{t('summary.scheme')}</dt>
                <dd className="text-right font-semibold">
                  {t(`commodity.${form.commodityType}`)} · {t(`customer_type.${form.loanCustomerType}`)}
                  {interest > 0 && ` · ${interest}% / ${t('summary.month')}`}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-2">{t('summary.interest_per_month')}</dt>
                <dd className="font-semibold tabular-nums">{form.loanAmount > 0 && interest > 0 ? inr((form.loanAmount * interest) / 100) : '—'}</dd>
              </div>
            </dl>
          </Card>

      {ltvBlocked && (
        <Card className="border-[#E3B54A] p-4">
          <CardTitle>{t('valuation.override_title')}</CardTitle>
          <p className="mt-1 text-sm text-zinc-600">
            {t('valuation.override_help', {
              eligible: ltvBlocked.eligibleAmount.toLocaleString('en-IN'),
              cap: ltvBlocked.capPercent,
            })}
          </p>
          <Field label={t('valuation.override_reason')} required className="mt-3">
            <Input
              value={overrideReason}
              minLength={5}
              maxLength={500}
              onChange={(e) => setOverrideReason(e.target.value)}
              placeholder={t('valuation.override_placeholder')}
            />
          </Field>
        </Card>
      )}

      {requirePin && (
        <Card className="p-4">
          <CardTitle>{t('sections.security')}</CardTitle>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Field label={t('fields.security_pin')} required>
              <Input
                type="password"
                value={securityPin}
                onChange={(e) => setSecurityPin(e.target.value)}
                required
              />
              <p className="mt-1 text-xs text-zinc-500">{t('fields.security_pin_hint')}</p>
            </Field>
            <Field label={t('fields.interest_editable')}>
              <Input
                type="number"
                step="0.01"
                value={interest}
                onChange={(e) => setInterest(Number(e.target.value))}
                required
              />
            </Field>
          </div>
        </Card>
      )}

          <div className="flex flex-col gap-2">
            <Button type="submit" disabled={saving} className="min-h-12 bg-gold text-navy hover:bg-[#d9a93c]" data-testid="save-loan">
              {saving ? t('saving') : submitLabel}
              {!saving && <kbd className="ml-2 rounded-[5px] bg-[#F3DDA6] px-1.5 text-[11px] font-semibold">F9</kbd>}
            </Button>
            <Button type="button" variant="secondary" onClick={onCancel}>
              {t('common:actions.cancel')}
            </Button>
          </div>
        </aside>
      </div>
    </form>
  );
}
