import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { registersApi } from '../../api/registers';
import { useAuth } from '../../context/AuthContext';
import { formatDateIN } from '../../lib/formatDate';

/** Pawnbroker licences that expire within 60 days (owner and managers). */
export function LicenceReminder() {
  const { t } = useTranslation('registers');
  const { user } = useAuth();
  const enabled = user?.role === 'SUPER_ADMIN' || user?.role === 'BRANCH_MANAGER';
  const { data } = useQuery({ queryKey: ['licence-reminders'], queryFn: registersApi.licenceReminders, enabled, staleTime: 3_600_000 });
  if (!data?.length) return null;
  return (
    <div className="flex flex-col gap-2">
      {data.map((r) => (
        <div key={r.branchId} role="status" className={`flex flex-wrap items-center gap-3 rounded-[14px] border px-4 py-3 text-sm font-semibold ${r.daysLeft < 0 ? 'border-[#F2C7BD] bg-[#FBE4DF] text-[#8F2D1F]' : 'border-[#E8CF8E] bg-[#FBF3DF] text-[#6B4800]'}`}>
          <span className="mr-auto">
            {r.daysLeft < 0
              ? t('reminder_expired', { branch: r.branch, no: r.licenceNo ?? '', date: formatDateIN(r.expiry) })
              : t('reminder', { branch: r.branch, no: r.licenceNo ?? '', date: formatDateIN(r.expiry), count: r.daysLeft })}
          </span>
          <Link to="/settings/branches" className="font-bold text-inherit">
            {t('reminder_update')}
          </Link>
        </div>
      ))}
    </div>
  );
}
